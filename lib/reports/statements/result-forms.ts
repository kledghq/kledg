/**
 * The intermediate results of the income statement as the official forms
 * compute them, in cents: 2052-SD (`form2052IncomeStatement`: FR, GF, GG,
 * GP, GU, GV, GW...), 2053-SD (`form2053Result`: HI, HL, HM, HN) and
 * 2033-B-SD (`form2033BAccountingResult`: 232, 264, 270, 310) of @kledg/law,
 * for the millésime of the closing (`liasseMillesimeOf`), the nearest one
 * held otherwise. Pure.
 *
 * Each box of these tables is a sum of the boxes it takes, with a sign: the
 * table is read once per millésime, one box at a time, to know which boxes
 * enter which result and how. A result is then read on the model the
 * company uses: a total the model holds on a line of its own (FR for
 * "Total des produits d'exploitation", 232 on 2033-B...) is taken as it
 * is, in place of the boxes it sums, so a model that does not detail
 * every box still gives its results.
 *
 * The tables take amounts in cents and give whole euros: they are given
 * the cents as euros (times 100), so that what they give is the result in
 * cents, without rounding.
 */

import { form2033BAccountingResult, form2052IncomeStatement, form2053Result } from '@kledg/law'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { FORM_2033B, FORM_2052_2053 } from './official-boxes'

type Table = (millesime: number, boxes: Record<string, number>) => Record<string, number> | null

/** The three tables, in the order their results feed each other (2053-SD takes FR, GF, GP and GU of 2052-SD). */
const TABLES: ReadonlyArray<{ name: string; read: Table }> = [
  { name: '2052-SD', read: (millesime, boxes) => { const t = form2052IncomeStatement({ millesime, boxes }); return t.available ? t.lines : null } },
  { name: '2053-SD', read: (millesime, boxes) => { const t = form2053Result({ millesime, boxes }); return t.available ? (t.lines as Record<string, number>) : null } },
  { name: '2033-B-SD', read: (millesime, boxes) => { const t = form2033BAccountingResult({ millesime, boxes }); return t.available ? t.lines : null } },
]

/** A box of a table: the boxes it sums, each with its sign (+1 or -1). */
type Composition = ReadonlyMap<string, number>

/** One probe amount: 1 € in cents, given as euros (see the header). */
const PROBE = 100

/**
 * Which boxes enter which result of `table` for `millesime`: each candidate
 * box is given alone; a box the table does not take is skipped (the
 * reader refuses it with a RangeError). Null when the millésime is not held.
 */
function compositionsOf(table: Table, millesime: number, candidates: readonly string[]): Map<string, Composition> | null {
  const empty = table(millesime, {})
  if (!empty) return null
  const result = new Map<string, Map<string, number>>(Object.keys(empty).map((box) => [box, new Map()]))
  for (const box of candidates) {
    if (result.has(box)) continue
    let lines: Record<string, number> | null
    try {
      lines = table(millesime, { [box]: PROBE * 100 })
    } catch (error) {
      if (error instanceof RangeError) continue
      throw error
    }
    for (const [out, euros] of Object.entries(lines ?? {})) {
      const sign = (euros - (empty[out] ?? 0)) / PROBE
      if (sign !== 0) result.get(out)!.set(box, sign)
    }
  }
  return result
}

const cache = new Map<string, Array<Map<string, Composition>>>()

/** The compositions of the three tables for the millésime of the closing, or the nearest one they all hold. */
function formsOf(closingDate: string, candidates: readonly string[]): { millesime: number; tables: Array<Map<string, Composition>> } {
  const wanted = liasseMillesimeOf(closingDate)
  const all = [...new Set([...FORM_2052_2053, ...FORM_2033B, ...candidates])].sort()
  for (let gap = 0; gap <= 10; gap++) {
    for (const millesime of gap === 0 ? [wanted] : [wanted + gap, wanted - gap]) {
      const key = `${millesime}:${all.join(',')}`
      let tables = cache.get(key)
      if (!tables) {
        const read = TABLES.map((t) => compositionsOf(t.read, millesime, all))
        if (read.some((t) => t === null)) continue
        tables = read as Array<Map<string, Composition>>
        cache.set(key, tables)
      }
      return { millesime, tables }
    }
  }
  throw new Error(`No 2052-SD, 2053-SD and 2033-B-SD tables held near the millésime ${wanted}`)
}

/** `inner` enters `outer` with one sign: +1 or -1, or 0 when it does not. */
function within(inner: Composition, outer: ReadonlyMap<string, number>): number {
  if (inner.size === 0) return 0
  let sign = 0
  for (const [box, s] of inner) {
    const o = outer.get(box) ?? 0
    if (o === 0) return 0
    const ratio = o / s
    if (ratio !== 1 && ratio !== -1) return 0
    if (sign !== 0 && ratio !== sign) return 0
    sign = ratio
  }
  return sign
}

/**
 * The results of the three tables read on the model, in cents, for the
 * results that have at least one of their boxes in it; `held` is the value
 * of every box the model has a line for (results it shows on a line of its
 * own included, which are kept).
 */
export function formResults(held: ReadonlyMap<string, number>, closingDate: string): { millesime: number; results: Map<string, number> } {
  const { millesime, tables } = formsOf(closingDate, [...held.keys()])
  const results = new Map<string, number>()
  const valueOf = (box: string) => held.get(box) ?? results.get(box) ?? 0
  for (const table of tables) {
    // A result of a table held by the model replaces its boxes in a larger result, the largest first
    const totals = [...table.entries()].filter(([box]) => held.has(box)).sort((a, b) => b[1].size - a[1].size)
    for (const [box, composition] of table) {
      if (held.has(box)) continue
      const rest = new Map(composition)
      let cents = 0
      let present = false
      for (const [total, inner] of totals) {
        if (total === box) continue
        const sign = within(inner, rest)
        if (sign === 0) continue
        cents += sign * held.get(total)!
        present = true
        for (const b of inner.keys()) rest.delete(b)
      }
      for (const [b, sign] of rest) {
        if (held.has(b) || results.has(b)) present = true
        cents += sign * valueOf(b)
      }
      if (present) results.set(box, cents)
    }
  }
  return { millesime, results }
}

/** The results the three tables compute (the boxes a line of the model shows without accounts nor children). */
export function resultBoxes(closingDate: string): Set<string> {
  const { tables } = formsOf(closingDate, [])
  return new Set(tables.flatMap((t) => [...t.keys()]))
}
