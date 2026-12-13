/**
 * Figures of the taxe sur les salaires shown in copy, read from the
 * parameter functions of @kledg/law for the year of the pay, never restated
 * here. Null when the law holds no rule for that year (limits not published
 * yet, for instance).
 */

import { csgBase, payrollTaxAnnualReturnDueDate, payrollTaxLiabilityShare, payrollTaxPaymentFrequency, payrollTaxRates as lawPayrollTaxRates, payrollTaxReliefRules, payrollTaxVatGroupShare } from '@kledg/law'

/** Rates of CGI art. 231, 1, 2 bis and 5 for the pay of `year`, in percent: normal, the two higher total rates, the overseas single rates. */
export function payrollTaxRates(year: number) {
  const mainland = lawPayrollTaxRates({ year, territory: 'mainland' })
  if (!mainland.applicable) return null
  const overseas = (territory: 'guadeloupe_martinique_reunion' | 'guyane_mayotte') => {
    const r = lawPayrollTaxRates({ year, territory })
    return r.applicable ? r.normalRatePercent : null
  }
  return {
    normal: mainland.normalRatePercent,
    first: mainland.firstHigherRatePercent,
    second: mainland.secondHigherRatePercent,
    guadeloupeMartiniqueReunion: overseas('guadeloupe_martinique_reunion'),
    guyaneMayotte: overseas('guyane_mayotte'),
  }
}

/** Thresholds of the 2501 payments (CGI ann. III art. 369, 1) for the payments of `year`. */
export function paymentFrequencyFigures(year: number) {
  // LAW-MISSING: a parameter function giving the thresholds of ann. III art. 369, 1 (4 000 € and 10 000 €); payrollTaxPaymentFrequency gives them whatever the tax of the year before
  const r = payrollTaxPaymentFrequency({ asOf: `${year}-01-01`, previousYearTaxCents: 0 })
  return r.applicable ? { quarterlyFromCents: r.quarterlyFromCents, monthlyAboveCents: r.monthlyAboveCents } : null
}

/** Franchise of CGI art. 1679 (`payrollTaxReliefRules`): the yearly tax up to which nothing is due. */
export function franchiseUpToCents(year: number): number | null {
  const r = payrollTaxReliefRules({ asOf: `${year}-12-31` })
  return r.applicable ? r.franchiseUpToCents : null
}

/** Annual return 2502 after an event of `year` (CGI ann. III art. 369, 4): days after a transfer, months after a death, and the latest day. */
export function annualReturnFigures(year: number) {
  // LAW-MISSING: a parameter function giving the delays of ann. III art. 369, 4, b and c (sixty days, six months) and the latest day (15 January); read here from payrollTaxAnnualReturnDueDate for an event on 1 March of the year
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

/** Least share of the receipts that open a right to deduct VAT for an employer not to be liable (CGI art. 231, 1, `payrollTaxLiabilityShare`), in basis points. */
export function liabilityShareBp(asOf: string): number | null {
  const r = payrollTaxLiabilityShare({ asOf })
  return r.applicable ? Math.round(r.deductibleShareMinPercent * 100) : null
}

/** Least deductible share of the VAT group's turnover for the exemption of CGI art. 231 A (`payrollTaxVatGroupShare`), in basis points. */
export function vatGroupShareBp(asOf: string): number | null {
  const r = payrollTaxVatGroupShare({ asOf })
  return r.applicable ? Math.round(r.deductibleShareMinPercent * 100) : null
}

/** Reduction of the base of the CSG on pay (CSS art. L136-2, I), in basis points, for the pay of `year`: what the base of the taxe sur les salaires leaves out. */
export function csgReductionBp(year: number): number | null {
  // LAW-MISSING: a parameter function giving the reduction rate of CSS art. L136-2, I (1,75 %); read here from csgBase on a pay far below the ceiling of the reduced part
  const payCents = 1_000_000
  const r = csgBase({ asOf: `${year}-12-31`, payCents, ceilingCents: payCents * 100 })
  return r.applicable ? Math.round((r.reductionCents * 10_000) / payCents) : null
}
