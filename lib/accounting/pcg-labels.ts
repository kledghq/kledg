/**
 * Accounts of the list of PCG art. 1121-1 as Kledg shows them, from
 * @kledg/law (`pcgAccount` and the `AccountRef` its posting schemes return).
 * Light: no copy of the list, so client code and pure rule modules can
 * import it (lib/accounting/pcg-data.ts holds the whole chart Kledg seeds).
 *
 * The label of the list is the text of the PDF: typographic apostrophes and
 * dashes are made plain, the notes that are not part of the label are left
 * out ("(même ventilation que celle du compte 211)"), and an account the
 * text names inside a note (36, 38, 608, 672, 772) gets the name the note
 * says.
 */

import { pcgAccount, pcgAccountBefore2025 } from '@kledg/law'

const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * The first day of the fiscal year a chart is read for when the caller has
 * none (the chart Kledg seeds, default accounts of a posting): a fiscal year
 * opened today. Which list applies on that day (PCG art. 1121-1, or art.
 * 932-1 for fiscal years opened before 2025, règlement ANC n° 2022-06 art.
 * 27) is for @kledg/law (`pcgAccount` answers `applicable: false` before
 * the list of art. 1121-1 holds), never a date written here.
 */
export function currentChartDay(now: Date = new Date()): string {
  // The calendar day in France, as lib/accounting/entry-date.ts todayParis (not imported: this module stays client-safe).
  return PARIS_DAY.format(now)
}

export interface ChartAccountRef {
  code: string
  label: string
}

/** The label of an account of the list as a chart shows it (see the header). */
export function chartLabel(text: string): string {
  let label = text.replace(/[\u2018\u2019]/g, "'").replace(/\u2013/g, '-').replace(/(\p{L})- (\p{L})/gu, '$1-$2')
  label = label.replace(/ \(même ventilation que celle du compte \d+\)$/, '')
  const note = /^\((.*)\)$/.exec(label)
  if (note) {
    const named = /« (.*) »/.exec(note[1])
    label = named ? named[1] : note[1].replace(/^Le compte \d+ peut être utilisé pour comptabiliser les (.)/, (_, first: string) => first.toUpperCase())
  }
  return label
}

/** An account a posting scheme of @kledg/law names ({ number, label }), with its chart label. */
export function chartAccount(ref: { number: string; label: string }): ChartAccountRef {
  return { code: ref.number, label: chartLabel(ref.label) }
}

/**
 * An account of the list in force for the fiscal year opened on `asOf`
 * (default `currentChartDay`): PCG art. 1121-1 (`pcgAccount`), or art. 932-1
 * where @kledg/law says art. 1121-1 does not hold yet
 * (`listedAccountBefore2025`), with its chart label; throws when the list
 * does not hold it (a bug) or @kledg/law holds no list for that day.
 */
export function listedAccount(code: string, asOf: string = currentChartDay()): ChartAccountRef {
  const account = pcgAccount(code, asOf)
  if (!account.applicable) return listedAccountBefore2025(code, asOf)
  if (!account.inList || account.label === null) throw new Error(`Account ${code} is not in the list of PCG art. 1121-1`)
  return { code, label: chartLabel(account.label) }
}

/**
 * Whether `code` is an account of the list in force for the fiscal year
 * opened on `asOf` (`pcgAccount`, else `pcgAccountBefore2025` on a year
 * art. 1121-1 does not hold for); false on a day @kledg/law holds no list for.
 */
export function isListedOn(code: string, asOf: string): boolean {
  const account = pcgAccount(code, asOf)
  if (account.applicable) return account.inList
  const before = pcgAccountBefore2025(code, asOf)
  return before.applicable && before.inList
}

/**
 * An account of the list of PCG art. 932-1 that fiscal years opened before
 * 2025 use (consolidation of 2019 and its amendments, @kledg/law
 * `pcgAccountBefore2025`, read on `asOf`, a day of such a year), with its
 * chart label; throws when that list does not hold it (a bug).
 */
export function listedAccountBefore2025(code: string, asOf: string): ChartAccountRef {
  const account = pcgAccountBefore2025(code, asOf)
  if (!account.applicable || !account.inList || account.label === null) throw new Error(`Account ${code} is not in the list of PCG art. 932-1 on ${asOf}`)
  return { code, label: chartLabel(account.label) }
}

/**
 * An account of the list that subdivides `root` (an account a posting scheme
 * of @kledg/law names, 681 for 6815): the scheme gives the account, the
 * list its subdivision (PCG art. 1131-1). Throws when it does not.
 */
export function listedSubdivision(code: string, root: { number: string }): ChartAccountRef {
  if (!code.startsWith(root.number)) throw new Error(`Account ${code} does not subdivide ${root.number}`)
  return listedAccount(code)
}
