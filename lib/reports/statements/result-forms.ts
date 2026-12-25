/**
 * The intermediate results of the income statement as the official forms
 * compute them, in cents: 2052-SD (`compteDeResultat` of the 2052 module:
 * FR, GF, GG, GP, GU, GV, GW...), 2053-SD (`beneficeOuPerte` of the 2053
 * module: HI, HL, HM, HN) and 2033-B-SD (`resultatComptable` of the 2033-B
 * module: 232, 264, 270, 310),
 * for the millésime of the closing (`liasseMillesimeOf`), the nearest one
 * held otherwise. Pure.
 *
 * Each box of these tables is a sum of the boxes it takes, with a sign: the
 * scope is run once per millésime, one box at a time, to know which boxes
 * enter which result and how. A result is then read on the model the
 * company uses: a total the model holds on a line of its own (FR for
 * "Total des produits d'exploitation", 232 on 2033-B...) is taken as it
 * is, in place of the boxes it sums, so a model that does not detail
 * every box still gives its results.
 *
 * The scopes take amounts in cents and give whole euros: they are given
 * the cents as euros (times 100), so that what they give is the result in
 * cents, without rounding.
 */

import * as F2033B2025 from '@kledg/law/F2033_2025_2033_b'
import * as F2033B2026 from '@kledg/law/F2033_2026_2033_b'
import * as F2052_2025 from '@kledg/law/F2050_2025_2052'
import * as F2052_2026 from '@kledg/law/F2050_2026_2052'
import * as F2053_2025 from '@kledg/law/F2050_2025_2053'
import * as F2053_2026 from '@kledg/law/F2050_2026_2053'
import * as F2033BForm from '@kledg/law/F2033_2033_b'
import * as F2052Form from '@kledg/law/F2050_2052'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { cents, money, type Money } from '@kledg/law/valeurs'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { FORM_2033B, FORM_2052_2053 } from './official-boxes'

// LAW-IN-KLEDG: the millésimes of the 2052-SD, 2053-SD and 2033-B-SD held (2025 and 2026), each to its module, for the scopes whose boxes differ by millésime (`casesDesListes` of the 2052-SD and 2033-B-SD, `beneficeOuPerte` of the 2053-SD); F2050_2052 and F2033_2033_b dispatch `compteDeResultat` and `resultatComptable`
const LISTS_2052 = { 2025: F2052_2025.casesDesListes, 2026: F2052_2026.casesDesListes }
const LISTS_2033B = { 2025: F2033B2025.casesDesListes, 2026: F2033B2026.casesDesListes }
const F2053 = { 2025: { beneficeOuPerte: F2053_2025.beneficeOuPerte }, 2026: { beneficeOuPerte: F2053_2026.beneficeOuPerte } }

// LAW-IN-KLEDG: the boxes `beneficeOuPerte` (2053-SD) takes, millésimes 2025 (HA to HC and HE to HG) and 2026 (liasse 2050 cerfa 15949): its inputs differ by millésime and the module does not list them
const T2053_COMMON = ['FR', 'GH', 'GP', 'GF', 'GI', 'GU', 'HJ', 'HK'] as const
const T2053_2025 = ['HA', 'HB', 'HC', 'HE', 'HF', 'HG'] as const
const T2053_2026 = ['HD', 'HH'] as const
/** The boxes of the 2033-B-SD, cadre A, `resultatComptable` takes one by one (its inputs ligne280In to ligne306In). */
const B33_OTHER = ['280', '290', '294', '300', '306'] as const

/** A box as the modules name it: 'Case210' gives 210, 'FA' gives FA. */
const boxOf = (c: { tag: string }) => c.tag.replace(/^Case/, '')

/** The lists of boxes of the 2052-SD `compteDeResultat` takes, in their order (`casesDesListes` of the 2052 module). */
const lists2052 = (millesime: number) => {
  const l = LISTS_2052[millesime as keyof typeof LISTS_2052]({})
  return {
    salesFrance: l.ventesFrance.map(boxOf),
    salesExport: l.ventesExport.map(boxOf),
    otherIncome: l.autresProduitsDExploitation.map(boxOf),
    charges: l.chargesDExploitation.map(boxOf),
    financialIncome: l.produitsFinanciers.map(boxOf),
    financialCharges: l.chargesFinancieres.map(boxOf),
  }
}

/** The lists of boxes of the 2033-B-SD, cadre A, `resultatComptable` takes, in their order (`casesDesListes` of the 2033-B module). */
const lists2033B = (millesime: number) => {
  const l = LISTS_2033B[millesime as keyof typeof LISTS_2033B]({})
  return { operatingIncome: l.produitsDExploitation.map(boxOf), operatingCharges: l.chargesDExploitation.map(boxOf) }
}

/** A table: the boxes its scope takes on a millésime, and the boxes it computes from them, in whole euros. */
interface Table {
  held: (millesime: number) => boolean
  takes: (millesime: number) => ReadonlySet<string>
  read: (millesime: number, boxes: Readonly<Record<string, number>>) => Record<string, number>
}

const euros = (m: Money) => cents(m) / 100
const reader = (boxes: Readonly<Record<string, number>>) => ({
  one: (box: string) => money(boxes[box] ?? 0, box),
  list: (codes: readonly string[]) => codes.map((box) => money(boxes[box] ?? 0, box)),
})
/** The three tables, in the order their results feed each other (2053-SD takes FR, GF, GP and GU of 2052-SD). */
const TABLES: ReadonlyArray<{ name: string } & Table> = [
  {
    name: '2052-SD',
    held: (m) => holdsMillesime(F2052Form, m) && m in LISTS_2052,
    takes: (m) => new Set([...Object.values(lists2052(m)).flat(), 'GH', 'GI']),
    read: (m, boxes) => {
      const l = lists2052(m)
      const b = reader(boxes)
      const r = F2052Form.compteDeResultat({
        millesimeIn: millesimeIn(F2052Form, m, '2052-SD'),
        ventesFranceIn: b.list(l.salesFrance),
        ventesExportIn: b.list(l.salesExport),
        autresProduitsDExploitationIn: b.list(l.otherIncome),
        chargesDExploitationIn: b.list(l.charges),
        ligneGhIn: b.one('GH'),
        ligneGiIn: b.one('GI'),
        produitsFinanciersIn: b.list(l.financialIncome),
        chargesFinancieresIn: b.list(l.financialCharges),
      })
      const [fc, ff, fi] = r.totauxDesVentes.map(euros)
      return {
        FC: fc!, FF: ff!, FI: fi!, FJ: euros(r.ligneFj), FK: euros(r.ligneFk), FL: euros(r.ligneFl), FR: euros(r.ligneFr), GF: euros(r.ligneGf),
        GG: euros(r.ligneGg), GP: euros(r.ligneGp), GU: euros(r.ligneGu), GV: euros(r.ligneGv), GW: euros(r.ligneGw),
      }
    },
  },
  {
    name: '2053-SD',
    held: (m) => m in F2053,
    takes: (m) => new Set<string>([...T2053_COMMON, ...(m === 2025 ? T2053_2025 : T2053_2026)]),
    read: (m, boxes): Record<string, number> => {
      const b = reader(boxes)
      const common = { ligneFrIn: b.one('FR'), ligneGhIn: b.one('GH'), ligneGpIn: b.one('GP'), ligneGfIn: b.one('GF'), ligneGiIn: b.one('GI'), ligneGuIn: b.one('GU'), ligneHjIn: b.one('HJ'), ligneHkIn: b.one('HK') }
      if (m !== 2026) {
        const r = F2053_2025.beneficeOuPerte({ ...common, ligneHaIn: b.one('HA'), ligneHbIn: b.one('HB'), ligneHcIn: b.one('HC'), ligneHeIn: b.one('HE'), ligneHfIn: b.one('HF'), ligneHgIn: b.one('HG') })
        return { HD: euros(r.ligneHd), HH: euros(r.ligneHh), HI: euros(r.ligneHi), HL: euros(r.ligneHl), HM: euros(r.ligneHm), HN: euros(r.ligneHn) }
      }
      const r = F2053_2026.beneficeOuPerte({ ...common, ligneHdIn: b.one('HD'), ligneHhIn: b.one('HH') })
      return { HI: euros(r.ligneHi), HL: euros(r.ligneHl), HM: euros(r.ligneHm), HN: euros(r.ligneHn) }
    },
  },
  {
    name: '2033-B-SD',
    held: (m) => holdsMillesime(F2033BForm, m) && m in LISTS_2033B,
    takes: (m) => new Set([...Object.values(lists2033B(m)).flat(), ...B33_OTHER]),
    read: (m, boxes) => {
      const b = reader(boxes)
      const l = lists2033B(m)
      const r = F2033BForm.resultatComptable({
        millesimeIn: millesimeIn(F2033BForm, m, '2033-B-SD'),
        produitsDExploitationIn: b.list(l.operatingIncome),
        chargesDExploitationIn: b.list(l.operatingCharges),
        ligne280In: b.one('280'),
        ligne290In: b.one('290'),
        ligne294In: b.one('294'),
        ligne300In: b.one('300'),
        ligne306In: b.one('306'),
      })
      return { '232': euros(r.ligne232), '264': euros(r.ligne264), '270': euros(r.ligne270), '310': euros(r.ligne310) }
    },
  },
]

/** A box of a table: the boxes it sums, each with its sign (+1 or -1). */
type Composition = ReadonlyMap<string, number>

/** One probe amount: 1 € in cents, given as euros (see the header). */
const PROBE = 100

/**
 * Which boxes enter which result of `table` for `millesime`: each candidate
 * box is given alone; a box the scope does not take is skipped. Null when
 * the millésime is not held.
 */
function compositionsOf(table: Table, millesime: number, candidates: readonly string[]): Map<string, Composition> | null {
  if (!table.held(millesime)) return null
  const empty = table.read(millesime, {})
  const takes = table.takes(millesime)
  const result = new Map<string, Map<string, number>>(Object.keys(empty).map((box) => [box, new Map()]))
  for (const box of candidates) {
    if (result.has(box) || !takes.has(box)) continue
    const lines = table.read(millesime, { [box]: PROBE * 100 })
    for (const [out, euros] of Object.entries(lines)) {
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
        const read = TABLES.map((t) => compositionsOf(t, millesime, all))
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
