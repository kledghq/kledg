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

import { pcgAccount } from '@kledg/law'

// LAW-MISSING: the list of accounts for fiscal years opened before 2025-01-01 (PCG before règlement ANC n° 2022-06), PCG art. 1121-1
/** First day of the fiscal years the list of @kledg/law holds for (règlement ANC n° 2022-06, art. 27). */
export const PCG_LIST_FROM = '2025-01-01'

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

/** An account of the list of PCG art. 1121-1, with its chart label; throws when the list does not hold it (a bug). */
export function listedAccount(code: string): ChartAccountRef {
  const account = pcgAccount(code, PCG_LIST_FROM)
  if (!account.applicable || !account.inList || account.label === null) throw new Error(`Account ${code} is not in the list of PCG art. 1121-1`)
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
