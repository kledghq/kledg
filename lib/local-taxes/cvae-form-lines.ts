/**
 * The box letters and wording of the lines of the relevé 1329-AC-SD and of
 * the declaration 1329-DEF, so that the worksheets and the page read like
 * the forms ("Ligne 12, case J : Augmentation"). From @kledg/law
 * (`cvae1329AcBoxes`, `cvae1329DefBoxes`: each box with its numbered line,
 * the wording quoted from the form and its kind), for the millésime of the
 * year, else the nearest one it holds (lib/forms/millesime.ts): the letters
 * do not move from one millésime to the next. Pure and client-safe.
 */

import { cvae1329AcBoxes, cvae1329DefBoxes, type CvaeFormBox } from '@kledg/law'
import { readNearestMillesime } from '@/lib/forms/millesime'

export type CvaeForm = '1329-AC' | '1329-DEF'

const cache = new Map<string, CvaeFormBox[] | null>()

/** The boxes of `form` for `millesime`, else for the nearest millésime @kledg/law holds; null when it holds none. */
export function cvaeFormBoxes(form: CvaeForm, millesime: number): CvaeFormBox[] | null {
  const key = `${form}:${millesime}`
  if (!cache.has(key)) {
    const read = form === '1329-AC' ? (m: number) => cvae1329AcBoxes({ millesime: m }) : (m: number) => cvae1329DefBoxes({ millesime: m })
    cache.set(key, readNearestMillesime(millesime, read)?.boxes ?? null)
  }
  return cache.get(key) ?? null
}

/** The box and wording of a numbered line of a form; null for a line the form does not have. */
export function cvaeFormLine(form: CvaeForm, millesime: number, line: string): { box: string; label: string } | null {
  const known = cvaeFormBoxes(form, millesime)?.find((b) => b.line === line)
  return known ? { box: known.box, label: known.label } : null
}

/** "Ligne 12, case J : Augmentation"; the bare number for an unknown line. */
export function cvaeFormLineLabel(form: CvaeForm, millesime: number, line: string): string {
  const known = cvaeFormLine(form, millesime, line)
  return known ? `Ligne ${line}, case ${known.box}\u00a0: ${known.label}` : `Ligne ${line}`
}

/** Where a box sits on the form: "ligne 09, case G", "case M0" for an unnumbered one; null when the form has no such box. */
export function cvaeBoxPlace(form: CvaeForm, millesime: number, box: string): string | null {
  const known = cvaeFormBoxes(form, millesime)?.find((b) => b.box === box)
  if (!known) return null
  return known.line ? `ligne ${known.line}, case ${known.box}` : `case ${known.box}`
}
