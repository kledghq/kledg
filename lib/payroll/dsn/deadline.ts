import * as law from '@kledg/law'
import type { LawSource } from '@kledg/law'

/**
 * The deadline of the monthly DSN (CSS art. R133-14, I): the due date of the contributions of CSS art. R243-6, II
 * (the 5th of the next month for 50 employees or more, the 15th otherwise), moved past weekends and public holidays.
 * Kledg does not record the date of pay: it assumes the pay is made within the month of work, which gives the earlier
 * date for 50 employees or more.
 */
export interface DsnDeadlineView {
  dueDate: string
  deadline: string
  postponed: boolean
  version: string
  sources: LawSource[]
}

export function dsnDeadlineOf(month: string, headcount: number | null): DsnDeadlineView | null {
  if (headcount === null) return null
  const result = law.dsnDeadline({ asOf: `${month}-01`, headcount, paidInSameMonth: true })
  if (!result.applicable) return null
  return { dueDate: result.dueDate, deadline: result.deadline, postponed: result.postponed, version: result.version, sources: result.sources }
}
