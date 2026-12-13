import { trainingReportDeadline } from '@kledg/law'
import { formatLawDay, lawToday } from '@/lib/utils/law-format'

/**
 * "30 avril": the day before which the bilan pédagogique et financier of
 * `filingYear` is sent (C. trav. R6352-23), read from @kledg/law, without
 * its year; null when the law holds no rule for that year.
 */
export function trainingReportBefore(filingYear: number = Number(lawToday().slice(0, 4))): string | null {
  const r = trainingReportDeadline({ asOf: `${filingYear}-01-01`, filingYear })
  return r.applicable ? formatLawDay(r.before).replace(/ \d{4}$/, '') : null
}
