/**
 * Payment terms and due dates of the aged balance (balance âgée). Pure
 * module (only the pure day helpers of lib/utils/date.ts): the settings
 * form, the reports and their tests share it.
 *
 * Code de commerce art. L441-10, I (version in force 2027-01-01,
 * LEGIARTI000054567689, caps unchanged):
 * - al. 1: unless agreed otherwise, payment is due on the thirtieth day
 *   after the goods are received or the service performed
 *   (`Ccom_l441_10.delaiDeReglement` of @kledg/law, legalDefaultDueDate). Kledg holds the receipt only as
 *   the delivery date of an invoice (Invoice.deliveryDate, when given):
 *   without it, and in the aged balance, which reads entries, the default
 *   term is counted from the invoice date and Kledg says so
 *   (DEFAULT_TERM_FROM_INVOICE_NOTICE). Terms recorded on the company or a
 *   supplier equal to the default (legalDefaultTerms) are read as nothing
 *   agreed; the database keeps 30 days as the company's default;
 * - al. 2 and 3: the agreed term "ne peut dépasser soixante jours après la
 *   date d'émission de la facture", or "quarante-cinq jours fin de mois"
 *   when expressly agreed.
 *
 * Those caps are the general rule, not an absolute limit: other terms are
 * legal (sector caps of L441-11 II, some longer, such as 74 days net for
 * jewellery, 95 days for toys or 110 days end of month for agricultural
 * equipment; 90 days for goods bought free of VAT to be exported, L441-12;
 * public buyers under the Code de la commande publique; contracts under a
 * foreign law). Kledg records the terms agreed, up to a year
 * (MAX_TERMS_DAYS, a bound on typing errors), and warns above the general
 * caps with the possible reasons (paymentTermsWarnings).
 *
 * "45 jours fin de mois": the DGCCRF admits two ways to count it; Kledg
 * adds the days to the invoice date then takes the end of that month
 * (10 January + 45 days = 24 February, due 28 February), the shorter one,
 * for the due date it computes; the warning on a due date typed by hand
 * accepts the longer reading too (lib/invoices/status.ts, maxDueDate).
 *
 * Shorter sector caps, Code de commerce art. L441-11, II, 1° to 3° and 5°
 * (wording in force since 2021-11-01; LEGIARTI000048639492 from 2024-01-01,
 * LEGIARTI000053151438 from 2027-01-01, same terms): 30 days after the
 * delivery for perishable food (30 days after the end of the décade of
 * delivery for a periodic invoice), 20 days after the delivery for
 * livestock and fresh meat, 30 days after the end of the month of delivery
 * for spirits, 30 days after the invoice date for road haulage, vehicle
 * hire and freight intermediaries; and 4°, 60 days after the invoice date
 * for non-perishable farm and food products (from the delivery when the
 * buyer issues the invoice), which closes the "45 jours fin de mois" of the
 * general rule. Kledg records the sector on the company (for its sales:
 * `companies.paymentSector`) and on a supplier (for the purchases from it:
 * `tiers.paymentSector`), none by default: sectorMaxDueDate computes the
 * cap of a sector, sectorTermsWarning checks the terms typed against it
 * (the due date of an invoice is checked on the server with the Catala
 * rule, lib/invoices/sector-due-date.ts). Without a sector,
 * shorterSectorCapsNotice names, next to the terms typed, the sectors whose
 * cap those terms can exceed. Kledg holds the invoice date, not the
 * delivery nor whether the invoice is periodic: the caps counted from the
 * delivery are computed as if the goods were delivered on the invoice day
 * (the latest day the cap can fall on: a delivery before the invoice only
 * shortens it), and the warnings say so. Not offered: the periodic invoice
 * of seasonal produce under an integration contract (1° c) and the
 * multi-year grape and must contracts (1°, last alinéa), which Kledg cannot
 * tell from the invoice; the sectors of 6° to 10°, whose terms are longer
 * than the general rule. The caps are the Catala rules of @kledg/law
 * (`Ccom_l441_10.delaiMaximalPaiement`, `Ccom_l441_11.delaiSectoriel`),
 * imported from their module: client components import this module.
 */

import * as Ccom_l441_10 from '@kledg/law/Ccom_l441_10'
import * as Ccom_l441_11 from '@kledg/law/Ccom_l441_11'
import * as Ccom_l441_12 from '@kledg/law/Ccom_l441_12'
import { date, isoDate, textInForce, UNIT } from '@kledg/law/valeurs'
import { addIsoDays, lastDayOfMonth } from '@/lib/utils/date'

export interface PaymentTerms {
  /** Days after the invoice date. */
  days: number
  /** Then the end of the month reached ("fin de mois"). */
  endOfMonth: boolean
}

/**
 * Default due date of L441-10, I, al. 1 (`Ccom_l441_10.delaiDeReglement`, read
 * on the invoice day): 30 days after the goods are received or the service
 * performed. Without that day (`receivedOrPerformedOn` null), counted from
 * the invoice day, `fromInvoiceDay` true: an approximation Kledg states
 * (DEFAULT_TERM_FROM_INVOICE_NOTICE). Null before the first version the
 * law holds.
 */
export function legalDefaultDueDate(invoiceDay: string, receivedOrPerformedOn: string | null): { dueDate: string; fromInvoiceDay: boolean } | null {
  if (!textInForce(Ccom_l441_10, invoiceDay)) return null
  const asOf = date(invoiceDay)
  const law = Ccom_l441_10.delaiDeReglement({
    dateAppreciationIn: asOf,
    dateReceptionOuExecutionIn: date(receivedOrPerformedOn ?? invoiceDay),
    delaiConvenuIn: false,
    echeanceConvenueIn: asOf,
    facturePeriodiqueIn: false,
    finDeMoisStipuleeIn: false,
  })
  return { dueDate: isoDate(law.echeanceSuppletive), fromInvoiceDay: receivedOrPerformedOn === null }
}

const todayIso = () => new Date().toISOString().slice(0, 10)

/**
 * The default term of L441-10, I, al. 1 as terms Kledg computes with (30
 * days, not end of month), read by @kledg/law on `day` (today when not
 * given); throws before the first version the law holds.
 */
export function legalDefaultTerms(day: string = todayIso()): PaymentTerms {
  const law = legalDefaultDueDate(day, day)
  if (!law) throw new RangeError(`No version of Code de commerce art. L441-10 on ${day}`)
  return { days: daysBetween(day, law.dueDate), endOfMonth: false }
}

/** Terms equal to the default of L441-10, I, al. 1 on `day`: Kledg reads them as nothing agreed. */
export function isLegalDefaultTerms(terms: PaymentTerms, day?: string): boolean {
  const legal = legalDefaultTerms(day)
  return !terms.endOfMonth && terms.days === legal.days
}

/** Said where the default term is counted from the invoice date (French). */
export const DEFAULT_TERM_FROM_INVOICE_NOTICE =
  'Sans délai convenu, le délai légal de 30\u00a0jours court à compter de la réception des marchandises ou de l’exécution de la prestation (Code de commerce, art. L441-10, I)\u00a0: faute de connaître cette date, Kledg le compte à partir de la date de la facture. Une livraison antérieure à la facture avance l’échéance.'
/** Longest term Kledg records (a bound on typing errors, not a legal cap); also the database check. */
export const MAX_TERMS_DAYS = 365

const LEGAL_SOURCE = 'Code de commerce, art. L441-10'

// LABELS: the wording on contracts under a foreign law, which no text of the Code de commerce covers (art. L441-12 holds only the purchases for export, exportPurchasePaymentTerm)
/**
 * Why the derogations may apply, in French: said with every warning above
 * the general caps. The term of goods bought free of VAT for export is
 * Ccom_l441_12.delaiExport's (@kledg/law, C. com. art. L441-12) for an
 * invoice of `day`: 90 days, not for a large company.
 */
export function paymentTermsDerogations(day: string = todayIso()): string {
  const law = Ccom_l441_12.delaiExport({ dateAppreciationIn: date(day), achatEnFranchisePourExportIn: true, grandeEntrepriseIn: false, delaiStipuleExpressementIn: true, biensExportesEnLEtatIn: true })
  const exportTerm = law.applicable && law.derogation ? `${daysBetween(day, isoDate(law.echeanceMaximale))} jours pour des biens achetés en franchise de TVA en vue de leur exportation, hors grandes entreprises (art. L441-12)` : 'délai propre aux biens achetés en franchise de TVA en vue de leur exportation (art. L441-12)'
  return `un délai plus long n’est possible que dans les cas prévus par la loi\u00a0: délais propres à certains secteurs (Code de commerce, art. L441-11), ${exportTerm}, contrat soumis à une loi étrangère`
}

/** Why terms cannot be saved (French), empty when they can. */
export function paymentTermsErrors(terms: PaymentTerms): string[] {
  if (!Number.isInteger(terms.days) || terms.days < 0) return ['Le délai de paiement est un nombre entier de jours, 0 ou plus.']
  if (terms.days > MAX_TERMS_DAYS) return [`Le délai de paiement ne peut dépasser ${MAX_TERMS_DAYS} jours.`]
  return []
}

/** Ccom_l441_10.delaiMaximalPaiement for an invoice issued on `day`, kept: the sample days are tried over and over. */
const generalCaps = new Map<string, { sixtyDays: string; fortyFiveDaysThenEndOfMonth: string } | null>()
function generalCapOn(day: string): { sixtyDays: string; fortyFiveDaysThenEndOfMonth: string } | null {
  if (!generalCaps.has(day)) {
    const law = textInForce(Ccom_l441_10, day) ? Ccom_l441_10.delaiMaximalPaiement({ dateAppreciationIn: date(day), facturePeriodiqueIn: false }) : null
    generalCaps.set(day, law ? { sixtyDays: isoDate(law.soixanteJours), fortyFiveDaysThenEndOfMonth: isoDate(law.quaranteCinqJoursPuisFinDeMois) } : null)
  }
  return generalCaps.get(day) ?? null
}

/**
 * Whether terms exceed the general caps of L441-10 (60 days, or 45 days end
 * of month, in the reading Kledg computes with) for an invoice of at least
 * one sample day.
 */
export function exceedsGeneralCap(terms: PaymentTerms): boolean {
  return SAMPLE_DAYS.some((day) => {
    const cap = generalCapOn(day)
    return cap !== null && dueDateOf(day, terms) > (terms.endOfMonth ? cap.fortyFiveDaysThenEndOfMonth : cap.sixtyDays)
  })
}

/** Longest terms within the general caps, in days (60) and in days end of month (45), read from Ccom_l441_10.delaiMaximalPaiement. */
let capDays: { days: number; endOfMonthDays: number } | null = null
export function generalCapDays(): { days: number; endOfMonthDays: number } {
  const longest = (endOfMonth: boolean) => {
    let low = 0
    let high = MAX_TERMS_DAYS
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (exceedsGeneralCap({ days: mid, endOfMonth })) high = mid - 1
      else low = mid
    }
    return low
  }
  capDays ??= { days: longest(false), endOfMonthDays: longest(true) }
  return capDays
}

/** Warnings on terms that can be saved (French), empty within the general caps of L441-10. */
export function paymentTermsWarnings(terms: PaymentTerms): string[] {
  if (paymentTermsErrors(terms).length > 0 || !exceedsGeneralCap(terms)) return []
  const caps = generalCapDays()
  const cap = terms.endOfMonth ? `${caps.endOfMonthDays} jours fin de mois` : `${caps.days} jours après la date de la facture`
  return [`Ce délai dépasse le délai général de ${cap} (${LEGAL_SOURCE})\u00a0: ${paymentTermsDerogations()}.`]
}

/** The terms as Kledg computes with them: whole days from 0 to MAX_TERMS_DAYS (a value typed by an assistant, or stored before a check). */
export function capPaymentTerms(terms: PaymentTerms): PaymentTerms {
  const days = Number.isFinite(terms.days) ? Math.max(0, Math.floor(terms.days)) : legalDefaultTerms().days
  return { days: Math.min(days, MAX_TERMS_DAYS), endOfMonth: terms.endOfMonth }
}

/** "30 jours", "45 jours fin de mois". */
export function describePaymentTerms(terms: PaymentTerms): string {
  const capped = capPaymentTerms(terms)
  return `${capped.days} jour${capped.days > 1 ? 's' : ''}${capped.endOfMonth ? ' fin de mois' : ''}`
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/

function parts(iso: string): [number, number, number] {
  const m = ISO.exec(iso)
  if (!m) throw new RangeError(`Invalid ISO date: ${iso}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** Due date (yyyy-mm-dd) of an invoice dated `invoiceDay` under `terms` (the terms agreed, above the general cap included). */
export function dueDateOf(invoiceDay: string, terms: PaymentTerms): string {
  const { days, endOfMonth } = capPaymentTerms(terms)
  parts(invoiceDay) // RangeError for a day that is not yyyy-mm-dd
  const due = addIsoDays(invoiceDay, days)
  if (!endOfMonth) return due
  const [y, m] = parts(due)
  return `${due.slice(0, 7)}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`
}

/** Days from `from` to `to` (yyyy-mm-dd): positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = parts(from)
  const [ty, tm, td] = parts(to)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000)
}

/**
 * Sectors of L441-11, II whose cap is shorter than the general rule, the
 * ones a company or a supplier can be given (`paymentSector`; also the
 * database check), each a case of `Ccom_l441_11.Secteur` (SECTEUR). 1°, 2°, 3° and
 * 5° are shorter than 60 days; 4°, non-perishable farm and food products,
 * keeps 60 days after the invoice but excludes the 45 days end of month of
 * the general rule.
 */
export const PAYMENT_SECTOR_CHOICES = ['perishableFood', 'livestockAndFreshMeat', 'spirits', 'nonPerishableFarmProducts', 'transport'] as const
export type ShorterCapSector = (typeof PAYMENT_SECTOR_CHOICES)[number]

/** The case of Ccom_l441_11.Secteur of each sector Kledg offers. */
export const SECTEUR: Record<ShorterCapSector, Ccom_l441_11.Secteur> = {
  perishableFood: Ccom_l441_11.Secteur.DenreesPerissables(UNIT),
  livestockAndFreshMeat: Ccom_l441_11.Secteur.BetailEtViandesFraiches(UNIT),
  spirits: Ccom_l441_11.Secteur.Alcools(UNIT),
  nonPerishableFarmProducts: Ccom_l441_11.Secteur.ProduitsAgricolesNonPerissables(UNIT),
  transport: Ccom_l441_11.Secteur.TransportEtActivitesLiees(UNIT),
}

export function isPaymentSector(value: unknown): value is ShorterCapSector {
  return typeof value === 'string' && (PAYMENT_SECTOR_CHOICES as readonly string[]).includes(value)
}

/** A sector stored, or null for anything else (no sector: the general rule). */
export function paymentSectorOf(value: string | null | undefined): ShorterCapSector | null {
  return isPaymentSector(value) ? value : null
}

/** The terms of the company and the sector of its sales (null: none), as GET /api/companies/[id]/payment-terms returns them. */
export interface CompanyPaymentTerms extends PaymentTerms {
  sector: ShorterCapSector | null
}

/** Names of the sectors, in French, for the forms (the number is the one of L441-11, II). */
export const PAYMENT_SECTOR_NAMES: Record<ShorterCapSector, string> = {
  perishableFood: 'Produits alimentaires périssables (1°)',
  livestockAndFreshMeat: 'Bétail sur pied et viandes fraîches (2°)',
  spirits: 'Alcools (3°)',
  nonPerishableFarmProducts: 'Produits agricoles et alimentaires non périssables (4°)',
  transport: 'Transport routier de marchandises, location de véhicules, intermédiaires de transport (5°)',
}

/** The cap of each sector, in French, as said in the notice. */
export const SHORTER_CAP_LABELS: Record<ShorterCapSector, string> = {
  livestockAndFreshMeat: '20 jours après la livraison pour le bétail sur pied et les viandes fraîches',
  perishableFood: '30 jours après la livraison pour les produits alimentaires périssables',
  spirits: '30 jours après la fin du mois de livraison pour les alcools',
  transport: '30 jours après la date de la facture pour le transport routier de marchandises, la location de véhicules et les intermédiaires de transport',
  nonPerishableFarmProducts: '60 jours après la date de la facture pour les produits agricoles et alimentaires non périssables',
}

/** Caps of the sample days with the delivery on the invoice day, kept: they are tried for every terms typed. */
const sectorCaps = new Map<string, string | null>()

/**
 * Latest due date an invoice may carry in a sector of L441-11, II with a
 * shorter cap, for an invoice dated `invoiceDay` (Ccom_l441_11.delaiSectoriel
 * of @kledg/law, in the wording in force that day; null before the first one
 * it holds). `deliveryDay` defaults to the invoice day; `periodic` is the
 * periodic invoice of 1° b (perishable food only); `issuedByBuyer` the
 * invoice the buyer draws up (4°: the 60 days then run from the delivery).
 */
export function sectorMaxDueDate(
  sector: ShorterCapSector,
  invoiceDay: string,
  options: { deliveryDay?: string; periodic?: boolean; issuedByBuyer?: boolean } = {}
): string | null {
  parts(invoiceDay)
  const plain = options.deliveryDay === undefined && !options.periodic && !options.issuedByBuyer
  const key = `${sector} ${invoiceDay}`
  if (plain && sectorCaps.has(key)) return sectorCaps.get(key) ?? null
  const cap = textInForce(Ccom_l441_11, invoiceDay)
    ? isoDate(
        Ccom_l441_11.delaiSectoriel({
          dateAppreciationIn: date(invoiceDay),
          secteurIn: SECTEUR[sector],
          dateLivraisonIn: date(options.deliveryDay ?? invoiceDay),
          facturePeriodiqueIn: options.periodic ?? false,
          factureEtablieParLAcheteurIn: options.issuedByBuyer ?? false,
          stipulationExpresseIn: false,
        }).echeanceMaximale
      )
    : null
  if (plain) sectorCaps.set(key, cap)
  return cap
}

/** Every day of a leap year and of the next one: the invoice days the terms are tried on. */
const SAMPLE_DAYS: string[] = Array.from({ length: 731 }, (_, i) => addIsoDays('2024-01-01', i))

/**
 * Sectors of L441-11, II whose shorter cap these terms can exceed: for at
 * least one invoice day, the due date falls after the cap even when the
 * goods are delivered on the invoice day (a delivery before the invoice
 * only shortens what is left).
 */
export function sectorsWithShorterCap(terms: PaymentTerms): ShorterCapSector[] {
  if (paymentTermsErrors(terms).length > 0) return []
  return (['livestockAndFreshMeat', 'perishableFood', 'spirits', 'transport', 'nonPerishableFarmProducts'] as const).filter((sector) =>
    SAMPLE_DAYS.some((day) => dueDateOf(day, terms) > (sectorMaxDueDate(sector, day) ?? '9999-12-31'))
  )
}

/** The shorter sector caps these terms can exceed, in French; null when they exceed none. */
export function shorterSectorCapsNotice(terms: PaymentTerms): string | null {
  const sectors = sectorsWithShorterCap(terms)
  if (sectors.length === 0) return null
  return `Délais plus courts imposés à certains secteurs, que ce délai peut dépasser (Code de commerce, art. L441-11, II)\u00a0: ${sectors.map((s) => SHORTER_CAP_LABELS[s]).join('\u00a0; ')}.`
}

/** Source of the sector caps, cited by every sector warning. */
export const SECTOR_SOURCE = 'Code de commerce, art. L441-11, II'

/** Sectors whose cap runs from the delivery, which Kledg does not hold. */
const COUNTED_FROM_DELIVERY: readonly ShorterCapSector[] = ['perishableFood', 'livestockAndFreshMeat', 'spirits']

/** What a sector warning adds when the cap runs from the delivery (French, with a leading space; empty otherwise). */
export const deliveryCaveat = (sector: ShorterCapSector): string =>
  COUNTED_FROM_DELIVERY.includes(sector) ? ' Kledg compte ce délai comme si la livraison avait lieu le jour de la facture\u00a0: une livraison antérieure le raccourcit.' : ''

/**
 * Warning (French) on terms that can exceed the cap of the sector recorded
 * (the company's for its customers, a supplier's for the purchases from
 * it): for at least one invoice day the due date they give falls after the
 * cap. Null when they never do, and when the terms cannot be saved.
 */
export function sectorTermsWarning(sector: ShorterCapSector, terms: PaymentTerms): string | null {
  if (paymentTermsErrors(terms).length > 0) return null
  if (!SAMPLE_DAYS.some((day) => dueDateOf(day, terms) > (sectorMaxDueDate(sector, day) ?? '9999-12-31'))) return null
  return `Ce délai dépasse le délai maximal du secteur\u00a0: ${SHORTER_CAP_LABELS[sector]} (${SECTOR_SOURCE}).${deliveryCaveat(sector)}`
}

