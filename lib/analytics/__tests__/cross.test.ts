/**
 * Cross view of two analytic axes (#197, docs/analytique.md): the share of
 * a line for a pair of tags is share_a x share_b / line, rounded per line so
 * that each row adds up to the axis A share and each column to the axis B
 * share, to the cent (no rounding drift against the single-axis reports).
 */
import { describe, expect, it } from 'vitest'
import { CrossAccumulator, buildCrossResult, crossSplitLine, withUntaggedShare, type AxisShare, type CrossCell } from '../cross'

function margins(cells: CrossCell[]) {
  const rows = new Map<string, number>()
  const cols = new Map<string, number>()
  for (const c of cells) {
    rows.set(c.a, (rows.get(c.a) ?? 0) + c.cents)
    cols.set(c.b, (cols.get(c.b) ?? 0) + c.cents)
  }
  return { rows, cols }
}

function expectExact(line: number, a: AxisShare[], b: AxisShare[]) {
  const cells = crossSplitLine(line, a, b)
  const { rows, cols } = margins(cells)
  for (const x of a) expect(rows.get(x.key) ?? 0).toBe(x.cents)
  for (const y of b) expect(cols.get(y.key) ?? 0).toBe(y.cents)
  // Every cell is its exact value rounded down or up
  for (const c of cells) {
    const exact = (a.find((x) => x.key === c.a)!.cents * b.find((y) => y.key === c.b)!.cents) / line
    expect(Math.abs(c.cents - exact)).toBeLessThan(1)
  }
  return cells
}

describe('crossSplitLine', () => {
  it('splits a line proportionally when the products are whole cents', () => {
    const cells = expectExact(10_000, [{ key: 'p1', cents: 6_000 }, { key: 'p2', cents: 4_000 }], [{ key: 'lyon', cents: 5_000 }, { key: 'paris', cents: 5_000 }])
    expect(cells).toEqual([
      { a: 'p1', b: 'lyon', cents: 3_000 },
      { a: 'p1', b: 'paris', cents: 3_000 },
      { a: 'p2', b: 'lyon', cents: 2_000 },
      { a: 'p2', b: 'paris', cents: 2_000 },
    ])
  })

  it('rounds thirds by largest remainder and keeps both margins', () => {
    // 100.00 split 33.33 / 33.33 / 33.34 on both axes
    const thirds = (p: string) => [
      { key: `${p}1`, cents: 3_333 },
      { key: `${p}2`, cents: 3_333 },
      { key: `${p}3`, cents: 3_334 },
    ]
    const cells = expectExact(10_000, thirds('a'), thirds('b'))
    expect(cells.reduce((s, c) => s + c.cents, 0)).toBe(10_000)
  })

  it('keeps the sign of a credit line (produits)', () => {
    const cells = expectExact(-1_001, [{ key: 'p1', cents: -500 }, { key: 'p2', cents: -501 }], [{ key: 'x', cents: -333 }, { key: 'y', cents: -668 }])
    expect(cells.every((c) => c.cents < 0)).toBe(true)
  })

  it('stays exact on amounts whose products exceed 2^53', () => {
    const big = 900_000_000_000_01 // 900 milliards d'euros et 1 centime
    expectExact(big, [{ key: 'a', cents: 300_000_000_000_00 }, { key: 'b', cents: big - 300_000_000_000_00 }], [{ key: 'x', cents: 1 }, { key: 'y', cents: big - 1 }])
  })

  it('keeps both margins on many random lines, through the augmenting paths', () => {
    let seed = 42
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed / 2_147_483_648
    }
    const split = (line: number, count: number, prefix: string): AxisShare[] => {
      const weights = Array.from({ length: count }, () => 1 + Math.floor(random() * 100))
      const total = weights.reduce((s, w) => s + w, 0)
      const shares = weights.map((w, i) => ({ key: `${prefix}${i}`, cents: Math.floor((line * w) / total) }))
      shares[count - 1].cents += line - shares.reduce((s, x) => s + x.cents, 0)
      return shares.filter((s) => s.cents !== 0)
    }
    for (let n = 0; n < 500; n++) {
      const line = 1 + Math.floor(random() * 50_000)
      expectExact(line, split(line, 1 + Math.floor(random() * 7), 'a'), split(line, 1 + Math.floor(random() * 7), 'b'))
    }
  })

  it('keeps a zero line against the other axis without tag', () => {
    expect(crossSplitLine(0, [], [])).toEqual([])
  })

  it('refuses shares that do not make up the line', () => {
    expect(() => crossSplitLine(100, [{ key: 'a', cents: 60 }], [{ key: 'b', cents: 100 }])).toThrow()
  })
})

describe('withUntaggedShare', () => {
  it('adds what no tag received as the share without tag', () => {
    expect(withUntaggedShare(1_000, [])).toEqual([{ key: '', cents: 1_000 }])
    expect(withUntaggedShare(1_000, [{ key: 'a', cents: 1_000 }])).toEqual([{ key: 'a', cents: 1_000 }])
  })
})

describe('buildCrossResult', () => {
  it('lays out the result per pair, rows and columns equal to the single-axis results', () => {
    const cells = new CrossAccumulator()
    // A sale of 1 000.00 (credit): projet P1 for all of it, Lyon 30 %, Paris 70 %
    cells.addLine(-100_000, [{ key: 'p1', cents: -100_000 }], [{ key: 'lyon', cents: -30_000 }, { key: 'paris', cents: -70_000 }])
    // A charge of 200.00 with no tag at all, one of 50.00 tagged P2 only
    cells.addLine(20_000, [], [])
    cells.addLine(5_000, [{ key: 'p2', cents: 5_000 }], [])
    const result = buildCrossResult({
      cells,
      headersA: [
        { tagId: 'p1', name: 'Projet 1', archived: false },
        { tagId: 'p2', name: 'Projet 2', archived: false },
      ],
      headersB: [
        { tagId: 'lyon', name: 'Lyon', archived: false },
        { tagId: 'paris', name: 'Paris', archived: false },
      ],
      untaggedA: 'Sans étiquette (Projet)',
      untaggedB: 'Sans étiquette (Établissement)',
      tagNames: new Map(),
    })
    expect(result.columns.map((c) => c.name)).toEqual(['Lyon', 'Paris', 'Sans étiquette (Établissement)'])
    expect(result.rows.map((r) => [r.name, r.cellsCents, r.resultatCents])).toEqual([
      ['Projet 1', [30_000, 70_000, 0], 100_000],
      ['Projet 2', [0, 0, -5_000], -5_000],
      ['Sans étiquette (Projet)', [0, 0, -20_000], -20_000],
    ])
    expect(result.totals).toEqual({ cellsCents: [30_000, 70_000, -25_000], resultatCents: 75_000 })
  })

  it('adds a tag found only in the matrix, named from the axis', () => {
    const cells = new CrossAccumulator()
    cells.addLine(1_000, [{ key: 'old', cents: 1_000 }], [])
    const result = buildCrossResult({ cells, headersA: [], headersB: [], untaggedA: 'Sans A', untaggedB: 'Sans B', tagNames: new Map([['old', { name: 'Ancien', archived: true }]]) })
    expect(result.rows.map((r) => [r.name, r.archived, r.resultatCents])).toEqual([
      ['Ancien', true, -1_000],
      ['Sans A', false, 0],
    ])
  })
})
