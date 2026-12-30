/**
 * Regularisations on stock and services (stockRegularisationOf in
 * compute.ts, Ordonnance_2025_1247_49.regularisationAutresBiens of @kledg/law), their lines on
 * the CA3 and the CA12, the checks of the return, the CA12 with imports
 * (Ca12_2026_importations) and lines X4 and Z4 (Ca3_2026_cadre_b, Ca12_2026_cadre_vi). Real law
 * results. Sources: CGI ann. II art. 207, IV, 2 and VI; CGI art. 257, II, 1, 4°; CIBS art. L221-17,
 * L224-8 and L211-45; CGI art. 287, 3 ter; notices 3310-NOT-CA3-SD and
 * 3517-S-NOT-SD.
 */

import { describe, expect, it } from 'vitest'
import { computeVatReturn, stockRegularisationOf } from '../compute'
import { ca12ImportsCheck } from '../imports'
import { stockRegularisationChecks } from '../stock-regularisation-checks'
import type { StockRegularisationEvent } from '../stock-regularisations'
import { classifyEntries, declaredRates, inferableRates } from '../classify'

const event = (patch: Partial<StockRegularisationEvent>): StockRegularisationEvent => ({
  id: 'e1',
  eventOn: '2026-09-12',
  kind: 'disappearance',
  cause: 'theft',
  proven: false,
  proof: null,
  usedOrSoldBefore: false,
  lossInTheBusiness: true,
  deductiblePercent: null,
  vatCents: 20_000,
  description: 'Marchandises',
  ...patch,
})

describe('stockRegularisationOf', () => {
  it('pays back the VAT of goods stolen without proof, on line 15 (CA12 18), by the deadline of CGI ann. II 207, VI', () => {
    const r = stockRegularisationOf(event({}))
    expect(r).toMatchObject({ held: true, regime: 'cgi', exempt: false, repaymentCents: 20_000, additionalDeductionCents: 0, ca3Line: '15', ca12Line: '18', deadline: '2026-10-24' })
    expect(r.explanation).toContain('200,00')
    expect(r.explanation).toContain('24/10/2026')
  })

  it('keeps the deduction of a proven theft', () => {
    const r = stockRegularisationOf(event({ proven: true, proof: 'Dépôt de plainte' }))
    expect(r).toMatchObject({ exempt: true, repaymentCents: 0, ca3Line: null })
    expect(r.explanation).toContain('Dépôt de plainte')
  })

  it('deducts the VAT of goods in stock coming to serve taxed operations, by the coefficient, on line 21 (CA12 25)', () => {
    expect(stockRegularisationOf(event({ kind: 'taxableUse', cause: null, deductiblePercent: 50 }))).toMatchObject({ additionalDeductionCents: 10_000, ca3Line: '21', ca12Line: '25' })
  })

  it('from 2027, reads the CIBS: chargeable on the day, and goods held on cessation are a deemed supply', () => {
    expect(stockRegularisationOf(event({ eventOn: '2027-03-12', cause: 'loss' }))).toMatchObject({ regime: 'cibs', repaymentCents: 20_000, chargeableOn: '2027-03-12', deadline: null })
    const cessation = stockRegularisationOf(event({ eventOn: '2027-03-12', kind: 'cessation', cause: null }))
    expect(cessation).toMatchObject({ regime: 'cibs', deemedSupply: true, repaymentCents: 0 })
    expect(cessation.explanation).toContain('livraison à déclarer')
  })

  // CGI art. 257, II, 1, 4° (wording of 2022-08-18): the holding of goods that opened a right to deduction on the cessation of the taxable activity is a supply
  it('before 2027, goods held on cessation are a deemed supply of CGI art. 257, II, 1, 4°', () => {
    const r = stockRegularisationOf(event({ kind: 'cessation', cause: null }))
    expect(r).toMatchObject({ held: true, regime: 'cgi', deemedSupply: true, repaymentCents: 0, deadline: null, chargeableOn: null })
    expect(r.sources.map((s) => s.label)).toEqual(['CGI, art. 257, II, 1, 4°'])
    expect(r.explanation).toContain('livraison à déclarer')
  })

  it('holds no rule for goods left on cessation before the CGI art. 257 held (2018)', () => {
    const r = stockRegularisationOf(event({ eventOn: '2017-06-30', kind: 'cessation', cause: null }))
    expect(r.held).toBe(false)
    expect(r.explanation).toContain('Kledg ne connaît pas la règle des biens détenus à la cessation')
  })
})

describe('the return with the events of its period', () => {
  const base = { movements: classifyEntries([], { rates: inferableRates('mainland', declaredRates('2026-09-30')) }), rates: declaredRates('2026-09-30'), creditCarriedCents: 0, periodEnd: '2026-09-30' }
  it('names the repayment left to book on line 15 and lists the events in the computation', () => {
    const c = computeVatReturn({ ...base, form: 'CA3', stockRegularisations: [{ event: event({}), entry: null }] } as never)
    expect(c.stockRegularisations).toHaveLength(1)
    expect(c.lines.find((l) => l.code === '15')?.hint).toContain('pas encore comptabilisés')
    const checks = stockRegularisationChecks('CA3', c.stockRegularisations)
    expect(checks).toEqual([expect.objectContaining({ id: 'stock-regularisation', severity: 'warning' })])
    expect(checks[0].items?.[0]).toContain('ligne 15')
  })

  it('stops warning once the entry is validated', () => {
    const c = computeVatReturn({ ...base, form: 'CA3', stockRegularisations: [{ event: event({}), entry: { id: 'x', number: 'OD-1', status: 'validated' } }] } as never)
    expect(stockRegularisationChecks('CA3', c.stockRegularisations)).toEqual([])
  })

  it('prints lines X4 and Z4 with the energy excise typed (decompteTva ligneX4, ligneZ4)', () => {
    const c = computeVatReturn({ ...base, form: 'CA3', adjustments: { exciseCreditCents: 30_000, exciseDueCents: 5_049 } } as never)
    expect(c.lines.find((l) => l.code === 'X4')).toMatchObject({ amount: 300, status: 'entered' })
    expect(c.lines.find((l) => l.code === 'Z4')).toMatchObject({ amount: 50, status: 'entered' })
  })
})

describe('ca12ImportsCheck', () => {
  it('blocks a CA12 with import VAT: the CA12 has no import line (ca12ImportLine), the company files CA3 (CGI art. 287, 3 ter)', () => {
    const check = ca12ImportsCheck({ form: 'CA12', importVatCents: 2_000 })
    expect(check).toMatchObject({ id: 'import-ca12', severity: 'blocking' })
    expect(check?.detail).toContain('287')
  })
  it('says nothing on a CA3 or without imports', () => {
    expect(ca12ImportsCheck({ form: 'CA3', importVatCents: 2_000 })).toBeNull()
    expect(ca12ImportsCheck({ form: 'CA12', importVatCents: 0 })).toBeNull()
  })
})
