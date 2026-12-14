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
