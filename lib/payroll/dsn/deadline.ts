import * as Arrete_2013_07_02_683422_1 from '@kledg/law/Arrete_2013_07_02_683422_1'
import * as Securite_sociale_r133_14 from '@kledg/law/Securite_sociale_r133_14'
import * as Securite_sociale_r243_6 from '@kledg/law/Securite_sociale_r243_6'
import * as Travail_l3133_1 from '@kledg/law/Travail_l3133_1'
import { date, integer, isoDate, optional, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { addIsoDays } from '@/lib/utils/date'
import { MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE } from './codes'

/**
 * The deadline of the monthly DSN (CSS art. R133-14, I): the due date of the contributions of CSS art. R243-6, II
 * (the 5th of the next month for 50 employees or more, the 15th otherwise), moved past weekends and public holidays.
 * The pay is made within the month of work unless the month records a payment date in the next month (for 50
 * employees or more, the 5th then becomes the 15th).
 */
export interface DsnDeadlineView {
  dueDate: string
  deadline: string
  postponed: boolean
  version: string
  sources: TextSource[]
}

export function dsnDeadlineOf(month: string, headcount: number | null, paymentDate: string | null = null): DsnDeadlineView | null {
  if (headcount === null) return null
  const asOf = `${month}-01`
  const text = textInForce(Securite_sociale_r133_14, asOf)
  if (!text) return null
  const r = Securite_sociale_r133_14.echeanceDsn({ dateAppreciationIn: date(asOf), effectifIn: integer(headcount, 'headcount'), paieMemeMoisIn: paymentDate === null || paymentDate.startsWith(month) })
  const dueDate = optional(r.echeanceR243_6)
  const deadline = optional(r.dateLimite)
  if (!r.applicable || !dueDate || !deadline) return null
  return {
    dueDate: isoDate(dueDate),
    deadline: isoDate(deadline),
    postponed: isoDate(deadline) !== isoDate(dueDate),
    version: text.version,
    sources: textSources(asOf, [
      ['CSS, art. R133-14, I', Securite_sociale_r133_14],
      ['CSS, art. R243-6, II', Securite_sociale_r243_6],
      ['C. trav., art. L3133-1', Travail_l3133_1],
    ]),
  }
}

/**
 * The last day a DSN mensuelle can be replaced (annule et remplace intégral): the day before its due date
 * (MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE, cahier technique §1.4.3.3), the due date being
 * `Securite_sociale_r133_14.echeanceDsn`.
 * Null without a headcount.
 */
export function monthlyReplaceableUntil(month: string, headcount: number | null, paymentDate: string | null): string | null {
  const due = dsnDeadlineOf(month, headcount, paymentDate)
  return due ? addIsoDays(due.deadline, -MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE) : null
}

/** What the deadline of a signalement d'évènement depends on: the employer's headcount and when the month is paid. */
export interface EventEmployer {
  headcount: number
  paidInSameMonth: boolean
}

/**
 * The deadline of a signalement d'évènement (CSS art. R133-14, II): 5 jours ouvrés, or with the monthly DSN of the
 * month, from `Securite_sociale_r133_14.signalementArret` and `signalementFinContrat` (5 jours ouvrés of the arrêté du
 * 2 juillet 2013).
 */
export interface EventDeadlineView {
  deadline: string
  /** The event has its own 5-day deadline; false: it goes with the monthly DSN of its month. */
  shortDeadline: boolean
  monthlyDsnDeadline: string
  /** The monthly DSN of the month before is due by the same day (R133-14, I, second paragraph); null otherwise. */
  previousMonthDsnDeadline: string | null
  version: string
  sources: TextSource[]
}

/** What `signalementArret` and `signalementFinContrat` answer. */
type LawEvent = Securite_sociale_r133_14.SignalementArret

/** The deadline of a signalement from the answer of R133-14 on the day of the event; null when no version of R133-14 or of the arrêté holds that day. */
function eventView(eventDay: string, r: LawEvent): EventDeadlineView | null {
  const text = textInForce(Securite_sociale_r133_14, eventDay)
  const deadline = optional(r.dateLimite)
  const monthlyDsnDeadline = optional(r.dateLimiteDsnMensuelle)
  if (!r.applicable || !text || !textInForce(Arrete_2013_07_02_683422_1, eventDay) || !deadline || !monthlyDsnDeadline) return null
  const previous = optional(r.dateLimiteDsnMoisPrecedent)
  return {
    deadline: isoDate(deadline),
    shortDeadline: r.delaiCourt,
    monthlyDsnDeadline: isoDate(monthlyDsnDeadline),
    previousMonthDsnDeadline: previous ? isoDate(previous) : null,
    version: text.version,
    sources: textSources(eventDay, [
      ['CSS, art. R133-14, I and II', Securite_sociale_r133_14],
      ['Arrêté du 2 juillet 2013 fixant le délai de transmission des événements dans le cadre de la déclaration sociale nominative, art. 1', Arrete_2013_07_02_683422_1],
      ['CSS, art. R243-6, II', Securite_sociale_r243_6],
      ['C. trav., art. L3133-1', Travail_l3133_1],
    ]),
  }
}

/** A work stoppage or a return reported on `day` (R133-14, II, 1°): a deduction is made on the salary of the month it began. */
const stoppageReport = (day: string, subrogation: boolean, employer: EventEmployer) =>
  Securite_sociale_r133_14.signalementArret({ dateEvenementIn: date(day), employeurSubrogeIn: subrogation, retenueMoisDebutArretIn: true, effectifIn: integer(employer.headcount, 'headcount'), paieMemeMoisIn: employer.paidInSameMonth })

/** Signalement of a work stoppage (nature 04), from the day the employer learned of it. */
export function workStoppageDeadlineOf(stoppage: { knownOn: string; subrogation: boolean }, employer: EventEmployer): EventDeadlineView | null {
  return eventView(stoppage.knownOn, stoppageReport(stoppage.knownOn, stoppage.subrogation, employer))
}

/**
 * Signalement of an early return (nature 05): R133-14, II gives the end of a stoppage the deadline of its start;
 * null when the return is not before the expected end (a rule of the DSN cahier technique, not of a text).
 */
export function earlyReturnDeadlineOf(stoppage: { returnDate: string; expectedEndDate: string; subrogation: boolean }, employer: EventEmployer): EventDeadlineView | null {
  if (stoppage.returnDate > stoppage.expectedEndDate) return null
  return eventView(stoppage.returnDate, stoppageReport(stoppage.returnDate, stoppage.subrogation, employer))
}

/** Signalement of the end of a contract (nature 07). */
export function endOfContractDeadlineOf(endDate: string, employer: EventEmployer): EventDeadlineView | null {
  const r = Securite_sociale_r133_14.signalementFinContrat({ dateFinIn: date(endDate), missionInterimOuUsageIn: false, salarieDemandeDelaiCourtIn: false, effectifIn: integer(employer.headcount, 'headcount'), paieMemeMoisIn: employer.paidInSameMonth })
  return eventView(endDate, r)
}
