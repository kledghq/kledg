/**
 * Cotisation foncière des entreprises (CFE) of a calendar year: what Kledg
 * can say without the rental value of the premises (CGI art. 1467) nor the
 * rate voted by the commune, which only the avis d'imposition gives. Pure,
 * amounts in integer cents.
 *
 * - Due each year by whoever carries on a non salaried professional
 *   activity on 1 January (CGI art. 1447).
 * - Not due the year of creation; the base is halved the year after
 *   (CGI art. 1478, II). The initial declaration 1447-C-SD is filed by
 *   31 December of the year of creation (CGI art. 1477, II).
 * - Cotisation minimum on a base the commune sets within the limits of a
 *   table of six bands of turnover (CGI art. 1647 D, I, 1); no cotisation
 *   minimum when the turnover of the reference period (the year N-2, CGI
 *   art. 1467 A), brought to twelve months, is 5 000 € or less. The band,
 *   its limits and the exemption are the Catala rule of @kledg/law
 *   (`Cgi_1647_d.baseMinimum`); the base itself is voted by the commune and stays
 *   unknown to Kledg.
 * - Acompte of 50 % of the CFE of the year before when that CFE reached
 *   3 000 €, payable on 31 May and paid by 15 June; the balance is payable
 *   from 1 December (CGI art. 1679 quinquies) and its payment deadline is
 *   15 December (BOI-IF-CFE-40-10 §110, law-missing.ts cfePaymentDeadlines).
 *   The monthly payment option is not covered.
 *
 * Server side only (imports @kledg/law).
 */

import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { UNIT, absent, cents, date, decimalOf, int, integer, isoDate, money, present, textInForce } from '@kledg/law/valeurs'
import * as Cgi_1467_a from '@kledg/law/Cgi_1467_a'
import * as Cgi_1478 from '@kledg/law/Cgi_1478'
import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import { textSource } from '@/lib/law/text-source'
import { heldScope } from '@/lib/law/held'
import { listed } from '@/lib/accounting/pcg-labels'

// PCG art. 1214-44 and the list of accounts: the CET (CFE) is charged to 63511, credited to 447.
const CET_ACCOUNTS = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.ContributionEconomiqueTerritoriale(UNIT) })
const CET_CHARGE = listed(CET_ACCOUNTS.compteDeCharge)
const CET_PAYABLE = listed(CET_ACCOUNTS.compteCredite)
export const CFE_CHARGE_ACCOUNT = { code: CET_CHARGE.number, label: CET_CHARGE.label }
export const CFE_PAYABLE_ACCOUNT = { code: CET_PAYABLE.number, label: CET_PAYABLE.label }

export type CfeYearSituation =
  /** No CFE: the year the company was created (CGI art. 1478, II). */
  | 'creation-year'
  /** First year of imposition: the base is halved (CGI art. 1478, II). */
  | 'half-base'
  | 'normal'
  /** The foundation date is not known. */
  | 'unknown'

/** CGI art. 1478, II (@kledg/law `Cgi_1478.situationAnnee`) for `year` and a company founded in `foundationYear`; null without a version for the year. */
function yearSituationLaw(year: number, foundationYear: number) {
  const yearStart = `${year}-01-01`
  return textInForce(Cgi_1478, yearStart) ? Cgi_1478.situationAnnee({ dateAppreciationIn: date(yearStart), anneeCreationIn: integer(foundationYear, 'creationYear') }) : null
}

/**
 * The year whose turnover places a company in a band of the minimum base for the CFE of `year` (CGI art. 1467 A,
 * `Cgi_1467_a.periodeDeReference`): the year N-2, or the first year of activity (the year of the creation) for the two
 * years after it (art. 1478, II). Throws LawNotHeldError before the first version held (2011).
 */
export function cfeReferenceYear(input: { year: number; creationYear: number | null }): number {
  const day = `${input.year}-01-01`
  const r = heldScope(Cgi_1467_a, 'la période de référence de la CFE (CGI, art. 1467 A)', day, () =>
    Cgi_1467_a.periodeDeReference({ dateAppreciationIn: date(day), anneeCreationIn: input.creationYear === null ? absent : present(integer(input.creationYear, 'creationYear')) }),
  )
  return int(r.anneeDeReference)
}

/** The situation of `year` for a company founded in `foundationYear` (CGI art. 1478, II, @kledg/law `Cgi_1478.situationAnnee`); 'unknown' without the foundation year or a rule for the year. */
export function cfeYearSituation(year: number, foundationYear: number | null): CfeYearSituation {
  if (foundationYear === null) return 'unknown'
  const law = yearSituationLaw(year, foundationYear)
  if (!law) return 'unknown'
  if (law.situation.tag === 'AvantCreation' || law.situation.tag === 'AnneeDeCreation') return 'creation-year'
  return law.situation.tag === 'PremiereAnneeImposition' ? 'half-base' : 'normal'
}

/** The share of the base of `year` (CGI art. 1478, II, @kledg/law `Cgi_1478.situationAnnee`): 0 the year of creation, 0,5 the year after, else 1. */
export function cfeBaseShare(year: number, foundationYear: number | null): number {
  if (foundationYear === null) return 1
  const law = yearSituationLaw(year, foundationYear)
  return law ? (law.cotisationDue ? decimalOf(law.partDeLaBase) : 0) : 1
}

/** The acompte of the CFE of `year` (CGI art. 1679 quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`) from the CFE of the year before; null without a version for the year. */
function instalmentLaw(year: number, previousTotalCents: number) {
  const yearStart = `${year}-01-01`
  return textInForce(Cgi_1679_quinquies, yearStart) ? Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: date(yearStart), cotisationAnneePrecedenteIn: money(Math.max(previousTotalCents, 0), 'previousYearCfeCents') }) : null
}

/**
 * The acompte of the CFE of `year`: 50 % of the CFE of the year before when
 * it reached 3 000 €, 0 below, "arrondi à l'euro le plus proche ; la
 * fraction d'euro égale à 0,50 est comptée pour 1" (CGI art. 1679
 * quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`). Null when no version of the
 * article is held for the year.
 */
export function cfeAcompteOf(year: number, previousTotalCents: number): number | null {
  const law = instalmentLaw(year, previousTotalCents)
  return law ? cents(law.acompte) : null
}

export interface CfeAvis {
  totalCents: number
  /** The acompte the avis d'acompte asked, when entered. */
  acompteCents: number | null
}

export interface CfeSchedule {
  /** Acompte of 15 June, 0 when none is due. */
  acompteCents: number
  /** Where the acompte comes from: the avis entered, 50 % of last year's CFE, or none. */
  acompteFrom: 'avis' | 'previous-year' | 'none' | 'unknown'
  /** Balance of 15 December: the total minus the acompte; null without the avis. */
  balanceCents: number | null
}

/**
 * The payments of the CFE of `year`: the acompte entered from the avis
 * d'acompte, else 50 % of the CFE of the year before when it reached
 * 3 000 € (CGI art. 1679 quinquies), and the balance once the avis gives
 * the total.
 */
export function cfeSchedule(year: number, avis: CfeAvis | null, previous: CfeAvis | null, situation: CfeYearSituation): CfeSchedule {
  if (situation === 'creation-year') return { acompteCents: 0, acompteFrom: 'none', balanceCents: avis ? avis.totalCents : 0 }
  let acompteCents = 0
  let acompteFrom: CfeSchedule['acompteFrom']
  if (avis && avis.acompteCents !== null) {
    acompteCents = avis.acompteCents
    acompteFrom = acompteCents > 0 ? 'avis' : 'none'
  } else if (situation === 'half-base') {
    // No CFE the year before (the year of creation), so no acompte.
    acompteFrom = 'none'
  } else if (previous) {
    const fromPrevious = cfeAcompteOf(year, previous.totalCents)
    acompteCents = fromPrevious ?? 0
    acompteFrom = fromPrevious === null ? 'unknown' : fromPrevious > 0 ? 'previous-year' : 'none'
  } else {
    acompteFrom = 'unknown'
  }
  return { acompteCents, acompteFrom, balanceCents: avis ? Math.max(avis.totalCents - acompteCents, 0) : null }
}

/**
 * The day the acompte of the CFE of `year` is due (CGI art. 1679 quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`), from the
 * CFE of the year before; null when the article gives no day for the year.
 */
export function cfeAcompteDueOn(year: number, previousTotalCents: number): string | null {
  const law = instalmentLaw(year, previousTotalCents)
  return law?.dateLimiteConnue ? isoDate(law.dateLimiteAcompte) : null
}

/**
 * The day the acompte of the CFE of `year` becomes due (CGI art. 1679
 * quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`, dateExigibiliteAcompte): CGI art. 1731 B, 2°
 * counts its last day without surcharge from it. Null when the article gives
 * no version for the year.
 */
export function cfeAcompteDueSince(year: number): string | null {
  const law = instalmentLaw(year, 0)
  return law ? isoDate(law.dateExigibiliteAcompte) : null
}

/** "15 juin" from 2026-06-15. */
const dayMonth = (iso: string) => new Date(`${iso}T00:00:00.000Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/**
 * Labels of the two payments of the CFE of `year` for the exports: the acompte on the day of CGI art. 1679
 * quinquies (@kledg/law `Cgi_1679_quinquies.acompteCfe`), the balance on the day of the CFE deadline of the year (deadlines
 * engine). Without a day, the label names the payment only.
 */
export function cfePaymentLabels(year: number, deadlines: ReadonlyArray<{ id: string; legalDate: string }>): { acompte: string; balance: string } {
  const instalment = instalmentLaw(year, 0)
  const acompteDay = instalment?.dateLimiteConnue ? isoDate(instalment.dateLimiteAcompte) : null
  const balanceDay = deadlines.find((d) => d.id === `cfe:${year}`)?.legalDate ?? null
  return { acompte: acompteDay ? `Acompte du ${dayMonth(acompteDay)}` : 'Acompte', balance: balanceDay ? `Solde du ${dayMonth(balanceDay)}` : 'Solde' }
}

export interface ExpectedCfeCharge {
  year: number
  /** Expected CFE of the year, null when nothing is known. */
  cents: number | null
  /** The avis of the year, last year's CFE as an estimate, nothing the year of creation. */
  source: 'avis' | 'previous-year' | 'creation-year' | 'unknown'
  account: typeof CFE_CHARGE_ACCOUNT
  /** The charge by month of payment, for a budget line of 63511 (yyyy-mm). */
  months: Array<{ month: string; cents: number }>
}

/**
 * The CFE to plan for a year, on 63511: the avis when entered, else last
 * year's CFE (the commune rate and the base change little from one year to
 * the next, an estimate the page says is one), split between June (the
 * acompte) and December (the balance).
 */
export function expectedCfeCharge(year: number, avis: CfeAvis | null, previous: CfeAvis | null, situation: CfeYearSituation): ExpectedCfeCharge {
  const base = { year, account: CFE_CHARGE_ACCOUNT }
  if (situation === 'creation-year') return { ...base, cents: 0, source: 'creation-year', months: [] }
  const total = avis?.totalCents ?? previous?.totalCents ?? null
  if (total === null) return { ...base, cents: null, source: 'unknown', months: [] }
  const schedule = cfeSchedule(year, avis ?? { totalCents: total, acompteCents: null }, previous, situation)
  const acompte = Math.min(schedule.acompteCents, total)
  const months = [
    ...(acompte > 0 ? [{ month: `${year}-06`, cents: acompte }] : []),
    ...(total - acompte > 0 ? [{ month: `${year}-12`, cents: total - acompte }] : []),
  ]
  return { ...base, cents: total, source: avis ? 'avis' : 'previous-year', months }
}

export interface CfeMinimum {
  /** Turnover of the reference period brought to twelve months. */
  turnoverTwelveMonthsCents: number
  /** Turnover of 5 000 € at most: no cotisation minimum. */
  exempt: boolean
  /** Band of the table of art. 1647 D, I, 1: 1 (up to 10 000 €) to 6 (above 500 000 €). */
  band: number
  /** Limits between which the commune sets the minimum base of the band, in the version of the table used. */
  baseFloorCents: number
  baseCeilingCents: number
  /** The version of the article the limits come from. */
  source: { label: string; url: string }
}

/**
 * The cotisation minimum of the CFE of `year` (CGI art. 1647 D, I, 1) from
 * the turnover of the reference period and its length in months: the
 * turnover "ramené ou porté, selon le cas, à douze mois", the exemption up
 * to 5 000 €, the band of the table and the limits of its minimum base.
 *
 * The limits are revalued every year and the new table is published in the
 * course of the year it applies to (the table "en vigueur au 1er janvier
 * 2023" of BOI-IF-CFE-20-20-40-10 §150 is the version of 3 June 2023), so
 * Kledg reads the version in force on 31 December of the year: for a year
 * whose table is not published yet, that is the latest one, which the page
 * says. The bands of turnover and the 5 000 € do not change with it. Null
 * without a turnover, or before the first version held (2014).
 */
export function cfeMinimum(year: number, referenceTurnoverCents: number | null, months = 12): CfeMinimum | null {
  if (referenceTurnoverCents === null || months <= 0) return null
  // A negative turnover (credit notes above the sales) falls in the first band, as zero does.
  const asOf = `${year}-12-31`
  const source = textSource('CGI, art. 1647 D, I', Cgi_1647_d, asOf)
  if (!source) return null
  const base = Cgi_1647_d.baseMinimum({ dateAppreciationIn: date(asOf), chiffreAffairesIn: money(Math.max(referenceTurnoverCents, 0), 'turnoverCents'), dureeMoisIn: integer(months, 'months') })
  return {
    turnoverTwelveMonthsCents: cents(base.chiffreAffairesSurDouzeMois),
    exempt: base.exonerationPrevue && base.exonere,
    band: int(base.tranche),
    baseFloorCents: cents(base.baseMinimumPlancher),
    baseCeilingCents: cents(base.baseMinimumPlafond),
    source,
  }
}
