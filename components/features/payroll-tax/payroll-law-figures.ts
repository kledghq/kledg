/**
 * Figures of the taxe sur les salaires shown in copy, read from the
 * parameter functions of @kledg/law for the year of the pay, never restated
 * here. Null when the law holds no rule for that year (limits not published
 * yet, for instance).
 */

import * as Pcg_1221_64 from '@kledg/law/Pcg_1221_64'
import * as Cgi_1679 from '@kledg/law/Cgi_1679'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import * as Cgi_231_a from '@kledg/law/Cgi_231_a'
import * as Securite_sociale_l136_2 from '@kledg/law/Securite_sociale_l136_2'
import { UNIT, cents, date, integer, money, textInForce, isoDate } from '@kledg/law/valeurs'
import * as Cgian3_369 from '@kledg/law/Cgian3_369'
import { percentOf4 } from '@/lib/law/numbers'

/** Rates of CGI art. 231, 1, 2 bis and 5 for the pay of `year`, in percent: normal, the two higher total rates, the overseas single rates. */
export function payrollTaxRates(year: number) {
  const rates = (territoire: Cgi_231.Territoire) => Cgi_231.taxeIndividuelle({ millesimeIn: integer(year, 'year'), territoireIn: territoire, remunerationAnnuelleIn: money(0) })
  const mainland = rates(Cgi_231.Territoire.Metropole(UNIT))
  if (!mainland.seuilsConnus) return null
  const overseas = (territoire: Cgi_231.Territoire) => {
    const r = rates(territoire)
    return r.seuilsConnus ? percentOf4(r.tauxNormal) : null
  }
  return {
    normal: percentOf4(mainland.tauxNormal),
    first: percentOf4(mainland.tauxPremierMajore),
    second: percentOf4(mainland.tauxSecondMajore),
    guadeloupeMartiniqueReunion: overseas(Cgi_231.Territoire.GuadeloupeMartiniqueReunion(UNIT)),
    guyaneMayotte: overseas(Cgi_231.Territoire.GuyaneMayotte(UNIT)),
  }
}

/** The pay accounts whose totals the page compares with the bases (PCG art. 1221-64, `Pcg_1221_64.remuneration`): staff (641), exploitant of a sole trader (644). */
export function payAccounts(): { staff: string; exploitant: string } {
  return {
    staff: String(Pcg_1221_64.remuneration({ entrepriseIndividuelleIn: false, travailDeLExploitantIn: false, choixDuCompte644In: false }).compte),
    exploitant: String(Pcg_1221_64.remuneration({ entrepriseIndividuelleIn: true, travailDeLExploitantIn: true, choixDuCompte644In: true }).compte),
  }
}

/** Thresholds of the 2501 payments (CGI ann. III art. 369, 1) for the payments of `year`. */
export function paymentFrequencyFigures(year: number) {
  // LAW-MISSING: a parameter function giving the thresholds of ann. III art. 369, 1 (4 000 € and 10 000 €); Cgian3_369.periodiciteVersements gives them whatever the tax of the year before
  const asOf = `${year}-01-01`
  if (textInForce(Cgian3_369, asOf) === null) return null
  const r = Cgian3_369.periodiciteVersements({ dateAppreciationIn: date(asOf), taxeAnneePrecedenteIn: money(0) })
  return { quarterlyFromCents: cents(r.seuilTrimestriel), monthlyAboveCents: cents(r.seuilMensuel) }
}

/** Franchise of CGI art. 1679 (`Cgi_1679.liquidation`): the yearly tax up to which nothing is due. */
export function franchiseUpToCents(year: number): number | null {
  const asOf = `${year}-12-31`
  if (!textInForce(Cgi_1679, asOf)) return null
  return cents(Cgi_1679.liquidation({ dateAppreciationIn: date(asOf), montantAnnuelIn: money(0) }).seuilFranchise)
}

/** Annual return 2502 after an event of `year` (CGI ann. III art. 369, 4): days after a transfer, months after a death (`Cgian3_369.parametresDeclarationAnnuelle`), and the latest day (`Cgian3_369.declarationAnnuelle`). */
export function annualReturnFigures(year: number) {
  const asOf = `${year}-12-31`
  if (textInForce(Cgian3_369, asOf) === null) return null
  const p = Cgian3_369.parametresDeclarationAnnuelle({ dateAppreciationIn: date(asOf) })
  const due = Cgian3_369.declarationAnnuelle({ dateAppreciationIn: date(asOf), anneeTaxeIn: integer(year), evenementIn: Cgian3_369.Evenement.Aucun(UNIT) })
  return { transferDays: Number(p.joursCession), deathMonths: Number(p.moisDeces), latestDay: isoDate(due.dateLimite) }
}

/** Least share of the receipts that open a right to deduct VAT for an employer not to be liable (CGI art. 231, 1, `Cgi_231.assujettissement`), in basis points. */
export function liabilityShareBp(asOf: string): number | null {
  if (!textInForce(Cgi_231, asOf)) return null
  const r = Cgi_231.assujettissement({ dateAppreciationIn: date(asOf), recettesTotalesIn: money(100), recettesSansDroitADeductionIn: money(0), dansLimitesFranchiseIn: false })
  return Math.round(percentOf4(r.partAssujettieMinimale) * 100)
}

/** Least deductible share of the VAT group's turnover for the exemption of CGI art. 231 A (`Cgi_231_a.exonerationMembre`), in basis points. */
export function vatGroupShareBp(asOf: string): number | null {
  if (!textInForce(Cgi_231_a, asOf)) return null
  const r = Cgi_231_a.exonerationMembre({ dateAppreciationIn: date(asOf), redevableHorsAssujettiUniqueIn: false, chiffreAffairesOuvrantDroitADeductionIn: money(100), chiffreAffairesImposableIn: money(100) })
  return Math.round(percentOf4(r.partMinimale) * 100)
}

/** Reduction of the base of the CSG on pay (CSS art. L136-2, I), in basis points, for the pay of `year`: what the base of the taxe sur les salaires leaves out. */
export function csgReductionBp(year: number): number | null {
  // LAW-MISSING: a result giving the reduction rate of CSS art. L136-2, I (1,75 %); read here from assietteCsg on a pay far below the ceiling of the reduced part
  const payCents = 1_000_000
  const asOf = `${year}-12-31`
  if (!textInForce(Securite_sociale_l136_2, asOf)) return null
  const r = Securite_sociale_l136_2.assietteCsg({ dateAppreciationIn: date(asOf), revenusAvecReductionIn: money(payCents), revenusSansReductionIn: money(0), plafondIn: money(payCents * 100) })
  return Math.round((cents(r.reduction) * 10_000) / payCents)
}
