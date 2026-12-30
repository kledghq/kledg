/**
 * Posting of an invoice: one draft entry in the purchases (AC) or sales (VE)
 * journal, built by posting-plan.ts, created through createEntryInTx (the one
 * entry creation path: balance, accounts and journal of the company, fiscal
 * year open and containing the date).
 *
 * Invariants owned here:
 * - the entry is dated on the invoice date and goes to the fiscal year that
 *   contains it; no open fiscal year contains it: refused, never posted to
 *   another year (a closed year: 409, no year: 400);
 * - every account is resolved in that fiscal year's chart of the company
 *   (ledger-accounts.ts), never taken as an id from the request;
 * - an invoice posts once: its row is locked and its entryId checked under
 *   the lock, so two concurrent posts create one entry and one 409;
 * - a sales invoice of Kledg's series (origin AUTO) gets its number here,
 *   in the posting transaction (numbering/series.ts): a posting that fails
 *   or rolls back gives no number, and a number once given stays with the
 *   invoice (unposting keeps it);
 * - unposting deletes the entry only while it is a draft and no payment is
 *   recorded on the invoice; a validated entry is corrected by a
 *   contre-passation (PCG art. 1031-3), not here;
 * - a deposit invoice (type 386) posts its lines to 4191 (sale) or 4091
 *   (purchase, of a fixed asset too: PCG art. 1214-40 moves the deposits on
 *   orders of fixed assets to 237 or 238 only at the closing, GAPS 122),
 *   whatever the account of the lines (posting-plan.ts);
 * - the self-assessed VAT of a reverse charged purchase whose delivery date
 *   shows it was due in an earlier month than the invoice (CGI art. 269, 2,
 *   b bis and d; reverse-charge.ts) goes to a second draft entry, in the OD
 *   journal, dated on the day it was due and linked to the invoice
 *   (Invoice.vatDueEntryId), so the VAT return of that period reads it. When
 *   no open fiscal year or open period holds that day, the VAT stays in the
 *   invoice's entry and the invoice page says so. Unposting deletes that
 *   entry with the invoice's, and is refused once it is validated;
 * - a purchase from a supplier with no establishment in France whose record
 *   says to withhold (Tiers.nonResidentWithholding: withhold, artist,
 *   sports), or whose invoice says so (Invoice.nonResidentWithholding),
 *   books the withholding at source of CGI art. 182 B or 182 A bis
 *   (non-resident-withholding.ts, amounts from @kledg/law): credited to
 *   4425, the supplier's line reduced by as much, so the supplier is owed
 *   the net. When @kledg/law holds no rule on that day, posting is refused.
 */

import { ANALYTIC_TARGET_INCLUDE, applyAnalyticTargetsInTx } from '@/lib/analytics/rule-analytics'
import type { Prisma } from '@prisma/client'
import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import * as Pcg_1214_40 from '@kledg/law/Pcg_1214_40'
import * as Pcg_1214_41 from '@kledg/law/Pcg_1214_41'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { UNIT } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { ensureAccounts, ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { loadRootAccount } from '@/lib/accounting/root-account'
import { AccountingError, ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { assertEntryWritableInFiscalYear, fiscalYearContaining, GUARDED_FISCAL_YEAR_SELECT } from '@/lib/accounting/entry-guards'
import { createEntryInTx, deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { writeAuditLog } from '@/lib/audit'
import { sealInvoiceInTx } from './integrity'
import { DEFAULT_COLLECTIVE } from '@/lib/tiers/rules'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { formatVatRate } from './amounts'
import { isFrenchVatRateOn } from './vat-rates'
import { accountClassIn, chartAccount, classDigit, listed } from '@/lib/accounting/pcg-labels'
import { earlierVatDueDay, selfAssessedVatDueDay } from './reverse-charge'
import { SELF_ASSESSED_DUE_ACCOUNTS, selfAssessedKindOf } from './self-assessed-accounts'
import { isOssCountry, MAX_EU_VAT_RATE_BP, natureOfLines, OSS_VAT_ACCOUNT, OSS_VAT_ACCOUNT_LABEL } from './oss'
import { FOREIGN_VAT_ACCOUNT, isForeignVatCountry } from './foreign-vat'
import { accountByRoot, accountsByCode } from './ledger-accounts'
import { listedAccount, openedSubdivision, vatAccount } from './law-accounts'
import { invoiceName, lockInvoice, INVOICE_NOT_FOUND } from './manage-invoices.service'
import { assignSeriesNumber } from './numbering/series'
import { DEPOSIT_INVOICE_TYPE, planInvoiceEntry, vatAccountsNeeded, type PlanLine, type VatAccountKey } from './posting-plan'
import { vatDeductionOn } from '@/lib/vat-deduction/coefficient'
import { invoiceWithholding, WITHHOLDING_INVOICE_SELECT } from './non-resident-withholding.service'
import { NON_RESIDENT_WITHHOLDING_ACCOUNT } from './non-resident-withholding'

/**
 * Roots of the VAT accounts: 44566, 44562 and 44571 from Pcg_1214_44.compteDeTaxe of
 * @kledg/law (PCG art. 1214-44, list of art. 1121-1); 44574, 44579 and
 * 44588, subdivisions of 4457 and of 4458 ("en attente",
 * ARegulariserOuEnAttente) the list does not name, which Kledg opens (art. 1131-1).
 */
const COLLECTED_ROOT = String(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe.Collectee(UNIT) }).compte)
const PENDING_ROOT = String(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe.ARegulariserOuEnAttente(UNIT) }).compte)
const DEDUCTIBLE_PENDING = openedSubdivision('44588', PENDING_ROOT, 'TVA déductible en attente de paiement')

export const VAT_ACCOUNT_ROOTS: Record<VatAccountKey, { root: string; label: string }> = {
  deductible: vatAccount('DeductibleSurAutresBiensEtServices'),
  deductibleFixedAssets: vatAccount('DeductibleSurImmobilisations'),
  collected: vatAccount('Collectee'),
  collectedPending: openedSubdivision('44574', COLLECTED_ROOT, 'TVA collectée en attente d’encaissement'),
  collectedOss: openedSubdivision(OSS_VAT_ACCOUNT, COLLECTED_ROOT, OSS_VAT_ACCOUNT_LABEL),
  deductiblePending: DEDUCTIBLE_PENDING,
  // Same account: the VAT of a fixed asset that is a service waits there too, and moves to 44562 when paid
  deductibleFixedAssetsPending: DEDUCTIBLE_PENDING,
  // VAT the company owes on a reverse charged purchase (PCG art. 1214-44, self-assessed-accounts.ts):
  // 4452 "TVA due intracommunautaire" for an intra-Community operation, a sub-account of 4457 otherwise
  selfAssessedDue: { root: SELF_ASSESSED_DUE_ACCOUNTS.intraCommunity.code, label: SELF_ASSESSED_DUE_ACCOUNTS.intraCommunity.label },
  selfAssessedForeignServices: { root: SELF_ASSESSED_DUE_ACCOUNTS.foreignServices.code, label: SELF_ASSESSED_DUE_ACCOUNTS.foreignServices.label },
  // A French operation whose buyer is liable: the VAT return reads it on line A2
  selfAssessedDomestic: { root: SELF_ASSESSED_DUE_ACCOUNTS.domestic.code, label: SELF_ASSESSED_DUE_ACCOUNTS.domestic.label },
  // Goods located in France bought from a taxable person not established in France (CGI art. 283, 1): CA3 line B4
  selfAssessedArt2831: { root: SELF_ASSESSED_DUE_ACCOUNTS.art2831.code, label: SELF_ASSESSED_DUE_ACCOUNTS.art2831.label },
  // VAT of another member state on a purchase, to claim back from that state (foreign-vat.ts): not a 445 account
  foreignRefundable: FOREIGN_VAT_ACCOUNT,
}

/**
 * 44588, the account Kledg posts the VAT of services waiting for their
 * payment to: a subdivision of 4458 the PCG list does not name (PCG art.
 * 1131-1 lets the company open it), created in the fiscal year when the
 * chart does not have it, so posting a purchase never fails on it.
 */
export async function pendingDeductibleAccountId(tx: Prisma.TransactionClient, companyId: string, fiscalYear: { id: string; year: number }): Promise<string> {
  return openedVatAccountId(tx, companyId, fiscalYear, 'deductiblePending')
}

/**
 * A VAT account the PCG list does not name, which Kledg opens in the fiscal
 * year when the chart does not have it (PCG art. 1131-1): 44588 (above) and
 * 44579, the VAT due in another member state through the one-stop shop
 * (oss.ts).
 */
export async function openedVatAccountId(tx: Prisma.TransactionClient, companyId: string, fiscalYear: { id: string; year: number }, key: 'deductiblePending' | 'deductibleFixedAssetsPending' | 'collectedOss' | 'selfAssessedDue' | 'selfAssessedForeignServices' | 'selfAssessedDomestic' | 'selfAssessedArt2831' | 'foreignRefundable'): Promise<string> {
  const { root, label } = VAT_ACCOUNT_ROOTS[key]
  const found = await loadRootAccount(tx, companyId, fiscalYear.id, root)
  if (found) return found.id
  return (await ensureAccounts(tx, companyId, fiscalYear.id, [{ code: root, label }])).get(root)!
}

/** Revenue account of a sale line without one: 706 for services, 707 for goods (PCG art. 1121-1). */
/** Default revenue account of a sales line by nature, from the list of PCG art. 1121-1: 706 Prestations de services, 707 Ventes de marchandises. */
const DEFAULT_SALE_ACCOUNT = { SERVICES: listedAccount('706'), GOODS: listedAccount('707') } as const
/** Class of an account number (PCG art. 1111-1, Pcg_1111_1.classeDeCompte of @kledg/law); null for a number outside the framework. */
const classOf = (code: string) => (code.length > 0 && Pcg_1111_1.classeDeCompte(accountClassIn(code)).dansLeCadreComptable ? classDigit(code) : null)

const depositAccount = (ref: { number: string; label: string }) => {
  const { code, label } = chartAccount(ref)
  return { root: code, label }
}

/**
 * Accounts of the lines of a deposit invoice (PCG art. 1214-40 and 1214-41,
 * `Pcg_1214_40.factureDAchat` and `Pcg_1214_41.factureDeVente` of @kledg/law): 4191
 * "Clients - Avances et acomptes reçus sur commandes", 4091 "Fournisseurs -
 * Avances et acomptes versés sur commandes". A deposit on an order of a
 * fixed asset goes to 4091 too during the year (GAPS 122 of kledg-law);
 * `advancesAtYearEnd` (238, or 237 for an intangible asset) is where the
 * closing moves it, which Kledg leaves to the user (depositInvoiceNote).
 */
export const DEPOSIT_ACCOUNTS = {
  SALE: depositAccount(listed(Pcg_1214_41.factureDeVente({}).compteDesAvancesRecues)),
  PURCHASE: depositAccount(listed(Pcg_1214_40.factureDAchat({ natureIn: Pcg_1214_40.NatureDeLAchat.BiensOuServices(UNIT) }).compteDesAvancesVersees)),
  FIXED_ASSET: depositAccount(listed(Pcg_1214_40.factureDAchat({ natureIn: Pcg_1214_40.NatureDeLAchat.ImmobilisationCorporelle(UNIT) }).compteDesAvancesVersees)),
} as const

const JOURNALS = { PURCHASE: { code: 'AC', label: 'Achats' }, SALE: { code: 'VE', label: 'Ventes' } } as const

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

export interface PostResult {
  invoiceId: string
  entryId: string
  entryNumber: string
  fiscalYear: number
  /** The invoice's number (given by the series when it had none). */
  number: string
}

export async function postInvoice(companyId: string, invoiceId: string, options: { source?: string } = {}): Promise<PostResult> {
  // Share of the VAT of a purchase the company deducts on the invoice day (its
  // provisional coefficient de déduction), read before the transaction; the
  // date is checked again under the lock.
  const header = await prisma.invoice.findFirst({ where: { id: invoiceId, companyId }, select: { direction: true, issueDate: true } })
  // The coefficient is a whole percent: passed as is, never through share x 100.
  const deductionPercent = header?.direction === 'PURCHASE' ? ((await vatDeductionOn(companyId, header.issueDate)).percent ?? undefined) : undefined
  const result = await prisma.$transaction(async (tx) => {
    const locked = await lockInvoice(tx, companyId, invoiceId)
    if (locked.entryId) throw new ConflictError(`${invoiceName(locked)} est déjà comptabilisée.`)
    if (locked.number === null && locked.origin === 'QONTO' && locked.qontoDraft && locked.externalId) {
      throw new ConflictError(
        'La facture est un brouillon dans Qonto : finalisez-la dans Qonto, puis importez les factures Qonto pour recevoir son numéro avant de la comptabiliser.',
      )
    }
    if (locked.number === null && locked.origin !== 'AUTO') {
      throw new ConflictError('Kledg attend la réponse de Qonto pour cette facture : reprenez sa création dans Qonto avant de la comptabiliser.')
    }
    const invoice = await tx.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: {
        id: true,
        direction: true,
        number: true,
        typeCode: true,
        issueDate: true,
        deliveryDate: true,
        totalInclTax: true,
        vatCountry: true,
        reverseCharge: true,
        reverseChargeRateBp: true,
        nonResidentWithholding: true,
        tiers: { select: { name: true, auxiliaryAccountNumber: true, collectiveAccountCode: true, defaultAccountCode: true, vatOnDebits: true, vatNumber: true, nonResidentWithholding: true, address: { select: { country: true } } } },
        sellerVatNumber: true,
        lines: { orderBy: { position: 'asc' }, select: { label: true, totalExclTax: true, vatRateBp: true, accountCode: true, nature: true, fixedAsset: true } },
        vatBreakdown: { select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
      },
    })
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { servicesVatOnDebits: true, isVatExempt: true } })

    // Fiscal year containing the invoice date: never another one.
    const day = calendarDayOf(invoice.issueDate) as string
    if (header && (header.issueDate.getTime() !== invoice.issueDate.getTime() || header.direction !== invoice.direction)) {
      throw new ConflictError('La facture a été modifiée pendant sa comptabilisation : réessayez.')
    }
    const years = await tx.fiscalYear.findMany({ where: { companyId }, select: GUARDED_FISCAL_YEAR_SELECT, orderBy: { startDate: 'asc' } })
    const fiscalYear = fiscalYearContaining(years, day)
    if (!fiscalYear) {
      throw new ValidationError(
        `Aucun exercice ne contient le ${formatIsoDateFr(day)}, date de la facture : créez l’exercice avant de la comptabiliser.`,
      )
    }
    assertEntryWritableInFiscalYear(fiscalYear, day, 'create')

    // Another member state's VAT: a sale through the one-stop shop, posted to 44579; a purchase whose VAT is
    // claimed back from that state (foreign-vat.ts), posted to 4671; at that state's rates
    // By the nature of the lines: Northern Ireland (XI) is a member state for goods only (natureOfLines), a distance sale or a purchase of goods
    const ossCountry = invoice.vatCountry
    if (ossCountry) {
      const nature = natureOfLines(invoice.lines)
      if (invoice.direction === 'PURCHASE' && !isForeignVatCountry(ossCountry, day, nature)) {
        throw new ValidationError(`${ossCountry} n’est pas un autre État de l’Union : Kledg ne comptabilise pas cette facture avec sa TVA.`)
      }
      if (invoice.direction === 'SALE' && !isOssCountry(ossCountry, day, nature)) {
        throw new ValidationError(`La TVA de ${ossCountry} ne se déclare au guichet unique que sur une vente à un particulier d’un autre État de l’Union : Kledg ne comptabilise pas cette facture.`)
      }
      const outOfRange = invoice.vatBreakdown.find((row) => row.vatRateBp < 0 || row.vatRateBp > MAX_EU_VAT_RATE_BP)
      if (outOfRange) throw new ValidationError(`Le taux de ${formatVatRate(outOfRange.vatRateBp)} n’est pas un taux de TVA de l’Union : corrigez la facture.`)
    }
    // A French rate in force on the day of the invoice, in any territory (vat-rates.ts)
    const unknownRate = ossCountry ? undefined : invoice.vatBreakdown.find((row) => !isFrenchVatRateOn(row.vatRateBp, day))
    if (unknownRate) {
      throw new ValidationError(
        `Le taux de ${formatVatRate(unknownRate.vatRateBp)} n’est pas un taux de TVA français : Kledg ne comptabilise pas cette facture (TVA étrangère ou autoliquidation à saisir à la main).`,
      )
    }

    // A purchase whose VAT the company owes: self-assessed at a French rate in force on the day of the invoice
    // A service of a supplier established outside the Union is not intra-Community: its VAT is due on a sub-account of 4457 (PCG art. 1214-44)
    const supplier = { vatNumber: invoice.sellerVatNumber ?? invoice.tiers.vatNumber, country: invoice.tiers.address?.country ?? null }
    const reverseCharge =
      invoice.reverseCharge && invoice.reverseChargeRateBp
        ? { kind: invoice.reverseCharge, rateBp: invoice.reverseChargeRateBp, outsideEu: selfAssessedKindOf(invoice.reverseCharge, supplier, day) === 'foreignServices' }
        : null
    if (reverseCharge && !isFrenchVatRateOn(reverseCharge.rateBp, day)) {
      throw new ValidationError(`Le taux de ${formatVatRate(reverseCharge.rateBp)} à autoliquider n’est pas un taux de TVA français au ${formatIsoDateFr(day)}\u00a0: corrigez la facture.`)
    }

    // The withholding at source of a supplier with no establishment in France, when its record says to book it (CGI art. 182 B, 182 A bis)
    const withholding = await invoiceWithholding(tx, companyId, await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: WITHHOLDING_INVOICE_SELECT }))
    const withholdingChosen = withholding?.status === 'due' ? withholding.booked : ['withhold', 'artist', 'sports'].includes(invoice.tiers.nonResidentWithholding ?? '') || invoice.nonResidentWithholding === 'withhold'
    if (withholding?.status === 'not-held' && withholdingChosen) throw new ValidationError(withholding.note)
    const bookedWithholding = withholding?.status === 'due' && withholding.booked && withholding.dueCents > 0 ? withholding : null

    // A standard journal Kledg posts to: created when missing (lib/accounting/journal-by-code.ts)
    const journal = await ensureJournal(tx, companyId, JOURNALS[invoice.direction])

    const kind = invoice.direction === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'
    const tiersAccount = invoice.tiers.collectiveAccountCode
      ? (await accountsByCode(tx, companyId, fiscalYear, [invoice.tiers.collectiveAccountCode])).get(invoice.tiers.collectiveAccountCode)!
      : await accountByRoot(tx, companyId, fiscalYear, DEFAULT_COLLECTIVE[kind], listedAccount(DEFAULT_COLLECTIVE[kind]).label)

    const deposit = invoice.typeCode === DEPOSIT_INVOICE_TYPE
    const isFixedAsset = (line: { fixedAsset: boolean; accountCode: string | null }) =>
      line.fixedAsset || (invoice.direction === 'PURCHASE' && classOf(line.accountCode ?? invoice.tiers.defaultAccountCode ?? '') === 2)
    // A code typed on the line or the tiers is taken as is; the default revenue account is found by its PCG root (706, 706000...).
    const lineCodes = invoice.lines.map((line, i) => {
      // A deposit is neither a revenue nor an expense yet: an advance on the order (PCG art. 1121-1)
      if (deposit) return { code: invoice.direction === 'SALE' ? DEPOSIT_ACCOUNTS.SALE.root : isFixedAsset(line) ? DEPOSIT_ACCOUNTS.FIXED_ASSET.root : DEPOSIT_ACCOUNTS.PURCHASE.root, typed: false }
      const typed = line.accountCode ?? invoice.tiers.defaultAccountCode
      const code = typed ?? (invoice.direction === 'SALE' ? DEFAULT_SALE_ACCOUNT[line.nature].root : null)
      if (!code) throw new ValidationError(`Ligne ${i + 1}\u00a0: choisissez le compte de charge de la ligne (ex. 6064), ou un compte par défaut sur le fournisseur.`)
      const accountClass = classOf(code)
      if (invoice.direction === 'PURCHASE' && accountClass !== 6 && accountClass !== 2) {
        throw new ValidationError(`Ligne ${i + 1}\u00a0: le compte ${code} n’est pas un compte de charges ou d’immobilisations.`)
      }
      if (invoice.direction === 'SALE' && accountClass !== 7) throw new ValidationError(`Ligne ${i + 1}\u00a0: le compte ${code} n’est pas un compte de produits.`)
      if (line.fixedAsset && accountClass !== 2) throw new ValidationError(`Ligne ${i + 1}\u00a0: une immobilisation se comptabilise en classe 2.`)
      return { code, typed: typed !== null }
    })
    const byCode = await accountsByCode(tx, companyId, fiscalYear, lineCodes.filter((c) => c.typed).map((c) => c.code))
    const ROOT_LABELS: Record<string, string> = {
      ...Object.fromEntries(Object.values(DEFAULT_SALE_ACCOUNT).map((account) => [account.root, account.label])),
      ...Object.fromEntries(Object.values(DEPOSIT_ACCOUNTS).map((account) => [account.root, account.label])),
    }
    for (const root of new Set(lineCodes.filter((c) => !c.typed).map((c) => c.code))) {
      byCode.set(root, await accountByRoot(tx, companyId, fiscalYear, root, ROOT_LABELS[root]))
    }
    const planLines: PlanLine[] = invoice.lines.map((line, i) => ({
      label: line.label,
      totalExclTaxCents: cents(line.totalExclTax),
      vatRateBp: line.vatRateBp,
      accountId: byCode.get(lineCodes[i].code)!.id,
      nature: line.nature,
      // A purchase on a class 2 account is a fixed asset: its VAT goes to 44562 (CA3 line 19), whatever the flag (#137)
      fixedAsset: deposit ? isFixedAsset(line) : line.fixedAsset || (invoice.direction === 'PURCHASE' && classOf(lineCodes[i].code) === 2),
    }))
    const breakdown = invoice.vatBreakdown.map((row) => ({ vatRateBp: row.vatRateBp, baseCents: cents(row.baseAmount), vatCents: cents(row.vatAmount) }))
    // Self-assessed VAT due in an earlier month than the invoice: booked on that day when an open year and period hold it
    const vatDue = reverseCharge ? await vatDueEntryTarget(tx, companyId, years, earlierVatDueDay(selfAssessedVatDueDay({ kind: reverseCharge.kind, invoiceDay: day, supplyDay: calendarDayOf(invoice.deliveryDate) }), day)) : null
    const planReverseCharge = reverseCharge ? { ...reverseCharge, separate: vatDue !== null } : null

    const needed = vatAccountsNeeded({
      direction: invoice.direction,
      typeCode: invoice.typeCode,
      issueDate: day,
      lines: planLines,
      breakdown,
      servicesVatOnDebits: company.servicesVatOnDebits,
      supplierVatOnDebits: invoice.tiers.vatOnDebits,
      vatExempt: company.isVatExempt && deductionPercent === undefined,
      deductionPercent,
      ossCountry,
      reverseCharge,
    })
    // The VAT booked apart takes its accounts in the fiscal year of the day it was due
    const vatYear = vatDue?.fiscalYear ?? fiscalYear
    const vatAccounts: Partial<Record<VatAccountKey, string>> = {}
    for (const key of needed) {
      const { root, label } = VAT_ACCOUNT_ROOTS[key]
      vatAccounts[key] =
        // 4452 is in the PCG list, yet a chart imported from elsewhere may lack it: opened like the others
        key === 'deductiblePending' || key === 'deductibleFixedAssetsPending' || key === 'collectedOss' || key === 'selfAssessedDue' || key === 'selfAssessedForeignServices' || key === 'selfAssessedDomestic' || key === 'selfAssessedArt2831' || key === 'foreignRefundable'
          ? await openedVatAccountId(tx, companyId, vatYear, key)
          : (await accountByRoot(tx, companyId, vatYear, root, label)).id
    }

    // Last check passed: the series gives the number now, in this transaction.
    let number = invoice.number
    if (number === null) {
      number = await assignSeriesNumber(tx, companyId, { id: invoiceId, typeCode: invoice.typeCode, issueDay: day })
      await tx.invoice.update({ where: { id: invoiceId }, data: { number, numberAssignedAt: new Date() } })
    }

    const kindLabel = invoice.typeCode === '381' ? 'Avoir' : deposit ? 'Facture d’acompte' : 'Facture'
    const description = `${kindLabel} ${number} ${invoice.tiers.name}`.slice(0, 250)
    const plan = planInvoiceEntry({
      direction: invoice.direction,
      typeCode: invoice.typeCode,
      issueDate: day,
      description,
      lines: planLines,
      breakdown,
      totalInclTaxCents: cents(invoice.totalInclTax),
      tiers: { accountId: tiersAccount.id, auxiliaryAccountNumber: invoice.tiers.auxiliaryAccountNumber, name: invoice.tiers.name },
      vatAccounts,
      servicesVatOnDebits: company.servicesVatOnDebits,
      supplierVatOnDebits: invoice.tiers.vatOnDebits,
      vatExempt: company.isVatExempt && deductionPercent === undefined,
      deductionPercent,
      ossCountry,
      reverseCharge: planReverseCharge,
    })

    // The withholding: the supplier is owed the net, the State the withholding (4425, NON_RESIDENT_WITHHOLDING_ACCOUNT)
    let entryLines = plan.lines
    if (bookedWithholding) {
      const supplierLine = entryLines.findIndex((line) => line.accountId === tiersAccount.id && line.auxiliaryAccountNumber === invoice.tiers.auxiliaryAccountNumber && line.creditCents >= bookedWithholding.dueCents)
      if (supplierLine < 0) throw new ValidationError('La retenue à la source dépasse ce qui est dû au fournisseur : vérifiez la facture.')
      const { root, label } = NON_RESIDENT_WITHHOLDING_ACCOUNT
      const withholdingAccountId = (await loadRootAccount(tx, companyId, fiscalYear.id, root))?.id ?? (await ensureAccounts(tx, companyId, fiscalYear.id, [{ code: root, label }])).get(root)!
      entryLines = [
        ...entryLines.map((line, i) => (i === supplierLine ? { ...line, creditCents: line.creditCents - bookedWithholding.dueCents } : line)),
        { accountId: withholdingAccountId, debitCents: 0, creditCents: bookedWithholding.dueCents, description: `Retenue à la source, ${invoice.tiers.name}`.slice(0, 250) },
      ]
    }

    const entry = await createEntryInTx(tx, {
      companyId,
      journalId: journal.id,
      fiscalYearId: fiscalYear.id,
      date: day,
      pieceDate: day,
      description,
      reference: number.slice(0, 200),
      status: 'draft',
      lines: entryLines.map((line) => ({
        accountId: line.accountId,
        debit: centsToDecimal(line.debitCents),
        credit: centsToDecimal(line.creditCents),
        description: line.description,
        auxiliaryAccountNumber: line.auxiliaryAccountNumber ?? null,
        auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? null,
      })),
    })
    let vatDueEntryId: string | null = null
    if (vatDue && plan.vatDueLines.length > 0) {
      // The part the company cannot deduct is a cost of the lines: on their accounts, in the year of that day
      const costCodes = await accountCodesInYear(tx, companyId, fiscalYear, vatDue.fiscalYear, plan.vatDueLines.filter((line) => !line.vat).map((line) => line.accountId))
      const vatJournal = await ensureJournal(tx, companyId, { code: 'OD', label: 'Opérations diverses' })
      const vatDescription = `TVA autoliquidée exigible le ${formatIsoDateFr(vatDue.day)}, ${kindLabel.toLowerCase()} ${number} ${invoice.tiers.name}`.slice(0, 250)
      const vatEntry = await createEntryInTx(tx, {
        companyId,
        journalId: vatJournal.id,
        fiscalYearId: vatDue.fiscalYear.id,
        date: vatDue.day,
        pieceDate: day,
        description: vatDescription,
        reference: number.slice(0, 200),
        status: 'draft',
        lines: plan.vatDueLines.map((line) => ({
          accountId: line.vat ? line.accountId : (costCodes.get(line.accountId) as string),
          debit: centsToDecimal(line.debitCents),
          credit: centsToDecimal(line.creditCents),
          description: line.description,
          auxiliaryAccountNumber: null,
          auxiliaryAccountLabel: null,
        })),
      })
      vatDueEntryId = vatEntry.id
    }
    // LPF L102 B bis: the content as posted is sealed (lib/invoices/integrity.ts), after the number is given
    await tx.invoice.update({ where: { id: invoiceId }, data: { entryId: entry.id, vatDueEntryId, ...(await sealInvoiceInTx(tx, invoiceId)) } })
    // The invoice's analytic tags, on the class 6 and 7 lines of its entry (#197)
    const analytics = await tx.invoiceAnalytic.findMany({ where: { invoiceId, companyId }, include: ANALYTIC_TARGET_INCLUDE })
    await applyAnalyticTargetsInTx(tx, companyId, entry.id, analytics, { kind: 'invoice', invoiceId, number })
    const created = await tx.accountingEntry.findUniqueOrThrow({ where: { id: entry.id }, select: { entryNumber: true } })
    return { invoiceId, entryId: entry.id, entryNumber: created.entryNumber, fiscalYear: fiscalYear.year, number }
  }, TX_OPTIONS)

  await writeAuditLog('info', `Invoice posted: ${result.number}`, {
    action: 'POST_INVOICE',
    companyId,
    metadata: { invoiceId, entryId: result.entryId, source: options.source ?? 'web' },
  })
  return { invoiceId, entryId: result.entryId, entryNumber: result.entryNumber, fiscalYear: result.fiscalYear, number: result.number }
}

type GuardedYear = Prisma.FiscalYearGetPayload<{ select: typeof GUARDED_FISCAL_YEAR_SELECT }>

/**
 * Where the self-assessed VAT due on `dueDay` (an earlier month than the
 * invoice) is booked: the fiscal year holding that day, when an entry can
 * still be written there on that day. Null: no such day, or no open year or
 * open period holds it; the VAT then stays in the invoice's entry.
 */
async function vatDueEntryTarget(tx: Prisma.TransactionClient, companyId: string, years: GuardedYear[], dueDay: string | null): Promise<{ day: string; fiscalYear: GuardedYear } | null> {
  if (!dueDay) return null
  const fiscalYear = fiscalYearContaining(years, dueDay)
  if (!fiscalYear) return null
  try {
    assertEntryWritableInFiscalYear(fiscalYear, dueDay, 'create')
  } catch (error) {
    if (error instanceof AccountingError) return null
    throw error
  }
  return { day: dueDay, fiscalYear }
}

/** Accounts of `from` (ids) as accounts of the fiscal year `to`, by their code; the same ids when the years are the same. */
async function accountCodesInYear(tx: Prisma.TransactionClient, companyId: string, from: { id: string }, to: { id: string; year: number }, accountIds: string[]): Promise<Map<string, string>> {
  if (from.id === to.id || accountIds.length === 0) return new Map(accountIds.map((id) => [id, id]))
  const rows = await tx.account.findMany({ where: { id: { in: accountIds }, companyId }, select: { id: true, code: true } })
  const inYear = await accountsByCode(tx, companyId, to, rows.map((row) => row.code))
  return new Map(rows.map((row) => [row.id, inYear.get(row.code)!.id]))
}

/** Deletes the draft entry of an invoice: the invoice is a draft again. */
export async function unpostInvoice(companyId: string, invoiceId: string): Promise<{ invoiceId: string }> {
  const number = await prisma.$transaction(async (tx) => {
    const locked = await lockInvoice(tx, companyId, invoiceId)
    if (!locked.entryId) throw new ConflictError(`${invoiceName(locked)} n’est pas comptabilisée.`)
    // A customer payment confirmed in simple mode names the invoice, recorded on it or waiting for validation
    const simplePayments = await tx.simpleModeEntry.count({ where: { companyId, invoiceId } })
    if (simplePayments > 0) {
      throw new ConflictError('Un règlement de cette facture a été confirmé dans les recettes à vérifier\u00a0: annulez son rapprochement avant de supprimer l’écriture de la facture.')
    }
    const payments = await tx.invoicePayment.count({ where: { invoiceId } })
    if (payments > 0) throw new ConflictError('Des règlements sont enregistrés sur cette facture : retirez-les avant de supprimer son écriture.')
    const entry = await tx.accountingEntry.findFirst({ where: { id: locked.entryId, companyId }, select: { status: true, entryNumber: true } })
    if (!entry) throw new NotFoundError(INVOICE_NOT_FOUND)
    if (entry.status === 'validated') {
      throw new ConflictError(
        `L’écriture n° ${entry.entryNumber} de cette facture est validée (PCG art. 1031-3) : contre-passez-la depuis Écritures pour l’annuler.`,
      )
    }
    const extra = await tx.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: { writeOffEntryId: true, vatDueEntry: { select: { id: true, status: true, entryNumber: true } } },
    })
    if (extra.writeOffEntryId) throw new ConflictError('Cette facture est passée en perte : annulez d’abord son passage en perte.')
    // The self-assessed VAT booked on the day it was due goes with the invoice's entry
    if (extra.vatDueEntry?.status === 'validated') {
      throw new ConflictError(
        `L’écriture n° ${extra.vatDueEntry.entryNumber} de la TVA autoliquidée de cette facture est validée (PCG art. 1031-3) : validez aussi l’écriture de la facture, puis contre-passez les deux depuis Écritures.`,
      )
    }
    // Back to a draft, the invoice may change: its seal goes, the next posting seals it again
    await tx.invoice.update({ where: { id: invoiceId }, data: { entryId: null, vatDueEntryId: null, contentSha256: null, sealedAt: null } })
    await deleteDraftEntryInTx(tx, companyId, locked.entryId)
    if (extra.vatDueEntry) await deleteDraftEntryInTx(tx, companyId, extra.vatDueEntry.id)
    return locked.number
  }, TX_OPTIONS)
  await writeAuditLog('info', `Invoice unposted: ${number}`, { action: 'UNPOST_INVOICE', companyId, metadata: { invoiceId } })
  return { invoiceId }
}
