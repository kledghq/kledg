/**
 * A président not domiciled in France (CGI art. 4 B): the withholding of CGI
 * art. 182 A on the yearly pay after the 10 % deduction (yearly tariff of the
 * second half of 2026: 0 % up to 17 275 €, 12 % up to 50 112 €, 20 % above)
 * and the minimum tax of CGI art. 197 A, a (20 % up to the second limit of
 * the scale, 30 % above), with the withholding set off (182 A, V). Figures of
 * @kledg/law 0.33.0.
 */

import { describe, expect, it } from 'vitest'
import { householdOf, incomeTax, nonResidentIncomeTax, nonResidentPayWithholding, taxDay } from '../income-tax'
import { simulate, simulateScenario } from '../simulate'
import { breakdownRows } from '../breakdown'
import type { RemunerationInputs } from '../schemas'

const k = (euros: number) => Math.round(euros * 100)

const SASU: RemunerationInputs = {
  resultBeforePayCents: k(100_000),
  status: 'assimile',
  reducedRate: true,
  reducedRateCeilingCents: k(42_500),
  legalReserveRequired: true,
  capitalCents: k(1_000),
  legalReserveCents: k(100),
  priorLossesCents: 0,
  shareBp: 10_000,
  premiumsCents: 0,
  currentAccountCents: 0,
  familySituation: 'single',
  otherIncomeCents: 0,
  dividendTaxation: 'pfu',
  distributionBp: 10_000,
  mixBp: 5_000,
}

describe('nonResidentPayWithholding (CGI art. 182 A, yearly tariff)', () => {
  it('withholds 12 % between the two limits and 20 % above', () => {
    expect(nonResidentPayWithholding(k(54_000), 2026)).toBe(471_804)
    expect(nonResidentPayWithholding(k(10_000), 2026)).toBe(0)
  })
})

describe('nonResidentIncomeTax (CGI art. 197 A)', () => {
  it('takes the minimum tax when above the scale and sets the withholding off', () => {
    const tax = taxDay(2026)
    const scale = incomeTax(k(54_000), householdOf({}, tax), tax)
    const r = nonResidentIncomeTax(scale, k(5_000), tax)
    expect(r.minimumTaxCents).toBe(1_324_210)
    expect(r.taxCents).toBe(Math.max(scale.taxCents, r.minimumTaxCents))
    expect(r.minimumApplied).toBe(r.minimumTaxCents > scale.taxCents)
    expect(r.dueCents).toBe(r.taxCents - k(5_000))
  })

  it('reads amounts above 2^31 cents', () => {
    const tax = taxDay(2026)
    const scale = incomeTax(k(60_000_000), householdOf({}, tax), tax)
    const r = nonResidentIncomeTax(scale, 0, tax)
    expect(r.taxCents).toBeGreaterThan(2 ** 31)
    expect(r.taxCents).toBeGreaterThanOrEqual(scale.taxCents)
  })
})

describe('simulate, président domiciled abroad', () => {
  it('raises the tax of an all-pay scenario to the minimum and shows the withholding', () => {
    const resident = simulateScenario(SASU, k(60_000))
    const abroad = simulateScenario({ ...SASU, nonResident: true }, k(60_000))
    expect(resident.incomeTax.nonResident).toBeNull()
    expect(abroad.incomeTax.nonResident).not.toBeNull()
    expect(abroad.incomeTax.nonResident?.withholdingCents).toBeGreaterThan(0)
    expect(abroad.person.incomeTaxCents).toBeGreaterThanOrEqual(resident.person.incomeTaxCents)
  })

  it('adds the withholding row and a note on the treaty and the dividends', () => {
    const sim = simulate({ ...SASU, nonResident: true })
    expect(breakdownRows(sim).some((r) => r.id === 'withholding-182a')).toBe(true)
    expect(sim.notes.some((n) => n.includes('197 A') && n.includes('convention fiscale'))).toBe(true)
    expect(breakdownRows(simulate(SASU)).some((r) => r.id === 'withholding-182a')).toBe(false)
  })
})
