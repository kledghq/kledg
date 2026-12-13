/**
 * Dividends paid by a company at the impôt sur les sociétés (docs/dividendes.md):
 * the withholding on each payment, the 2777-SD of a month, the IFU (2561)
 * of a calendar year and the nine months to pay the dividends voted. Pure
 * and client-safe: amounts in cents, days as yyyy-mm-dd.
 *
 * On each payment, by beneficiary (read on the day of the payment):
 * - natural person domiciled in France: the prélèvement forfaitaire non
 *   libératoire of CGI art. 117 quater (dividendFlatTax), unless the
 *   associé asked for the dispense (art. 117 quater, I, 1, third paragraph,
 *   art. 242 quater), and always the prélèvements sociaux of CSS art.
 *   L136-7: CSG on investment income (csgRate, L136-8), CRDS
 *   (crdsContribution) and prélèvement de solidarité (solidarityLevy, CGI
 *   art. 235 ter), each on the gross amount, rounded to the cent;
 * - beneficiary whose tax domicile or seat is outside France: the retenue à
 *   la source of art. 119 bis, 2 at the rate of art. 187 (law-missing.ts),
 *   or the rate the user enters (treaty, non-cooperative State), or none
 *   when exempt (parent company of art. 119 ter, treaty); no prélèvements
 *   sociaux (L136-7, I: persons domiciled in France);
 * - legal person established in France: nothing withheld (the dividend
 *   enters its own result).
 *
 * The 2777 adds up the payments of a month; it is filed and paid by the
 * company (Kledg prepares it, never sends it). The IFU lists, per
 * beneficiary, what was paid and withheld in the year (CGI art. 242 ter).
 */

import {
  crdsContribution,
  csgRate,
  dividendAbatementEligibility,
  dividendFlatTax,
  dividendPaymentDeadline,
  solidarityLevy,
  type LawSource,
} from '@kledg/law'
import { held, LawNotHeldError } from '@/lib/corporate-tax/rules'
import { form2777DueDate, form2777Lines, ifuBoxes, ifuDueDate, nonResidentWithholdingRateBp, type Form2777LineKind, type IfuBoxKind } from './law-missing'

export const BENEFICIARY_KINDS = ['natural', 'legal'] as const
export type BeneficiaryKind = (typeof BENEFICIARY_KINDS)[number]

/** An associé of a distribution, with the share of the dividend voted to it. */
export interface DividendBeneficiary {
  /** Stable key within the distribution (payments refer to it). */
  id: string
  /** The shareholder of the company record, when it is one (identity of the IFU). */
  shareholderId: string | null
  name: string
  kind: BeneficiaryKind
  /** Tax domicile (natural person) or seat (legal person) in France. */
  resident: boolean
  /**
   * Resident natural person: dispense of the prélèvement forfaitaire asked
   * (CGI art. 242 quater). Non-resident: exempt from the retenue à la source
   * (CGI art. 119 ter, treaty). Ignored for a resident legal person.
   */
  withholdingExempt: boolean
  /** Non-resident: rate of the retenue applied when it is not the one of art. 187 (treaty, 75 % of art. 187, 2), basis points. */
  rateOverrideBp: number | null
  grossCents: number
}

export const WITHHOLDING_REGIMES = ['pfnl', 'pfnl-dispensed', 'non-resident', 'non-resident-exempt', 'none'] as const
export type WithholdingRegime = (typeof WITHHOLDING_REGIMES)[number]

export interface PaymentWithholding {
  regime: WithholdingRegime
  /** Rate of the prélèvement forfaitaire or of the retenue à la source, basis points; 0 when none. */
  incomeTaxRateBp: number
  incomeTaxCents: number
  csgCents: number
  crdsCents: number
  solidarityCents: number
  socialCents: number
  /** What the associé receives: gross less everything withheld. */
  netCents: number
  sources: LawSource[]
}

const bpOf = (rate: number) => Math.round(rate * 10_000)

/** The prélèvements sociaux on `grossCents` of investment income paid on `asOf` (CSS art. L136-7, L136-8; CGI art. 235 ter). */
export function socialLeviesOn(asOf: string, grossCents: number): { csgCents: number; crdsCents: number; solidarityCents: number; csgBp: number; crdsBp: number; solidarityBp: number; sources: LawSource[] } {
  const csg = held(csgRate({ asOf, kind: 'investment' }), 'le taux de la CSG sur les revenus de placement (CSS, art. L136-8)', asOf)
  const crds = held(crdsContribution({ asOf, baseCents: grossCents }), 'la CRDS', asOf)
  const solidarity = held(solidarityLevy({ asOf, income: 'investment', baseCents: grossCents }), 'le prélèvement de solidarité (CGI, art. 235 ter)', asOf)
  const csgBp = bpOf(csg.rate)
  return {
    // The rate is a share of the gross amount, rounded to the nearest cent like the other two
    csgCents: Math.round((grossCents * csgBp) / 10_000),
    crdsCents: crds.contributionCents,
    solidarityCents: solidarity.levyCents,
    csgBp,
    crdsBp: crds.rateBp,
    solidarityBp: bpOf(solidarity.rate),
    sources: [...csg.sources, ...crds.sources, ...solidarity.sources],
  }
}

/** What is withheld on a payment of `grossCents` to `beneficiary` on `paidOn`. Throws LawNotHeldError when @kledg/law holds no rule that day. */
export function withholdingOn(input: { paidOn: string; grossCents: number; beneficiary: Pick<DividendBeneficiary, 'kind' | 'resident' | 'withholdingExempt' | 'rateOverrideBp'> }): PaymentWithholding {
  const { paidOn, grossCents, beneficiary } = input
  const none = { incomeTaxRateBp: 0, incomeTaxCents: 0, csgCents: 0, crdsCents: 0, solidarityCents: 0, socialCents: 0 }
  if (!beneficiary.resident) {
    if (beneficiary.withholdingExempt) return { regime: 'non-resident-exempt', ...none, netCents: grossCents, sources: [] }
    const law = nonResidentWithholdingRateBp({ asOf: paidOn, kind: beneficiary.kind })
    if (law === null) throw new LawNotHeldError('le taux de la retenue à la source (CGI, art. 187)', paidOn)
    const rateBp = beneficiary.rateOverrideBp ?? law.rateBp
    const tax = Math.round((grossCents * rateBp) / 10_000)
    return { regime: 'non-resident', ...none, incomeTaxRateBp: rateBp, incomeTaxCents: tax, netCents: grossCents - tax, sources: law.sources }
  }
  if (beneficiary.kind === 'legal') return { regime: 'none', ...none, netCents: grossCents, sources: [] }
  const social = socialLeviesOn(paidOn, grossCents)
  const socialCents = social.csgCents + social.crdsCents + social.solidarityCents
  const levies = { csgCents: social.csgCents, crdsCents: social.crdsCents, solidarityCents: social.solidarityCents, socialCents }
  if (beneficiary.withholdingExempt) {
    return { regime: 'pfnl-dispensed', incomeTaxRateBp: 0, incomeTaxCents: 0, ...levies, netCents: grossCents - socialCents, sources: social.sources }
  }
  const flat = held(dividendFlatTax({ asOf: paidOn, grossCents }), 'le prélèvement forfaitaire sur les dividendes (CGI, art. 117 quater et 200 A)', paidOn)
  return {
    regime: 'pfnl',
    incomeTaxRateBp: bpOf(flat.rate),
    incomeTaxCents: flat.taxCents,
    ...levies,
    netCents: grossCents - flat.taxCents - socialCents,
    sources: [...flat.sources, ...social.sources],
  }
}

/** A payment as recorded: the amounts withheld are frozen on the day it is recorded. */
export interface RecordedPayment {
  id: string
  distributionId: string
  beneficiaryId: string
  paidOn: string
  regime: WithholdingRegime
  incomeTaxRateBp: number
  grossCents: number
  incomeTaxCents: number
  csgCents: number
  crdsCents: number
  solidarityCents: number
  netCents: number
}

export const withheldCents = (p: Pick<RecordedPayment, 'incomeTaxCents' | 'csgCents' | 'crdsCents' | 'solidarityCents'>) => p.incomeTaxCents + p.csgCents + p.crdsCents + p.solidarityCents

/** Month of a day: "2026-07". */
export const monthOf = (day: string) => day.slice(0, 7)

export interface Form2777Line {
  kind: Form2777LineKind
  line: string | null
  label: string
  baseCents: number
  /** Rate when every payment of the line bore the same, basis points. */
  rateBp: number | null
  amountCents: number
}

export interface Form2777 {
  month: string
  dueDate: string
  lines: Form2777Line[]
  totalCents: number
  /** Payments the return covers. */
  paymentIds: string[]
  sources: LawSource[]
}

/**
 * The 2777-SD of the payments of `month`: one line per withholding with its
 * base (the gross amounts that bore it) and its amount; lines with nothing
 * are left out. Null when nothing was withheld that month: no return.
 */
export function form2777Of(month: string, payments: readonly RecordedPayment[]): Form2777 | null {
  const of = payments.filter((p) => monthOf(p.paidOn) === month)
  const rateOf = (list: RecordedPayment[], read: (p: RecordedPayment) => number | null) => {
    const rates = [...new Set(list.map(read))]
    return rates.length === 1 ? rates[0] : null
  }
  const pfnl = of.filter((p) => p.regime === 'pfnl')
  const social = of.filter((p) => p.regime === 'pfnl' || p.regime === 'pfnl-dispensed')
  const nonResident = of.filter((p) => p.regime === 'non-resident')
  const socialRate = (part: 'csgCents' | 'crdsCents' | 'solidarityCents') => rateOf(social, (p) => (p.grossCents > 0 ? Math.round((p[part] * 10_000) / p.grossCents) : null))
  const sum = (list: RecordedPayment[], read: (p: RecordedPayment) => number) => list.reduce((s, p) => s + read(p), 0)
  const amounts: Record<Form2777LineKind, { base: number; rate: number | null; amount: number }> = {
    pfnl: { base: sum(pfnl, (p) => p.grossCents), rate: rateOf(pfnl, (p) => p.incomeTaxRateBp), amount: sum(pfnl, (p) => p.incomeTaxCents) },
    csg: { base: sum(social, (p) => p.grossCents), rate: socialRate('csgCents'), amount: sum(social, (p) => p.csgCents) },
    crds: { base: sum(social, (p) => p.grossCents), rate: socialRate('crdsCents'), amount: sum(social, (p) => p.crdsCents) },
    solidarity: { base: sum(social, (p) => p.grossCents), rate: socialRate('solidarityCents'), amount: sum(social, (p) => p.solidarityCents) },
    nonResident: { base: sum(nonResident, (p) => p.grossCents), rate: rateOf(nonResident, (p) => p.incomeTaxRateBp), amount: sum(nonResident, (p) => p.incomeTaxCents) },
  }
  const lines = form2777Lines()
    .map((l) => ({ ...l, baseCents: amounts[l.kind].base, rateBp: amounts[l.kind].rate, amountCents: amounts[l.kind].amount }))
    .filter((l) => l.amountCents > 0)
  if (lines.length === 0) return null
  const due = form2777DueDate(month)
  return {
    month,
    dueDate: due.dueDate,
    lines,
    totalCents: lines.reduce((s, l) => s + l.amountCents, 0),
    paymentIds: of.filter((p) => withheldCents(p) > 0).map((p) => p.id),
    sources: due.sources,
  }
}

/** The months with a 2777 to file, in order. */
export function form2777Months(payments: readonly RecordedPayment[]): Form2777[] {
  const months = [...new Set(payments.map((p) => monthOf(p.paidOn)))].sort()
  return months.flatMap((m) => form2777Of(m, payments) ?? [])
}

export interface IfuBox {
  kind: IfuBoxKind
  box: string
  label: string
  amountCents: number
}

export interface IfuBeneficiary {
  beneficiaryId: string
  shareholderId: string | null
  name: string
  kind: BeneficiaryKind
  resident: boolean
  grossCents: number
  incomeTaxCents: number
  socialCents: number
  /** Retenue à la source of a non-resident. */
  nonResidentCents: number
  boxes: IfuBox[]
}

export interface Ifu {
  year: number
  dueDate: string
  beneficiaries: IfuBeneficiary[]
  sources: LawSource[]
}

/**
 * The IFU of the payments of `year`, one record per beneficiary paid in the
 * year (CGI art. 242 ter, 1: identity, amount and what was withheld). The
 * dividends of a company at the IS whose seat is in France and that were
 * regularly decided are eligible to the 40 % abatement (CGI art. 158, 3, 2°,
 * dividendAbatementEligibility); `corporateTax` says the company is at the
 * IS. Null when nothing was paid in the year.
 */
export function ifuOf(year: number, payments: readonly RecordedPayment[], beneficiaries: ReadonlyMap<string, DividendBeneficiary>, corporateTax: boolean): Ifu | null {
  const ofYear = payments.filter((p) => p.paidOn.startsWith(`${year}-`))
  if (ofYear.length === 0) return null
  const asOf = `${year}-12-31`
  const eligibility = dividendAbatementEligibility({ asOf, distributorLiableToCorporateTax: corporateTax, seatInEuOrConventionState: true, regularDecision: true })
  const eligible = eligibility.applicable && eligibility.eligible
  const byBeneficiary = new Map<string, RecordedPayment[]>()
  for (const p of ofYear) byBeneficiary.set(`${p.distributionId}:${p.beneficiaryId}`, [...(byBeneficiary.get(`${p.distributionId}:${p.beneficiaryId}`) ?? []), p])
  // The same associé in two distributions of the year is one beneficiary of the IFU: grouped by shareholder, else by name and kind
  const records = new Map<string, IfuBeneficiary>()
  for (const [key, list] of byBeneficiary) {
    const b = beneficiaries.get(key)
    if (!b) continue
    const identity = b.shareholderId ?? `${b.kind}:${b.name.trim().toLowerCase()}`
    const record = records.get(identity) ?? { beneficiaryId: b.id, shareholderId: b.shareholderId, name: b.name, kind: b.kind, resident: b.resident, grossCents: 0, incomeTaxCents: 0, socialCents: 0, nonResidentCents: 0, boxes: [] }
    for (const p of list) {
      record.grossCents += p.grossCents
      record.socialCents += p.csgCents + p.crdsCents + p.solidarityCents
      if (p.regime === 'non-resident') record.nonResidentCents += p.incomeTaxCents
      else record.incomeTaxCents += p.incomeTaxCents
    }
    records.set(identity, record)
  }
  for (const record of records.values()) {
    if (record.kind !== 'natural' || !record.resident) continue
    const amount: Record<IfuBoxKind, number> = {
      eligibleDividends: eligible ? record.grossCents : 0,
      withheldCredit: record.incomeTaxCents,
      socialLeviesBase: record.socialCents > 0 ? record.grossCents : 0,
    }
    record.boxes = ifuBoxes()
      .map((b) => ({ ...b, amountCents: amount[b.kind] }))
      .filter((b) => b.amountCents > 0)
  }
  const due = ifuDueDate(year)
  return {
    year,
    dueDate: due.dueDate,
    beneficiaries: [...records.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    sources: [...due.sources, ...(eligibility.applicable ? eligibility.sources : [])],
  }
}

/** Last day to pay the dividends voted on the accounts of an exercice closed on `closing` (C. com. L232-13, dividendPaymentDeadline); null before the first version held. */
export function paymentDeadlineOf(closing: string): { deadline: string; sources: LawSource[] } | null {
  const law = dividendPaymentDeadline({ asOf: closing })
  return law.applicable ? { deadline: law.deadline, sources: law.sources } : null
}

/** What is left to pay to each beneficiary of a distribution: gross voted less gross paid. */
export function remainingByBeneficiary(beneficiaries: readonly DividendBeneficiary[], payments: readonly Pick<RecordedPayment, 'beneficiaryId' | 'grossCents'>[]): Map<string, number> {
  const paid = new Map<string, number>()
  for (const p of payments) paid.set(p.beneficiaryId, (paid.get(p.beneficiaryId) ?? 0) + p.grossCents)
  return new Map(beneficiaries.map((b) => [b.id, b.grossCents - (paid.get(b.id) ?? 0)]))
}
