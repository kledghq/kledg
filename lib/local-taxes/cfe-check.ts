/**
 * What Kledg can say of the CFE of a year before and after the avis, for a
 * simple company (one office rented or a domiciliation), on plain values:
 * - the base to expect: none the year of creation (CGI art. 1478, II);
 *   none when the company has no premises of its own and its turnover of
 *   reference is 5 000 € or less (cotisation minimum exempt, CGI art.
 *   1647 D, I, 1); the minimum base of the band of its turnover, which the
 *   commune sets between the limits of the table, when it is domiciliated
 *   (art. 1647 D, II, 1); the rental value of the office, never below that
 *   minimum base, when it rents one;
 * - an amount range, from that base range and the rate of the avis of the
 *   year before (its total over its base) when the user entered both;
 * - the checks of the avis entered: a CFE the year of creation, a CFE
 *   asked of an exempt company, a base outside the band, an acompte that
 *   is not 50 % of last year's CFE (CGI art. 1679 quinquies), a total
 *   above its base.
 * The commune's rate and the rental value stay unknown: the avis gives the
 * amount, Kledg checks it. Pure.
 */

import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import { cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { formatCentsFr } from '@/lib/utils/money'
import type { CfeMinimum, CfeYearSituation } from './cfe'
import type { CfeEstablishment, CfePremises } from './establishments'
import { establishmentsOn } from './establishments'
import { CFE_MAX_RATE_OF_BASE, firstTaxedYearMinimumRange } from './law-missing'

export type CfeBasis =
  /** The year of creation: no CFE (CGI art. 1478, II). */
  | 'none'
  /** No premises of its own and a turnover of 5 000 € or less: no cotisation minimum, no CFE. */
  | 'exempt'
  /** Domiciliation or premises lent for free: the minimum base of the commune. */
  | 'minimum-base'
  /** An office rented or owned: its rental value, at least the minimum base. */
  | 'rental-value'
  /** No premises recorded, or no turnover of reference: Kledg cannot say. */
  | 'unknown'

export interface CfeCheck {
  level: 'ok' | 'info' | 'warning'
  message: string
}

export interface CfeExpectation {
  basis: CfeBasis
  /** The base to expect on the minimum base, halved reading included the year after the creation; null when unknown or none. */
  baseRange: { floorCents: number; ceilingCents: number } | null
  /** Rate of the avis of the year before (total over base), in percent with two decimals; null without both. */
  previousRatePercent: number | null
  /** baseRange times the rate of the year before; for a rental value, from the floor only. */
  amountRange: { lowCents: number; highCents: number | null } | null
  /** Rate of the avis of the year (total over base), when both are entered. */
  ratePercent: number | null
  checks: CfeCheck[]
}

export interface CfeAvisFacts {
  totalCents: number
  acompteCents: number | null
  baseCents: number | null
}

const euros = (cents: number) => formatCentsFr(cents).replace(/,00\s€$/, ' €')
const rateOf = (totalCents: number, baseCents: number | null) => (baseCents && baseCents > 0 ? Math.round((totalCents / baseCents) * 10_000) / 100 : null)

/** The basis of the CFE of a year from its situation, the establishments on 1 January and the cotisation minimum. */
export function cfeBasis(situation: CfeYearSituation, establishments: CfeEstablishment[], minimum: CfeMinimum | null): CfeBasis {
  if (situation === 'creation-year') return 'none'
  if (establishments.length === 0) return 'unknown'
  const rental = establishments.some((e) => !e.minimumBaseOnly)
  if (rental) return 'rental-value'
  if (!minimum) return 'unknown'
  return minimum.exempt ? 'exempt' : 'minimum-base'
}

/**
 * The expectation and the checks of the CFE of `year`. `baseShare` is the
 * share of the base of the year (@kledg/law `Cgi_1478.situationAnnee`: 1, or 0,5
 * the year after the creation).
 */
export function checkCfe(input: {
  year: number
  situation: CfeYearSituation
  baseShare: number
  establishments: CfeEstablishment[]
  minimum: CfeMinimum | null
  avis: CfeAvisFacts | null
  previous: CfeAvisFacts | null
}): CfeExpectation {
  const { year, situation, minimum, avis, previous } = input
  const basis = cfeBasis(situation, input.establishments, minimum)
  const band = minimum && !minimum.exempt ? { floorCents: minimum.baseFloorCents, ceilingCents: minimum.baseCeilingCents } : null
  const baseRange = band && (basis === 'minimum-base' || basis === 'rental-value') ? (input.baseShare < 1 ? firstTaxedYearMinimumRange(band, input.baseShare) : band) : null
  const previousRatePercent = previous ? rateOf(previous.totalCents, previous.baseCents) : null
  const amountRange =
    baseRange && previousRatePercent !== null
      ? {
          lowCents: Math.round((baseRange.floorCents * previousRatePercent) / 100),
          highCents: basis === 'minimum-base' ? Math.round((baseRange.ceilingCents * previousRatePercent) / 100) : null,
        }
      : basis === 'exempt' || basis === 'none'
        ? { lowCents: 0, highCents: 0 }
        : null
  const ratePercent = avis ? rateOf(avis.totalCents, avis.baseCents) : null

  const checks: CfeCheck[] = []
  if (avis) {
    if (basis === 'none' && avis.totalCents > 0) {
      checks.push({ level: 'warning', message: `Pas de CFE l’année de la création (CGI, art. 1478, II) : vérifiez que l’avis porte bien sur ${year} et sur cet établissement.` })
    }
    if (basis === 'exempt' && avis.totalCents > 0) {
      checks.push({
        level: 'warning',
        message: `Chiffre d’affaires de référence de ${euros(minimum?.turnoverTwelveMonthsCents ?? 0)}, sans local à vous : la cotisation minimum n’est pas due (CGI, art. 1647 D, I, 1). Vérifiez l’avis et, s’il le faut, réclamez auprès du service des impôts des entreprises.`,
      })
    }
    if (avis.baseCents !== null && baseRange) {
      const bandLabel = `tranche ${minimum?.band ?? ''}`.trim()
      const range = `${euros(baseRange.floorCents)} à ${euros(baseRange.ceilingCents)}`
      if (avis.baseCents < baseRange.floorCents) {
        checks.push({ level: 'warning', message: `La base de l’avis (${euros(avis.baseCents)}) est sous le plancher de la base minimum (${euros(baseRange.floorCents)}, CGI, art. 1647 D) : vérifiez-la.` })
      } else if (basis === 'minimum-base' && avis.baseCents > baseRange.ceilingCents) {
        checks.push({
          level: 'warning',
          message: `La base de l’avis (${euros(avis.baseCents)}) dépasse le plafond de la base minimum de votre ${bandLabel} (${range}, CGI, art. 1647 D) : la commune a pu retenir une tranche de chiffre d’affaires plus élevée. Vérifiez le chiffre d’affaires déclaré.`,
        })
      } else if (basis === 'minimum-base') {
        checks.push({ level: 'ok', message: `La base de l’avis (${euros(avis.baseCents)}) est dans la fourchette de la base minimum de votre ${bandLabel} (${range}).` })
      } else {
        checks.push({ level: 'info', message: `La base de l’avis (${euros(avis.baseCents)}) est la valeur locative de vos locaux, ou la base minimum de la commune quand elle est plus élevée (${range} pour votre ${bandLabel}).` })
      }
    }
    if (avis.baseCents !== null && avis.baseCents > 0 && avis.totalCents > avis.baseCents * CFE_MAX_RATE_OF_BASE) {
      checks.push({ level: 'warning', message: `Le montant de l’avis (${euros(avis.totalCents)}) dépasse sa base (${euros(avis.baseCents)}) : vérifiez les deux montants saisis.` })
    }
    if (avis.acompteCents !== null && previous) {
      const yearStart = `${year}-01-01`
      const acompte = textInForce(Cgi_1679_quinquies, yearStart) ? Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: date(yearStart), cotisationAnneePrecedenteIn: money(Math.max(previous.totalCents, 0), 'previousYearCfeCents') }) : null
      const law = acompte ? { due: acompte.acompteDu, instalmentCents: cents(acompte.acompte), thresholdCents: cents(acompte.seuil) } : null
      if (law && law.instalmentCents !== avis.acompteCents) {
        checks.push({
          level: 'warning',
          message: law.due
            ? `L’acompte saisi (${euros(avis.acompteCents)}) n’est pas la moitié de la CFE ${year - 1} (${euros(law.instalmentCents)}, CGI, art. 1679 quinquies) : vérifiez l’avis d’acompte.`
            : `Pas d’acompte quand la CFE ${year - 1} est sous ${euros(law.thresholdCents)} (CGI, art. 1679 quinquies) : vérifiez l’acompte saisi.`,
        })
      }
    }
    if (avis.baseCents === null && amountRange && amountRange.highCents !== null && amountRange.highCents > 0 && (avis.totalCents < amountRange.lowCents || avis.totalCents > amountRange.highCents)) {
      checks.push({
        level: 'info',
        message: `Avec le taux de l’avis ${year - 1} et la base minimum de votre tranche, Kledg attendait de ${euros(amountRange.lowCents)} à ${euros(amountRange.highCents)} : saisissez la base de l’avis pour la vérifier.`,
      })
    }
  }
  return { basis, baseRange, previousRatePercent, amountRange, ratePercent, checks }
}

/**
 * Whether the CFE of a year on the minimum base alone can reach the
 * threshold of the acompte of the next year (CGI art. 1679 quinquies,
 * 3 000 €): never when the ceiling of its band times the highest rate is
 * under it (law-missing.ts, CFE_MAX_RATE_OF_BASE).
 */
export function minimumBaseReachesInstalment(nextYear: number, ceilingCents: number): boolean | null {
  const yearStart = `${nextYear}-01-01`
  if (!textInForce(Cgi_1679_quinquies, yearStart)) return null
  const rules = Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: date(yearStart), cotisationAnneePrecedenteIn: money(0) })
  return ceilingCents * CFE_MAX_RATE_OF_BASE >= cents(rules.seuil)
}

/**
 * The years whose acompte of CFE Kledg knows is not due without the avis of
 * the year before: that year the company was taxed on the minimum base
 * alone (a domiciliation, no office of its own on 1 January) and its band,
 * from the turnover of its reference year (N-2, CGI art. 1467 A; a
 * calendar exercice, or none before the creation), could not reach the
 * threshold. Years from `from` to `to`.
 */
export function cfeInstalmentNotDueYears(input: {
  premises: CfePremises[]
  foundationYear: number | null
  /** Turnover (70) by calendar year. */
  salesCentsByYear: Record<number, number>
  /** The exercices of the company. */
  exercices: Array<{ startDate: string; endDate: string }>
  from: number
  to: number
}): number[] {
  const out: number[] = []
  for (let y = input.from; y <= input.to; y++) {
    const taxed = y - 1
    const establishments = establishmentsOn(input.premises, `${taxed}-01-01`)
    if (establishments.length === 0 || establishments.some((e) => !e.minimumBaseOnly)) continue
    const reference = taxed - 2
    const beforeCreation = input.foundationYear !== null && reference < input.foundationYear
    const calendar = input.exercices.some((fy) => fy.startDate === `${reference}-01-01` && fy.endDate === `${reference}-12-31`)
    if (!beforeCreation && !calendar) continue
    const turnover = beforeCreation ? 0 : Math.max(input.salesCentsByYear[reference] ?? 0, 0)
    const asOf = `${taxed}-12-31`
    if (!textInForce(Cgi_1647_d, asOf)) continue
    const law = Cgi_1647_d.baseMinimum({ dateAppreciationIn: date(asOf), chiffreAffairesIn: money(turnover, 'turnoverCents'), dureeMoisIn: integer(12) })
    const reaches = law.exonerationPrevue && law.exonere ? false : minimumBaseReachesInstalment(y, cents(law.baseMinimumPlafond))
    if (reaches === false) out.push(y)
  }
  return out
}
