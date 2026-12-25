import * as Travail_r6352_23 from '@kledg/law/Travail_r6352_23'
import { date, integer, isoDate, textInForce } from '@kledg/law/valeurs'
import { formatLawDay, lawToday } from '@/lib/utils/law-format'

/**
 * "30 avril": the day before which the bilan pédagogique et financier of
 * `filingYear` is sent (C. trav. R6352-23), read from @kledg/law, without
 * its year; null when the law holds no rule for that year.
 */
export function trainingReportBefore(filingYear: number = Number(lawToday().slice(0, 4))): string | null {
  const asOf = `${filingYear}-01-01`
  if (!textInForce(Travail_r6352_23, asOf)) return null
  const r = Travail_r6352_23.echeanceBilan({ dateAppreciationIn: date(asOf), anneeDepotIn: integer(filingYear, 'filingYear') })
  return formatLawDay(isoDate(r.avantLe)).replace(/ \d{4}$/, '')
}
