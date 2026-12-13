/**
 * Deadline of the bilan pédagogique et financier (Code du travail
 * R6352-23): sent "avant le 30 avril de chaque année" for the last closed
 * fiscal year, so 29 April at the latest, the cautious reading, from the
 * Catala rule of @kledg/law (`trainingReportDeadline`,
 * LEGIARTI000043766609). The ministry extends the campaign each year by
 * announcement, never by a text: in 2026 until 31 May (DREETS, campagne
 * 2026). Only announced extensions are listed here. Server side only
 * (imports @kledg/law).
 */

import { trainingReportDeadline } from '@kledg/law'

/** Campaign extensions announced by the administration, by filing year (not law: the law gives none). */
const BPF_EXTENSIONS: Record<number, string> = { 2026: '2026-05-31' }

/**
 * The BPF of the fiscal year ending on `endDate` is filed the following
 * year: `before` is the day the text says it is sent before, `date` the
 * last day. Null before the first version of R6352-23 @kledg/law holds.
 */
export function bpfDeadlineOf(endDate: string): { date: string; before: string; extendedDate: string | null } | null {
  const year = Number(endDate.slice(0, 4)) + 1
  const law = trainingReportDeadline({ asOf: `${year}-01-01`, filingYear: year })
  if (!law.applicable) return null
  return { date: law.lastDay, before: law.before, extendedDate: BPF_EXTENSIONS[year] ?? null }
}
