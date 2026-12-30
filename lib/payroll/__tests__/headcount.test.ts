/**
 * The headcount of the pay of a year (CSS art. L130-1, I: the average of the year before, R130-1) and the thresholds
 * it crosses, with the five consecutive years of L130-1, II, from the real results of headcountThresholds (lib/payroll/headcount.ts) and
 * Securite_sociale_l130_1.franchissementSeuil of @kledg/law; and the averages of the years from the contracts (Securite_sociale_r130_1.effectifAnnuel and
 * Securite_sociale_r130_1.partDuSalarie through lib/annexe/headcount.ts).
 */

import { describe, expect, it } from 'vitest'
import { employerHeadcountOf, previousFiveYearsOf, type YearHeadcount } from '../headcount'
import { employerHeadcountFrom, yearHeadcount, type CompanyPayrollData } from '../headcount.service'

const payroll = (value: number): YearHeadcount => ({ value, from: 'payroll' })
const byMeasure = (h: ReturnType<typeof employerHeadcountOf>, measure: string) => h.thresholds.find((t) => t.measure === measure)

describe('employerHeadcountOf (CSS art. L130-1)', () => {
  it('takes the average of the year before and the five years before it', () => {
    const h = employerHeadcountOf(2026, { 2025: payroll(11.5), 2024: payroll(11), 2023: payroll(12), 2022: payroll(15), 2021: payroll(11), 2020: payroll(20) })
    expect(h).toMatchObject({ year: 2026, headcount: 11.5, from: 'payroll', payslipHeadcount: 11, previousFiveYears: [11, 12, 15, 11, 20], covered: true })
    // Eleven reached five consecutive years before: the measures under the five-year rule apply
    expect(byMeasure(h, 'mobility_payment')).toMatchObject({ threshold: 11, fiveYearRule: true, reachedThisYear: true, applies: true })
    expect(byMeasure(h, 'training_contribution')).toMatchObject({ threshold: 11, applies: true })
    // CCH art. L813-5 counts the headcount of the year: the five years of CSS art. L130-1, II do not apply to the FNAL
    expect(byMeasure(h, 'fnal_full_rate')).toMatchObject({ threshold: 50, fiveYearRule: false, reachedThisYear: false, applies: false })
    expect(h.sources.map((s) => s.label)).toContain('CGCT, art. L2333-64')
  })

  it('does not apply a threshold reached for less than five years', () => {
    const h = employerHeadcountOf(2026, { 2025: payroll(14), 2024: payroll(12), 2023: payroll(8), 2022: payroll(5), 2021: payroll(5), 2020: payroll(5) })
    expect(byMeasure(h, 'mobility_payment')).toMatchObject({ reachedThisYear: true, applies: false })
    // Apprentices' pay: the headcount of the year alone (no five-year rule)
    expect(byMeasure(h, 'apprenticeship_tax_apprentices')).toMatchObject({ fiveYearRule: false, reachedThisYear: true, applies: true })
  })

  it('stops the five years at the creation of the employer, and leaves a reached threshold unknown without the years before', () => {
    expect(previousFiveYearsOf(2026, { 2024: payroll(3), 2023: { value: 0, from: 'none' } })).toEqual([3])
    const unknown = employerHeadcountOf(2026, { 2025: payroll(12), 2024: null })
    expect(unknown.previousFiveYears).toBeNull()
    expect(byMeasure(unknown, 'mobility_payment')).toMatchObject({ reachedThisYear: true, applies: null })
    expect(employerHeadcountOf(2026, {}).headcount).toBeNull()
    expect(byMeasure(employerHeadcountOf(2026, {}), 'mobility_payment')).toMatchObject({ reachedThisYear: null, applies: null })
  })
})

describe('yearHeadcount and employerHeadcountFrom (contracts, settings, books)', () => {
  const data = (over: Partial<CompanyPayrollData> = {}): CompanyPayrollData => ({ contracts: [], previousHeadcounts: [], foundedYear: null, salariesByYear: new Map(), bookYears: new Set(), ...over })

  it('computes the average of a year from the contracts, officers left out (R130-1)', () => {
    const d = data({
      contracts: [
        { kind: 'permanent', startDate: '2024-01-01', endDate: null, workingTimeShare: 1 },
        { kind: 'permanent', startDate: '2025-07-01', endDate: null, workingTimeShare: 0.5 },
        { kind: 'corporate_officer', startDate: '2020-01-01', endDate: null, workingTimeShare: 1 },
      ],
      foundedYear: 2020,
    })
    // 2025: 1 for twelve months, 0,5 for six of them: (12 + 3) / 12 = 1,25
    expect(yearHeadcount(d, 2025, 2026)).toEqual({ value: 1.25, from: 'payroll' })
    const h = employerHeadcountFrom(d, 2026, 2026)
    expect(h.headcount).toBe(1.25)
    expect(h.payslipHeadcount).toBe(1)
    // 2024: 1; 2020 to 2023, after the creation, no contract: no employee
    expect(h.previousFiveYears).toEqual([1, 0, 0, 0, 0])
  })

  it('reads the settings for the years the payroll does not hold, most recent first', () => {
    const d = data({ previousHeadcounts: [12, 12, 11, 13, 14], foundedYear: 2018 })
    expect(yearHeadcount(d, 2025, 2026)).toEqual({ value: 12, from: 'settings' })
    expect(yearHeadcount(d, 2021, 2026)).toEqual({ value: 14, from: 'settings' })
    const h = employerHeadcountFrom(d, 2026, 2026)
    expect(h.headcount).toBe(12)
    // The five years before 2026 need the averages of 2020 to 2024: 2020 is not entered
    expect(h.previousFiveYears).toBeNull()
    expect(employerHeadcountFrom(data({ previousHeadcounts: [12, 12], foundedYear: 2024 }), 2026, 2026).previousFiveYears).toEqual([12])
  })

  it('takes the headcount at the end of the month of the first hire, the year of that hire (L130-1, I)', () => {
    const d = data({
      contracts: [
        { kind: 'permanent', startDate: '2026-03-10', endDate: null, workingTimeShare: 1 },
        { kind: 'permanent', startDate: '2026-03-20', endDate: null, workingTimeShare: 0.5 },
        { kind: 'fixed_term', startDate: '2026-04-01', endDate: '2026-06-30', workingTimeShare: 1 },
        { kind: 'corporate_officer', startDate: '2025-01-01', endDate: null, workingTimeShare: 1 },
      ],
      foundedYear: 2025,
    })
    const h = employerHeadcountFrom(d, 2026, 2026)
    expect(h).toMatchObject({ headcount: 1.5, from: 'first_hire', payslipHeadcount: 1 })
    expect(h.sources.some((s) => s.label.includes('L130-1, I'))).toBe(true)
    // The year after: the average of the months of 2026
    expect(employerHeadcountFrom(d, 2027, 2027).from).toBe('payroll')
    // Employees the year before: not the first hire
    expect(employerHeadcountFrom(data({ contracts: [{ kind: 'permanent', startDate: '2026-03-10', endDate: null, workingTimeShare: 1 }], previousHeadcounts: [3], foundedYear: 2020 }), 2026, 2026).from).toBe('settings')
  })
})
