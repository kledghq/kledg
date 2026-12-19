/**
 * The TGAP and the taxes on waste of a year (lib/other-taxes/tgap.ts) on the
 * results of @kledg/law tgapLiability, tgap, wasteTax and tgapCalendar:
 * storage of waste in 2025 at a rate the text gives, emissions and
 * extraction materials at indexed rates the text does not give (amount
 * missing until the user types the indexed rate, then quantity × rate,
 * beyond 2^31 cents), the taxes on waste of 2026, the return by VAT regime,
 * the instalments of 2018, the deadlines, and nothing without activity.
 */

import { describe, expect, it } from 'vitest'
import { tgap, tgapCalendar, wasteTax } from '@kledg/law'
import { TgapBodySchema, tgapDeadlines, tgapFactsOf, tgapYear, type TgapReturnDue, type TgapYearFacts } from '../tgap'

const due: TgapReturnDue = (ret, year) => (ret === 'vat-return-q1-or-april' ? { legalDate: `${year + 1}-04-21`, estimated: false } : ret === 'vat-annual-return' ? { legalDate: `${year + 1}-05-05`, estimated: true, note: 'Exercice supposé clos le 31 décembre.' } : null)

const facts2025: TgapYearFacts = {
  year: 2025,
  components: [{ component: 'waste-reception' }, { component: 'emissions', aboveThresholds: true }, { component: 'extraction-materials' }],
  lines: [
    { id: 'storage', operation: 'storage-other', quantity: 1_000, on: '2025-06-30' },
    { id: 'nox', operation: 'nitrogen-oxides', quantity: 10 },
    { id: 'gravel', operation: 'extraction-materials', quantity: 50_000_000 },
  ],
  waste: [],
}

describe('tgapYear', () => {
  it('nothing without activity', () => {
    const v = tgapYear({ year: 2026, facts: null, vatRegime: 'normal', returnDue: due })
    expect(v).toMatchObject({ active: false, lines: [], waste: [], calendar: null, notices: [] })
    expect(tgapDeadlines(v)).toEqual([])
  })

  it('2025: liability, the rate of storage given, indexed rates not given, the return with the CA3 of the first quarter', () => {
    const v = tgapYear({ year: 2025, facts: facts2025, vatRegime: 'normal', returnDue: due })
    expect(v.active).toBe(true)
    expect(v.components.map((c) => [c.component, c.liable])).toEqual([
      ['waste-reception', true],
      ['emissions', true],
      ['extraction-materials', true],
    ])
    const law = tgap({ asOf: '2025-06-30', components: [{ operation: 'storage-other', quantity: 1_000 }] })
    if (!law.applicable) throw new Error('not held')
    expect(v.lines[0]).toMatchObject({ id: 'storage', on: '2025-06-30', rateGiven: true, rateCents: law.lines[0].rateCents, amountCents: law.lines[0].amountCents, amountFrom: 'law' })
    expect(v.lines[1]).toMatchObject({ id: 'nox', on: '2025-12-31', rateGiven: false, amountCents: null, amountFrom: 'missing' })
    expect(v.lines[2]).toMatchObject({ rateGiven: false, rateCents: 20, baseAmountCents: 1_000_000_000, amountCents: null })
    expect(v.totalCents).toBe(6_500_000)
    expect(v.complete).toBe(false)
    expect(v.notices.some((n) => n.startsWith('Taux indexé non fourni par la loi'))).toBe(true)
    expect(v.minimumPerInstallationCents).toBe(45_000)
    const cal = tgapCalendar({ asOf: '2025-12-31', vatRegime: 'normal', waste: true })
    if (!cal.applicable) throw new Error('not held')
    expect(v.calendar).toMatchObject({ return: cal.return, dueOn: '2026-04-21', estimated: false, maxInstalments: cal.maxInstalments, instalmentsByRegulation: true })
    expect(v.notices.some((n) => n.includes('texte réglementaire'))).toBe(true)
  })

  it('the indexed rate typed: quantity × rate, beyond 2^31 cents', () => {
    const facts = { ...facts2025, lines: facts2025.lines.map((l) => (l.id === 'gravel' ? { ...l, indexedRateCents: 21 } : l.id === 'nox' ? { ...l, indexedRateCents: 5_500 } : l)) }
    const v = tgapYear({ year: 2025, facts, vatRegime: 'normal', returnDue: due })
    expect(v.lines[2]).toMatchObject({ amountCents: 1_050_000_000, amountFrom: 'indexed' })
    expect(v.lines[1]).toMatchObject({ amountCents: 55_000, amountFrom: 'indexed' })
    expect(v.complete).toBe(true)
    expect(v.totalCents).toBe(6_500_000 + 55_000 + 1_050_000_000)
    const big = tgapYear({ year: 2025, facts: { ...facts, lines: [{ id: 'g', operation: 'extraction-materials', quantity: 200_000_000, indexedRateCents: 21 }] }, vatRegime: 'normal', returnDue: due })
    expect(big.totalCents).toBe(4_200_000_000)
    expect(big.totalCents).toBeGreaterThan(2 ** 31)
  })

  it('2026: January storage takes the rate of the arrêté of 13 December 2022, the tax on waste applies after the end of the waste components', () => {
    const facts: TgapYearFacts = {
      year: 2026,
      components: [{ component: 'waste-reception' }],
      lines: [{ id: 'jan', operation: 'storage-other', quantity: 100, on: '2026-01-31' }, { id: 'dec', operation: 'storage-other', quantity: 100 }],
      waste: [{ id: 'w1', kind: 'storage', tonnes: 1_000 }, { id: 'w2', kind: 'storage', tonnes: 10, irregular: true }, { id: 'w3', kind: 'thermal', tonnes: 1_000, performancePercent: 70, on: '2026-06-01' }, { id: 'feb', kind: 'storage', tonnes: 5, on: '2026-02-01' }],
    }
    const v = tgapYear({ year: 2026, facts, vatRegime: 'simplified', returnDue: due })
    expect(v.lines.find((l) => l.id === 'jan')).toMatchObject({ provided: true, rateGiven: true, rateCents: 6_620, amountFrom: 'law' })
    expect(v.lines.find((l) => l.id === 'dec')).toMatchObject({ provided: false, amountCents: null })
    const storage = wasteTax({ asOf: '2026-12-31', kind: 'storage', operations: [{ tonnes: 1_000 }, { tonnes: 10, irregular: true }] })
    if (!storage.applicable) throw new Error('not held')
    expect(v.waste.find((w) => w.id === 'w1')).toMatchObject({ taxed: true, rateCents: storage.lines[0].rateCents, amountCents: storage.lines[0].amountCents })
    expect(v.waste.find((w) => w.id === 'w2')).toMatchObject({ surchargeCents: storage.lines[1].surchargeCents, amountCents: storage.lines[1].amountCents })
    expect(v.waste.find((w) => w.id === 'w3')).toMatchObject({ provided: true, amountFrom: 'law' })
    expect(v.waste.find((w) => w.id === 'feb')).toMatchObject({ provided: false, amountCents: null })
    expect(v.notices.some((n) => n.includes('01/02/2026'))).toBe(true)
    expect(v.notices.some((n) => n.includes('calendrier propre aux taxes sur les déchets'))).toBe(true)
    expect(v.calendar).toMatchObject({ return: 'vat-annual-return', dueOn: '2027-05-05', estimated: true })
  })

  it('2018: the annual return of the TGAP and its three instalments, dated by the law', () => {
    const v = tgapYear({ year: 2018, facts: { year: 2018, components: [{ component: 'washing-products' }], lines: [{ id: 'l', operation: 'washing-phosphate-under-5', quantity: 100 }], waste: [] }, vatRegime: 'normal', returnDue: due })
    expect(v.calendar).toMatchObject({ return: 'annual-tgap-return', dueOn: '2019-05-31', instalmentsDueOn: ['2018-05-31', '2018-07-31', '2018-10-31'], instalmentsByRegulation: false })
    const d = tgapDeadlines(v)
    expect(d.map((x) => [x.ruleId, x.legalDate])).toEqual([
      ['tgap', '2019-05-31'],
      ['tgap-acompte', '2018-05-31'],
      ['tgap-acompte', '2018-07-31'],
      ['tgap-acompte', '2018-10-31'],
    ])
  })

  it('without VAT: at the collection office by the day the law gives', () => {
    const v = tgapYear({ year: 2025, facts: facts2025, vatRegime: 'none', returnDue: due })
    expect(v.calendar).toMatchObject({ return: 'collection-office', dueOn: '2026-04-25' })
    expect(tgapDeadlines(v)[0]).toMatchObject({ key: 'tgap-2025', ruleId: 'tgap', legalDate: '2026-04-25', form: 'TGAP' })
    expect(tgapDeadlines(v)[0].note).toMatch(/Montant partiel/)
  })
})

describe('schemas', () => {
  it('reads the stored years, drops an invalid document', () => {
    expect(tgapFactsOf({ years: [facts2025] })).toHaveLength(1)
    expect(tgapFactsOf({ years: [{ year: 2025, components: [{ component: 'noise' }], lines: [], waste: [] }] })).toEqual([])
    expect(tgapFactsOf(null)).toEqual([])
  })

  it('refuses a negative quantity and an unknown operation', () => {
    expect(TgapBodySchema.safeParse({ ...facts2025, lines: [{ id: 'x', operation: 'storage-other', quantity: -1 }] }).success).toBe(false)
    expect(TgapBodySchema.safeParse({ ...facts2025, lines: [{ id: 'x', operation: 'noise', quantity: 1 }] }).success).toBe(false)
  })
})
