/**
 * The tables of the payment delays of suppliers and customers in the
 * management report (C. com. L441-14, D441-6, I): the invoices received and
 * the invoices issued, unpaid at the closing of the exercice although due,
 * by band of delay, with their number, their amount and its share of the
 * purchases or of the turnover of the exercice. Whether the report gives
 * them, the presentation (I), the bands, the tax basis and the reference
 * of the delays come from Ccom_d441_6.rapport
 * of @kledg/law (paymentDelaysLaw); the bands
 * themselves are those of the model tables of the arrêté (C. com. A441-2,
 * annexe 4-1), from Ccom_a441_2.tranches and trancheDeRetard.
 *
 * Read from the invoices Kledg holds: posted ones (a draft has no due date
 * the books know), credit notes taken off the year's total, amounts
 * including tax. An invoice lettered without its payments recorded is paid
 * on a day Kledg does not know: it is counted apart (B of the model). Pure.
 */

import * as Ccom_a441_2 from '@kledg/law/Ccom_a441_2'
import * as Ccom_d441_6 from '@kledg/law/Ccom_d441_6'
import * as Ccom_l441_14 from '@kledg/law/Ccom_l441_14'
import { date, int, integer, optional } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

/** What the law asks of the management report on the payment delays, on the closing day. */
export interface PaymentDelaysLaw {
  /** L441-14: the management report gives the payment delays of suppliers and customers. */
  required: boolean
  /** L441-14: the statutory auditor attests their sincerity. */
  auditorAttestation: boolean
  /** D441-6: invoices due and unpaid at closing (I), or invoices paid late during the exercice (II, by choice); none before D441-6. */
  presentation: 'none' | 'unpaid-at-closing' | 'late-during-exercice'
  delayBands: boolean
  shareOfPurchasesOrTurnover: boolean
  /** Reference of the delays: contractual (when specific) or legal. */
  delaysReference: 'contractual' | 'legal'
  sources: TextSource[]
}

/**
 * The payment delays of the management report of a company whose accounts
 * are certified (`certifiedAccounts`) or not, on the closing day
 * `closingDay` (`Ccom_d441_6.rapport`, which reads L441-14 the same day);
 * null before L441-14 (2019-04-26).
 */
export function paymentDelaysLaw(closingDay: string, certifiedAccounts: boolean, options: { derogatoryPresentation?: boolean; specificContractualDelays?: boolean } = {}): PaymentDelaysLaw | null {
  const r = Ccom_d441_6.rapport({ dateAppreciationIn: date(closingDay), comptesCertifiesIn: certifiedAccounts, choixDerogationIn: options.derogatoryPresentation ?? false, delaisContractuelsSpecifiquesIn: options.specificContractualDelays ?? false })
  if (!r.l441_14Applicable) return null
  const l441_14 = textSource('Code de commerce, art. L441-14', Ccom_l441_14, closingDay)
  const base = { required: r.informationsRequises, auditorAttestation: r.attestationDuCommissaire }
  if (!r.applicable) return { ...base, presentation: 'none', delayBands: false, shareOfPurchasesOrTurnover: false, delaysReference: 'legal', sources: l441_14 ? [l441_14] : [] }
  const d441_6 = textSource('Code de commerce, art. D441-6', Ccom_d441_6, closingDay)
  const tag = r.presentation.tag
  return {
    ...base,
    presentation: tag === 'AucuneInformation' ? 'none' : tag === 'FacturesEchuesNonRegleesALaCloture' ? 'unpaid-at-closing' : 'late-during-exercice',
    delayBands: r.tranchesDeRetard,
    shareOfPurchasesOrTurnover: r.rapportAuxAchatsEtAuChiffreDAffaires,
    delaysReference: r.referenceDesRetards.tag === 'DelaisContractuels' ? 'contractual' : 'legal',
    sources: [l441_14, d441_6].filter((x): x is TextSource => x !== null),
  }
}

/**
 * The id and the label Kledg prints for each band of the model tables (C. com. A441-2, annexe 4-1);
 * which bands there are, their order and their days come from Ccom_a441_2.
 */
const BAND_LABELS = {
  ZeroJour: { id: 'd0', label: '0 jour (indicatif)' },
  De1A30Jours: { id: 'd1', label: '1 à 30 jours' },
  De31A60Jours: { id: 'd31', label: '31 à 60 jours' },
  De61A90Jours: { id: 'd61', label: '61 à 90 jours' },
  De91JoursEtPlus: { id: 'd91', label: '91 jours et plus' },
} as const satisfies Record<Ccom_a441_2.Tranche['tag'], { id: string; label: string }>

/** The bands of the model tables in force on `day`, in their order, with their first and last day (null for the last band). */
export function paymentDelayBands(day: string) {
  const { colonnes } = Ccom_a441_2.tranches({ dateAppreciationIn: date(day) })
  if (colonnes.length === 0) throw new Error(`No model table of the payment delays on ${day} (C. com. A441-2)`)
  return colonnes.map((c) => {
    const last = optional(c.dernierJour)
    return { ...BAND_LABELS[c.tranche.tag], from: int(c.premierJour), to: last === null ? null : int(last) }
  })
}

export type PaymentDelayBandId = (typeof BAND_LABELS)[keyof typeof BAND_LABELS]['id']

export interface DelayInvoice {
  direction: 'SALE' | 'PURCHASE'
  /** A credit note (UNTDID 1001 code 381): taken off the year's total, never unpaid. */
  creditNote: boolean
  issueDate: string
  dueDate: string
  totalInclTaxCents: number
  /** Payments recorded on or before the closing day. */
  paidAtClosingCents: number
  /** Lettered while its payments are not all recorded: paid on a day Kledg does not know. */
  paymentDayUnknown: boolean
}

export interface PaymentDelayCell {
  band: PaymentDelayBandId | 'total'
  label: string
  count: number
  amountCents: number
  /** Share of the purchases or of the turnover of the exercice, in basis points; null when that total is 0. */
  shareBp: number | null
}

export interface PaymentDelaysTable {
  direction: 'received' | 'issued'
  /** The five bands of the model, then the total of the invoices one day late or more. */
  cells: PaymentDelayCell[]
  /** Purchases or turnover of the exercice, from the invoices issued in it, credit notes off, including tax. */
  yearTotalCents: number
  /** B of the model: invoices left out because Kledg does not know the day they were paid. */
  excluded: { count: number; amountCents: number }
}

export interface PaymentDelays {
  closingDate: string
  received: PaymentDelaysTable
  issued: PaymentDelaysTable
  /** C of the model: the reference of the delays (Ccom_d441_6.rapport referenceDesRetards). */
  delaysReference: PaymentDelaysLaw['delaysReference']
  /** The amounts are said including tax (statesTaxBasis of the law). */
  taxBasis: 'TTC'
  /** Invoices Kledg read, all directions: 0 when Kledg holds none, the tables are then empty. */
  invoicesRead: number
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

function bandOf(daysLate: number, closingDate: string): PaymentDelayBandId {
  const colonne = optional(Ccom_a441_2.trancheDeRetard({ dateAppreciationIn: date(closingDate), retardIn: integer(daysLate, 'daysLate') }).colonne)
  if (colonne === null) throw new Error(`No model table of the payment delays on ${closingDate} (C. com. A441-2)`)
  return BAND_LABELS[colonne.tranche.tag].id
}

const shareBp = (amountCents: number, totalCents: number) => (totalCents > 0 ? Math.round((amountCents * 10_000) / totalCents) : null)

function tableOf(direction: 'received' | 'issued', invoices: DelayInvoice[], startDate: string, closingDate: string): PaymentDelaysTable {
  const own = invoices.filter((i) => (direction === 'issued' ? i.direction === 'SALE' : i.direction === 'PURCHASE'))
  const yearTotalCents = own.filter((i) => i.issueDate >= startDate && i.issueDate <= closingDate).reduce((s, i) => s + (i.creditNote ? -Math.abs(i.totalInclTaxCents) : i.totalInclTaxCents), 0)
  const bands = paymentDelayBands(closingDate)
  const sums = new Map<PaymentDelayBandId, { count: number; amountCents: number }>(bands.map((b) => [b.id, { count: 0, amountCents: 0 }]))
  const excluded = { count: 0, amountCents: 0 }
  for (const invoice of own) {
    if (invoice.creditNote || invoice.issueDate > closingDate) continue
    const unpaid = invoice.totalInclTaxCents - invoice.paidAtClosingCents
    if (unpaid <= 0) continue
    if (invoice.paymentDayUnknown) {
      excluded.count += 1
      excluded.amountCents += unpaid
      continue
    }
    // Days past the due date at the closing; not due yet: the indicative column of 0 day
    const sum = sums.get(bandOf(Math.max(daysBetween(invoice.dueDate, closingDate), 0), closingDate))!
    sum.count += 1
    sum.amountCents += unpaid
  }
  const cells: PaymentDelayCell[] = bands.map((b) => {
    const sum = sums.get(b.id)!
    return { band: b.id, label: b.label, count: sum.count, amountCents: sum.amountCents, shareBp: shareBp(sum.amountCents, yearTotalCents) }
  })
  const late = cells.filter((c) => c.band !== 'd0')
  const lateCount = late.reduce((s, c) => s + c.count, 0)
  const lateCents = late.reduce((s, c) => s + c.amountCents, 0)
  cells.push({ band: 'total', label: 'Total (1 jour et plus)', count: lateCount, amountCents: lateCents, shareBp: shareBp(lateCents, yearTotalCents) })
  return { direction, cells, yearTotalCents, excluded }
}

/**
 * The tables of D441-6, I at `closingDate` for the exercice opened on
 * `startDate`, as the law describes them on that day (`law`, from
 * paymentDelaysLaw). Throws when the law asks for another presentation
 * than the invoices unpaid at the closing: Kledg does not draw it.
 */
export function paymentDelaysTables(input: { startDate: string; closingDate: string; invoices: DelayInvoice[]; law: PaymentDelaysLaw }): PaymentDelays {
  if (input.law.presentation !== 'unpaid-at-closing') throw new Error(`No table of the payment delays for the presentation ${input.law.presentation} (C. com. D441-6)`)
  if (!input.law.delayBands || !input.law.shareOfPurchasesOrTurnover) throw new Error('The tables of C. com. D441-6, I are by band of delay and share of the purchases or turnover')
  return {
    closingDate: input.closingDate,
    received: tableOf('received', input.invoices, input.startDate, input.closingDate),
    issued: tableOf('issued', input.invoices, input.startDate, input.closingDate),
    delaysReference: input.law.delaysReference,
    taxBasis: 'TTC',
    invoicesRead: input.invoices.length,
  }
}
