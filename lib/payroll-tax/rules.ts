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
 *   les mesures d'allègement" (notice 2502, C.4), never refunded. For the
 *   years whose form @kledg/law holds (`payrollTax2502`, 2025 and 2026), every
 *   line from the bases is the law's; for the others, the lines are computed
 *   here at the rates, franchise, décote and abattement of the year (also
 *   from @kledg/law).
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
  franchiseEligibility,
  pcgAccount,
  pcgAccountBefore2025,
  payrollTaxAnnualReturnDueDate,
  payrollTaxAssociationAbatement,
  payrollTaxAssociationAbatementAmount,
  payrollTaxLiability,
  csgBase,
  payrollTaxOnEmployee,
  payrollTaxPaymentDueDate,
  payrollTaxPaymentFrequency,
  payrollTaxRates as lawPayrollTaxRates,
  payrollTaxRelief,
  payrollTaxReleve,
  payrollTaxExemption,
  payrollTaxReliefRules,
  payrollTaxStatementRequired,
  payrollTaxThresholds,
  payrollTaxVatGroupExemption,
  payrollTax2502,
  payrollTaxFilingExemption,
  type LawSource,
} from '@kledg/law'
import { ValidationError } from '@/lib/accounting/errors'
import { PAYROLL_TAX_EXEMPT_LABELS, type PayrollTaxExemptKind } from './schemas'

export interface PayrollTaxYearRules {
  /** Year of the remunerations. */
  year: number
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
  const abatement = payrollTaxAssociationAbatementAmount({ year })
  if (!thresholds.applicable || !abatement.applicable) return null
  return {
    year,
    lowerCents: thresholds.lowerCents,
    upperCents: thresholds.upperCents,
    associationAbatementCents: abatement.abatementCents,
    sources: [...thresholds.sources, ...abatement.sources],
  }
}

/** Where the employer is established: mainland, or an overseas department with its own single rate (art. 231, 5). */
export const PAYROLL_TAX_TERRITORIES = ['mainland', 'guadeloupe_martinique_reunion', 'guyane_mayotte'] as const
export type PayrollTaxTerritory = (typeof PAYROLL_TAX_TERRITORIES)[number]

/**
 * The rates of the lines of the 2502, in hundredths of a percent: on all
 * the pay (A: 4,25 %, or 2,95 % and 2,55 % overseas), more on the pay
 * between the limits (A1: 4,25 % more, the 8,50 % rate) and above the upper
 * limit (A2: 9,35 % more, the 13,60 % rate), from @kledg/law
 * (`payrollTaxRates`). Overseas the bases A1 and A2 are nil (art. 231, 5:
 * `payrollTaxOnEmployee` puts all the pay in the base of the single rate),
 * so their increments are 0. Null for a year whose limits are not held.
 */
export function payrollTaxRates(year: number, territory: PayrollTaxTerritory): { base: number; first: number; second: number } | null {
  const law = lawPayrollTaxRates({ year, territory })
  if (!law.applicable) return null
  const hundredths = (percent: number) => Math.round(percent * 100)
  const base = hundredths(law.normalRatePercent)
  // No higher rates overseas (art. 231, 2 bis, second alinéa): the law says whether they apply to the territory
  if (!law.higherRatesApply) return { base, first: 0, second: 0 }
  return { base, first: hundredths(law.firstHigherRatePercent) - base, second: hundredths(law.secondHigherRatePercent) - base }
}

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

/**
 * Liable for the pay of `year` when the turnover subject to VAT of the year
 * before is under 90 %, i.e. the share without a right to deduct is above
 * 10 % (CGI art. 231, 1, @kledg/law `payrollTaxLiability`); null when no
 * version of the article is held for the year.
 */
export function isLiable(year: number, nonDeductibleCents: number, totalCents: number): boolean | null {
  if (totalCents <= 0) return false
  const law = payrollTaxLiability({ asOf: `${year}-12-31`, totalReceiptsCents: totalCents, nonDeductibleReceiptsCents: Math.min(Math.max(nonDeductibleCents, 0), totalCents), withinVatFranchise: false })
  return law.applicable ? law.liable : null
}

/** Lines D0, D1, D2 and G of the 2502 from the bases A, A1 and A2 (rounded to the euro), at the rates of payrollTaxRates. */
export function lineTaxes(A: number, A1: number, A2: number, rates: { base: number; first: number; second: number }): { d0: number; d1: number; d2: number; gross: number } {
  const d0 = taxOf(A, rates.base)
  const d1 = taxOf(A1, rates.first)
  const d2 = taxOf(A2, rates.second)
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
  /**
   * Lines 18 to 23 of the 2502 (millésimes @kledg/law holds): line 18 the instalments paid, line 20 the balance to pay,
   * line 21 the surplus, lines 22, 22 bis and 23 its use when the employer gave it (`fullyAllocated`: 22 and 22 bis not
   * both, and with 23 they make line 21). Cents rounded to the euro. Null for another year.
   */
  balance: {
    instalmentsPaidCents: number
    toPayCents: number
    surplusCents: number
    surplusUse: { refundCents: number; imputationCents: number; carryForwardCents: number; fullyAllocated: boolean } | null
  } | null
}

/** How the employer uses the surplus of line 21 of the 2502: refund (22), imputation on a later due date (22 bis), carried to the 2501 of next year (23). */
export interface PayrollTaxSurplusUse {
  refundCents?: number
  imputationCents?: number
  carryForwardCents?: number
}

// Kledg applies one rapport to all the pay: the distinct sectors of activity of BOI-TPS-TS-20-30 § 190 and § 200
// (@kledg/law payrollTaxSectorBase) need the pay and the receipts of each sector, which neither the books nor the
// payslips hold, and give a base where the 2502 applies the rapport to the tax.
export function computePayrollTax(input: {
  rules: PayrollTaxYearRules
  employeeBasesCents: readonly number[]
  ratioPercent: number
  association: boolean
  territory?: PayrollTaxTerritory
  /** Line 18: the instalments of the year paid (relevés 2501) and the surplus carried from the year before. */
  instalmentsPaidCents?: number
  /** Lines 22 to 23: the use of the surplus, as the employer chose it. */
  surplus?: PayrollTaxSurplusUse | null
}): PayrollTaxComputation {
  const year = input.rules.year
  const territory = input.territory ?? 'mainland'
  const rates = payrollTaxRates(year, territory)
  if (!rates) throw new Error(`No rates of the taxe sur les salaires held for ${year}`)
  // Each employee's pay split between the brackets by @kledg/law (`payrollTaxOnEmployee`; no higher brackets overseas, art. 231, 2 bis):
  // A is all the pay, A1 the part between the limits, A2 the part above.
  let base = 0
  let first = 0
  let second = 0
  for (const raw of input.employeeBasesCents) {
    const pay = Math.max(raw, 0)
    if (pay === 0) continue
    const law = payrollTaxOnEmployee({ year, annualPayCents: pay, territory })
    if (!law.applicable) throw new Error(`No rule of CGI art. 231 held for ${year}`)
    base += pay
    first += law.firstHigherBaseCents
    second += law.secondHigherBaseCents
  }
  // The 2502 of the year when @kledg/law holds its form: every line from the bases, which it rounds to the euro.
  const form = payrollTax2502({
    millesime: year,
    ...(territory === 'mainland' ? { baseACents: base, baseA1Cents: first, baseA2Cents: second } : territory === 'guadeloupe_martinique_reunion' ? { baseBCents: base } : { baseCCents: base }),
    taxablePercent: input.ratioPercent,
    article1679AEmployer: input.association,
    instalmentsPaidCents: Math.max(input.instalmentsPaidCents ?? 0, 0),
    ...(input.surplus
      ? { surplus: { refundCents: Math.max(input.surplus.refundCents ?? 0, 0), imputationCents: Math.max(input.surplus.imputationCents ?? 0, 0), carryForwardCents: Math.max(input.surplus.carryForwardCents ?? 0, 0) } }
      : {}),
  })
  if (form.available) {
    const euros = (n: number) => n * 100
    // Line J (franchise) takes the whole tax of line I; a nil tax is within the franchise too.
    const franchise = form.lineJ > 0 || form.lineI === 0
    // The bases as the form takes them, rounded to the euro: A, A1, A2 in mainland France, B or C overseas
    const formBase = territory === 'mainland' ? form.lineA : territory === 'guadeloupe_martinique_reunion' ? form.lineB : form.lineC
    return {
      baseCents: euros(formBase),
      firstBracketCents: euros(form.lineA1),
      secondBracketCents: euros(form.lineA2),
      baseRateHundredths: rates.base,
      taxBaseCents: euros(form.lineD0 + form.lineE + form.lineF),
      taxFirstCents: euros(form.lineD1),
      taxSecondCents: euros(form.lineD2),
      grossCents: euros(form.lineG),
      ratioPercent: input.ratioPercent,
      afterRatioCents: euros(form.lineI),
      franchise,
      decoteCents: euros(franchise ? form.lineJ : form.lineK),
      afterDecoteCents: euros(form.lineI - form.lineJ - form.lineK),
      abatementCents: euros(form.lineL),
      dueCents: euros(form.lineM),
      balance: {
        instalmentsPaidCents: euros(form.lineN),
        toPayCents: euros(form.lineP),
        surplusCents: euros(form.lineQ),
        surplusUse: form.surplus
          ? { refundCents: euros(form.surplus.line22), imputationCents: euros(form.surplus.line22bis), carryForwardCents: euros(form.surplus.line23), fullyAllocated: form.surplus.fullyAllocated }
          : null,
      },
    }
  }
  // A year whose 2502 @kledg/law does not hold: the lines of the notice (section C) at the rates of the year.
  // LAW-MISSING: the lines of the 2502-SD of a millésime other than 2025 and 2026 (bases rounded, each line rounded, rapport applied), notice 2502-SD section C (payrollTax2502 holds those two)
  const A = roundEuro(base)
  const A1 = roundEuro(first)
  const A2 = roundEuro(second)
  const { d0, d1, d2, gross } = lineTaxes(A, A1, A2, rates)
  const afterRatio = roundEuro(Number((BigInt(gross) * BigInt(input.ratioPercent) * BigInt(2) + BigInt(100)) / BigInt(200)))
  // Franchise and décote of art. 1679 (@kledg/law `payrollTaxRelief`), the décote rounded to the euro as the 2502 does
  const relief = payrollTaxRelief({ asOf: `${year}-12-31`, annualTaxCents: afterRatio })
  if (!relief.applicable) throw new Error(`No rule of CGI art. 1679 held for ${year}`)
  const franchise = relief.franchise
  const decote = franchise ? afterRatio : roundEuro(relief.decoteCents)
  const afterDecote = Math.max(afterRatio - decote, 0)
  // The abattement of art. 1679 A after franchise and décote (@kledg/law `payrollTaxAssociationAbatement`)
  const abated = payrollTaxAssociationAbatement({ year, taxCents: afterDecote })
  if (input.association && !abated.applicable) throw new Error(`No rule of CGI art. 1679 A held for ${year}`)
  const abatement = input.association && abated.applicable ? afterDecote - abated.dueCents : 0
  return {
    baseCents: A,
    firstBracketCents: A1,
    secondBracketCents: A2,
    baseRateHundredths: rates.base,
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
    balance: null,
  }
}

/**
 * The part of an employee's annual pay `payCents` of `year` that is exempt (CGI art. 231 bis D, N, R, S, U, V, from
 * @kledg/law `payrollTaxExemption`, read on 31 December): the sums the employer qualified, each kind for the whole
 * sum, never more than the pay. Throws a French error when the law holds no version of an article for the year.
 */
export function exemptPayOf(year: number, payCents: number, exemptions: ReadonlyArray<{ kind: PayrollTaxExemptKind; payCents: number }>): number {
  let exempt = 0
  for (const e of exemptions) {
    if (e.payCents <= 0) continue
    const law = payrollTaxExemption({ asOf: `${year}-12-31`, payCents: e.payCents, kind: e.kind })
    if (!law.applicable) throw new ValidationError(`Exonération de taxe sur les salaires non connue de Kledg pour ${year}\u00a0: ${PAYROLL_TAX_EXEMPT_LABELS[e.kind]}.`)
    exempt += law.exemptCents
  }
  return Math.min(exempt, Math.max(payCents, 0))
}

export type PayrollTaxFrequency = 'monthly' | 'quarterly' | 'annual'

/** Frequency of the relevés 2501 of `year` from the tax of the year before (ann. III art. 369, 1, @kledg/law `payrollTaxPaymentFrequency`). */
export function frequencyOf(year: number, previousYearTaxCents: number): PayrollTaxFrequency {
  const law = payrollTaxPaymentFrequency({ asOf: `${year}-01-01`, previousYearTaxCents: Math.max(previousYearTaxCents, 0) })
  if (!law.applicable) throw new Error(`No rule of CGI ann. III art. 369 held for ${year}`)
  return law.frequency
}

/** The day a relevé of the period ending on `periodEnd` is due: the 15th day after it (ann. III art. 369, 1, @kledg/law `payrollTaxPaymentDueDate`). */
function releveDueDate(periodEnd: string): string {
  const law = payrollTaxPaymentDueDate({ asOf: periodEnd, periodEnd })
  if (!law.applicable) throw new Error(`No rule of CGI ann. III art. 369 held on ${periodEnd}`)
  return law.dueDate
}

/** A transfer or an end of business (ann. III art. 369, 4, b) or the death of the employer (4, c) during the year, and its day. */
export interface PayrollTaxEvent {
  kind: 'transfer_or_end' | 'death'
  date: string
}

/**
 * Days of the relevés 2501 of a year ("dans les quinze premiers jours" of
 * the next month or quarter). Which periods carry a relevé is the law's
 * (ann. III art. 369, 2 and 4, @kledg/law `payrollTaxStatementRequired`, as
 * the administration admits it, BOI-TPS-TS-40 § 260 and § 270): none for
 * the annual payment, none for December or Q4, none for a period ending on
 * or after a transfer, an end of business or a death in the year (the
 * annual return, due early, settles it).
 */
export function releveDates(year: number, frequency: PayrollTaxFrequency, event?: PayrollTaxEvent | null): Array<{ key: string; period: string; date: string }> {
  const pad = (n: number) => String(n).padStart(2, '0')
  const ends = (month: number) => `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`
  // An event of another year does not concern the relevés of this one
  const inYear = event && event.date.slice(0, 4) === String(year) ? event : null
  const periods =
    frequency === 'monthly'
      ? Array.from({ length: 12 }, (_, i) => ({ key: `${year}-${pad(i + 1)}`, end: ends(i + 1) }))
      : frequency === 'quarterly'
        ? [1, 2, 3, 4].map((q) => ({ key: `${year}-T${q}`, end: ends(q * 3) }))
        : []
  return periods
    .filter(({ end }) => {
      const law = payrollTaxStatementRequired({ asOf: end, frequency, periodEnd: end, ...(inYear ? { event: inYear } : {}) })
      if (!law.applicable) throw new Error(`No rule of CGI ann. III art. 369 held on ${end}`)
      return law.admitted
    })
    .map(({ key, end }) => ({ key, period: key, date: releveDueDate(end) }))
}

/**
 * The annual declaration 2502 of the remunerations of `year`: 15 January of
 * the following year (CGI ann. III art. 369, 3). After a transfer or an end
 * of business in the year it is due within sixty days, after the death of
 * the employer within six months, and by 15 January of the following year
 * at the latest (art. 369, 4, b and c). `extendedDate`: the day the
 * administration admits instead (BOI-TPS-TS-40, § 50 and § 280), 31 January
 * of the following year, or the sixty days or six months when they end
 * before; null when it is not later than the legal day, or before the
 * publication of 24 June 2020. Both days are the Catala rules of
 * @kledg/law (`payrollTaxAnnualReturnDueDate`).
 */
export function annualDeclarationDate(year: number, event?: PayrollTaxEvent | null): { date: string; extendedDate: string | null; early: boolean } {
  const early = event !== null && event !== undefined && event.date.slice(0, 4) === String(year)
  const due = early ? payrollTaxAnnualReturnDueDate({ asOf: event.date, year, event }) : payrollTaxAnnualReturnDueDate({ asOf: `${year}-12-31`, year })
  if (!due.applicable) throw new Error(`No rule of CGI ann. III art. 369 held for ${year}`)
  const extendedDate = due.admittedDueDate !== null && due.admittedDueDate > due.dueDate ? due.admittedDueDate : null
  return { date: due.dueDate, extendedDate, early }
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
 * A receipt from a sale of goods for the services ceiling (CGI art. 293 B, I, 2°): an account of 70 whose label in the
 * list of PCG art. 1121-1 says it sells goods (@kledg/law pcgAccount salesNature, read for `asOf`; the list of the 2019
 * consolidation, pcgAccountBefore2025, for the years before 2025): 701 to 703 and 707, and their rebates 7091, 7092 and
 * 7097. An account the label does not settle (70, 708 and 7098 "by operation"), an account outside 70, or a year no list
 * is held for (before 2019), counts as services: a company is never shown exempt by mistake.
 */
// 7093 is not in the list of PCG art. 1121-1: Kledg reads it as the rebates of 703 (products sold), as 7091 and 7092 follow 701 and 702
const KLEDG_GOODS_REBATE_ROOTS = ['7093']
function isSaleOfGoods(code: string, asOf: string): boolean {
  if (KLEDG_GOODS_REBATE_ROOTS.some((root) => code.startsWith(root))) return true
  const listed = pcgAccount(code, asOf)
  const law = listed.applicable ? listed : pcgAccountBefore2025(code, asOf)
  return law.applicable && law.salesNature === 'goods'
}

/**
 * Receipts of a year as art. 231, 1 reads them: the credit balance of the
 * class 7 accounts, reversals (78) and transfers (79) left out, and the part
 * that is not a sale of goods (isSaleOfGoods, read on `asOf`, the last day
 * of that year), compared with the services ceiling.
 */
export function receiptsOf(accounts: ReadonlyArray<{ code: string; totalCents: number }>, asOf: string): { totalCents: number; servicesCents: number } {
  let totalCents = 0
  let servicesCents = 0
  for (const a of accounts) {
    if (!/^7[0-7]/.test(a.code)) continue
    totalCents += a.totalCents
    if (!isSaleOfGoods(a.code, asOf)) servicesCents += a.totalCents
  }
  return { totalCents: Math.max(totalCents, 0), servicesCents: Math.max(servicesCents, 0) }
}

/**
 * The VAT franchise ceilings the receipts of the year before are compared
 * with for the pay of `year` (CGI art. 231, 1, second paragraph: art. 293
 * B, I; CIBS art. L233-9 from 2027), from @kledg/law (`franchiseEligibility`,
 * previous-year ceilings): 85 000 € in all and 37 500 € of services
 * (other than sales to eat on the premises, catering and lodging). The
 * higher ceilings of lawyers, authors and performers (293 B, I bis; CIBS
 * L233-10) are not applied: the cautious reading. Null before the first
 * version held (1 March 2025).
 */
export function franchiseCeilingsForPay(year: number): { totalCents: number; servicesCents: number } | null {
  const zero = { allCents: 0, servicesCents: 0 }
  const law = franchiseEligibility({ asOf: `${year}-12-31`, activity: 'general', previousYear: zero, currentYear: zero })
  return law.applicable ? { totalCents: law.mainCeiling.previousYearCents, servicesCents: law.secondaryCeiling.previousYearCents } : null
}

/**
 * The receipts of the year before do not exceed the franchise ceilings: the
 * remunerations of `year` are exempt (CGI art. 231, 1, second paragraph).
 * False when Kledg holds no ceilings for the year: never exempt by mistake.
 */
export function withinFranchiseCeilings(year: number, receipts: { totalCents: number; servicesCents: number }): boolean {
  const ceilings = franchiseCeilingsForPay(year)
  return ceilings !== null && receipts.totalCents <= ceilings.totalCents && receipts.servicesCents <= ceilings.servicesCents
}

/**
 * Franchise and limit of the décote of art. 1679 on `asOf`, from @kledg/law
 * (`payrollTaxReliefRules`). Null when the law holds no version that day.
 */
export function reliefAmounts(asOf: string): { franchiseCents: number; decoteLimitCents: number; url: string } | null {
  const law = payrollTaxReliefRules({ asOf })
  return law.applicable ? { franchiseCents: law.franchiseUpToCents, decoteLimitCents: law.decoteUpToCents, url: law.sources[0].url } : null
}

/**
 * The reduction of the base of the CSG on pay (CSS art. L136-2, I), in
 * percent, for the pay of `year`: what the base of the taxe sur les salaires
 * leaves out. Null when the law holds no version.
 */
export function csgReductionPercent(year: number): number | null {
  // LAW-MISSING: a parameter function giving the reduction rate of CSS art. L136-2, I (1,75 %); read here from csgBase on a pay far below the ceiling of the reduced part
  const payCents = 1_000_000
  const law = csgBase({ asOf: `${year}-12-31`, payCents, ceilingCents: payCents * 100 })
  return law.applicable ? Math.round((law.reductionCents * 10_000) / payCents) / 100 : null
}

/**
 * Nothing to file for a year (CGI ann. III art. 369, 5, @kledg/law
 * `payrollTaxFilingExemption`): no relevé when the tax the employer expects
 * does not exceed the franchise of art. 1679 or, for an association, the
 * abattement of art. 1679 A; no annual declaration when the tax of the year
 * does not. `annualTaxCents` is the tax of the year after the rapport, before
 * franchise, décote and abattement (line of the 2502 the franchise is read
 * on); null when not known (rows saved before it), then the deadlines are
 * shown. Nothing to file either when the employer is not liable.
 */
export function nothingToFile(tax: { year: number; liable: boolean; known: boolean; annualTaxCents: number | null; association: boolean }): boolean {
  if (!tax.liable) return true
  if (!tax.known || tax.annualTaxCents === null) return false
  const asOf = `${tax.year}-12-31`
  const relief = reliefAmounts(asOf)
  const rules = payrollTaxYearRules(tax.year)
  if (!relief || (tax.association && !rules)) return false
  const law = payrollTaxFilingExemption({
    asOf,
    annualTaxCents: Math.max(tax.annualTaxCents, 0),
    franchiseCents: relief.franchiseCents,
    abatementCents: tax.association && rules ? rules.associationAbatementCents : undefined,
  })
  return law.applicable && law.exempt
}

export const payrollTaxReference = (year: number) => `TS-${year}`

/** The months of a relevé period: `2026-03` one month, `2026-T1` the three months of the quarter. */
export function monthsOfPeriod(period: string): string[] {
  const quarter = /^(\d{4})-T([1-4])$/.exec(period)
  if (!quarter) return [period]
  const first = (Number(quarter[2]) - 1) * 3 + 1
  return [0, 1, 2].map((i) => `${quarter[1]}-${String(first + i).padStart(2, '0')}`)
}

export interface ReleveAmount {
  key: string
  period: string
  date: string
  /** Bases of the period from the payslips of Kledg, all employees. */
  baseCents: number
  /** Tax of the period after the rapport, rounded to the euro: what the relevé 2501 pays. */
  taxCents: number
}

/**
 * The tax each relevé 2501 of the year pays, from the bases of the payslips of each employee by month: the tax of
 * the period is that of the pay of the period with the limits of the brackets brought to the twelfths of the months
 * of the period (CGI ann. II art. 142, @kledg/law `payrollTaxReleve`, 1 month or 3), each employee apart, times the
 * rapport d'assujettissement, rounded to the euro.
 */
export function releveAmounts(input: {
  year: number
  frequency: PayrollTaxFrequency
  territory: PayrollTaxTerritory
  ratioPercent: number
  /** Base of each employee by month (yyyy-mm), from the payslips. */
  monthlyBases: ReadonlyArray<Readonly<Record<string, number>>>
  event?: PayrollTaxEvent | null
}): ReleveAmount[] {
  const periods = releveDates(input.year, input.frequency, input.event)
  return periods.map((p) => {
    const months = monthsOfPeriod(p.period)
    const periodEnd = months[months.length - 1]
    const asOf = `${periodEnd}-${String(new Date(Date.UTC(input.year, Number(periodEnd.slice(5)), 0)).getUTCDate()).padStart(2, '0')}`
    let baseCents = 0
    let taxCents = 0
    for (const bases of input.monthlyBases) {
      const pay = months.reduce((s, m) => s + Math.max(bases[m] ?? 0, 0), 0)
      if (pay === 0) continue
      const law = payrollTaxReleve({ asOf, year: input.year, payCents: pay, months: months.length, territory: input.territory })
      if (!law.applicable) throw new Error(`No rule of CGI ann. II art. 142 held for ${input.year}`)
      baseCents += pay
      taxCents += law.taxCents
    }
    return { key: p.key, period: p.period, date: p.date, baseCents, taxCents: roundEuro(Number((BigInt(taxCents) * BigInt(input.ratioPercent) * BigInt(2) + BigInt(100)) / BigInt(200))) }
  })
}
