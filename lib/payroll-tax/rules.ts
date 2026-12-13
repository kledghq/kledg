/**
 * Taxe sur les salaires (CGI art. 231, 1679, 1679 A; BOI-TPS-TS; notices
 * 2501-SD and 2502-SD). Pure: plain values, cents, whole percents.
 *
 * - Liability (art. 231, 1): employers not subject to VAT, or subject to it
 *   on less than 90 % of their turnover of the calendar year before the
 *   payment of the remunerations; employers whose turnover of that year is
 *   within the VAT franchise ceilings are not liable, whether or not they
 *   apply the franchise (art. 231, 1, second paragraph: ceilings of art.
 *   293 B, I, for the remunerations of 2026, of CIBS art. L233-9 from 2027,
 *   the same 85 000 € and 37 500 € of the previous calendar year). That
 *   turnover is "l'ensemble des recettes et autres produits", outside the
 *   scope of VAT included (BOI-TPS-TS-10-10-20 §180): see
 *   withinFranchiseCeilings.
 * - Rapport d'assujettissement (art. 231, 1; BOI-TPS-TS-20-30): receipts
 *   that did not open a right to deduct VAT over all receipts, of the year
 *   before. It "peut être arrondi à l'unité inférieure" (§80): Kledg takes
 *   the whole percent below, the employer's option. Between 10 % and 20 %
 *   the notice gives a smoothing table (10 -> 0, 11 -> 2 ... 20 -> 20,
 *   §220), read here on the whole percent (the sources give only whole
 *   percent columns).
 * - Computation of the 2502 (notice, section C): each employee's annual
 *   base split between the brackets; bases summed across employees (A, A1,
 *   A2) and rounded to the euro; 4,25 % of A, 4,25 % more of A1 and 9,35 %
 *   more of A2 (rates of 4,25 %, 8,50 % and 13,60 %), each rounded to the
 *   euro; the rapport applied to their total; then franchise (1 200 € or
 *   less: nothing due) and décote (up to 2 040 €: 3/4 of the difference,
 *   art. 1679); then the abattement of associations (art. 1679 A), "après
 *   les mesures d'allègement" (notice 2502, C.4), never refunded.
 * - Payment (ann. III art. 369; notice 2501): monthly when the tax of the
 *   year before exceeded 10 000 €, quarterly from 4 000 € to 10 000 €,
 *   annually below; no relevé for December or the fourth quarter, paid with
 *   the 2502 by 15 January of the following year (31 January admitted,
 *   BOI-TPS-TS-40 §280). After a transfer or an end of business the 2502 is
 *   due within sixty days, after the death of the employer within six
 *   months, and by 15 January of the following year at the latest (ann. III
 *   art. 369, 4, b and c).
 * - Overseas (art. 231, 2 bis, second paragraph, and 5): one rate of 2,95 %
 *   in Guadeloupe, Martinique and La Réunion, 2,55 % in Guyane and Mayotte,
 *   without the higher rates.
 * - Member of a VAT group (assujetti unique; art. 231 A, from 16 February
 *   2025): the pay is exempt when the member would not be liable on its own
 *   and at least 90 % of the group's taxable turnover of the year before
 *   opens a right to deduct. Otherwise the member, which is no longer a VAT
 *   taxable person itself (BOI-TVA-AU-30 §1), is liable, on its own rapport:
 *   see vatGroupMemberRatioPercent.
 *
 * The limits of the higher rates, the abattement of associations, the
 * exemption of art. 231 A and the day of the annual return are the Catala
 * rules of @kledg/law (`payrollTaxThresholds`, `payrollTaxAssociationAbatement`,
 * `payrollTaxVatGroupExemption`, `payrollTaxAnnualReturnDueDate`), each read
 * in the version of the article that holds the year: the scale is known
 * from 2019 to the last year whose limits are published. This module is
 * imported by server code and the deadline engine only.
 */

import {
  payrollTaxAnnualReturnDueDate,
  payrollTaxAssociationAbatement,
  payrollTaxThresholds,
  payrollTaxVatGroupExemption,
  type LawSource,
} from '@kledg/law'

export interface PayrollTaxYearRules {
  /** Lower and upper thresholds of the annual individual remuneration, cents. */
  lowerCents: number
  upperCents: number
  /** Abattement of associations (art. 1679 A), cents. */
  associationAbatementCents: number
}

/**
 * Values of the remunerations paid in `year` (CGI art. 231, 2 bis and art.
 * 1679 A, in the version that holds the amounts of that year), with the
 * articles read; null for a year whose amounts Kledg does not hold (before
 * 2019, or not published yet).
 */
export function payrollTaxYearRules(year: number): (PayrollTaxYearRules & { sources: LawSource[] }) | null {
  const thresholds = payrollTaxThresholds({ year })
  // The abattement of the year: what the rule takes off a tax larger than any abattement.
  const abatement = payrollTaxAssociationAbatement({ year, taxCents: Number.MAX_SAFE_INTEGER })
  if (!thresholds.applicable || !abatement.applicable) return null
  return {
    lowerCents: thresholds.lowerCents,
    upperCents: thresholds.upperCents,
    associationAbatementCents: abatement.abatementCents,
    sources: [...thresholds.sources, ...abatement.sources],
  }
}

/** Where the employer is established: mainland, or an overseas department with its own single rate (art. 231, 5). */
export const PAYROLL_TAX_TERRITORIES = ['mainland', 'guadeloupe_martinique_reunion', 'guyane_mayotte'] as const
export type PayrollTaxTerritory = (typeof PAYROLL_TAX_TERRITORIES)[number]

/** Rates in hundredths of a percent: 4,25 % on everything, 4,25 % more above the lower threshold, 9,35 % more above the upper one. */
const RATE_BASE = 425
/** Overseas: the 4,25 % rate is 2,95 % or 2,55 %, and the higher rates do not apply (art. 231, 2 bis and 5). */
const OVERSEAS_RATE: Record<Exclude<PayrollTaxTerritory, 'mainland'>, number> = { guadeloupe_martinique_reunion: 295, guyane_mayotte: 255 }
const RATE_FIRST = 425
const RATE_SECOND = 935
const FRANCHISE_CENTS = 120_000
const DECOTE_LIMIT_CENTS = 204_000
const MONTHLY_ABOVE_CENTS = 1_000_000
const QUARTERLY_FROM_CENTS = 400_000

/** Cents to the nearest euro, in cents (half up; amounts are never negative). */
const roundEuro = (cents: number) => Math.floor((cents + 50) / 100) * 100

/** cents x rate (hundredths of a percent) / 10 000, exact then rounded to the euro. */
function taxOf(cents: number, rateHundredths: number): number {
  const exact = (BigInt(cents) * BigInt(rateHundredths) * BigInt(2) + BigInt(10_000)) / BigInt(20_000)
  return roundEuro(Number(exact))
}

/** The rapport in whole percent: truncated (BOI-TPS-TS-20-30 §80), then the smoothing table between 10 and 20 % (§220). */
export function appliedRatio(nonDeductibleCents: number, totalCents: number): { exactBasisPoints: number; truncatedPercent: number; appliedPercent: number } | null {
  if (totalCents <= 0) return null
  const bp = Number((BigInt(Math.min(Math.max(nonDeductibleCents, 0), totalCents)) * BigInt(10_000)) / BigInt(totalCents))
  const truncated = Math.floor(bp / 100)
  const applied = truncated < 10 ? 0 : truncated <= 20 ? (truncated - 10) * 2 : truncated
  return { exactBasisPoints: bp, truncatedPercent: truncated, appliedPercent: applied }
}

/** Liable when the turnover subject to VAT of the year before is under 90 %, i.e. the share without a right to deduct is above 10 %. */
export function isLiable(nonDeductibleCents: number, totalCents: number): boolean {
  return totalCents > 0 && BigInt(Math.max(nonDeductibleCents, 0)) * BigInt(10) > BigInt(totalCents)
}

/** Lines D0, D1, D2 and G of the 2502 from the bases A, A1 and A2 (rounded to the euro). */
export function lineTaxes(A: number, A1: number, A2: number, baseRateHundredths: number = RATE_BASE): { d0: number; d1: number; d2: number; gross: number } {
  const d0 = taxOf(A, baseRateHundredths)
  const d1 = taxOf(A1, RATE_FIRST)
  const d2 = taxOf(A2, RATE_SECOND)
  return { d0, d1, d2, gross: d0 + d1 + d2 }
}

export interface PayrollTaxComputation {
  /** Lines of the 2502, in cents rounded to the euro. */
  baseCents: number
  firstBracketCents: number
  secondBracketCents: number
  /** Rate applied to A, in hundredths of a percent: 425, or 295 or 255 overseas. */
  baseRateHundredths: number
  taxBaseCents: number
  taxFirstCents: number
  taxSecondCents: number
  grossCents: number
  ratioPercent: number
  afterRatioCents: number
  franchise: boolean
  decoteCents: number
  afterDecoteCents: number
  abatementCents: number
  dueCents: number
}

export function computePayrollTax(input: {
  rules: PayrollTaxYearRules
  employeeBasesCents: readonly number[]
  ratioPercent: number
  association: boolean
  territory?: PayrollTaxTerritory
}): PayrollTaxComputation {
  const { lowerCents, upperCents } = input.rules
  const territory = input.territory ?? 'mainland'
  const overseas = territory !== 'mainland'
  const baseRate = territory === 'mainland' ? RATE_BASE : OVERSEAS_RATE[territory]
  let base = 0
  let first = 0
  let second = 0
  for (const raw of input.employeeBasesCents) {
    const b = Math.max(raw, 0)
    base += b
    // No higher rates for an employer established overseas (art. 231, 2 bis, second paragraph).
    if (overseas) continue
    first += Math.max(Math.min(b, upperCents) - lowerCents, 0)
    second += Math.max(b - upperCents, 0)
  }
  const A = roundEuro(base)
  const A1 = roundEuro(first)
  const A2 = roundEuro(second)
  const { d0, d1, d2, gross } = lineTaxes(A, A1, A2, baseRate)
  const afterRatio = roundEuro(Number((BigInt(gross) * BigInt(input.ratioPercent) * BigInt(2) + BigInt(100)) / BigInt(200)))
  const franchise = afterRatio <= FRANCHISE_CENTS
  const decote = franchise ? afterRatio : afterRatio < DECOTE_LIMIT_CENTS ? roundEuro(Math.floor(((DECOTE_LIMIT_CENTS - afterRatio) * 3 * 2 + 4) / 8)) : 0
  const afterDecote = Math.max(afterRatio - decote, 0)
  const abatement = input.association ? Math.min(input.rules.associationAbatementCents, afterDecote) : 0
  return {
    baseCents: A,
    firstBracketCents: A1,
    secondBracketCents: A2,
    baseRateHundredths: baseRate,
    taxBaseCents: d0,
    taxFirstCents: d1,
    taxSecondCents: d2,
    grossCents: gross,
    ratioPercent: input.ratioPercent,
    afterRatioCents: afterRatio,
    franchise,
    decoteCents: decote,
    afterDecoteCents: afterDecote,
    abatementCents: abatement,
    dueCents: afterDecote - abatement,
  }
}

export type PayrollTaxFrequency = 'monthly' | 'quarterly' | 'annual'

/** Frequency of the relevés 2501 of a year from the tax of the year before (ann. III art. 369, notice 2501). */
export function frequencyOf(previousYearTaxCents: number): PayrollTaxFrequency {
  if (previousYearTaxCents > MONTHLY_ABOVE_CENTS) return 'monthly'
  if (previousYearTaxCents >= QUARTERLY_FROM_CENTS) return 'quarterly'
  return 'annual'
}

/** A transfer or an end of business (ann. III art. 369, 4, b) or the death of the employer (4, c) during the year, and its day. */
export interface PayrollTaxEvent {
  kind: 'transfer_or_end' | 'death'
  date: string
}

/**
 * Days of the relevés 2501 of a year ("dans les quinze premiers jours" of
 * the next month or quarter; none for December or Q4). After a transfer, an
 * end of business or a death in the year, the periods that begin after that
 * day have no relevé: the annual return, due early, settles the year.
 */
export function releveDates(year: number, frequency: PayrollTaxFrequency, event?: PayrollTaxEvent | null): Array<{ key: string; period: string; date: string }> {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stop = event && event.date.slice(0, 4) === String(year) ? event.date : null
  const begins = (month: number) => `${year}-${pad(month)}-01`
  if (frequency === 'monthly') {
    return Array.from({ length: 11 }, (_, i) => ({ key: `${year}-${pad(i + 1)}`, period: `${year}-${pad(i + 1)}`, date: `${year}-${pad(i + 2)}-15`, start: begins(i + 1) }))
      .filter((r) => stop === null || r.start <= stop)
      .map(({ key, period, date }) => ({ key, period, date }))
  }
  if (frequency === 'quarterly') {
    return [1, 2, 3]
      .map((q) => ({ key: `${year}-T${q}`, period: `${year}-T${q}`, date: `${year}-${pad(q * 3 + 1)}-15`, start: begins(q * 3 - 2) }))
      .filter((r) => stop === null || r.start <= stop)
      .map(({ key, period, date }) => ({ key, period, date }))
  }
  return []
}

/**
 * The annual declaration 2502 of the remunerations of `year`: 15 January of
 * the following year (CGI ann. III art. 369, 3), 31 January admitted
 * (BOI-TPS-TS-40 §280). After a transfer or an end of business in the year
 * it is due within sixty days, after the death of the employer within six
 * months, and by 15 January of the following year at the latest (art. 369,
 * 4, b and c): no admitted extension then. The day is the Catala rule of
 * @kledg/law (`payrollTaxAnnualReturnDueDate`).
 */
export function annualDeclarationDate(year: number, event?: PayrollTaxEvent | null): { date: string; extendedDate: string | null; early: boolean } {
  const ordinary = `${year + 1}-01-15`
  if (!event || event.date.slice(0, 4) !== String(year)) return { date: ordinary, extendedDate: `${year + 1}-01-31`, early: false }
  const due = payrollTaxAnnualReturnDueDate({ asOf: event.date, year, event })
  const date = due.applicable ? due.dueDate : ordinary
  return { date, extendedDate: null, early: true }
}

/**
 * Exemption of the pay of a member of a VAT group (assujetti unique) under
 * CGI art. 231 A, for the pay of `year`: the member would not be liable on
 * its own and at least 90 % of the group's taxable turnover of the year
 * before opens a right to deduct. Null when the article does not apply yet
 * (in force from 16 February 2025).
 */
export function vatGroupExemption(input: { year: number; liableOnItsOwn: boolean; deductibleTurnoverCents: number; taxableTurnoverCents: number }): { exempt: boolean; deductibleSharePercent: number; sources: LawSource[] } | null {
  const result = payrollTaxVatGroupExemption({
    asOf: `${input.year}-12-31`,
    liableOnItsOwn: input.liableOnItsOwn,
    deductibleTurnoverCents: input.deductibleTurnoverCents,
    taxableTurnoverCents: input.taxableTurnoverCents,
  })
  return result.applicable ? { exempt: result.exempt, deductibleSharePercent: result.deductibleSharePercent, sources: result.sources } : null
}

/**
 * Rapport applied to the pay of a member of a VAT group that is liable only
 * because it is a member: it would not be liable on its own (its rapport is
 * 10 % or less) and is not exempt under art. 231 A. The group is "sans
 * incidence sur les autres impôts [...] dont sont redevables ses membres"
 * (CGI art. 256 C, III, 7, LEGIARTI000046872949; CIBS from 2027), so the
 * base is the member's pay times its own rapport (art. 231, 1: receipts
 * that did not open a right to deduct over all its receipts of the year
 * before), the receipts of its operations with the other members counted
 * as not opening a right to deduct, in the numerator and the denominator
 * (BOI-TVA-AU-30 §80). The rapport is the whole percent below (BOI-TPS-TS-20-30
 * §80, the employer's option), without the table of §220, which smooths
 * the jump at the 10 % threshold of a taxable person: a member is liable
 * whatever its rapport, so it applies as it is.
 */
export function vatGroupMemberRatioPercent(ratio: { truncatedPercent: number | null }): number {
  return ratio.truncatedPercent ?? 0
}

/**
 * VAT franchise ceilings of the previous calendar year (CGI art. 293 B, I,
 * version in force from 1 March 2025; CIBS art. L233-9 from 1 January
 * 2027, same amounts): 85 000 € of turnover in all, 37 500 € of services
 * (other than sales to eat on the premises, catering and lodging). The
 * higher ceilings of lawyers, authors and performers (293 B, I bis; CIBS
 * L233-10) are not applied: the cautious reading.
 */
export const FRANCHISE_TOTAL_CEILING_CENTS = 8_500_000
export const FRANCHISE_SERVICES_CEILING_CENTS = 3_750_000

/** Accounts of sales of goods (produits finis, intermédiaires, résiduels, marchandises, and their rebates); every other receipt counts as services. */
const GOODS_ROOTS = ['701', '702', '703', '707', '7091', '7092', '7093', '7097']

/**
 * Receipts of a year as art. 231, 1 reads them: the credit balance of the
 * class 7 accounts, reversals (78) and transfers (79) left out, and the part
 * that is not a sale of goods, compared with the services ceiling (an
 * account Kledg cannot place counts as services, so a company is never
 * shown exempt by mistake).
 */
export function receiptsOf(accounts: ReadonlyArray<{ code: string; totalCents: number }>): { totalCents: number; servicesCents: number } {
  let totalCents = 0
  let servicesCents = 0
  for (const a of accounts) {
    if (!/^7[0-7]/.test(a.code)) continue
    totalCents += a.totalCents
    if (!GOODS_ROOTS.some((root) => a.code.startsWith(root))) servicesCents += a.totalCents
  }
  return { totalCents: Math.max(totalCents, 0), servicesCents: Math.max(servicesCents, 0) }
}

/** The receipts of the year before do not exceed the franchise ceilings: the remunerations are exempt (CGI art. 231, 1, second paragraph). */
export function withinFranchiseCeilings(receipts: { totalCents: number; servicesCents: number }): boolean {
  return receipts.totalCents <= FRANCHISE_TOTAL_CEILING_CENTS && receipts.servicesCents <= FRANCHISE_SERVICES_CEILING_CENTS
}

/**
 * Nothing to file for a year whose tax is nil: no relevé when the employer
 * expects the tax not to exceed the franchise of art. 1679 or the
 * abattement of art. 1679 A, no annual declaration when it does not (CGI
 * ann. III art. 369, 5). A computed amount due of 0 is that case.
 */
export function nothingToFile(tax: { liable: boolean; dueCents: number; known: boolean }): boolean {
  return !tax.liable || (tax.known && tax.dueCents === 0)
}

export const payrollTaxReference = (year: number) => `TS-${year}`
