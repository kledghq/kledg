/**
 * Purchase and sales invoices of a company, as records: list, read, create,
 * edit and delete drafts. Posting is in post-invoice.service.ts, payments in
 * invoice-payments.service.ts.
 *
 * Invariants owned here:
 * - every lookup is scoped by company (another company's invoice or tiers is
 *   a 404); the tiers of a sale is a customer, of a purchase a supplier;
 * - amounts are computed on the server from the lines, in cents, with the
 *   rounding rule of amounts.ts; a total sent by a client is never trusted;
 * - only French VAT rates are accepted on an invoice entered in Kledg, and
 *   none but 0 % on the sales of a company under the VAT franchise on the
 *   invoice date (CGI art. 293 B; the regime of that day,
 *   lib/companies/vat-regime-on.ts);
 * - the due date follows the payment terms of the tiers, else the
 *   company's; a date typed by hand beyond the general rule of Code de
 *   commerce art. L441-10 is accepted, with a warning on a sale
 *   (dueDateWarning: L441-11 sector caps, L441-12 exports), and a due
 *   date beyond the shorter cap of the sector recorded (L441-11, II: the
 *   company's for a sale, the supplier's for a purchase) also warns;
 * - a sales invoice number is unique in the company (CGI ann. II art. 242
 *   nonies A, I, 7°: a unique number in a chronological, continuous
 *   sequence); a purchase invoice number is unique per supplier;
 * - where a sales number comes from is the invoice's origin: AUTO (Kledg's
 *   series, given when posted, numbering/series.ts: a draft has no number),
 *   MANUAL (typed: the company numbers elsewhere), RECORDED (an invoice
 *   already issued elsewhere, typed, outside the running series), QONTO
 *   (Qonto's number, create-in-qonto.service.ts), MANAGEMENT_FEES (the
 *   convention's series). The origin never changes once recorded;
 * - an invoice is edited or deleted only while it is a draft (no entry); a
 *   number given by the series stays with its invoice (no edit of the
 *   number or the date, no deletion: a credit note cancels it);
 *   an imported invoice keeps the document's amounts: only its accounts
 *   and natures change (updateInvoiceLineAccounts);
 * - the delivery date (the day the goods were delivered or the service
 *   performed) is optional; a sales invoice carries it as a mention when it
 *   differs from the invoice date (CGI ann. II art. 242 nonies A, I, 10°,
 *   `Cgian2_242_nonies_a`:
 *   deliveryMention), and it dates the self-assessed VAT of a reverse
 *   charged purchase (reverse-charge.ts);
 * - a deposit invoice (type 386) never carries the reverse charge of an
 *   intra-Community acquisition: a deposit invoice does not make that VAT
 *   due (CGI art. 269, 2, d, second paragraph).
 */

import * as Cgian2_242_nonies_a from '@kledg/law/Cgian2_242_nonies_a'
import { date, optional, UNIT } from '@kledg/law/valeurs'
import * as Pcg_1214_40 from '@kledg/law/Pcg_1214_40'
import * as Pcg_1214_41 from '@kledg/law/Pcg_1214_41'
import { vatAccount } from './law-accounts'
import { Prisma, type InvoiceDirection, type InvoiceOrigin } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay, centsField, optionalText } from '@/lib/api/zod-fields'
import { changedSinceOrder, changedSinceWhere, changesPage, INVALID_CURSOR } from '@/lib/api/changed-since'
import { writeAuditLog } from '@/lib/audit'
import { dayToDate } from '@/lib/accounting/entry-date'
import { getPaymentTerms } from '@/lib/companies/payment-terms.service'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { franchiseEndedOn } from '@/lib/vat-returns/franchise-check.service'
import { termsOfTiers } from '@/lib/tiers/manage-tiers.service'
import { accountCodeError } from '@/lib/tiers/rules'
import { addIsoDays, calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { computeInvoiceTotals, formatVatRate, parseQuantity, type InvoiceTotals } from './amounts'
import { assertInvoiceAmountsFit, assertLineTotalsFit } from './amount-bounds'
import { assertOutsideRunningSeries, loadNumberingSettings, lockInvoiceNumbers, peekNextNumber } from './numbering/series'
import { VAT_EXEMPTION_CODES, invoiceExemptionMentions, isVatExemption, type VatExemption } from './vat-exemptions'
import { zeroRatedMention, zeroRatedOperationsOf } from './zero-rated'
import { isFrenchVatRateOn, vatRateTerritoryWarning, vatTerritoryOf } from './vat-rates'
import { foreignVatNote, isEuVatRate, foreignVatCountriesOn } from './foreign-vat'
import { natureOfLines } from './oss'
import { intraEuDueDayOfMonth, REVERSE_CHARGE_KINDS, reverseChargeDefaultRateBp, reverseChargeNote, reverseChargeVatCents } from './reverse-charge'
import { DEPOSIT_INVOICE_TYPE } from './posting-plan'
import { ossThresholdOn } from './oss-threshold.service'
import { vatCitation } from './vat-citations'
import { defaultDueDate, dueDateWarning, invoiceStatus, remainingCents, type InvoiceStatus } from './status'
import { sectorDueDateWarning } from './sector-due-date'
import { MAX_TERMS_DAYS } from '@/lib/reports/third-parties/payment-terms'
import { checkApprovedState } from '@/lib/approved-state/guard'
import { deleteUnreferencedReceiptFiles } from '@/lib/receipts/receipt-file-store'
import { invoiceWithholding, WITHHOLDING_INVOICE_SELECT } from './non-resident-withholding.service'
import { establishedAbroad, INVOICE_WITHHOLDING_CHOICES, isInvoiceWithholdingChoice, supplierCountryOf } from './non-resident-withholding'

export const INVOICE_NOT_FOUND = 'Facture introuvable'

type Db = Prisma.TransactionClient | typeof prisma

const directionSchema = z.enum(['SALE', 'PURCHASE'], { error: 'Choisissez une facture de vente ou d’achat' })

const lineSchema = z.object({
  label: z.string({ error: 'La désignation est requise' }).trim().min(1, 'La désignation est requise').max(500),
  quantity: z.union([z.string(), z.number()], { error: 'Quantité invalide' }),
  unitPriceCents: centsField({ min: 0, invalid: 'Prix unitaire invalide', negative: 'Le prix unitaire ne peut pas être négatif', integer: 'Prix unitaire en centimes' }),
  vatRateBp: z.number({ error: 'Taux de TVA invalide' }).int().min(0).max(10000),
  accountCode: optionalText(20),
  nature: z.enum(['GOODS', 'SERVICES']).default('SERVICES'),
  fixedAsset: z.boolean().default(false),
  /** Legal basis of an exempt 0 % sale line (vat-exemptions.ts); null: taxed or another 0 % operation. */
  vatExemption: z.enum(VAT_EXEMPTION_CODES, { error: 'Exonération inconnue' }).nullable().optional(),
})

/** Delivery address of goods when it differs from the customer's (CGI ann. II art. 242 nonies A, I, 7° bis): a sale only. */
const DeliveryAddressSchema = z.object({
  street: z.string({ error: 'Adresse de livraison invalide' }).trim().min(1, 'Indiquez la rue de l’adresse de livraison').max(200),
  street2: z.string().trim().max(200).nullish().transform((v) => v || null),
  postalCode: z.string({ error: 'Code postal invalide' }).trim().min(1, 'Indiquez le code postal de l’adresse de livraison').max(20),
  city: z.string({ error: 'Ville invalide' }).trim().min(1, 'Indiquez la ville de l’adresse de livraison').max(100),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Pays en code ISO à deux lettres').transform((v) => v.toUpperCase()).default('FR'),
})

/** Billing address of the customer when it differs from its address (C. com. art. L441-9, I): a sale only. */
const BillingAddressSchema = z.object({
  street: z.string({ error: 'Adresse de facturation invalide' }).trim().min(1, 'Indiquez la rue de l’adresse de facturation').max(200),
  street2: z.string().trim().max(200).nullish().transform((v) => v || null),
  postalCode: z.string({ error: 'Code postal invalide' }).trim().min(1, 'Indiquez le code postal de l’adresse de facturation').max(20),
  city: z.string({ error: 'Ville invalide' }).trim().min(1, 'Indiquez la ville de l’adresse de facturation').max(100),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Pays en code ISO à deux lettres').transform((v) => v.toUpperCase()).default('FR'),
})

/** The column of the billing address: refused on a purchase; undefined leaves it unchanged. */
function billingAddressData(direction: InvoiceDirection, address: z.infer<typeof BillingAddressSchema> | null | undefined) {
  if (address === undefined) return {}
  if (address && direction !== 'SALE') throw new ValidationError('Seule une facture de vente porte l’adresse de facturation du client.')
  return { billingAddress: address ?? Prisma.DbNull }
}

/** References tying the invoice to its order and its delivery (C. com. L441-9, I; CGI 289, VII, 1°): undefined leaves them unchanged. */
function referencesData(input: { purchaseOrderReference?: string | null; deliveryNoteReference?: string | null }) {
  return {
    ...(input.purchaseOrderReference === undefined ? {} : { purchaseOrderReference: input.purchaseOrderReference }),
    ...(input.deliveryNoteReference === undefined ? {} : { deliveryNoteReference: input.deliveryNoteReference }),
  }
}

/** The column of the delivery address: refused on a purchase; undefined leaves it unchanged. */
function deliveryAddressData(direction: InvoiceDirection, address: z.infer<typeof DeliveryAddressSchema> | null | undefined) {
  if (address === undefined) return {}
  if (address && direction !== 'SALE') throw new ValidationError('Seule une facture de vente porte une adresse de livraison.')
  return { deliveryAddress: address ?? Prisma.DbNull }
}

const invoiceFields = {
  tiersId: z.string({ error: 'Choisissez le tiers' }).min(1, 'Choisissez le tiers').max(64),
  /** Absent for a sales invoice numbered by Kledg's series or by Qonto. */
  number: z.string({ error: 'Numéro invalide' }).trim().min(1, 'Le numéro est requis').max(60).nullish(),
  issueDate: calendarDay('Date de facture invalide'),
  dueDate: calendarDay('Date d’échéance invalide').nullish(),
  /** Day of the delivery or of the service (yyyy-mm-dd); null or absent: not known, or the invoice date. */
  deliveryDate: calendarDay('Date de livraison invalide').nullish(),
  /** Where the goods are delivered when it is not the customer's address (a sale); null: the customer's; absent: unchanged. */
  deliveryAddress: DeliveryAddressSchema.nullish(),
  /** The customer's billing address when it differs from its address (a sale, C. com. L441-9, I); null: the customer's; absent: unchanged. */
  billingAddress: BillingAddressSchema.nullish(),
  /** Number of the buyer's purchase order, when it issued one (C. com. L441-9, I); null: none; absent: unchanged. */
  purchaseOrderReference: optionalText(100),
  /** Reference of the delivery note or of the record of the service the invoice bills (CGI 289, VII, 1°); null: none; absent: unchanged. */
  deliveryNoteReference: optionalText(100),
  /** 380 invoice, 381 credit note, 386 deposit invoice (facture d'acompte). */
  typeCode: z.enum(['380', '381', '386']).default('380'),
  /** A credit note (381): the invoice it corrects, of the same company and direction; null: none; absent: unchanged. */
  creditedInvoiceId: z.string({ error: 'Facture rectifiée invalide' }).min(1).max(64).nullish(),
  label: optionalText(500),
  lines: z.array(lineSchema, { error: 'Ajoutez au moins une ligne' }).min(1, 'Ajoutez au moins une ligne').max(200, '200 lignes au plus'),
  /** A purchase whose VAT the company owes (reverse-charge.ts); null or absent: none. */
  reverseCharge: z.enum(REVERSE_CHARGE_KINDS, { error: 'Autoliquidation inconnue' }).nullish(),
  /** Rate self-assessed, in basis points; absent: the standard rate. */
  reverseChargeRateBp: z.number({ error: 'Taux de TVA invalide' }).int().min(1).max(10000).nullish(),
  /**
   * A purchase bearing the VAT of another member state (foreign-vat.ts), its
   * ISO code: its lines are at that state's rates, its VAT is claimed back
   * from it (CGI art. 289 D); null: none; absent: unchanged.
   */
  foreignVatCountry: z
    .string({ error: 'État membre invalide' })
    .regex(/^[A-Z]{2}$/, { error: 'État membre invalide' })
    .nullish(),
}

/**
 * The invoice a credit note corrects: a credit note refers to the invoice it
 * modifies specifically and unambiguously, so that it stands as an invoice
 * (CGI art. 289, I, 5; EN 16931 BT-25 and BT-26, written by
 * lib/e-invoicing). Only a credit note (381) carries it, toward an invoice
 * of the same company and direction that is not itself a credit note.
 * Undefined leaves the link unchanged.
 */
async function creditedInvoiceData(
  tx: Prisma.TransactionClient,
  companyId: string,
  invoice: { id?: string; direction: InvoiceDirection; typeCode: string },
  creditedInvoiceId: string | null | undefined,
): Promise<{ creditedInvoiceId?: string | null }> {
  if (creditedInvoiceId === undefined) return invoice.typeCode === '381' ? {} : { creditedInvoiceId: null }
  if (creditedInvoiceId === null) return { creditedInvoiceId: null }
  if (invoice.typeCode !== '381') throw new ValidationError('Seul un avoir rectifie une facture : choisissez le type « Avoir ».')
  const credited = await tx.invoice.findFirst({ where: { id: creditedInvoiceId, companyId }, select: { id: true, direction: true, typeCode: true } })
  if (!credited) throw new NotFoundError('Facture rectifiée introuvable')
  if (credited.id === invoice.id || credited.typeCode === '381' || credited.direction !== invoice.direction) {
    throw new ValidationError(invoice.direction === 'SALE' ? 'Un avoir rectifie une facture de vente de la société, pas un autre avoir.' : 'Un avoir rectifie une facture d’achat de la société, pas un autre avoir.')
  }
  return { creditedInvoiceId: credited.id }
}

/**
 * Columns of the reverse charge of an invoice: only a purchase whose lines
 * are all at 0 % (the invoice bears no VAT), at a French rate in force on
 * the day of the invoice.
 */
function reverseChargeData(
  direction: InvoiceDirection,
  input: { reverseCharge?: (typeof REVERSE_CHARGE_KINDS)[number] | null; reverseChargeRateBp?: number | null; lines: ReadonlyArray<{ vatRateBp: number }>; issueDate: string; typeCode?: string },
) {
  if (!input.reverseCharge) return { reverseCharge: null, reverseChargeRateBp: null }
  if (direction !== 'PURCHASE') throw new ValidationError('Seule une facture d’achat porte une TVA autoliquidée.')
  if (input.typeCode === DEPOSIT_INVOICE_TYPE && input.reverseCharge === 'INTRA_EU_ACQUISITION') throw new ValidationError(depositIntraEu(input.issueDate))
  if (input.lines.some((line) => line.vatRateBp !== 0)) {
    throw new ValidationError('Une facture en autoliquidation ne porte pas de TVA\u00a0: passez toutes ses lignes à 0 %, Kledg calcule la TVA due par la société.')
  }
  const rateBp = input.reverseChargeRateBp ?? reverseChargeDefaultRateBp(input.issueDate)
  if (rateBp === null) throw new ValidationError(`Kledg ne connaît pas le taux normal de TVA en vigueur le ${input.issueDate}\u00a0: indiquez le taux à autoliquider.`)
  if (!isFrenchVatRateOn(rateBp, input.issueDate)) throw new ValidationError(`Le taux de ${formatVatRate(rateBp)} à autoliquider n’est pas un taux de TVA français.`)
  return { reverseCharge: input.reverseCharge, reverseChargeRateBp: rateBp }
}

/**
 * The member state whose VAT a purchase bears (foreign-vat.ts), stored in
 * Invoice.vatCountry: a purchase only, not reverse charged, not a deposit
 * invoice, of a member state on the day of the invoice. A sale keeps the
 * column the one-stop shop import sets.
 */
function foreignVatData(direction: InvoiceDirection, input: { reverseCharge?: string | null; typeCode?: string; issueDate: string; lines: ReadonlyArray<{ nature: string }> }, country: string | null): { vatCountry: string | null } {
  if (!country) return { vatCountry: null }
  if (direction !== 'PURCHASE') throw new ValidationError('Seule une facture d’achat porte la TVA d’un autre État membre à se faire rembourser.')
  // A member state on the day of the invoice for the nature of its lines (isVatMemberState, natureOfLines: Northern Ireland for goods only); none before the first version of TUE art. 52 held
  if (!foreignVatCountriesOn(input.issueDate, natureOfLines(input.lines)).includes(country)) {
    const goodsOnly = foreignVatCountriesOn(input.issueDate, 'GOODS').includes(country)
    throw new ValidationError(goodsOnly ? 'La TVA d’Irlande du Nord ne se demande que sur des biens\u00a0: passez toutes les lignes en biens, ou choisissez un autre État de l’Union européenne.' : 'Choisissez un autre État de l’Union européenne que la France.')
  }
  if (input.reverseCharge) throw new ValidationError('Une facture portant la TVA d’un autre État membre n’est pas en autoliquidation : retirez l’une des deux.')
  if (input.typeCode === DEPOSIT_INVOICE_TYPE) throw new ValidationError('Kledg ne comptabilise pas une facture d’acompte portant la TVA d’un autre État membre.')
  return { vatCountry: country }
}

/** CGI art. 269, 2, d, second paragraph: a deposit invoice does not make the VAT of an intra-Community acquisition due (day of the month from intraEuVatDueDate, read on the invoice day). */
const depositIntraEu = (day: string) => {
  const dayOfMonth = intraEuDueDayOfMonth(day)
  return `Un acompte sur une acquisition intracommunautaire ne rend pas la TVA exigible (${vatCitation('intraEuAcquisitionDue', day)}) : enregistrez la facture d’acompte sans autoliquidation, la TVA est due ${dayOfMonth === null ? 'à la livraison' : `le ${dayOfMonth} du mois qui suit la livraison`} ou à la facture définitive.`
}

/** The delivery day to store: within ten years before and a year after the invoice (a bound on typing errors). */
function deliveryDay(issueDay: string, typed: string | null | undefined): string | null {
  if (!typed) return null
  if (typed < addIsoDays(issueDay, -3653) || typed > addIsoDays(issueDay, 366)) {
    throw new ValidationError(`La date de livraison du ${formatIsoDateFr(typed)} est trop éloignée de la date de la facture : vérifiez-la.`)
  }
  return typed
}

/**
 * The mention of a sales invoice whose delivery date differs from its date
 * (CGI ann. II art. 242 nonies A, I, 10°, dateOperationAMentionner of
 * @kledg/law Cgian2_242_nonies_a.mentionsDeLaFacture: the date of the delivery, of the service or
 * of the deposit, when it is determined and differs from the issue date).
 * Null: no date, or the invoice date. Throws for an issue date before the
 * first wording @kledg/law holds.
 */
export function deliveryMention(input: { typeCode: string; issueDay: string; deliveryDay: string | null }): string | null {
  if (!input.deliveryDay) return null
  const dateAppreciationIn = date(input.issueDay)
  if (Cgian2_242_nonies_a.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new ValidationError(`Kledg ne connaît pas la rédaction de l'article 242 nonies A de l'annexe II au CGI en vigueur le ${formatIsoDateFr(input.issueDay)}.`)
  const law = Cgian2_242_nonies_a.mentionsDeLaFacture({ dateAppreciationIn, lignesIn: [], dateOperationDetermineeIn: true, dateOperationIn: date(input.deliveryDay) })
  if (!law.dateOperationAMentionner) return null
  return input.typeCode === DEPOSIT_INVOICE_TYPE
    ? `Date de versement de l’acompte : ${formatIsoDateFr(input.deliveryDay)}`
    : `Date de livraison ou de fin d’exécution de la prestation : ${formatIsoDateFr(input.deliveryDay)}`
}

/**
 * What the page of a deposit invoice says: where it is booked, when its
 * VAT is due, and what is left to do by hand on the final invoice.
 */
export function depositInvoiceNote(direction: InvoiceDirection, day: string): string {
  // PCG art. 1214-40 and 1214-41 (Pcg_1214_40.factureDAchat, Pcg_1214_41.factureDeVente)
  const advances = { number: String(Pcg_1214_40.factureDAchat({ natureIn: Pcg_1214_40.NatureDeLAchat.BiensOuServices(UNIT) }).compteDesAvancesVersees) }
  const received = { number: String(Pcg_1214_41.factureDeVente({}).compteDesAvancesRecues) }
  const collected = vatAccount('Collectee').root
  const tangible = { number: optional(Pcg_1214_40.factureDAchat({ natureIn: Pcg_1214_40.NatureDeLAchat.ImmobilisationCorporelle(UNIT) }).compteDesAvancesEnFinDExercice) }
  const intangible = { number: optional(Pcg_1214_40.factureDAchat({ natureIn: Pcg_1214_40.NatureDeLAchat.ImmobilisationIncorporelle(UNIT) }).compteDesAvancesEnFinDExercice) }
  const due = `la TVA d’un acompte sur une livraison de biens est exigible à son encaissement (${vatCitation('goodsDue', day)}), comme celle d’un acompte sur une prestation`
  return direction === 'SALE'
    ? `Facture d’acompte : l’acompte est comptabilisé au compte ${received.number} (avances et acomptes reçus), pas en produits ; ${due}. Kledg la passe au compte ${collected} quand le règlement est enregistré. Sur la facture définitive, déduisez l’acompte : Kledg ne le fait pas, passez une écriture qui solde le compte ${received.number} et reprend la TVA déjà collectée sur l’acompte.`
    : `Facture d’acompte : l’acompte est comptabilisé au compte ${advances.number} (avances et acomptes versés), pas en charges, même pour une immobilisation ; ${due} et déductible au même moment. Kledg la passe en TVA déductible quand le règlement est enregistré. Sur la facture définitive, déduisez l’acompte : Kledg ne le fait pas, passez une écriture qui solde le compte ${advances.number} et reprend la TVA déjà déduite sur l’acompte. Pour une commande d’immobilisation encore en cours à la clôture, virez l’acompte au compte ${tangible?.number} (immobilisation corporelle) ou ${intangible?.number} (incorporelle) et contre-passez ce virement à l’ouverture de l’exercice suivant (PCG art. 1214-40) : Kledg ne le fait pas.`
}

/**
 * How a sales invoice gets its number: kledg (Kledg's series when the
 * numbering is automatic, else typed), qonto (created in Qonto, Qonto's
 * number), recorded (already issued elsewhere: the number is typed and
 * stays out of the series). Absent: the company's setting.
 */
export const INVOICE_NUMBERING_CHOICES = ['kledg', 'qonto', 'recorded'] as const
export type InvoiceNumberingChoice = (typeof INVOICE_NUMBERING_CHOICES)[number]

/** Body of POST /api/invoices. */
export const CreateInvoiceBodySchema = z.object({
  direction: directionSchema,
  ...invoiceFields,
  numbering: z.enum(INVOICE_NUMBERING_CHOICES, { error: 'Choisissez comment numéroter la facture' }).optional(),
  /** Created in Qonto: finalized (the default, numbered by Qonto) or a draft (numbered once finalized in Qonto). */
  qontoStatus: z.enum(['draft', 'finalized'], { error: 'Choisissez une facture finalisée ou un brouillon dans Qonto' }).optional(),
})
export type CreateInvoiceInput = z.infer<typeof CreateInvoiceBodySchema>

/** Body of PATCH /api/invoices/[id] (a draft entered in Kledg). */
export const UpdateInvoiceBodySchema = z.object(invoiceFields)
export type UpdateInvoiceInput = z.infer<typeof UpdateInvoiceBodySchema>

/**
 * Body of PATCH /api/invoices/[id]/lines: accounts and natures of the lines, the amounts unchanged; and, on a purchase from
 * a supplier established abroad, whether it bears the withholding at source (non-resident-withholding.ts: withhold, none,
 * null for the supplier's record; absent: unchanged).
 */
export const UpdateLineAccountsBodySchema = z.object({
  lines: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        accountCode: optionalText(20),
        nature: z.enum(['GOODS', 'SERVICES']).optional(),
        fixedAsset: z.boolean().optional(),
      }),
    )
    .max(200)
    .default([]),
  nonResidentWithholding: z.enum(INVOICE_WITHHOLDING_CHOICES, { error: 'Retenue à la source inconnue' }).nullable().optional(),
})

/** ?companyId=&direction=&status=&search=&tiersId=&cursor=&limit= */
export const ListInvoicesQuerySchema = z.object({
  direction: directionSchema,
  status: z.enum(['all', 'draft', 'posted']).default('all'),
  search: z.string().trim().max(100).optional(),
  tiersId: z.string().max(64).optional(),
  startDate: calendarDay('Date de début invalide').optional(),
  endDate: calendarDay('Date de fin invalide').optional(),
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})
export type ListInvoicesQuery = z.infer<typeof ListInvoicesQuerySchema>

/** The tiers line of an invoice entry: its account is a 40 or 41 account. */
const TIERS_LINE_WHERE = { OR: [{ account: { code: { startsWith: '40' } } }, { account: { code: { startsWith: '41' } } }] } satisfies Prisma.EntryLineWhereInput

const SUMMARY_SELECT = {
  id: true,
  direction: true,
  number: true,
  issueDate: true,
  dueDate: true,
  typeCode: true,
  currency: true,
  label: true,
  totalExclTax: true,
  totalVat: true,
  totalInclTax: true,
  source: true,
  origin: true,
  qontoRequestedAt: true,
  qontoDraft: true,
  externalId: true,
  externalStatus: true,
  externalAttachmentId: true,
  documentFileId: true,
  entryId: true,
  updatedAt: true,
  tiers: { select: { id: true, name: true, auxiliaryAccountNumber: true } },
  entry: { select: { id: true, entryNumber: true, status: true, lines: { where: TIERS_LINE_WHERE, select: { id: true, letteringCode: true } } } },
  // What was written off: the credit of the tiers line of the write-off entry
  writeOffEntry: { select: { id: true, entryNumber: true, status: true, date: true, lines: { where: TIERS_LINE_WHERE, select: { debit: true, credit: true } } } },
  payments: { select: { amount: true, entryLine: { select: { accountingEntry: { select: { date: true } } } } } },
} satisfies Prisma.InvoiceSelect

type SummaryRow = Prisma.InvoiceGetPayload<{ select: typeof SUMMARY_SELECT }>

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

export interface InvoiceSummary {
  id: string
  direction: InvoiceDirection
  /** Null: a sales draft numbered when posted (origin AUTO), or waiting for Qonto. */
  number: string | null
  issueDate: string
  dueDate: string
  typeCode: string
  /** ISO 4217 code of the amounts. */
  currency: string
  label: string | null
  tiers: { id: string; name: string; auxiliaryAccountNumber: string }
  totalExclTaxCents: number
  totalVatCents: number
  totalInclTaxCents: number
  paidCents: number
  /** Part written off as an irrecoverable receivable (write-off-invoice.service.ts); 0 without a write-off. */
  writtenOffCents: number
  remainingCents: number
  status: InvoiceStatus
  /** Day of the latest payment recorded (the date of its entry), null without any. */
  lastPaymentDate: string | null
  /**
   * Last change of the invoice or of what its status is derived from: its
   * payments, the lettering, number and status of its entry (database
   * triggers, migration 20261204090000_invoice_change_tracking). ISO instant.
   */
  updatedAt: string
  lettered: boolean
  letteringCode: string | null
  source: 'MANUAL' | 'QONTO' | 'STRIPE' | 'E_INVOICE'
  origin: InvoiceOrigin
  /** Kledg created the invoice in Qonto (Qonto-first), rather than importing it. */
  createdInQonto: boolean
  /** Qonto was asked to create the invoice and has not answered yet: resume it (POST /api/invoices/[id]/qonto). */
  qontoPending: boolean
  /** A draft in Qonto: numbered and postable once finalized in Qonto (the import completes it). */
  qontoDraft: boolean
  /** Id of the invoice at Qonto (created there or imported), null for an invoice Qonto never saw. */
  qontoId: string | null
  externalStatus: string | null
  hasAttachment: boolean
  entry: { id: string; entryNumber: string; status: string } | null
}

function summaryOf(row: SummaryRow): InvoiceSummary {
  const totalInclTaxCents = cents(row.totalInclTax)
  const paidCents = row.payments.reduce((sum, p) => sum + cents(p.amount), 0)
  const letteringCode = row.entry?.lines.find((l) => l.letteringCode)?.letteringCode ?? null
  const lettered = letteringCode !== null
  const writtenOffCents = row.writeOffEntry ? row.writeOffEntry.lines.reduce((sum, l) => sum + cents(l.credit) - cents(l.debit), 0) : 0
  const lastPaymentDate = row.payments.reduce<string | null>((latest, p) => {
    const paidOn = calendarDayOf(p.entryLine.accountingEntry.date) as string
    return latest === null || paidOn > latest ? paidOn : latest
  }, null)
  return {
    id: row.id,
    direction: row.direction,
    number: row.number,
    issueDate: calendarDayOf(row.issueDate) as string,
    dueDate: calendarDayOf(row.dueDate) as string,
    typeCode: row.typeCode,
    currency: row.currency,
    label: row.label,
    tiers: row.tiers,
    totalExclTaxCents: cents(row.totalExclTax),
    totalVatCents: cents(row.totalVat),
    totalInclTaxCents,
    paidCents,
    writtenOffCents,
    remainingCents: row.entry ? remainingCents({ totalInclTaxCents, paidCents, lettered, writtenOffCents }) : totalInclTaxCents,
    status: invoiceStatus({ posted: row.entry !== null, totalInclTaxCents, paidCents, lettered, writtenOffCents }),
    lastPaymentDate,
    updatedAt: row.updatedAt.toISOString(),
    lettered,
    letteringCode,
    source: row.source,
    origin: row.origin,
    createdInQonto: row.origin === 'QONTO' && row.qontoRequestedAt !== null,
    qontoPending: row.origin === 'QONTO' && row.qontoRequestedAt !== null && row.externalId === null,
    qontoDraft: row.origin === 'QONTO' && row.qontoDraft,
    qontoId: row.source === 'QONTO' || row.origin === 'QONTO' ? row.externalId : null,
    externalStatus: row.externalStatus,
    hasAttachment: row.externalAttachmentId !== null || row.documentFileId !== null,
    entry: row.entry ? { id: row.entry.id, entryNumber: row.entry.entryNumber, status: row.entry.status } : null,
  }
}

/**
 * A page of the invoices of a company, newest first. With `updatedSince` (a
 * sync, MCP list_invoices): only the invoices changed at or after it, oldest
 * change first, and `cursor` is the nextCursor of the previous page of that
 * list (lib/api/changed-since.ts).
 */
export async function listInvoices(companyId: string, query: ListInvoicesQuery & { updatedSince?: Date }) {
  const term = query.search?.trim()
  const where: Prisma.InvoiceWhereInput = {
    companyId,
    direction: query.direction,
    ...(query.tiersId ? { tiersId: query.tiersId } : {}),
    ...(query.status === 'draft' ? { entryId: null } : query.status === 'posted' ? { entryId: { not: null } } : {}),
    ...(query.startDate || query.endDate
      ? { issueDate: { ...(query.startDate ? { gte: dayToDate(query.startDate) } : {}), ...(query.endDate ? { lte: dayToDate(query.endDate) } : {}) } }
      : {}),
    ...(term
      ? {
          OR: [
            { number: { contains: term, mode: 'insensitive' } },
            { label: { contains: term, mode: 'insensitive' } },
            { tiers: { name: { contains: term, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }
  if (query.updatedSince) {
    const rows = await prisma.invoice.findMany({
      where: { ...where, AND: [changedSinceWhere(query.updatedSince, query.cursor)] },
      select: SUMMARY_SELECT,
      orderBy: changedSinceOrder(),
      take: query.limit + 1,
    })
    const { page, nextCursor } = changesPage(rows, query.limit)
    return { items: page.map(summaryOf), nextCursor }
  }
  // The cursor must be an invoice of the company (KLEDG-R3-AUTHZ-02): Prisma
  // reads the sort values of the cursor row by its id alone, so an id of
  // another company would reveal its existence and its date.
  if (query.cursor) {
    const owned = await prisma.invoice.findFirst({ where: { id: query.cursor, companyId }, select: { id: true } })
    if (!owned) throw new ValidationError(INVALID_CURSOR)
  }
  const rows = await prisma.invoice.findMany({
    where,
    select: SUMMARY_SELECT,
    orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  })
  const page = rows.slice(0, query.limit)
  return { items: page.map(summaryOf), nextCursor: rows.length > query.limit ? page[page.length - 1].id : null }
}

const DETAIL_SELECT = {
  ...SUMMARY_SELECT,
  deliveryDate: true,
  deliveryAddress: true,
  billingAddress: true,
  purchaseOrderReference: true,
  deliveryNoteReference: true,
  contentSha256: true,
  sealedAt: true,
  vatDueEntry: { select: { id: true, entryNumber: true, status: true, date: true } },
  vatCountry: true,
  reverseCharge: true,
  reverseChargeRateBp: true,
  sellerSiren: true,
  sellerVatNumber: true,
  buyerSiren: true,
  buyerVatNumber: true,
  attachmentFileName: true,
  numberAssignedAt: true,
  creditedInvoice: { select: { id: true, number: true, issueDate: true } },
  createdAt: true,
  tiers: { select: { id: true, name: true, kind: true, auxiliaryAccountNumber: true, defaultAccountCode: true, defaultVatRateBp: true, paymentSector: true } },
  lines: {
    orderBy: { position: 'asc' },
    select: { id: true, position: true, label: true, quantity: true, unitPrice: true, vatRateBp: true, totalExclTax: true, accountCode: true, nature: true, fixedAsset: true, vatExemption: true },
  },
  vatBreakdown: { orderBy: { vatRateBp: 'desc' }, select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
  payments: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      amount: true,
      createdAt: true,
      vatTransferEntry: { select: { id: true, entryNumber: true, status: true } },
      entryLine: { select: { id: true, accountingEntry: { select: { id: true, entryNumber: true, date: true, description: true, status: true } } } },
    },
  },
} satisfies Prisma.InvoiceSelect

export async function getInvoice(companyId: string, id: string, db: Db = prisma) {
  const row = await db.invoice.findFirst({ where: { id, companyId }, select: DETAIL_SELECT })
  if (!row) throw new NotFoundError(INVOICE_NOT_FOUND)
  // A draft of the series shows the number it would get if posted now (a hint: given only when posted).
  const provisionalNumber =
    row.origin === 'AUTO' && row.number === null ? await peekNextNumber(db, companyId, row.typeCode, calendarDayOf(row.issueDate) as string).catch(() => null) : null
  const hasExempt = row.lines.some((l) => l.vatExemption !== null)
  const sale = row.direction === 'SALE'
  const ADDRESS = { select: { postalCode: true, country: true } } as const
  const company =
    hasExempt || sale ? await db.company.findUnique({ where: { id: companyId }, select: { vatExemptionMention: true, paymentSector: true, headquartersAddress: ADDRESS, address: ADDRESS } }) : null
  // The seat decides the VAT territory; the company's address when no seat is recorded
  const seat = company?.headquartersAddress ?? company?.address ?? null
  const companyMention = hasExempt ? (company?.vatExemptionMention ?? null) : null
  // A sale taxed in another member state: the 10 000 EUR threshold on what Kledg booked (oss-threshold.service.ts)
  const day = calendarDayOf(row.issueDate) as string
  const ossThreshold =
    sale && row.vatCountry && row.typeCode !== '381'
      ? await ossThresholdOn(companyId, day, { db, unpostedCents: row.entryId ? 0 : (parseCents(row.totalExclTax) ?? 0), nature: { goods: row.lines.some((l) => l.nature === 'GOODS'), services: row.lines.some((l) => l.nature !== 'GOODS') } })
      : null
  // A purchase from a supplier established abroad: the withholding at source it may owe (non-resident-withholding.ts)
  const withholdingInvoice = row.direction === 'PURCHASE' ? await db.invoice.findUniqueOrThrow({ where: { id: row.id }, select: WITHHOLDING_INVOICE_SELECT }) : null
  const withholding = withholdingInvoice ? await invoiceWithholding(db, companyId, withholdingInvoice) : null
  // A sale at 0 % outside France without a recorded exemption: the reference of the exemption the invoice carries (12°, exemptionReference)
  const zeroRatedBuyer =
    sale && row.lines.some((l) => l.vatRateBp === 0 && !l.vatExemption) ? await db.tiers.findFirst({ where: { id: row.tiers.id, companyId }, select: { vatNumber: true, address: { select: { country: true } } } }) : null
  const zeroRatedMentions = zeroRatedBuyer
    ? zeroRatedOperationsOf({ lines: row.lines, tiers: { vatNumber: row.buyerVatNumber ?? zeroRatedBuyer.vatNumber, address: zeroRatedBuyer.address } }, day).flatMap((operation) => zeroRatedMention(operation, day) ?? [])
    : []
  const foreignSupplier =
    withholdingInvoice !== null && establishedAbroad(supplierCountryOf({ country: withholdingInvoice.tiers.address?.country, vatNumber: withholdingInvoice.sellerVatNumber ?? withholdingInvoice.tiers.vatNumber }))
  return {
    ...summaryOf(row),
    provisionalNumber,
    /** Day of the delivery or of the service, when recorded. */
    deliveryDate: calendarDayOf(row.deliveryDate),
    /** Where the goods are delivered when it is not the customer's address (CGI ann. II art. 242 nonies A, I, 7° bis); null: the customer's. */
    deliveryAddress: (row.deliveryAddress ?? null) as { street: string; street2: string | null; postalCode: string; city: string; country: string } | null,
    /** The customer's billing address when it differs from its address (C. com. L441-9, I); null: the customer's. */
    billingAddress: (row.billingAddress ?? null) as { street: string; street2: string | null; postalCode: string; city: string; country: string } | null,
    /** The buyer's purchase order and the delivery note the invoice bills (C. com. L441-9, I; CGI 289, VII, 1°). */
    purchaseOrderReference: row.purchaseOrderReference,
    deliveryNoteReference: row.deliveryNoteReference,
    /** The integrity seal of the invoice as posted (LPF L102 B bis, lib/invoices/integrity.ts). */
    seal: row.contentSha256 && row.sealedAt ? { sha256: row.contentSha256, sealedAt: row.sealedAt.toISOString() } : null,
    /** A sale whose delivery date differs from its date: the mention the invoice carries (CGI ann. II art. 242 nonies A, I, 10°). */
    deliveryMention: sale ? deliveryMention({ typeCode: row.typeCode, issueDay: day, deliveryDay: calendarDayOf(row.deliveryDate) }) : null,
    /** A deposit invoice (type 386): how it is booked and what is left to do on the final invoice. */
    depositNote: row.typeCode === DEPOSIT_INVOICE_TYPE ? depositInvoiceNote(row.direction, day) : null,
    /** The entry booking the self-assessed VAT on the day it was due, when it is not in the invoice's entry. */
    vatDueEntry: row.vatDueEntry ? { ...row.vatDueEntry, date: calendarDayOf(row.vatDueEntry.date) as string } : null,
    /** The entry writing off what was left unpaid, and its amount. */
    writeOff: row.writeOffEntry
      ? { entry: { id: row.writeOffEntry.id, entryNumber: row.writeOffEntry.entryNumber, status: row.writeOffEntry.status, date: calendarDayOf(row.writeOffEntry.date) as string }, amountCents: summaryOf(row).writtenOffCents }
      : null,
    /** A sale taxed abroad while the sales taxed abroad are below the threshold of CGI art. 259 D, II, 1: right only with the option. */
    ossThresholdWarning: ossThreshold?.warning ?? null,
    /**
     * A purchase from a supplier with no establishment in France: the withholding at source of CGI art. 182 B or 182 A bis
     * (amount, rate, base, threshold, 2494-SD due date) and whether posting books it (the supplier's record says so).
     */
    nonResidentWithholding: withholding
      ? withholding.status === 'due'
        ? { note: withholding.note, booked: withholding.booked, dueCents: withholding.dueCents, dueDate: withholding.dueDate, sources: withholding.sources }
        : { note: withholding.note, booked: false, dueCents: 0, dueDate: null, sources: [] }
      : null,
    /**
     * A purchase from a supplier established outside France: what the user said of the withholding at source on it
     * (withhold, none, or null when the supplier's record decides); null for any other invoice.
     */
    nonResidentWithholdingChoice: foreignSupplier && withholdingInvoice ? { choice: isInvoiceWithholdingChoice(withholdingInvoice.nonResidentWithholding) ? withholdingInvoice.nonResidentWithholding : null } : null,
    /** A purchase whose VAT the company owes: the VAT Kledg books when the invoice is posted, and what to check (reverse-charge.ts). */
    reverseCharge:
      row.reverseCharge && row.reverseChargeRateBp
        ? {
            kind: row.reverseCharge,
            rateBp: row.reverseChargeRateBp,
            vatCents: reverseChargeVatCents(parseCents(row.totalExclTax) ?? 0, row.reverseChargeRateBp),
            note: reverseChargeNote({
              kind: row.reverseCharge,
              rateBp: row.reverseChargeRateBp,
              totalExclTaxCents: parseCents(row.totalExclTax) ?? 0,
              day,
              supplyDay: calendarDayOf(row.deliveryDate),
              separateEntry: row.entryId ? row.vatDueEntry !== null : null,
            }),
          }
        : null,
    /** A purchase bearing the VAT of another member state: its state, and where Kledg books it and how it is claimed back (foreign-vat.ts). */
    foreignVat:
      row.direction === 'PURCHASE' && row.vatCountry
        ? {
            country: row.vatCountry,
            note: foreignVatNote({ country: row.vatCountry, day, baseCents: parseCents(row.totalExclTax) ?? 0, vatCents: parseCents(row.totalVat) ?? 0 }),
          }
        : null,
    /** A sale at a rate of another French territory than the seller's (vat-rates.ts); never for a sale taxed in another member state. */
    vatRateWarning:
      sale && !row.vatCountry
        ? vatRateTerritoryWarning({ ratesBp: row.lines.map((l) => l.vatRateBp), territory: vatTerritoryOf(seat?.postalCode, seat?.country, calendarDayOf(row.issueDate) as string), day: calendarDayOf(row.issueDate) as string })
        : null,
    /**
     * A sale due beyond the general rule of L441-10 (60 days or 45 days end of month): the reasons that allow it;
     * then a due date beyond the shorter cap of the sector of L441-11, II (the company's for a sale, the supplier's for a purchase).
     */
    dueDateWarning:
      [
        sale ? dueDateWarning(day, calendarDayOf(row.dueDate) as string) : null,
        sectorDueDateWarning(sale ? company?.paymentSector : row.tiers.paymentSector, day, calendarDayOf(row.dueDate) as string),
      ]
        .filter(Boolean)
        .join(' ') || null,
    numberAssignedAt: row.numberAssignedAt?.toISOString() ?? null,
    /** A credit note: the invoice it corrects (CGI art. 289, I, 5), null when not linked. */
    creditedInvoice: row.creditedInvoice ? { id: row.creditedInvoice.id, number: row.creditedInvoice.number, issueDate: calendarDayOf(row.creditedInvoice.issueDate) as string } : null,
    tiers: row.tiers,
    parties: { sellerSiren: row.sellerSiren, sellerVatNumber: row.sellerVatNumber, buyerSiren: row.buyerSiren, buyerVatNumber: row.buyerVatNumber },
    attachmentFileName: row.attachmentFileName,
    lines: row.lines.map((l) => ({
      id: l.id,
      position: l.position,
      label: l.label,
      quantity: l.quantity.toString(),
      unitPriceCents: cents(l.unitPrice),
      vatRateBp: l.vatRateBp,
      totalExclTaxCents: cents(l.totalExclTax),
      accountCode: l.accountCode,
      nature: l.nature,
      fixedAsset: l.fixedAsset,
      vatExemption: isVatExemption(l.vatExemption) ? l.vatExemption : null,
    })),
    /** Mentions the invoice carries for its exempt lines (CGI ann. II art. 242 nonies A, I, 12°). */
    vatExemptionMentions: row.direction === 'SALE' ? invoiceExemptionMentions(row.lines, companyMention, day) : [],
    /** The reference of the exemption of an intra-Community supply or an export the invoice carries (12°, Cgian2_242_nonies_a.referenceDeLExoneration of @kledg/law). */
    zeroRatedMentions,
    vatBreakdown: row.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    payments: row.payments.map((p) => ({
      id: p.id,
      amountCents: cents(p.amount),
      entryLineId: p.entryLine.id,
      entry: { ...p.entryLine.accountingEntry, date: calendarDayOf(p.entryLine.accountingEntry.date) as string },
      vatTransferEntry: p.vatTransferEntry,
    })),
  }
}

export type InvoiceDetail = Awaited<ReturnType<typeof getInvoice>>

// ------------------------------------------------------------------ writes

interface PreparedLine {
  position: number
  label: string
  quantityThousandths: number
  unitPriceCents: number
  vatRateBp: number
  accountCode: string | null
  nature: 'GOODS' | 'SERVICES'
  fixedAsset: boolean
  vatExemption: VatExemption | null
}

/**
 * Whether the company is under the franchise en base on the invoice date: its
 * regime (lib/companies/vat-regime-on.ts), unless a ceiling was exceeded on
 * or before that day (franchiseEndedOn, `franchiseEligibility` of
 * @kledg/law): a sale then bears VAT from the day of the excess (CGI art.
 * 293 B, II; CIBS art. L233-3 from 2027), before the new regime is recorded.
 */
async function saleUnderFranchise(tx: Prisma.TransactionClient, companyId: string, direction: InvoiceDirection, issueDate: string, fallback: string | null): Promise<boolean> {
  const { franchise } = await vatRegimeOn(companyId, issueDate, { db: tx, fallback })
  if (!franchise || direction !== 'SALE') return franchise
  return (await franchiseEndedOn(companyId, issueDate)) === null
}

/** Checks the lines of an invoice entered in Kledg; throws one French 400 listing every problem. */
function prepareLines(
  direction: InvoiceDirection,
  lines: CreateInvoiceInput['lines'],
  /** The company is under the franchise en base on the invoice date (lib/companies/vat-regime-on.ts). */
  vat: { franchise: boolean; issueDate: string; foreignVatCountry?: string | null },
): { prepared: PreparedLine[]; totals: InvoiceTotals } {
  const errors: string[] = []
  const kind = direction === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'
  const prepared = lines.map((line, index) => {
    const n = index + 1
    const quantity = parseQuantity(line.quantity)
    if (quantity === null || quantity <= 0) errors.push(`Ligne ${n} : la quantité est un nombre positif, trois décimales au plus.`)
    if (vat.foreignVatCountry) {
      if (!isEuVatRate(line.vatRateBp)) errors.push(`Ligne ${n} : ${formatVatRate(line.vatRateBp)} n’est pas un taux de TVA de l’Union.`)
    } else if (!isFrenchVatRateOn(line.vatRateBp, vat.issueDate)) errors.push(`Ligne ${n} : ${formatVatRate(line.vatRateBp)} n’est pas un taux de TVA français.`)
    // The regime of the invoice date decides (CGI art. 293 B, II; CIBS art. L233-3 from 2027: the franchise ends on the
    // day a ceiling is exceeded). An exempt company (isVatExempt) is not refused: its exemptions are per operation (CGI
    // art. 261; CIBS art. L213-78 and following from 1 January 2027), a taxable sale carries VAT.
    if (direction === 'SALE' && vat.franchise && line.vatRateBp !== 0) {
      errors.push(`Ligne ${n}\u00a0: le ${formatIsoDateFr(vat.issueDate)}, date de la facture, la société relève de la franchise en base de TVA (CGI art. 293 B)\u00a0: ses ventes sont sans TVA.`)
    }
    if (line.accountCode) {
      const error = accountCodeError(kind, 'line', line.accountCode)
      if (error) errors.push(`Ligne ${n} : ${error}`)
    }
    if (line.vatExemption && direction !== 'SALE') errors.push(`Ligne ${n} : seule une vente porte une exonération de TVA.`)
    if (line.vatExemption && line.vatRateBp !== 0) errors.push(`Ligne ${n} : une ligne exonérée est à 0 % de TVA.`)
    if (line.fixedAsset && direction === 'SALE') errors.push(`Ligne ${n} : seule une facture d’achat porte une immobilisation.`)
    if (line.fixedAsset && line.accountCode && !line.accountCode.startsWith('2')) {
      errors.push(`Ligne ${n} : une immobilisation se comptabilise en classe 2 (ex. 2183).`)
    }
    return {
      position: n,
      label: line.label,
      quantityThousandths: quantity ?? 0,
      unitPriceCents: line.unitPriceCents,
      vatRateBp: line.vatRateBp,
      accountCode: line.accountCode ?? null,
      nature: line.nature,
      fixedAsset: line.fixedAsset,
      vatExemption: direction === 'SALE' ? (line.vatExemption ?? null) : null,
    }
  })
  if (errors.length > 0) throw new ValidationError(errors.join(' '))
  assertLineTotalsFit(prepared)
  const totals = computeInvoiceTotals(prepared, vat.issueDate)
  assertInvoiceAmountsFit(totals)
  if (totals.totalInclTaxCents <= 0) throw new ValidationError('Le total de la facture doit être positif.')
  return { prepared, totals }
}

async function loadTiersForInvoice(db: Db, companyId: string, tiersId: string, direction: InvoiceDirection) {
  const tiers = await db.tiers.findFirst({
    where: { id: tiersId, companyId },
    select: { id: true, kind: true, name: true, siren: true, vatNumber: true, paymentTermsDays: true, paymentTermsEndOfMonth: true },
  })
  if (!tiers) throw new NotFoundError('Tiers introuvable')
  const expected = direction === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'
  if (tiers.kind !== expected) {
    throw new ValidationError(direction === 'SALE' ? 'Une facture de vente s’adresse à un client.' : 'Une facture d’achat vient d’un fournisseur.')
  }
  return tiers
}

/**
 * The due date of an invoice: the one typed, else the terms of the tiers or
 * of the company. A typed due date beyond the general rule of L441-10 is
 * accepted (sector caps of L441-11, exports of L441-12, contracts under a
 * foreign law): the invoice then carries a warning (dueDateWarning, sales
 * only). Up to a year after the invoice (a bound on typing errors).
 */
async function resolveDueDate(
  companyId: string,
  tiers: { paymentTermsDays: number | null; paymentTermsEndOfMonth: boolean | null },
  issueDay: string,
  typed: string | null | undefined,
  /** Day the goods were delivered or the service performed, when known: the default term of L441-10 runs from it. */
  deliveredOn: string | null,
) {
  if (typed) {
    if (typed < issueDay) throw new ValidationError('L’échéance ne peut pas précéder la date de la facture.')
    const latest = addIsoDays(issueDay, MAX_TERMS_DAYS)
    if (typed > latest) throw new ValidationError(`L’échéance du ${formatIsoDateFr(typed)} tombe plus d’un an après la facture\u00a0: vérifiez la date (au plus tard le ${formatIsoDateFr(latest)}).`)
    return typed
  }
  return defaultDueDate(issueDay, termsOfTiers(tiers) ?? (await getPaymentTerms(companyId)), deliveredOn)
}

async function assertNumberFree(db: Db, companyId: string, direction: InvoiceDirection, tiersId: string, number: string, exceptId?: string) {
  const clash = await db.invoice.findFirst({
    where: {
      companyId,
      direction,
      number,
      ...(direction === 'PURCHASE' ? { tiersId } : {}),
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  })
  if (clash) {
    throw new ConflictError(
      direction === 'SALE'
        ? `La facture de vente n° ${number} existe déjà : chaque facture émise a un numéro unique.`
        : `La facture n° ${number} de ce fournisseur est déjà enregistrée.`,
    )
  }
}

function amountData(totals: InvoiceTotals) {
  return {
    totalExclTax: centsToDecimal(totals.totalExclTaxCents),
    totalVat: centsToDecimal(totals.totalVatCents),
    totalInclTax: centsToDecimal(totals.totalInclTaxCents),
  }
}

function lineRows(prepared: PreparedLine[], totals: InvoiceTotals) {
  return prepared.map((line, i) => ({
    position: line.position,
    label: line.label,
    quantity: new Prisma.Decimal(line.quantityThousandths).div(1000),
    unitPrice: centsToDecimal(line.unitPriceCents),
    vatRateBp: line.vatRateBp,
    totalExclTax: centsToDecimal(totals.lineTotalsCents[i]),
    accountCode: line.accountCode,
    nature: line.nature,
    fixedAsset: line.fixedAsset,
    vatExemption: line.vatExemption,
  }))
}

function breakdownRows(totals: InvoiceTotals) {
  return totals.breakdown.map((row) => ({ vatRateBp: row.vatRateBp, baseAmount: centsToDecimal(row.baseCents), vatAmount: centsToDecimal(row.vatCents) }))
}

function partiesOf(direction: InvoiceDirection, company: { siren: string; vatNumber: string | null }, tiers: { siren: string | null; vatNumber: string | null }) {
  const own = { siren: company.siren, vat: company.vatNumber }
  const other = { siren: tiers.siren, vat: tiers.vatNumber }
  const [seller, buyer] = direction === 'SALE' ? [own, other] : [other, own]
  return { sellerSiren: seller.siren, sellerVatNumber: seller.vat, buyerSiren: buyer.siren, buyerVatNumber: buyer.vat }
}

async function loadCompany(db: Db, companyId: string) {
  const company = await db.company.findUnique({ where: { id: companyId }, select: { siren: true, vatNumber: true, vatRegime: true } })
  if (!company) throw new NotFoundError('Société introuvable')
  return company
}

const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const
/** A transaction that waits for Qonto (20 s per call, lib/banking/http.ts) while it holds the invoice lock. */
const QONTO_TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const

export const AUTO_NUMBER_TYPED =
  'La numérotation automatique est active : Kledg donne le numéro quand la facture est comptabilisée. Pour une facture déjà émise ailleurs, choisissez « Enregistrer une facture déjà émise ».'
const NUMBER_REQUIRED = 'Le numéro est requis'

/**
 * Origin of a new invoice entered in Kledg (not created in Qonto): a
 * purchase keeps its supplier's number; a sale follows `choice`, else the
 * company's numbering (AUTO when automatic, else MANUAL).
 */
export async function originOfNewInvoice(db: Db, companyId: string, direction: InvoiceDirection, choice: InvoiceNumberingChoice | undefined): Promise<InvoiceOrigin> {
  if (direction === 'PURCHASE') {
    if (choice && choice !== 'kledg') throw new ValidationError('Le numéro d’une facture d’achat est celui du fournisseur : il est saisi tel quel.')
    return 'MANUAL'
  }
  if (choice === 'recorded') return 'RECORDED'
  if (choice === 'qonto') throw new ValidationError('Une facture créée dans Qonto passe par la création dans Qonto.')
  const settings = await loadNumberingSettings(db, companyId)
  return settings.mode === 'AUTO' ? 'AUTO' : 'MANUAL'
}

/** Checks the number against the origin; returns the number to store (null: given later). */
function numberForOrigin(origin: InvoiceOrigin, number: string | null | undefined): string | null {
  if (origin === 'AUTO') {
    if (number) throw new ValidationError(AUTO_NUMBER_TYPED)
    return null
  }
  if (origin === 'QONTO') return number ?? null
  if (!number) throw new ValidationError(NUMBER_REQUIRED)
  return number
}

/**
 * Records an invoice as a draft. `options.origin`: where its number comes
 * from (originOfNewInvoice when absent). With `options.db`, runs in the
 * caller's transaction (the management fee generation, which serializes its
 * invoices under one lock); else in its own.
 */
export async function createInvoice(
  companyId: string,
  input: CreateInvoiceInput,
  options: { source?: string; db?: Prisma.TransactionClient; origin?: InvoiceOrigin; qontoRequestedAt?: Date; qontoDraft?: boolean } = {},
): Promise<InvoiceDetail> {
  const run = async (tx: Prisma.TransactionClient) => {
    const company = await loadCompany(tx, companyId)
    const tiers = await loadTiersForInvoice(tx, companyId, input.tiersId, input.direction)
    const franchise = await saleUnderFranchise(tx, companyId, input.direction, input.issueDate, company.vatRegime)
    const foreign = foreignVatData(input.direction, input, input.foreignVatCountry ?? null)
    const { prepared, totals } = prepareLines(input.direction, input.lines, { franchise, issueDate: input.issueDate, foreignVatCountry: foreign.vatCountry })
    const origin = options.origin ?? (await originOfNewInvoice(tx, companyId, input.direction, input.numbering))
    const number = numberForOrigin(origin, input.number)
    await lockInvoiceNumbers(tx, companyId)
    if (number) {
      await assertNumberFree(tx, companyId, input.direction, tiers.id, number)
      if (origin === 'RECORDED') await assertOutsideRunningSeries(tx, companyId, number)
    }
    const delivery = deliveryDay(input.issueDate, input.deliveryDate)
    const dueDate = await resolveDueDate(companyId, tiers, input.issueDate, input.dueDate, delivery)
    if (origin === 'QONTO' && input.typeCode === DEPOSIT_INVOICE_TYPE) throw new ValidationError('Kledg ne crée pas de facture d’acompte dans Qonto : numérotez-la dans Kledg, ou enregistrez une facture déjà émise.')
    const created = await tx.invoice.create({
      data: {
        companyId,
        direction: input.direction,
        tiersId: tiers.id,
        number,
        origin,
        ...(origin === 'QONTO' ? { source: 'QONTO' as const, qontoRequestedAt: options.qontoRequestedAt ?? new Date(), qontoDraft: options.qontoDraft ?? false } : {}),
        issueDate: dayToDate(input.issueDate),
        dueDate: dayToDate(dueDate),
        deliveryDate: delivery ? dayToDate(delivery) : null,
        typeCode: input.typeCode,
        label: input.label ?? null,
        ...(await creditedInvoiceData(tx, companyId, { direction: input.direction, typeCode: input.typeCode }, input.creditedInvoiceId)),
        ...reverseChargeData(input.direction, input),
        ...foreign,
        ...deliveryAddressData(input.direction, input.deliveryAddress),
        ...billingAddressData(input.direction, input.billingAddress),
        ...referencesData(input),
        ...partiesOf(input.direction, company, tiers),
        ...amountData(totals),
        lines: { create: lineRows(prepared, totals) },
        vatBreakdown: { create: breakdownRows(totals) },
      },
      select: { id: true },
    })
    return { id: created.id, origin, number }
  }
  const created = options.db ? await run(options.db) : await prisma.$transaction(run, TX_OPTIONS)
  await writeAuditLog('info', `Invoice recorded: ${created.number ?? 'numbered when posted'}`, {
    action: 'CREATE_INVOICE',
    companyId,
    metadata: { invoiceId: created.id, direction: input.direction, origin: created.origin, source: options.source ?? 'web' },
  })
  return getInvoice(companyId, created.id, options.db)
}

/** Locks an invoice row of the company and returns its state (FOR UPDATE: posting and edits never interleave). */
export async function lockInvoice(tx: Prisma.TransactionClient, companyId: string, id: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "invoices" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`
  if (rows.length === 0) throw new NotFoundError(INVOICE_NOT_FOUND)
  // An approved MCP action acts on the invoice as the user saw it (KLEDG-R3-MCP-01)
  await checkApprovedState(tx, { kind: 'invoice', companyId, id })
  const invoice = await tx.invoice.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      direction: true,
      number: true,
      entryId: true,
      source: true,
      tiersId: true,
      origin: true,
      typeCode: true,
      issueDate: true,
      deliveryDate: true,
      numberAssignedAt: true,
      qontoRequestedAt: true,
      qontoDraft: true,
      externalId: true,
      documentFileId: true,
    },
  })
  return invoice
}

/** How an invoice is named in a message: its number, or "en brouillon" before the series gives one. */
export function invoiceName(invoice: { number: string | null }): string {
  return invoice.number ? `La facture n° ${invoice.number}` : 'La facture en brouillon'
}

const DRAFT_ONLY = (invoice: { number: string | null }) =>
  `${invoiceName(invoice)} est comptabilisée : supprimez d’abord son écriture en brouillon (ou contre-passez-la si elle est validée) pour la modifier.`

/** An edit that leaves the reverse charge as it is: still checked against the new type. */
async function keptReverseCharge(tx: Prisma.TransactionClient, id: string, typeCode: string): Promise<Record<string, never>> {
  if (typeCode !== DEPOSIT_INVOICE_TYPE) return {}
  const kept = await tx.invoice.findUniqueOrThrow({ where: { id }, select: { reverseCharge: true, issueDate: true } })
  if (kept.reverseCharge === 'INTRA_EU_ACQUISITION') throw new ValidationError(depositIntraEu(calendarDayOf(kept.issueDate) as string))
  return {}
}

export async function updateInvoice(companyId: string, id: string, input: UpdateInvoiceInput): Promise<InvoiceDetail> {
  const number = await prisma.$transaction(async (tx) => {
    const current = await lockInvoice(tx, companyId, id)
    if (current.entryId) throw new ConflictError(DRAFT_ONLY(current))
    if (current.source !== 'MANUAL') {
      throw new ConflictError('Une facture importée (Qonto, facture électronique) ou créée dans Qonto garde les montants du document : seuls ses comptes se modifient.')
    }
    let number: string | null
    if (current.origin === 'AUTO') {
      if (current.number) {
        // Given by the series: the number and the date (its place in the chronological sequence) stay.
        if (input.number && input.number !== current.number) throw new ValidationError(`Le numéro ${current.number} a été attribué par la série : il ne change plus.`)
        if (input.issueDate !== calendarDayOf(current.issueDate)) {
          throw new ConflictError(`La facture n° ${current.number} est numérotée : sa date fixe sa place dans la série et ne change plus. Émettez un avoir pour l’annuler.`)
        }
        if (input.typeCode !== current.typeCode) throw new ConflictError(`La facture n° ${current.number} est numérotée : son type ne change plus.`)
      } else if (input.number) throw new ValidationError(AUTO_NUMBER_TYPED)
      number = current.number
    } else {
      if (!input.number) throw new ValidationError(NUMBER_REQUIRED)
      number = input.number
    }
    const company = await loadCompany(tx, companyId)
    const tiers = await loadTiersForInvoice(tx, companyId, input.tiersId, current.direction)
    const franchise = await saleUnderFranchise(tx, companyId, current.direction, input.issueDate, company.vatRegime)
    // Absent from the body: the purchase keeps the member state of its VAT
    const keptCountry = current.direction === 'PURCHASE' ? (await tx.invoice.findUniqueOrThrow({ where: { id }, select: { vatCountry: true } })).vatCountry : null
    const foreign = foreignVatData(current.direction, { ...input, reverseCharge: input.reverseCharge === undefined ? null : input.reverseCharge }, input.foreignVatCountry === undefined ? keptCountry : input.foreignVatCountry)
    const { prepared, totals } = prepareLines(current.direction, input.lines, { franchise, issueDate: input.issueDate, foreignVatCountry: foreign.vatCountry })
    await lockInvoiceNumbers(tx, companyId)
    if (number) {
      await assertNumberFree(tx, companyId, current.direction, tiers.id, number, id)
      if (current.origin === 'RECORDED' && number !== current.number) await assertOutsideRunningSeries(tx, companyId, number)
    }
    // Absent from the body: the delivery date kept
    const delivery = input.deliveryDate === undefined ? calendarDayOf(current.deliveryDate) : deliveryDay(input.issueDate, input.deliveryDate)
    const dueDate = await resolveDueDate(companyId, tiers, input.issueDate, input.dueDate, delivery)
    await tx.invoiceLine.deleteMany({ where: { invoiceId: id } })
    await tx.invoiceVatBreakdown.deleteMany({ where: { invoiceId: id } })
    await tx.invoice.update({
      where: { id },
      data: {
        tiersId: tiers.id,
        number,
        issueDate: dayToDate(input.issueDate),
        dueDate: dayToDate(dueDate),
        typeCode: input.typeCode,
        label: input.label ?? null,
        ...(await creditedInvoiceData(tx, companyId, { id, direction: current.direction, typeCode: input.typeCode }, input.creditedInvoiceId)),
        // Absent from the body: the invoice keeps its delivery date and its reverse charge (a caller that does not know the fields)
        ...(input.deliveryDate === undefined ? {} : { deliveryDate: input.deliveryDate ? dayToDate(deliveryDay(input.issueDate, input.deliveryDate) as string) : null }),
        ...(input.reverseCharge === undefined ? await keptReverseCharge(tx, id, input.typeCode) : reverseChargeData(current.direction, input)),
        ...(current.direction === 'PURCHASE' ? foreign : {}),
        ...deliveryAddressData(current.direction, input.deliveryAddress),
        ...billingAddressData(current.direction, input.billingAddress),
        ...referencesData(input),
        ...partiesOf(current.direction, company, tiers),
        ...amountData(totals),
        lines: { create: lineRows(prepared, totals) },
        vatBreakdown: { create: breakdownRows(totals) },
      },
    })
    return number
  }, TX_OPTIONS)
  await writeAuditLog('info', `Invoice updated: ${number ?? 'numbered when posted'}`, { action: 'UPDATE_INVOICE', companyId, metadata: { invoiceId: id } })
  return getInvoice(companyId, id)
}

export async function updateInvoiceLineAccounts(companyId: string, id: string, input: z.infer<typeof UpdateLineAccountsBodySchema>): Promise<InvoiceDetail> {
  await prisma.$transaction(async (tx) => {
    const current = await lockInvoice(tx, companyId, id)
    if (current.entryId) throw new ConflictError(DRAFT_ONLY(current))
    const lines = await tx.invoiceLine.findMany({ where: { invoiceId: id }, select: { id: true, accountCode: true, fixedAsset: true } })
    const byId = new Map(lines.map((l) => [l.id, l]))
    const kind = current.direction === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'
    const errors: string[] = []
    for (const change of input.lines) {
      const line = byId.get(change.id)
      if (!line) throw new NotFoundError('Ligne de facture introuvable')
      const code = change.accountCode !== undefined ? change.accountCode : line.accountCode
      const fixedAsset = change.fixedAsset ?? line.fixedAsset
      if (code) {
        const error = accountCodeError(kind, 'line', code)
        if (error) errors.push(error)
      }
      if (fixedAsset && current.direction === 'SALE') errors.push('Seule une facture d’achat porte une immobilisation.')
      if (fixedAsset && code && !code.startsWith('2')) errors.push('Une immobilisation se comptabilise en classe 2 (ex. 2183).')
    }
    if (input.nonResidentWithholding && current.direction !== 'PURCHASE') errors.push('Seule une facture d’achat porte une retenue à la source.')
    if (errors.length > 0) throw new ValidationError([...new Set(errors)].join(' '))
    if (input.nonResidentWithholding !== undefined) await tx.invoice.update({ where: { id }, data: { nonResidentWithholding: input.nonResidentWithholding } })
    for (const change of input.lines) {
      await tx.invoiceLine.update({
        where: { id: change.id },
        data: {
          ...(change.accountCode !== undefined ? { accountCode: change.accountCode } : {}),
          ...(change.nature ? { nature: change.nature } : {}),
          ...(change.fixedAsset !== undefined ? { fixedAsset: change.fixedAsset } : {}),
        },
      })
    }
  }, TX_OPTIONS)
  return getInvoice(companyId, id)
}

export async function deleteInvoice(companyId: string, id: string): Promise<{ id: string }> {
  const deleted = await prisma.$transaction(async (tx) => {
    // The lock also checks an approved MCP action's invoice (KLEDG-R3-MCP-01)
    const current = await lockInvoice(tx, companyId, id)
    if (current.entryId) throw new ConflictError(DRAFT_ONLY(current))
    if (current.origin === 'AUTO' && current.number) {
      throw new ConflictError(
        `La facture n° ${current.number} a reçu son numéro de la série : la supprimer laisserait un trou dans la numérotation (CGI ann. II art. 242 nonies A). Émettez un avoir pour l’annuler.`,
      )
    }
    const qontoDraft = current.origin === 'QONTO' && current.qontoDraft && current.externalId ? current.externalId : null
    if (current.origin === 'QONTO' && current.qontoRequestedAt && !qontoDraft) {
      throw new ConflictError(
        current.externalId
          ? `${invoiceName(current)} a été créée dans Qonto : annulez-la dans Qonto (par un avoir), Kledg reprendra son état à l’import.`
          : 'Kledg attend la réponse de Qonto pour cette facture : reprenez la création avant de la supprimer, pour ne pas laisser dans Qonto une facture inconnue de Kledg.',
      )
    }
    // A draft created in Qonto is deleted there first, so Kledg and Qonto stay in step: only once every
    // check above passed, under the invoice lock, so a refusal never leaves a Kledg invoice whose Qonto
    // draft is gone. A Qonto failure throws and rolls back: nothing changes in Kledg. It has no number
    // yet: deleting it in Kledg leaves no gap.
    if (qontoDraft) {
      const { deleteQontoDraft } = await import('./create-in-qonto.service')
      await deleteQontoDraft(companyId, qontoDraft)
    }
    await tx.invoice.delete({ where: { id } })
    return current
  }, QONTO_TX_OPTIONS)
  // The file of an imported e-invoice goes with its draft, unless something else still refers to it.
  if (deleted.documentFileId) await deleteUnreferencedReceiptFiles(companyId, deleted.documentFileId)
  await writeAuditLog('info', `Invoice deleted: ${deleted.number ?? 'draft without number'}`, { action: 'DELETE_INVOICE', companyId, metadata: { invoiceId: id } })
  return { id }
}
