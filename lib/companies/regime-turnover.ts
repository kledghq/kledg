/**
 * Turnover conditions of the tax regimes a company declares (GAPS 80):
 * Kledg stores the regime the user chose, these checks say when the
 * turnover of the books no longer allows it. Server only (@kledg/law).
 *
 * Régime simplifié d'imposition (CGI art. 302 septies A bis, III, b and IV):
 * open when the turnover of the previous calendar year is within the
 * ceiling of the main activity, and kept the first year after the one the
 * ceiling was passed. In the calendar year of a creation or a cessation the
 * ceiling, not the turnover, is prorated to the days of activity (CIBS art.
 * L162-6 until 2026, III, c from 2027; BOI-BIC-DECLA-10-10-20 § 30): the
 * caller gives the prorated ceilings (Cibs_l162_6.seuilCorrige, Cgi_302_septies_a_bis.seuilAjuste). Until 2026 the ceiling is the one of
 * CIBS art. L162-4 (indexed, art. A162-7); from 2027 the article sets it
 * (840 000 € for sales and lodging, 254 000 € for the other activities).
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054374027
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051221167
 *
 * Micro regime (CGI art. 50-0, 1): turnover of the previous year or of the
 * year before within the ceilings of each category.
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373853
 *
 * The main activity ("commerce principal": selling goods, food and drink or
 * providing lodging, or another business) is typed with the regime in the
 * company's tax settings (tax_regime_history.mainActivity): its ceiling
 * alone is read. Until it is answered both ceilings are read, the excess is
 * certain above the higher one and depends on the activity between the two.
 * The turnover by category of the micro regime is typed when the regime is
 * chosen (MicroTurnoverSchema): the books do not tell lodging from the
 * other services.
 */

import { z } from 'zod'
import * as Cgi500 from '@kledg/law/Cgi_50_0'
import * as Cgi302SeptiesABis from '@kledg/law/Cgi_302_septies_a_bis'
import * as Cgi302SeptiesA from '@kledg/law/Cgi_302_septies_a'
import * as CibsL1624 from '@kledg/law/Cibs_l162_4'
import * as CibsL1625 from '@kledg/law/Cibs_l162_5'
import { UNIT, cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { eur } from '@/lib/approval/documents/model'

/** Main activity of CGI art. 302 septies A bis, III, b and art. 50-0, 1: sales of goods and lodging, or another business. */
export const MAIN_ACTIVITIES = ['sales_lodging', 'other'] as const
export type MainActivity = (typeof MAIN_ACTIVITIES)[number]

export function isMainActivity(value: unknown): value is MainActivity {
  return typeof value === 'string' && (MAIN_ACTIVITIES as readonly string[]).includes(value)
}

const turnoverCents = z.number({ error: "Chiffre d'affaires invalide" }).int("Chiffre d'affaires en centimes entiers").min(0, "Le chiffre d'affaires ne peut pas être négatif").max(1e15, "Chiffre d'affaires trop élevé")
const YearTurnover = z.object({
  /** 1°: sales of goods, food and drink, lodging. */
  salesCents: turnoverCents,
  /** 1° bis: furnished tourist lettings that are not classified. */
  touristLettingsCents: turnoverCents.optional(),
  /** 2°: the other businesses (services). */
  otherCents: turnoverCents,
})

/**
 * Turnover excluding tax by category of CGI art. 50-0, 1, of the calendar
 * year before the one the micro regime applies to and of the year before
 * that one, each adjusted to a full year ("ajusté s'il y a lieu au prorata
 * du temps d'exploitation").
 */
/** Turnover of a calendar year by category of CGI art. 50-0, 1, in cents. */
export interface MicroTurnover {
  salesCents: number
  touristLettingsCents?: number
  otherCents: number
}

export const MicroTurnoverSchema = z.object({ previousYear: YearTurnover, yearBefore: YearTurnover })
export type MicroTurnoverInput = z.infer<typeof MicroTurnoverSchema>

export interface SimplifiedRegimeTurnover {
  /** Last day of the fiscal year declared (calendar day). */
  asOf: string
  /** Turnover excluding tax of the calendar year before, as is; null when Kledg does not hold it. */
  previousYearCents: number | null
  /** The same for the year before that one. */
  yearBeforeCents: number | null
  /** Ceilings of the calendar year before, prorated to its days of activity in a year of creation or cessation; absent: those of III, b. */
  previousYearCeilings?: Ceilings
  /** The same for the year before that one. */
  yearBeforeCeilings?: Ceilings
  /** Main activity of the company, when its tax settings say it: its ceiling alone is read. */
  mainActivity?: MainActivity | null
}

type Ceilings = { salesCents: number; otherCents: number }

export interface SimplifiedRegimeCheck {
  /** Ceilings read, null when the law in force on the day gives none. */
  ceilings: Ceilings | null
  /** Closed whatever the activity, closed for the activities other than sales and lodging, or open. */
  status: 'open' | 'closed' | 'closed-unless-sales' | 'unknown'
  warning: string | null
}

/** Ceilings of III, b on a day: the article itself from 2027, CIBS art. L162-4 before. */
export function simplifiedRegimeCeilingsOn(asOf: string): { salesCents: number; otherCents: number } | null {
  const own = textInForce(Cgi302SeptiesABis, asOf) ? Cgi302SeptiesABis.seuilsRegimeSimplifie({ dateAppreciationIn: date(asOf) }) : null
  if (own?.seuilsFixesParLArticle) return { salesCents: cents(own.seuilVentes), otherCents: cents(own.seuilAutres) }
  const salesCents = vatRegimeThreshold(asOf, true)
  const otherCents = vatRegimeThreshold(asOf, false)
  if (salesCents === null || otherCents === null) return null
  return { salesCents, otherCents }
}

/**
 * Threshold of the régime simplifié of VAT for the previous year's turnover on `asOf`: CGI art. 302 septies A, I
 * until 2021 (the text of the day), CIBS art. L162-4 for the thresholds of the year of `asOf` from 2022 to 2026 (null
 * while the indexed threshold of the year is not in the code, art. A162-7, or the threshold of L162-5 is not); null
 * from 2027 (repealed).
 */
function vatRegimeThreshold(asOf: string, salesLodging: boolean): number | null {
  const d = date(asOf)
  // LAW-IN-KLEDG: the threshold of the régime simplifié of VAT, CGI art. 302 septies A until 2021, CIBS art. L162-4 and L162-5 from 2022 to 2026
  if (textInForce(Cgi302SeptiesA, asOf)) {
    const r = Cgi302SeptiesA.seuils({ dateAppreciationIn: d, activiteIn: salesLodging ? Cgi302SeptiesA.Activite.VenteOuLogement(UNIT) : Cgi302SeptiesA.Activite.Autres(UNIT) })
    if (r.fixes) return cents(r.seuil)
  }
  if (!textInForce(CibsL1624, asOf) || !textInForce(CibsL1625, asOf)) return null
  const year = integer(Number(asOf.slice(0, 4)))
  const previous = CibsL1624.conditionAnneePrecedente({ dateAppreciationIn: d, anneeIn: year, activiteIn: salesLodging ? CibsL1624.Activite.VenteRestaurationLogement(UNIT) : CibsL1624.Activite.Autres(UNIT), montantOperationsAnneePrecedenteIn: money(0) })
  const current = CibsL1625.conditionAnneeEnCours({ dateAppreciationIn: d, anneeIn: year, activiteIn: salesLodging ? CibsL1625.Activite.VenteRestaurationLogement(UNIT) : CibsL1625.Activite.Autres(UNIT), montantOperationsAnneeEnCoursIn: money(0) })
  return previous.seuilConnu && current.seuilConnu ? cents(previous.seuil) : null
}

/** Whether the turnover of the books still allows the régime simplifié the company declares. */
export function simplifiedRegimeCheck(input: SimplifiedRegimeTurnover): SimplifiedRegimeCheck {
  const ceilings = simplifiedRegimeCeilingsOn(input.asOf)
  if (!ceilings || input.previousYearCents === null) return { ceilings, status: 'unknown', warning: null }
  const previous = input.previousYearCents
  const ofPrevious = input.previousYearCeilings ?? ceilings
  const ofBefore = input.yearBeforeCeilings ?? ceilings
  // Without the year before in Kledg, the grace year of IV cannot be ruled out: the turnover of that year counts as within the ceiling.
  // Cgi_302_septies_a_bis.regimeSimplifie reads one ceiling for the two years: when the ceiling of the year before is prorated apart, its turnover is put
  // on the same side of the ceiling of the previous year as it is of its own.
  const open = (kind: keyof Ceilings) => {
    const ceilingCents = ofPrevious[kind]
    const before = input.yearBeforeCents ?? 0
    const yearBeforeTurnoverCents = before <= ofBefore[kind] ? Math.min(before, ceilingCents) : Math.max(before, ceilingCents + 1)
    const r = Cgi302SeptiesABis.regimeSimplifie({ dateAppreciationIn: date(input.asOf), seuilIn: money(ceilingCents, 'ceilingCents'), chiffreAffairesAnneePrecedenteIn: money(previous, 'previousYearCents'), chiffreAffairesPenultiemeAnneeIn: money(yearBeforeTurnoverCents, 'yearBeforeCents'), changementDActiviteIn: false })
    return { open: r.regimeOuvert, keptAfterExcess: r.maintienApresDepassement }
  }
  if (!textInForce(Cgi302SeptiesABis, input.asOf)) return { ceilings, status: 'unknown', warning: null }
  const sales = open('salesCents')
  const other = open('otherCents')
  const source = 'CGI, art. 302 septies A bis, III et IV'
  if (input.mainActivity) {
    const own = input.mainActivity === 'sales_lodging' ? { result: sales, ceilingCents: ofPrevious.salesCents, label: "les ventes et l'hébergement" } : { result: other, ceilingCents: ofPrevious.otherCents, label: "les activités autres que les ventes et l'hébergement" }
    if (!own.result.open) {
      return {
        ceilings,
        status: 'closed',
        warning: `Le chiffre d'affaires des deux exercices précédents dépasse le seuil du régime simplifié d'imposition pour ${own.label}, activité principale de la société (${eur(own.ceilingCents)}) : la société relève du régime réel normal (liasse 2050), à renseigner dans ses régimes fiscaux (${source}).`,
      }
    }
    return {
      ceilings,
      status: 'open',
      warning: own.result.keptAfterExcess
        ? `Le chiffre d'affaires de l'exercice précédent (${eur(previous)}) dépasse le seuil du régime simplifié d'imposition (${eur(own.ceilingCents)}) : le régime est conservé cette année, la première après le dépassement, et le régime réel normal s'applique l'an prochain si le seuil reste dépassé (${source}).`
        : null,
    }
  }
  const grace = (r: { keptAfterExcess: boolean }, ceilingCents: number) =>
    r.keptAfterExcess
      ? `Le chiffre d'affaires de l'exercice précédent (${eur(previous)}) dépasse le seuil du régime simplifié d'imposition (${eur(ceilingCents)}) : le régime est conservé cette année, la première après le dépassement, et le régime réel normal s'applique l'an prochain si le seuil reste dépassé (${source}).`
      : null
  if (!sales.open) {
    return {
      ceilings,
      status: 'closed',
      warning: `Le chiffre d'affaires des deux exercices précédents dépasse le seuil du régime simplifié d'imposition (${eur(ofPrevious.salesCents)} pour les ventes et l'hébergement, ${eur(ofPrevious.otherCents)} pour les autres activités) : la société relève du régime réel normal (liasse 2050), à renseigner dans ses régimes fiscaux (${source}).`,
    }
  }
  if (!other.open) {
    return {
      ceilings,
      status: 'closed-unless-sales',
      warning: `Le chiffre d'affaires des deux exercices précédents dépasse le seuil du régime simplifié d'imposition des activités autres que les ventes et l'hébergement (${eur(ofPrevious.otherCents)}) : si telle est l'activité principale de la société, elle relève du régime réel normal (liasse 2050). Indiquez l'activité principale dans les régimes fiscaux de la société pour lever le doute (${source}).`,
    }
  }
  return { ceilings, status: 'open', warning: grace(sales, ofPrevious.salesCents) ?? grace(other, ofPrevious.otherCents) }
}

/**
 * Whether the turnover allows the micro regime (CGI art. 50-0, 1): the
 * ceilings are met the previous calendar year or the year before. `asOf` is
 * 31 December of the year. The turnover by category is given by the caller.
 */
export function microRegimeTurnoverCheck(input: { asOf: string; previousYear: MicroTurnover; yearBefore: MicroTurnover }): { applies: boolean | null; warning: string | null } {
  if (!textInForce(Cgi500, input.asOf)) return { applies: null, warning: null }
  const turnover = (t: MicroTurnover, name: string) => ({ ventes: money(t.salesCents, `${name}.salesCents`), meublesDeTourisme: money(t.touristLettingsCents ?? 0, `${name}.touristLettingsCents`), autres: money(t.otherCents, `${name}.otherCents`) })
  const result = Cgi500.regimeMicro({ dateAppreciationIn: date(input.asOf), anneePrecedenteIn: turnover(input.previousYear, 'previousYear'), penultiemeAnneeIn: turnover(input.yearBefore, 'yearBefore') })
  if (result.regimeApplicable) return { applies: true, warning: null }
  return {
    applies: false,
    warning:
      "Le chiffre d'affaires des deux années précédentes dépasse les seuils du régime micro-entreprise : le bénéfice relève d'un régime réel, à renseigner dans les régimes fiscaux de la société (CGI, art. 50-0, 1).",
  }
}

/**
 * Why the micro regime cannot start on `startDate` with the turnover typed,
 * or null. The regime of a year reads the two calendar years before it, with
 * the ceilings in force on 31 December of that year (Cgi_50_0.regimeMicro
 * of @kledg/law). Null too when the law of that day gives no ceiling.
 */
export function microTurnoverRefusal(startDate: string, turnover: MicroTurnoverInput): string | null {
  return microRegimeTurnoverCheck({ asOf: `${startDate.slice(0, 4)}-12-31`, previousYear: turnover.previousYear, yearBefore: turnover.yearBefore }).warning
}
