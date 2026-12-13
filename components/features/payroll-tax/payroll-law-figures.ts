/**
 * Figures of the taxe sur les salaires shown in copy, read from @kledg/law
 * for the year of the pay: rates and thresholds found by asking the law
 * functions, never restated here. Null when the law holds no rule for that
 * year (limits not published yet, for instance).
 */

import { csgBase, payrollTaxAnnualReturnDueDate, payrollTaxLiability, payrollTaxOnEmployee, payrollTaxPaymentFrequency, payrollTaxRelief, payrollTaxThresholds, payrollTaxVatGroupExemption, type PayrollTaxTerritory } from '@kledg/law'
import { largestWhere } from '@/components/features/corporate-tax/is-law-figures'

const BP = 10_000
const STEP_CENTS = 10_000

/** Rate of a bracket in percent, to the hundredth, from the tax of two pays inside it. */
function marginalPercent(year: number, fromCents: number, territory: PayrollTaxTerritory = 'mainland'): number | null {
  const a = payrollTaxOnEmployee({ year, annualPayCents: fromCents, territory })
  const b = payrollTaxOnEmployee({ year, annualPayCents: fromCents + STEP_CENTS, territory })
  if (!a.applicable || !b.applicable) return null
  return Math.round(((b.taxCents - a.taxCents) * BP) / STEP_CENTS) / 100
}

/** Rates of CGI art. 231, 1, 2 bis and 5 for the pay of `year`, in percent: normal, the two higher total rates, the overseas single rates. */
export function payrollTaxRates(year: number) {
  const limits = payrollTaxThresholds({ year })
  if (!limits.applicable) return null
  const normal = marginalPercent(year, 0)
  const first = marginalPercent(year, limits.lowerCents)
  const second = marginalPercent(year, limits.upperCents)
  const overseas = (territory: PayrollTaxTerritory) => {
    const r = payrollTaxOnEmployee({ year, annualPayCents: limits.upperCents * 2, territory })
    return r.applicable ? r.normalRatePercent : null
  }
  if (normal === null || first === null || second === null) return null
  return { normal, first, second, guadeloupeMartiniqueReunion: overseas('guadeloupe_martinique_reunion'), guyaneMayotte: overseas('guyane_mayotte') }
}

/** Thresholds of the 2501 payments (CGI ann. III art. 369, 1) for the payments of `year`. */
export function paymentFrequencyFigures(year: number) {
  const r = payrollTaxPaymentFrequency({ asOf: `${year}-01-01`, previousYearTaxCents: 0 })
  return r.applicable ? { quarterlyFromCents: r.quarterlyFromCents, monthlyAboveCents: r.monthlyAboveCents } : null
}

/** Franchise of CGI art. 1679: the yearly tax up to which nothing is due. */
export function franchiseUpToCents(year: number): number | null {
  const asOf = `${year}-12-31`
  return largestWhere(1_000_000_000, (tax) => {
    const r = payrollTaxRelief({ asOf, annualTaxCents: tax })
    return r.applicable && r.franchise
  })
}

/** Annual return 2502 after an event of `year` (CGI ann. III art. 369, 4): days after a transfer, months after a death, and the latest day. */
export function annualReturnFigures(year: number) {
  const asOf = `${year}-12-31`
  const eventDay = `${year}-03-01`
  const normal = payrollTaxAnnualReturnDueDate({ asOf, year })
  const transfer = payrollTaxAnnualReturnDueDate({ asOf, year, event: { kind: 'transfer_or_end', date: eventDay } })
  const death = payrollTaxAnnualReturnDueDate({ asOf, year, event: { kind: 'death', date: eventDay } })
  if (!normal.applicable || !transfer.applicable || !death.applicable) return null
  const days = Math.round((Date.parse(transfer.dueDate) - Date.parse(eventDay)) / 86_400_000)
  const [ey, em] = eventDay.split('-').map(Number)
  const [dy, dm] = death.dueDate.split('-').map(Number)
  return { transferDays: days, deathMonths: (dy - ey) * 12 + (dm - em), latestDay: normal.dueDate }
}

/** Least share of the receipts that open a right to deduct VAT for an employer not to be liable (CGI art. 231, 1), in basis points. */
export function liabilityShareBp(asOf: string): number | null {
  const notLiable = largestWhere(BP, (nonDeductible) => {
    const r = payrollTaxLiability({ asOf, totalReceiptsCents: BP * 100, nonDeductibleReceiptsCents: nonDeductible * 100, withinVatFranchise: false })
    return r.applicable && !r.liable
  })
  return notLiable === null ? null : BP - notLiable
}

/** Least deductible share of the VAT group's turnover for the exemption of CGI art. 231 A, in basis points. */
export function vatGroupShareBp(asOf: string): number | null {
  const notExempt = largestWhere(BP, (deductible) => {
    const r = payrollTaxVatGroupExemption({ asOf, liableOnItsOwn: false, deductibleTurnoverCents: deductible * 100, taxableTurnoverCents: BP * 100 })
    return r.applicable && !r.exempt
  })
  return notExempt === null || notExempt >= BP ? null : notExempt + 1
}

/** Reduction of the base of the CSG on pay (CSS art. L136-2, I), in basis points, for the pay of `year`: what the base of the taxe sur les salaires leaves out. */
export function csgReductionBp(year: number): number | null {
  const payCents = 1_000_000
  // A pay far below the ceiling of the reduced part: the reduction is its plain rate
  const r = csgBase({ asOf: `${year}-12-31`, payCents, ceilingCents: payCents * 100 })
  return r.applicable ? Math.round((r.reductionCents * BP) / payCents) : null
}
