/**
 * Figures of the group tax rules shown in copy, read from @kledg/law on the
 * closing day of the exercice. Null when the law holds no rule on that day.
 */

import * as Cgi_145 from '@kledg/law/Cgi_145'
import * as Cgi_216 from '@kledg/law/Cgi_216'
import * as Cgi_223_a from '@kledg/law/Cgi_223_a'
import * as Cgi_223_b from '@kledg/law/Cgi_223_b'
import { date, integer, money, percentOf, textInForce } from '@kledg/law/valeurs'

const bp = (percent: number) => Math.round(percent * 100)

/** Quote-part of art. 216, I on no dividends: its rates on `asOf`. */
const costShareRates = (asOf: string) =>
  Cgi_216.quotePartFraisEtCharges({ dateAppreciationIn: date(asOf), produitsDesParticipationsIn: money(0), societesDuMemeGroupeIn: false, membresDepuisPlusDUnExerciceIn: false, filialeEuropeenneEligibleIn: false })

/** Art. 223 A on `asOf`: the holding threshold and the exercices of the group, read on sample figures. */
const groupRules = (asOf: string) => {
  const d = date(asOf)
  const holding = Cgi_223_a.detentionGroupe({ dateAppreciationIn: d, titresDuCapitalIn: integer(1), titresDetenusIn: integer(0), titresDesSalariesIn: integer(0) })
  const exercices = Cgi_223_a.exercicesDuGroupe({ dateAppreciationIn: d, soumiseALImpotSurLesSocietesIn: true, ouvertureIn: d, clotureIn: d, ouvertureSocieteMereIn: d, clotureSocieteMereIn: d, exceptionDejaUtiliseeIn: false })
  return { holdingThresholdPercent: percentOf(holding.seuil), exerciceMonths: Number(exercices.dureeEnMois), otherLengthExercicesPerOption: Number(exercices.exceptionsParOption) }
}

/** Parent-subsidiary regime (CGI art. 145 and 216): capital threshold and holding years (Cgi_145.parametresRegimeSocietesMeres), quote-part de frais et charges (Cgi_216.quotePartFraisEtCharges). */
export function parentSubsidiaryFigures(asOf: string): { thresholdBp: number; holdingYears: number; costShareBp: number } | null {
  if (!textInForce(Cgi_145, asOf) || !textInForce(Cgi_216, asOf)) return null
  const thresholds = Cgi_145.parametresRegimeSocietesMeres({ dateAppreciationIn: date(asOf) })
  return { thresholdBp: bp(percentOf(thresholds.seuilCapital)), holdingYears: Number(thresholds.delaiDeConservationEnAnnees), costShareBp: bp(percentOf(costShareRates(asOf).tauxNormal)) }
}

/** Tax group (CGI art. 223 A, 223 B, 216, I, 1°): holding threshold (Cgi_223_a.detentionGroupe), quote-part within the group (Cgi_216) and deducted share of dividends between members outside the parent-subsidiary regime (Cgi_223_b.produitsDeParticipationDuGroupe). */
export function taxGroupFigures(asOf: string): { holdingThresholdBp: number; costShareBp: number; deductedBp: number } | null {
  if (!textInForce(Cgi_223_a, asOf) || !textInForce(Cgi_216, asOf) || !textInForce(Cgi_223_b, asOf)) return null
  const deduction = Cgi_223_b.produitsDeParticipationDuGroupe({ dateAppreciationIn: date(asOf), produitsIn: money(0), regimeDesSocietesMeresIn: false, versanteMembreDepuisPlusDUnExerciceIn: true })
  return { holdingThresholdBp: bp(groupRules(asOf).holdingThresholdPercent), costShareBp: bp(percentOf(costShareRates(asOf).tauxReduit)), deductedBp: bp(percentOf(deduction.tauxHorsRegimeDesSocietesMeres)) }
}

/**
 * Exercice conditions of a tax group member (CGI art. 223 A) on an exercice
 * closing on `asOf`: whether other dates than the parent's are refused (read
 * from Cgi_223_a.exercicesDuGroupe), the length of the exercices and how many
 * of another length an option period allows.
 */
export function groupExerciceConditions(asOf: string): { sameDates: boolean; months: number; otherLengthPerOption: number } | null {
  if (!textInForce(Cgi_223_a, asOf)) return null
  const rules = groupRules(asOf)
  // LAW-MISSING: a parameter function giving whether the members close on the same dates as the parent (CGI art. 223 A); read from exercicesDuGroupe on sample exercices
  const year = Number(asOf.slice(0, 4))
  const opening = `${year - 1}${asOf.slice(4)}`
  const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const twelveOpening = dayAfter(opening)
  // An exercice of one month at most: from the first day of the closing month
  const shortOpening = `${asOf.slice(0, 8)}01`
  const run = (memberOpening: string, parentOpening: string) =>
    Cgi_223_a.exercicesDuGroupe({ dateAppreciationIn: date(asOf), soumiseALImpotSurLesSocietesIn: true, ouvertureIn: date(memberOpening), clotureIn: date(asOf), ouvertureSocieteMereIn: date(parentOpening), clotureSocieteMereIn: date(asOf), exceptionDejaUtiliseeIn: true })
  const reference = run(twelveOpening, twelveOpening)
  const otherDates = run(twelveOpening, shortOpening)
  if (!reference.exerciceConforme) return null
  return { sameDates: !otherDates.exerciceConforme, months: rules.exerciceMonths, otherLengthPerOption: rules.otherLengthExercicesPerOption }
}
