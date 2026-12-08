/**
 * Cross view of two analytic axes (#197, docs/analytique.md, "Croisement
 * de deux axes"), on plain values.
 *
 * A line of amount m (cents, debit minus credit) is split on axis A into
 * shares x_a and on axis B into shares y_b, each list summing to m (what an
 * axis did not give to a tag is its "sans étiquette" share). Its share for
 * the pair (a, b) is x_a * y_b / m. In cents that is rarely whole, and
 * rounding each cell on its own would make a row or a column drift from the
 * single-axis report by a cent. So each line is rounded as a whole matrix:
 *
 * 1. every cell takes the floor of its exact value (BigInt, so products of
 *    two Decimal(15, 2) amounts stay exact);
 * 2. each row a then misses R_a cents to reach x_a, each column b misses C_b
 *    cents to reach y_b, with sum R = sum C; each missing cent goes to a cell
 *    of that row and that column whose exact value had a fraction, one cent
 *    per cell at most, largest fractions first (largest remainder);
 * 3. when the largest fractions alone cannot cover every row and column at
 *    once, an augmenting path moves a cent from one cell to another of the
 *    same row so the column still short gets it. Such an assignment always
 *    exists (the exact fractions are one, and the transportation polytope
 *    has integer vertices), so the loop ends.
 *
 * Every cell is then its exact value rounded down or up, the cells of a row
 * add up to x_a and the cells of a column to y_b, exactly. Summed over the
 * lines, the rows of the matrix are the single-axis report of A, and its
 * columns the single-axis report of B, to the cent.
 */

/** A share of a line on one axis: the tag id, or '' for "sans étiquette". */
export interface AxisShare {
  key: string
  cents: number
}

export interface CrossCell {
  a: string
  b: string
  cents: number
}

/** Floor division of BigInts, for a positive divisor. */
function floorDiv(p: bigint, m: bigint): bigint {
  const q = p / m
  return p % m !== BigInt(0) && p < BigInt(0) ? q - BigInt(1) : q
}

/**
 * Splits a line between the pairs of its shares on two axes. Both share
 * lists must add up to the line (the caller adds the "sans étiquette"
 * remainder). Returns the non-zero cells.
 */
export function crossSplitLine(lineCents: number, sharesA: AxisShare[], sharesB: AxisShare[]): CrossCell[] {
  const sumA = sharesA.reduce((s, x) => s + x.cents, 0)
  const sumB = sharesB.reduce((s, y) => s + y.cents, 0)
  if (sumA !== lineCents || sumB !== lineCents) throw new Error('crossSplitLine: the shares of each axis must add up to the line')
  const cells: CrossCell[] = []
  if (lineCents === 0) {
    // No proportion to apply: each share stays against the other axis's "sans étiquette" (both margins still hold)
    for (const x of sharesA) if (x.cents !== 0) cells.push({ a: x.key, b: '', cents: x.cents })
    for (const y of sharesB) if (y.cents !== 0) cells.push({ a: '', b: y.key, cents: y.cents })
    return cells
  }

  // Work with a positive divisor: x * y / m = (-x) * y / (-m)
  const negative = lineCents < 0
  const m = BigInt(Math.abs(lineCents))
  const xs = sharesA.map((x) => BigInt(negative ? -x.cents : x.cents))
  const ys = sharesB.map((y) => BigInt(y.cents))
  const n = xs.length
  const k = ys.length

  const floors: number[][] = []
  const fractions: Array<{ i: number; j: number; r: bigint }> = []
  for (let i = 0; i < n; i++) {
    const row: number[] = []
    for (let j = 0; j < k; j++) {
      const p = xs[i] * ys[j]
      const q = floorDiv(p, m)
      const r = p - q * m
      row.push(Number(q))
      if (r !== BigInt(0)) fractions.push({ i, j, r })
    }
    floors.push(row)
  }
  const rowMissing = sharesA.map((x, i) => x.cents - floors[i].reduce((s, v) => s + v, 0))
  const colMissing = sharesB.map((y, j) => y.cents - floors.reduce((s, row) => s + row[j], 0))

  // Largest remainder first (ties: first row, then first column)
  fractions.sort((u, v) => (u.r === v.r ? u.i - v.i || u.j - v.j : u.r > v.r ? -1 : 1))
  const added = floors.map((row) => row.map(() => false))
  const candidate = floors.map((row) => row.map(() => false))
  for (const { i, j } of fractions) {
    candidate[i][j] = true
    if (rowMissing[i] > 0 && colMissing[j] > 0) {
      added[i][j] = true
      rowMissing[i]--
      colMissing[j]--
    }
  }

  // Augmenting paths for the cents the greedy pass could not place: from a
  // row still short, along a cell not yet raised to a column, back along a
  // raised cell of that column to another row, until a column still short
  for (let start = 0; start < n; start++) {
    while (rowMissing[start] > 0) {
      const fromRow = new Array<number>(k).fill(-1)
      const throughCol = new Array<number>(n).fill(-1)
      const seenRow = new Array<boolean>(n).fill(false)
      const queue = [start]
      seenRow[start] = true
      let end = -1
      while (queue.length > 0 && end < 0) {
        const i = queue.shift()!
        for (let j = 0; j < k; j++) {
          if (!candidate[i][j] || added[i][j] || fromRow[j] >= 0) continue
          fromRow[j] = i
          if (colMissing[j] > 0) {
            end = j
            break
          }
          for (let i2 = 0; i2 < n; i2++) {
            if (added[i2][j] && !seenRow[i2]) {
              seenRow[i2] = true
              throughCol[i2] = j
              queue.push(i2)
            }
          }
        }
      }
      if (end < 0) throw new Error('crossSplitLine: no rounding keeps both margins')
      // Each row of the path raises the cell of the next column and lowers the one it was reached through
      colMissing[end]--
      rowMissing[start]--
      let j = end
      for (;;) {
        const i = fromRow[j]
        added[i][j] = true
        if (i === start) break
        j = throughCol[i]
        added[i][j] = false
      }
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < k; j++) {
      const value = floors[i][j] + (added[i][j] ? 1 : 0)
      if (value !== 0) cells.push({ a: sharesA[i].key, b: sharesB[j].key, cents: value })
    }
  }
  return cells
}

/** The shares of a line on an axis, with what no tag received as the "sans étiquette" share (key ''). */
export function withUntaggedShare(lineCents: number, shares: AxisShare[]): AxisShare[] {
  const rest = lineCents - shares.reduce((s, x) => s + x.cents, 0)
  return rest === 0 ? shares : [...shares, { key: '', cents: rest }]
}

/** Signed amounts (debit minus credit, cents) per pair of keys ('' for "sans étiquette"), summed over lines. */
export class CrossAccumulator {
  private readonly cells = new Map<string, Map<string, number>>()

  add(a: string, b: string, cents: number): void {
    if (cents === 0) return
    const row = this.cells.get(a) ?? new Map<string, number>()
    row.set(b, (row.get(b) ?? 0) + cents)
    this.cells.set(a, row)
  }

  addLine(lineCents: number, sharesA: AxisShare[], sharesB: AxisShare[]): void {
    for (const cell of crossSplitLine(lineCents, withUntaggedShare(lineCents, sharesA), withUntaggedShare(lineCents, sharesB))) this.add(cell.a, cell.b, cell.cents)
  }

  get(a: string, b: string): number {
    return this.cells.get(a)?.get(b) ?? 0
  }

  keysA(): string[] {
    return [...this.cells.keys()]
  }

  keysB(): string[] {
    return [...new Set([...this.cells.values()].flatMap((row) => [...row.keys()]))]
  }
}

export interface CrossHeader {
  /** Null for "sans étiquette". */
  tagId: string | null
  name: string
  archived: boolean
}

export interface AnalyticCrossRow extends CrossHeader {
  /** Result (produits minus charges) of each column, in cents. */
  cellsCents: number[]
  resultatCents: number
}

export interface AnalyticCrossResult {
  columns: CrossHeader[]
  rows: AnalyticCrossRow[]
  totals: { cellsCents: number[]; resultatCents: number }
}

/**
 * The matrix of results: one row per tag of axis A, one column per tag of
 * axis B, each axis with its "sans étiquette" (always shown, last). The
 * headers come from the single-axis reports (same tags, same order); a tag
 * with amounts in the matrix but not in its report (an archived tag whose
 * amounts cancel out) is added. The result of a cell is minus its signed
 * amount: produits are credits, charges debits.
 */
export function buildCrossResult(input: {
  cells: CrossAccumulator
  headersA: CrossHeader[]
  headersB: CrossHeader[]
  untaggedA: string
  untaggedB: string
  /** Names of the tags of both axes, for a tag found in the matrix only. */
  tagNames: Map<string, { name: string; archived: boolean }>
}): AnalyticCrossResult {
  const complete = (headers: CrossHeader[], keys: string[], untagged: string): CrossHeader[] => {
    const tagged = headers.filter((h) => h.tagId !== null)
    for (const key of keys) {
      if (key === '' || tagged.some((h) => h.tagId === key)) continue
      const tag = input.tagNames.get(key)
      tagged.push({ tagId: key, name: tag?.name ?? key, archived: tag?.archived ?? true })
    }
    tagged.sort((x, y) => x.name.localeCompare(y.name, 'fr'))
    return [...tagged, { tagId: null, name: untagged, archived: false }]
  }
  const rowHeaders = complete(input.headersA, input.cells.keysA(), input.untaggedA)
  const columns = complete(input.headersB, input.cells.keysB(), input.untaggedB)
  const columnTotals = columns.map(() => 0)
  const rows = rowHeaders.map((header) => {
    const cellsCents = columns.map((column, j) => {
      const signed = input.cells.get(header.tagId ?? '', column.tagId ?? '')
      const resultat = signed === 0 ? 0 : -signed
      columnTotals[j] += resultat
      return resultat
    })
    return { ...header, cellsCents, resultatCents: cellsCents.reduce((s, v) => s + v, 0) }
  })
  return { columns, rows, totals: { cellsCents: columnTotals, resultatCents: columnTotals.reduce((s, v) => s + v, 0) } }
}
