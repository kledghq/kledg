/**
 * Figures of the taxe sur les salaires shown in copy, read from the
 * parameter functions of @kledg/law for the year of the pay, never restated
 * here. Null when the law holds no rule for that year (limits not published
 * yet, for instance).
 */

import { csgBase, payAccount, payrollTaxLiabilityShare, payrollTaxRates as lawPayrollTaxRates, payrollTaxReliefRules, payrollTaxVatGroupShare } from '@kledg/law'
import * as Cgian369 from '@kledg/law/Cgian3_369'
import { cents, date, integer, isoDate, money, textInForce, UNIT } from '@kledg/law/valeurs'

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

/** The pay accounts whose totals the page compares with the bases (PCG art. 1221-64, `payAccount`): staff (641), exploitant of a sole trader (644). */
export function payAccounts(): { staff: string; exploitant: string } {
  return {
    staff: payAccount({ soleTrader: false, exploitantWork: false }).account.number,
    exploitant: payAccount({ soleTrader: true, exploitantWork: true, useAccount644: true }).account.number,
  }
}

/** Thresholds of the 2501 payments (CGI ann. III art. 369, 1) for the payments of `year`. */
export function paymentFrequencyFigures(year: number) {
  // LAW-MISSING: a parameter function giving the thresholds of ann. III art. 369, 1 (4 000 € and 10 000 €); Cgian3_369.periodiciteVersements gives them whatever the tax of the year before
  const asOf = `${year}-01-01`
  if (textInForce(Cgian369, asOf) === null) return null
  const r = Cgian369.periodiciteVersements({ dateAppreciationIn: date(asOf), taxeAnneePrecedenteIn: money(0) })
  return { quarterlyFromCents: cents(r.seuilTrimestriel), monthlyAboveCents: cents(r.seuilMensuel) }
}

/** Franchise of CGI art. 1679 (`payrollTaxReliefRules`): the yearly tax up to which nothing is due. */
export function franchiseUpToCents(year: number): number | null {
  const r = payrollTaxReliefRules({ asOf: `${year}-12-31` })
  return r.applicable ? r.franchiseUpToCents : null
}

/** Annual return 2502 after an event of `year` (CGI ann. III art. 369, 4): days after a transfer, months after a death (`Cgian3_369.parametresDeclarationAnnuelle`), and the latest day (`Cgian3_369.declarationAnnuelle`). */
export function annualReturnFigures(year: number) {
  const asOf = `${year}-12-31`
  if (textInForce(Cgian369, asOf) === null) return null
  const p = Cgian369.parametresDeclarationAnnuelle({ dateAppreciationIn: date(asOf) })
  const due = Cgian369.declarationAnnuelle({ dateAppreciationIn: date(asOf), anneeTaxeIn: integer(year), evenementIn: Cgian369.Evenement.Aucun(UNIT) })
  return { transferDays: Number(p.joursCession), deathMonths: Number(p.moisDeces), latestDay: isoDate(due.dateLimite) }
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
