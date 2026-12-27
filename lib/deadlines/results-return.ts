/**
 * Which return of results a yearly declaration filed with it goes with
 * (DAS2, 2062, DECLOYER): pure, on the exercices of the company. The due
 * day of a return of results is liasseLegalDate (CGI art. 223, 1).
 */

import { liasseLegalDate } from './engine'
import { LawNotHeldError } from '@/lib/law/held'

interface Exercice {
  endDate: string
}

/**
 * The return of results that covers the calendar year `year` (BOI-BIC-
 * DECLA-30-70-20 § 400 for the DAS2): the one of the exercice closed on
 * 31 December of the year, else of the first exercice closed in the next
 * year. Null when Kledg holds neither, or has no rule for its closing.
 */
export function resultsReturnCovering(year: number, fiscalYears: Exercice[]): { endDate: string; dueDate: string } | null {
  const fy = fiscalYears.find((f) => f.endDate === `${year}-12-31`) ?? fiscalYears.find((f) => f.endDate.startsWith(`${year + 1}-`))
  if (!fy) return null
  try {
    return { endDate: fy.endDate, dueDate: liasseLegalDate(fy.endDate) }
  } catch (error) {
    if (error instanceof LawNotHeldError) return null
    throw error
  }
}

/** The first return of results due in the calendar year `year`, the one a declaration "of the year of filing" goes with (DECLOYER). */
export function firstResultsReturnFiledIn(year: number, fiscalYears: Exercice[]): { endDate: string; dueDate: string } | null {
  const due = fiscalYears
    .flatMap((f) => {
      try {
        return [{ endDate: f.endDate, dueDate: liasseLegalDate(f.endDate) }]
      } catch (error) {
        if (error instanceof LawNotHeldError) return []
        throw error
      }
    })
    .filter((r) => r.dueDate.startsWith(`${year}-`))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  return due[0] ?? null
}
