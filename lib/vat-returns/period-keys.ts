/**
 * Keys of the VAT return periods, as the deadline calendar keys its VAT
 * deadlines: "2026-09" (CA3 of a month), "2026-T3" (CA3 of a quarter),
 * "2026" (CA12 of a year). The annual return of an exercice that does not
 * end on 31 December, and the start and end periods of the régime simplifié
 * (CIBS art. D162-2), are keyed by their days: "exercice-2026-06-30" (the
 * return due after that closing) and "periode-2026-07-01-2026-12-31" (a
 * return running to 31 December). Pure, no imports: the Échéances page
 * links each VAT deadline to its return with periodKeyOfDeadline.
 */

export const PERIOD_KEY_PATTERN = /^(?:(\d{4})(?:-(0[1-9]|1[0-2])|-T([1-4]))?|exercice-\d{4}-\d{2}-\d{2}|periode-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2})$/

/** A CA12 keyed by its days (CIBS art. D162-2): the dates are the company's, read from the deadline calendar. */
export const isRangePeriodKey = (key: string) => PERIOD_KEY_PATTERN.test(key) && (key.startsWith('exercice-') || key.startsWith('periode-'))

/** The kind and numbers of a calendar period key (month, quarter, year), null for any other key. */
export function parsePeriodKey(key: string): { year: number; month?: number; quarter?: number } | null {
  const match = PERIOD_KEY_PATTERN.exec(key)
  if (!match || match[1] === undefined) return null
  const year = Number(match[1])
  if (match[2]) return { year, month: Number(match[2]) }
  if (match[3]) return { year, quarter: Number(match[3]) }
  return { year }
}

/**
 * The period a VAT deadline of the calendar prepares ("tva-ca3:2026-09" ->
 * "2026-09"). An acompte of the réel simplifié is computed on the CA12 of
 * the year before (line 57, CGI art. 287, 3): July 2026 -> "2025". Null for
 * any other deadline.
 */
export function periodKeyOfDeadline(deadline: { ruleId: string; id: string }): string | null {
  const key = deadline.id.slice(deadline.id.indexOf(':') + 1)
  if (deadline.ruleId === 'tva-ca3') return parsePeriodKey(key) ? key : null
  if (deadline.ruleId === 'tva-ca12') return PERIOD_KEY_PATTERN.test(key) ? key : null
  if (deadline.ruleId === 'tva-acompte') return parsePeriodKey(key) ? String(Number(key.slice(0, 4)) - 1) : null
  return null
}
