/**
 * Figures of the remuneration rules shown in copy (dividends, high incomes,
 * legal reserve, versement mobilité, self-employed), read from the parameter
 * functions of @kledg/law on the day they apply. Null when the law holds no
 * rule on that day.
 */

import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Cgi_200_a from '@kledg/law/Cgi_200_a'
import * as Cgi_223_sexies from '@kledg/law/Cgi_223_sexies'
import * as Cgi_224 from '@kledg/law/Cgi_224'
import * as Cgi_83 from '@kledg/law/Cgi_83'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import * as General_des_collectivites_territoriales_l2333_64 from '@kledg/law/General_des_collectivites_territoriales_l2333_64'
import * as Securite_sociale_d136_5 from '@kledg/law/Securite_sociale_d136_5'
import * as Securite_sociale_l136_3 from '@kledg/law/Securite_sociale_l136_3'
import * as Travail_l6331_48 from '@kledg/law/Travail_l6331_48'
import { date, int, money, percentOf, textInForce, UNIT, cents, integer } from '@kledg/law/valeurs'
import { bpOf } from '@/lib/law/numbers'

/** Income tax part of the flat tax (CGI art. 200 A, 1, B, 1°) and allowance on dividends at the scale (CGI art. 158, 3, 2°), in basis points. */
export function dividendFigures(asOf: string): { flatTaxBp: number; abatementBp: number } | null {
  if (!textInForce(Cgi_200_a, asOf) || !textInForce(Cgi_158, asOf)) return null
  const flat = Cgi_200_a.impositionForfaitaire({ dateAppreciationIn: date(asOf), revenusBrutsIn: money(0) })
  const abatement = Cgi_158.abattementDividendes({ dateAppreciationIn: date(asOf), dividendesIn: money(0) })
  return { flatTaxBp: Math.round(percentOf(flat.taux) * 100), abatementBp: Math.round(percentOf(abatement.tauxAbattement) * 100) }
}

/** Deduction for professional expenses on pay (CGI art. 83, 3°), in basis points. */
export function expenseDeductionBp(asOf: string): number | null {
  if (!textInForce(Cgi_83, asOf)) return null
  return Math.round(percentOf(Cgi_83.deductionForfaitaire({ dateAppreciationIn: date(asOf), revenuBrutIn: money(0) }).taux) * 100)
}

/** Share of capital, premiums and current accounts above which the dividends of a self-employed manager bear contributions (CSS L136-3, II, 2°), in basis points. */
export function selfEmployedDividendShareBp(asOf: string): number | null {
  // The threshold as a share is in CSS art. L136-3 from 28 December 2023 only (before, L131-6 gave the threshold in cents)
  if (asOf < '2023-12-28' || !textInForce(Securite_sociale_l136_3, asOf)) return null
  const r = Securite_sociale_l136_3.partDividendesAssujettie({ dateAppreciationIn: date(asOf), dividendesIn: money(0), capitalEtPrimesIn: money(0), comptesCourantsIn: money(0) })
  return Math.round(percentOf(r.fractionSeuil) * 100)
}

/** Headcount from which the versement mobilité can be owed (CGCT L2333-64, `seuilEffectif`). */
export function mobilityHeadcount(asOf: string): number | null {
  if (!textInForce(General_des_collectivites_territoriales_l2333_64, asOf)) return null
  const r = General_des_collectivites_territoriales_l2333_64.seuilEffectif({ dateAppreciationIn: date(asOf) })
  return r.applicable ? int(r.seuil) : null
}

/**
 * Reference income above which the contribution on high incomes is due, single and joint (CGI art. 223 sexies, I,
 * 1, on `asOf`), and the amount per dependant of the contribution différentielle (CGI art. 224, III, 2°) on the
 * incomes of `incomeYear`.
 */
export function highIncomeFigures(asOf: string, incomeYear: number): { singleCents: number | null; jointCents: number | null; perDependantCents: number | null } | null {
  if (!textInForce(Cgi_223_sexies, asOf)) return null
  const scale = Cgi_223_sexies.contributionHautsRevenus({ dateAppreciationIn: date(asOf), revenuFiscalDeReferenceIn: money(0), impositionCommuneIn: false, revenuAnneePrecedenteIn: money(0), revenuPenultiemeAnneeIn: money(0), passibleDeuxAnneesPrecedentesIn: false })
  const incomeDay = `${incomeYear}-12-31`
  const differential = textInForce(Cgi_224, incomeDay) ? Cgi_224.contributionDifferentielle({ dateAppreciationIn: date(incomeDay), revenuFiscalDeReferenceIn: money(100), elementsExclusIn: money(0), impositionCommuneIn: false, personnesAChargeIn: integer(0), impotSurLeRevenuIn: money(0), avantagesReintegresIn: money(0), impositionsRetrancheesIn: money(0), prelevementsLiberatoiresIn: money(0) }) : null
  return { singleCents: cents(scale.premierSeuilPersonneSeule), jointCents: cents(scale.premierSeuilImpositionCommune), perDependantCents: differential ? cents(differential.majorationParPersonneACharge) : null }
}

/** Legal reserve of C. com. L232-10: share of the profit set aside and share of the capital it stops at, in basis points. */
export function legalReserveFigures(asOf: string): { profitShareBp: number; capitalShareBp: number } | null {
  if (!textInForce(Ccom_l232_10, asOf)) return null
  const r = Ccom_l232_10.reserveLegale({ dateAppreciationIn: date(asOf), societeSoumiseIn: true, beneficeIn: money(0), pertesAnterieuresIn: money(0), reserveLegaleIn: money(0), capitalSocialIn: money(0) })
  return { profitShareBp: Math.round(percentOf(r.fractionDuBenefice) * 100), capitalShareBp: Math.round(percentOf(r.fractionDuCapital) * 100) }
}

/**
 * Abatement of the single base of a self-employed manager (CSS L136-3, III), in basis points: the rate of
 * L136-3 (`tauxAbattement`), read on an income of one ceiling of the year (`ceilingCents`); null when it does not
 * apply.
 */
export function selfEmployedAbatementBp(asOf: string, ceilingCents: number): number | null {
  if (ceilingCents <= 0 || !textInForce(Securite_sociale_l136_3, asOf)) return null
  const pass = money(ceilingCents)
  // LAW-IN-KLEDG: the bounds of the abatement of CSS D136-5 fed into the base of L136-3, III.
  const bounds = Securite_sociale_d136_5.bornesAbattement({ dateAppreciationIn: date(asOf), plafondIn: pass })
  const r = Securite_sociale_l136_3.assietteContribution({ dateAppreciationIn: date(asOf), montantIn: pass, plancherIn: bounds.plancher, plafondAbattementIn: bounds.plafondAbattement })
  return r.abattementApplicable ? bpOf(r.tauxAbattement) : null
}

/**
 * Training contribution rate of a self-employed manager (Code du travail L6331-48) for each kind, in basis points of
 * the ceiling; null when the law holds no rule on `asOf`.
 */
export function tnsTrainingRatesBp(asOf: string): { trade: number; trade_with_spouse: number; craft: number } | null {
  if (!textInForce(Travail_l6331_48, asOf)) return null
  const r = Travail_l6331_48.contributionFormation({ dateAppreciationIn: date(asOf), categorieIn: Travail_l6331_48.Categorie.Artisan(UNIT), conjointCollaborateurIn: false, plafondIn: money(0) })
  return { trade: bpOf(r.tauxAutres), trade_with_spouse: bpOf(r.tauxConjointCollaborateur), craft: bpOf(r.tauxArtisan) }
}
