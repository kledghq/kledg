/**
 * Full control tool on invoices: record a draft purchase or sales invoice,
 * optionally with its draft entry. A sales invoice follows the company's
 * numbering like the form (lib/invoices/create-in-qonto.service.ts
 * issueInvoice): created in Qonto first, numbered by Kledg's series when
 * posted, or recorded with the number it was issued with. A thin wrapper over
 * lib/invoices/manage-invoices.service.ts (totals computed on the server,
 * French VAT rates, tiers of the company, due date beyond the general rule of L441-10 warned on a sale) and
 * post-invoice.service.ts (fiscal year containing the date, accounts of
 * that year). Follows the connection's execution mode (approval in Kledg or
 * automatic): the dry run shows the totals the invoice would have.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { computeInvoiceTotals, parseQuantity, rateToBasisPoints } from '@/lib/invoices/amounts'
import { assertInvoiceAmountsFit, assertLineTotalsFit } from '@/lib/invoices/amount-bounds'
import { AUTO_NUMBER_TYPED, INVOICE_NUMBERING_CHOICES } from '@/lib/invoices/manage-invoices.service'
import { issueInvoice, qontoFirstActive } from '@/lib/invoices/create-in-qonto.service'
import { loadNumberingSettings, peekNextNumber } from '@/lib/invoices/numbering/series'
import { postInvoice } from '@/lib/invoices/post-invoice.service'
import { analyzeEInvoice, importEInvoice, type EInvoiceAnalysis } from '@/lib/invoices/import-e-invoice.service'
import { assertFileSize } from '@/lib/api/files'
import { enforceRateLimit } from '@/lib/rate-limit'
import { fromCents, toCents } from '@/lib/utils/money'
import { depositVatText, mainlandVatRatesText, otherTerritoryVatRatesText, vatRecoveryText } from '@/lib/mcp/law-copy'
import { fullControlTool, type RegisterTool } from './define'
import { ACTS_AS_USER, TWO_STEP } from './descriptions'
import { companyLock, invoiceTarget } from './fingerprint'
import { cancelInvoiceWriteOff, previewInvoiceWriteOff, writeOffInvoice, type WriteOffPreview } from '@/lib/invoices/write-off-invoice.service'
import { WRITE_OFF_EVENTS } from '@/lib/invoices/write-off'
import * as Cgi272 from '@kledg/law/Cgi_272'
import * as CibsL21414 from '@kledg/law/Cibs_l214_14'
import { factureDAchat, NatureDeLAchat } from '@kledg/law/Pcg_1214_40'
import { factureDeVente } from '@kledg/law/Pcg_1214_41'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { perteSurCreance } from '@kledg/law/Pcg_1221_65'
import { chargeExceptionnelle } from '@kledg/law/Pcg_1221_67'
import { date, money, optional, UNIT } from '@kledg/law/valeurs'
import { pcgCitation } from '@/lib/accounting/pcg-labels'
import { lawToday } from '@/lib/utils/law-format'

/** Accounts the descriptions name, from the PCG in @kledg/law (art. 1214-40, 1214-41, 1214-44, 1221-65). */
const DEPOSIT_SALE = String(factureDeVente({}).compteDesAvancesRecues)
const DEPOSIT_PURCHASE = String(factureDAchat({ natureIn: NatureDeLAchat.BiensOuServices(UNIT) }).compteDesAvancesVersees)
const COLLECTED_VAT = (() => {
  const accounts = compteDeTaxe({ taxeIn: Taxe.Collectee(UNIT) })
  return String(optional(accounts.subdivision) ?? accounts.compte)
})()
const badDebt = (currentYear: boolean) => optional(perteSurCreance({ caractereHabituelIn: true, creanceDeLExerciceIn: currentYear }).subdivision)?.toString() ?? ''
const BAD_DEBT_CURRENT = badDebt(true)
const BAD_DEBT_EARLIER = badDebt(false)
const BAD_DEBT_ARTICLE = pcgCitation('1221-65', 177).label
// LAW-IN-KLEDG: a loss that is not habitual goes to 678 when it is exceptional, PCG art. 1221-65 and 1221-67
const BAD_DEBT_EXCEPTIONAL = (() => {
  const loss = perteSurCreance({ caractereHabituelIn: false, creanceDeLExerciceIn: true })
  return optional(loss.auCompte654 ? loss.subdivision : chargeExceptionnelle({ exceptionnelleIn: true, distingueeALEcritureIn: true }).compte)?.toString() ?? ''
})()

const input = {
  direction: z.enum(['SALE', 'PURCHASE']).describe('SALE: invoice issued to a customer (journal VE); PURCHASE: invoice received from a supplier (journal AC).'),
  tiers: z.string().min(1).max(64).describe('Tiers id or auxiliary account number, from list_tiers (a customer for a sale, a supplier for a purchase).'),
  number: z
    .string()
    .min(1)
    .max(60)
    .optional()
    .describe('Invoice number as printed on the document: required for a purchase, for numbering recorded and when the company types its numbers; omitted when Kledg (numbering kledg, automatic) or Qonto gives it.'),
  numbering: z
    .enum(INVOICE_NUMBERING_CHOICES)
    .optional()
    .describe('Sales only. qonto: created in Qonto, which gives the number and the PDF; kledg: Kledg numbers it in its series when posted (or the number is typed when the company numbers elsewhere); recorded: an invoice already issued elsewhere, with its own number, outside the series. Omitted: the company setting (get_company_settings section invoice_numbering).'),
  qontoStatus: z
    .enum(['draft', 'finalized'])
    .optional()
    .describe('Created in Qonto only. finalized (default): Qonto numbers the invoice at once; draft: a draft in Qonto, without number and not postable until a person finalizes it in Qonto (the Qonto import then brings its number).'),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu\u00a0: AAAA-MM-JJ'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu\u00a0: AAAA-MM-JJ').optional().describe('Defaults to the payment terms of the tiers or the company.'),
  deliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu\u00a0: AAAA-MM-JJ')
    .optional()
    .describe('Day the goods were delivered or the service performed, when it differs from the invoice date: a mention of a sales invoice (CGI ann. II art. 242 nonies A, I, 10°); on a reverse charged purchase it dates the VAT the company owes.'),
  // LAW-MISSING: invoice type codes 380 / 381 / 386 of the UNTDID 1001 code list (EN 16931, CGI art. 289 bis): no norm module in @kledg/law 0.7.0
  creditNote: z.boolean().default(false).describe('true for a credit note (avoir, type 381).'),
  creditedInvoiceId: z.string().min(1).max(64).optional().describe('Credit notes only: the invoice it corrects, from list_invoices, same direction (CGI art. 289, I, 5: a credit note refers to the invoice it modifies; written in the e-invoice as BT-25).'),
  deposit: z.boolean().default(false).describe(`true for a deposit invoice (facture d’acompte, type 386): booked on ${DEPOSIT_SALE} (sale) or ${DEPOSIT_PURCHASE} (purchase), ${depositVatText()}. Not with creditNote.`),
  label: z.string().max(500).optional(),
  lines: z
    .array(
      z.object({
        label: z.string().min(1).max(500),
        quantity: z.number().positive().max(1e9),
        unitPrice: z.number().min(0).max(1e11).describe('Unit price excluding tax, in euros, two decimals at most.'),
        vatRate: z.number().min(0).max(100).describe(`VAT rate in percent: ${mainlandVatRatesText(true)} (also ${otherTerritoryVatRatesText()} for Corsica and overseas).`),
        accountCode: z.string().max(20).optional().describe('Expense (class 6), fixed asset (class 2) or revenue (class 7) account, from search_accounts.'),
        nature: z.enum(['GOODS', 'SERVICES']).default('SERVICES'),
        fixedAsset: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(200),
  post: z.boolean().default(false).describe('true: also create its DRAFT entry (validated later by a person in Kledg).'),
}

type Args = z.infer<z.ZodObject<typeof input>> & { companyId: string }

async function resolveTiers(companyId: string, ref: string) {
  const tiers = await prisma.tiers.findFirst({
    where: { companyId, OR: [{ id: ref }, { auxiliaryAccountNumber: ref.toUpperCase() }] },
    select: { id: true, name: true, kind: true, auxiliaryAccountNumber: true },
  })
  if (!tiers) throw new NotFoundError('Tiers introuvable : utilisez list_tiers.')
  return tiers
}

// LAW-MISSING: invoice type codes of the UNTDID 1001 code list (EN 16931, e-invoicing of CGI art. 289 bis): no norm module in @kledg/law 0.7.0
/** UNTDID 1001 type of the invoice of `args`: 381 credit note, 386 deposit invoice, else 380. */
function typeCodeOf(args: Pick<Args, 'creditNote' | 'deposit'>): '380' | '381' | '386' {
  if (args.creditNote && args.deposit) throw new ValidationError('Une facture est un avoir ou une facture d’acompte, pas les deux.')
  return args.creditNote ? '381' : args.deposit ? '386' : '380'
}

function linesOf(args: Args) {
  return args.lines.map((line, i) => {
    const unitPriceCents = toCents(line.unitPrice)
    const vatRateBp = rateToBasisPoints(String(line.vatRate), 'percent')
    const quantity = parseQuantity(line.quantity)
    if (unitPriceCents === null || vatRateBp === null || quantity === null) {
      throw new ValidationError(`Ligne ${i + 1} : quantité (3 décimales), prix (2 décimales) ou taux de TVA invalide.`)
    }
    return { label: line.label, quantity: String(line.quantity), unitPriceCents, vatRateBp, accountCode: line.accountCode ?? null, nature: line.nature, fixedAsset: line.fixedAsset, quantityThousandths: quantity }
  })
}

/** How the invoice of `args` will be numbered, for the dry run, and what the numbering refuses. */
async function numberingPreview(args: Args): Promise<{ text: string; problem: string | null }> {
  if (args.direction === 'PURCHASE') return { text: 'Numéro du fournisseur, saisi tel quel.', problem: args.number ? null : 'Le numéro est requis' }
  const typeCode = typeCodeOf(args)
  const choice = args.numbering ?? (args.qontoStatus ? 'qonto' : typeCode === '380' && !args.number && (await qontoFirstActive(args.companyId)) ? 'qonto' : 'kledg')
  if (choice === 'qonto') {
    return args.qontoStatus === 'draft'
      ? { text: 'Créée en brouillon dans Qonto : sans numéro jusqu’à sa finalisation dans Qonto.', problem: null }
      : { text: 'Créée dans Qonto : Qonto donne le numéro et le PDF.', problem: null }
  }
  if (choice === 'recorded') return { text: `Facture déjà émise, enregistrée sous le n° ${args.number ?? '(à préciser)'}.`, problem: args.number ? null : 'Le numéro est requis' }
  const settings = await loadNumberingSettings(prisma, args.companyId)
  if (settings.mode !== 'AUTO') return { text: `Numéro saisi : ${args.number ?? '(à préciser)'}.`, problem: args.number ? null : 'Le numéro est requis' }
  const next = await peekNextNumber(prisma, args.companyId, typeCode, args.issueDate, settings).catch(() => null)
  return {
    text: `Numéro attribué à la comptabilisation${next ? ` (prochain : ${next})` : ''}.`,
    problem: args.number ? AUTO_NUMBER_TYPED : null,
  }
}

const createDraftInvoiceTool = fullControlTool({
  name: 'create_draft_invoice',
  title: 'Enregistrer une facture',
  description: `Records a purchase or sales invoice in Kledg as a draft (brouillon), with its lines and several VAT rates: totals are computed by Kledg with @kledg/law invoiceVatTotals (VAT per rate on the sum of the line totals, CGI ann. II art. 242 nonies A, I, 11°). A sales invoice follows the company's numbering (numbering): with Qonto-first it is created in Qonto (finalized there, Qonto's number and PDF; qontoStatus draft: a draft in Qonto, numbered once a person finalizes it there), else Kledg's series numbers it when it is posted, or the number typed is kept (an invoice already issued elsewhere: numbering recorded). With post: true it also creates the DRAFT entry (AC or VE journal) in the fiscal year containing the invoice date; a person validates it in Kledg. Kledg never sends the invoice to the customer. ${ACTS_AS_USER} ${TWO_STEP} The dry run shows the totals, the VAT breakdown and how the invoice will be numbered.`,
  input,
  permission: { entries: ['create'] },
  amounts: 'euros',
  units: 'VAT rates in percent, dates as yyyy-mm-dd.',
  never: 'sends the invoice to the customer or validates its entry (the entry stays a draft).',
  openWorld: true,
  targetState: ({ companyId }) => [companyLock(companyId)],
  confirmation: true,
  async preview(args) {
    const tiers = await resolveTiers(args.companyId, args.tiers)
    const lines = linesOf(args)
    assertLineTotalsFit(lines)
    const totals = computeInvoiceTotals(lines, args.issueDate)
    assertInvoiceAmountsFit(totals)
    const problems: string[] = []
    if ((args.direction === 'SALE') !== (tiers.kind === 'CUSTOMER')) problems.push(args.direction === 'SALE' ? 'Une facture de vente s’adresse à un client.' : 'Une facture d’achat vient d’un fournisseur.')
    const numbering = await numberingPreview(args)
    if (numbering.problem) problems.push(numbering.problem)
    return {
      tiers,
      number: args.number ?? null,
      numbering: numbering.text,
      totalExclTax: fromCents(totals.totalExclTaxCents),
      totalVat: fromCents(totals.totalVatCents),
      totalInclTax: fromCents(totals.totalInclTaxCents),
      vatBreakdown: totals.breakdown.map((row) => ({ ratePercent: row.vatRateBp / 100, base: fromCents(row.baseCents), vat: fromCents(row.vatCents) })),
      willPost: args.post,
      problems,
    }
  },
  async execute(args) {
    const tiers = await resolveTiers(args.companyId, args.tiers)
    const invoice = await issueInvoice(
      args.companyId,
      {
        direction: args.direction,
        tiersId: tiers.id,
        number: args.number ?? null,
        numbering: args.numbering,
        qontoStatus: args.qontoStatus,
        issueDate: args.issueDate,
        dueDate: args.dueDate ?? null,
        deliveryDate: args.deliveryDate ?? null,
        typeCode: typeCodeOf(args),
        ...(args.creditedInvoiceId ? { creditedInvoiceId: args.creditedInvoiceId } : {}),
        label: args.label ?? null,
        lines: linesOf(args).map((line) => ({ label: line.label, quantity: line.quantity, unitPriceCents: line.unitPriceCents, vatRateBp: line.vatRateBp, accountCode: line.accountCode, nature: line.nature, fixedAsset: line.fixedAsset })),
      },
      { source: 'mcp' },
    )
    const posted = args.post ? await postInvoice(args.companyId, invoice.id, { source: 'mcp' }) : null
    return {
      invoiceId: invoice.id,
      number: posted?.number ?? invoice.number,
      origin: invoice.origin,
      status: posted ? 'posted' : 'draft',
      totalInclTax: fromCents(invoice.totalInclTaxCents),
      entryId: posted?.entryId ?? null,
      message: posted
        ? 'Facture enregistrée et écriture créée en brouillon\u00a0: elle doit être validée dans Kledg.'
        : 'Facture enregistrée en brouillon\u00a0: comptabilisez-la dans Kledg (ou rappelez l’outil avec post: true).',
    }
  },
  audit: (args, result) => ({ invoiceId: result.invoiceId, number: result.number ?? null, numbering: args.numbering ?? null, direction: args.direction, entryId: result.entryId }),
})

/** An e-invoice is small (the EN 16931 samples are under 100 kB, a Factur-X PDF a few hundred): 5 MB like a statement. */
const MAX_MCP_E_INVOICE_BYTES = 5 * 1024 * 1024

function decodeEInvoice(contentBase64: string): Uint8Array {
  const text = contentBase64.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(text)) throw new ValidationError('Contenu du fichier invalide\u00a0: encodez-le en base64.')
  const bytes = new Uint8Array(Buffer.from(text, 'base64'))
  if (bytes.length === 0) throw new ValidationError('Fichier vide.')
  assertFileSize({ size: bytes.length }, MAX_MCP_E_INVOICE_BYTES)
  return bytes
}

/** The analysis in euros, as the other invoice tools give amounts. */
function inEuros(analysis: EInvoiceAnalysis) {
  return {
    format: analysis.format,
    number: analysis.number,
    creditNote: analysis.creditNote,
    issueDate: analysis.issueDate,
    dueDate: analysis.dueDate,
    deliveryDate: analysis.deliveryDate,
    deposit: analysis.deposit,
    supplier: analysis.supplier,
    lines: analysis.lines.map((line) => ({ label: line.label, quantity: line.quantity, unitPrice: fromCents(line.unitPriceCents), vatRatePercent: line.vatRateBp / 100, totalExclTax: fromCents(line.totalExclTaxCents) })),
    vatBreakdown: analysis.vatBreakdown.map((row) => ({ ratePercent: row.vatRateBp / 100, base: fromCents(row.baseCents), vat: fromCents(row.vatCents) })),
    totalExclTax: fromCents(analysis.totalExclTaxCents),
    totalVat: fromCents(analysis.totalVatCents),
    totalInclTax: fromCents(analysis.totalInclTaxCents),
    alreadyImported: analysis.alreadyImported,
    warnings: analysis.warnings,
  }
}

const importEInvoiceTool = fullControlTool({
  name: 'import_e_invoice',
  title: 'Importer une facture électronique',
  description: `Records a received e-invoice file (Factur-X PDF, CII or UBL XML, as delivered by the company's approved e-invoicing platform) as a DRAFT purchase invoice: the document's lines, VAT per rate and totals are kept as they are (checked with the EN 16931 rules), the supplier is found by SIREN, VAT number or name (created otherwise), and the file is kept in Kledg as received. Only an invoice addressed to the company is accepted. Importing the same file twice creates nothing the second time. A person then chooses the accounts and posts the invoice in Kledg (manage_invoice). ${ACTS_AS_USER} ${TWO_STEP} The dry run shows what the file holds, the supplier found and the warnings (reverse charge, lines summed per rate, advance already paid).`,
  input: {
    fileName: z.string().min(1).max(200).describe('Original file name, e.g. "facture-F2026-001.pdf" (.pdf Factur-X, .xml CII or UBL).'),
    contentBase64: z.string().min(1).max(Math.ceil((MAX_MCP_E_INVOICE_BYTES * 4) / 3) + 4).describe('The file content, base64 encoded (5 MB at most).'),
  },
  permission: { entries: ['create'] },
  amounts: 'euros',
  never: 'posts the invoice, pays it or imports an invoice addressed to another company.',
  idempotent: true,
  targetState: ({ companyId }) => [companyLock(companyId)],
  confirmation: true,
  // Every parse counts in the import limit of the user, like the import route (app/api/invoices/import-e-invoice/route.ts).
  async preview({ companyId, fileName, contentBase64 }, ctx) {
    await enforceRateLimit('import', ctx.access.user.id)
    return inEuros(await analyzeEInvoice(companyId, { bytes: decodeEInvoice(contentBase64), fileName }))
  },
  async execute({ companyId, fileName, contentBase64 }, ctx) {
    await enforceRateLimit('import', ctx.access.user.id)
    const result = await importEInvoice(companyId, { bytes: decodeEInvoice(contentBase64), fileName }, { source: 'mcp' })
    return {
      invoiceId: result.invoiceId,
      created: result.created,
      supplierCreated: result.supplierCreated,
      ...inEuros(result),
      message: result.created
        ? 'Facture importée en brouillon\u00a0: choisissez les comptes de ses lignes et comptabilisez-la dans Kledg.'
        : 'Cette facture était déjà enregistrée\u00a0: rien n’a été créé.',
    }
  },
  audit: ({ fileName }, result) => ({ invoiceId: result.invoiceId, created: result.created, fileName }),
})

/** A write-off plan in euros, as the other invoice tools give amounts. */
function writeOffInEuros(plan: WriteOffPreview) {
  return {
    receivable: fromCents(plan.receivableCents),
    loss: fromCents(plan.lossCents),
    lossAccount: plan.lossAccountCode,
    collectedVatTakenBack: fromCents(plan.collectedVatCents),
    pendingVatCancelled: fromCents(plan.pendingVatCents),
    source: plan.source,
    correctionRequired: plan.correctionRequired,
    mention: plan.mention,
    refusal: plan.refusal,
  }
}

// LAW-MISSING: sub-account 44574 of VAT collected waiting for the payment (services), a Kledg subdivision of 4457 (PCG art. 1131-1): Pcg_1214_44.compteDeTaxe names none
/** A late payment alone: whether @kledg/law gives the VAT back, even with the invoice corrected (Cgi_272.recuperationTaxe, Cibs_l214_14.minorationIrrecouvrabilite from 2027). */
const LATE_PAYMENT_TEXT = (() => {
  const dateAppreciationIn = date(lawToday())
  // LAW-IN-KLEDG: VAT taken back on an unpaid sale, CIBS art. L214-14 from 2027, CGI art. 272, 1 until 2026
  if (CibsL21414.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') return CibsL21414.minorationIrrecouvrabilite({ dateAppreciationIn, irrecouvrabiliteConstateeIn: false, taxeIn: money(0) }).exigible
  if (Cgi272.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new Error(`régularisation de la TVA des créances impayées: aucune règle de @kledg/law au ${lawToday()}`)
  return Cgi272.recuperationTaxe({ dateAppreciationIn, evenementIn: Cgi272.Evenement.SimpleImpaye(UNIT), factureRectifieeIn: true, taxeIn: money(0) }).recuperable
})()
  ? ''
  : 'A late payment alone gives no VAT back.'

const writeOffInvoiceTool = fullControlTool({
  name: 'write_off_invoice',
  title: 'Passer une facture de vente en perte',
  description: `Writes off what is left unpaid of a posted sales invoice whose receivable is irrecoverable (action write_off), as a DRAFT entry in the OD journal: the loss excluding tax on ${BAD_DEBT_CURRENT} (invoice of the fiscal year) or ${BAD_DEBT_EARLIER}, which ${BAD_DEBT_ARTICLE} keeps for losses that are habitual given the activity or the volume of business, or on ${BAD_DEBT_EXCEPTIONAL} with exceptional true for a loss that is not habitual and exceptional by its nature (PCG art. 1221-67), the collected VAT taken back on ${COLLECTED_VAT} (${vatRecoveryText()}; the rule in force on the day of the write-off applies), the VAT of services still waiting for the payment cancelled on 44574, credit of the customer's account. event: irrecoverable (the receivable is definitively irrecoverable) or court_ordered_liquidation (liquidation judiciaire of the customer, from the day of the judgment). Where the first invoice must be corrected first, pass invoiceCorrected true only when the user confirms the duplicate was sent to the customer; otherwise the write-off is refused. ${LATE_PAYMENT_TEXT} Action cancel deletes the draft entry of a write-off (refused once validated). ${ACTS_AS_USER} ${TWO_STEP} The dry run shows the amounts, the account of the loss and the mention.`,
  input: {
    action: z.enum(['write_off', 'cancel']).default('write_off'),
    invoiceId: z.string().min(1).max(64).describe('Invoice id, from list_invoices (a posted sales invoice, its entry validated, not paid in full).'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu\u00a0: AAAA-MM-JJ').optional().describe('write_off: day of the write-off (the day the receivable became irrecoverable, or of the judgment), in an open fiscal year.'),
    event: z.enum(WRITE_OFF_EVENTS).default('irrecoverable'),
    invoiceCorrected: z.boolean().default(false).describe('The user confirmed a duplicate of the invoice bearing the mention was sent to the customer.'),
    exceptional: z.boolean().default(false).describe(`The loss is not habitual given the activity and is exceptional by its nature: booked on ${BAD_DEBT_EXCEPTIONAL} instead of ${BAD_DEBT_CURRENT} or ${BAD_DEBT_EARLIER}.`),
  },
  permission: { entries: ['read'] },
  actions: { write_off: { entries: ['create'] }, cancel: { entries: ['delete'] } },
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  never: 'validates the entry, sends the duplicate of the invoice to the customer or writes off an invoice the user did not name.',
  confirmation: true,
  destructive: true,
  targetState: ({ companyId, invoiceId }) => invoiceTarget(companyId, invoiceId),
  async preview({ companyId, action, invoiceId, date, event, invoiceCorrected, exceptional }) {
    if (action === 'cancel') return { action, invoiceId }
    if (!date) throw new ValidationError('date est requis pour passer une facture en perte.')
    return { action, invoiceId, date, event, ...writeOffInEuros(await previewInvoiceWriteOff(companyId, invoiceId, { date, event, invoiceCorrected, exceptional })) }
  },
  async execute({ companyId, action, invoiceId, date, event, invoiceCorrected, exceptional }) {
    if (action === 'cancel') return { action, ...(await cancelInvoiceWriteOff(companyId, invoiceId)), entryId: null, message: 'Passage en perte annulé : son écriture en brouillon est supprimée.' }
    if (!date) throw new ValidationError('date est requis pour passer une facture en perte.')
    const result = await writeOffInvoice(companyId, invoiceId, { date, event, invoiceCorrected, exceptional }, { source: 'mcp' })
    return {
      action,
      invoiceId,
      entryId: result.entryId,
      entryNumber: result.entryNumber,
      ...writeOffInEuros(result),
      message: 'Créance passée en perte : l’écriture est en brouillon, elle doit être validée dans Kledg.',
    }
  },
  audit: ({ action, invoiceId, event }, result) => ({ action, invoiceId, event, entryId: result.entryId }),
})

export function registerInvoiceTools(register: RegisterTool) {
  register(createDraftInvoiceTool)
  register(importEInvoiceTool)
  register(writeOffInvoiceTool)
}
