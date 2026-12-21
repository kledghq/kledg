import * as law from '@kledg/law'
import type { LawSource } from '@kledg/law'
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
  sources: LawSource[]
}

export function dsnDeadlineOf(month: string, headcount: number | null, paymentDate: string | null = null): DsnDeadlineView | null {
  if (headcount === null) return null
  const result = law.dsnDeadline({ asOf: `${month}-01`, headcount, paidInSameMonth: paymentDate === null || paymentDate.startsWith(month) })
  if (!result.applicable) return null
  return { dueDate: result.dueDate, deadline: result.deadline, postponed: result.postponed, version: result.version, sources: result.sources }
}

/**
 * The last day a DSN mensuelle can be replaced (annule et remplace intégral): the day before its due date
 * (MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE, cahier technique §1.4.3.3), the due date being dsnDeadline of @kledg/law.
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
 * month, from workStoppageReportDeadline, earlyReturnReportDeadline and endOfContractReportDeadline of @kledg/law.
 */
export interface EventDeadlineView {
  deadline: string
  /** The event has its own 5-day deadline; false: it goes with the monthly DSN of its month. */
  shortDeadline: boolean
  monthlyDsnDeadline: string
  /** The monthly DSN of the month before is due by the same day (R133-14, I, second paragraph); null otherwise. */
  previousMonthDsnDeadline: string | null
  version: string
  sources: LawSource[]
}

type LawEvent = ReturnType<typeof law.workStoppageReportDeadline>
function eventView(result: LawEvent): EventDeadlineView | null {
  if (!result.applicable) return null
  return { deadline: result.deadline, shortDeadline: result.shortDeadline, monthlyDsnDeadline: result.monthlyDsnDeadline, previousMonthDsnDeadline: result.previousMonthDsnDeadline, version: result.version, sources: result.sources }
}

/** Signalement of a work stoppage (nature 04), from the day the employer learned of it. */
export function workStoppageDeadlineOf(stoppage: { knownOn: string; subrogation: boolean }, employer: EventEmployer): EventDeadlineView | null {
  return eventView(law.workStoppageReportDeadline({ knownOn: stoppage.knownOn, employerSubrogated: stoppage.subrogation, ...employer }))
}

/** Signalement of an early return (nature 05): null when the return is not before the expected end. */
export function earlyReturnDeadlineOf(stoppage: { returnDate: string; expectedEndDate: string; subrogation: boolean }, employer: EventEmployer): EventDeadlineView | null {
  const result = law.earlyReturnReportDeadline({ returnedOn: stoppage.returnDate, expectedEndOn: stoppage.expectedEndDate, employerSubrogated: stoppage.subrogation, ...employer })
  if (!result.applicable || !result.report) return null
  return { ...result.report, version: result.version, sources: result.sources }
}

/** Signalement of the end of a contract (nature 07). */
export function endOfContractDeadlineOf(endDate: string, employer: EventEmployer): EventDeadlineView | null {
  return eventView(law.endOfContractReportDeadline({ endedOn: endDate, ...employer }))
}
