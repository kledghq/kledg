/**
 * Maturities of the receivables and debts at the closing (PCG art. 832-9 and
 * 832-15; form 2057) from the books and the loan register; the schedule of a
 * loan at a closing (lib/loans/rules.ts loanMaturities); the average
 * headcount of the year from the payroll contracts (PCG art. 837-1, C. com.
 * D123-200, CSS R130-1 through @kledg/law Securite_sociale_r130_1.effectifAnnuel and
 * Securite_sociale_r130_1.partDuSalarie).
 */

import { describe, expect, it } from 'vitest'
import { loanMaturities } from '@/lib/loans/rules'
import { debtMaturities, receivableMaturities } from '../maturities'
import { averageHeadcount } from '../headcount'
import type { AccountYear } from '../build-annexe'

const acc = (code: string, balanceCents: number): AccountYear => ({ code, label: code, openingCents: balanceCents, debitCents: 0, creditCents: 0 })

describe('loanMaturities (schedule of the register at the closing)', () => {
  it('linear loan of 12 000 € over 24 months from February 2026: 1 000 € due after one year at 31/12/2026', () => {
    const m = loanMaturities({ principalCents: 1_200_000, rateBp: null, durationMonths: 24, repayment: 'linear', concludedOn: '2026-01-01', firstRepaymentOn: null }, '2026-12-31')
    // 11 instalments of 500 € paid in 2026, 13 left; 12 fall in 2027, one (January 2028) after one year
    expect(m).toEqual({ remainingCents: 650_000, overOneYearCents: 50_000, overFiveYearsCents: 0 })
  })

  it('in fine over 7 years: everything after five years; on demand: within the year', () => {
    expect(loanMaturities({ principalCents: 1_000_000, rateBp: 300, durationMonths: 84, repayment: 'in-fine', concludedOn: '2026-01-15', firstRepaymentOn: null }, '2026-12-31')).toEqual({ remainingCents: 1_000_000, overOneYearCents: 1_000_000, overFiveYearsCents: 1_000_000 })
    expect(loanMaturities({ principalCents: 500_000, rateBp: null, durationMonths: null, repayment: 'on-demand', concludedOn: '2026-03-01', firstRepaymentOn: null }, '2026-12-31')).toEqual({ remainingCents: 500_000, overOneYearCents: 0, overFiveYearsCents: 0 })
  })
})

describe('debtMaturities (PCG art. 832-15)', () => {
  const loan = { accountCode: '164100', kind: 'bank' as const, remainingCents: 700_000, overOneYearCents: 400_000, overFiveYearsCents: 100_000 }

  it('takes the schedule of the register, capped by the balance of the books', () => {
    expect(debtMaturities([acc('164100', -700_000), acc('401000', -50_000)], [loan])).toMatchObject({ overOneYearCents: 400_000, overFiveYearsCents: 100_000, uncovered: [] })
    expect(debtMaturities([acc('164100', -300_000)], [loan])).toMatchObject({ overOneYearCents: 300_000, overFiveYearsCents: 100_000 })
  })

  it('a current account of the associé without a register row is repayable on demand (C. civ. art. 1900)', () => {
    const m = debtMaturities([acc('455100', -2_000_000)], [])
    expect(m).toMatchObject({ overOneYearCents: 0, uncovered: [] })
    expect(m.basis.join(' ')).toContain('remboursables à la demande')
  })

  it('a bank loan of the books without a register row cannot be split', () => {
    expect(debtMaturities([acc('164000', -500_000), acc('168800', -2_000)], []).uncovered).toEqual(['164000'])
  })

  it('a register row serves one account only', () => {
    expect(debtMaturities([acc('164100', -700_000), acc('164200', -700_000)], [{ ...loan, accountCode: null }]).uncovered).toEqual(['164200'])
  })
})

describe('receivableMaturities (PCG art. 832-9)', () => {
  it('deposits (275) after one year, customers within it; loans granted (274) unknown', () => {
    expect(receivableMaturities([acc('275000', 150_000), acc('411000', 300_000)])).toMatchObject({ overOneYearCents: 150_000, uncovered: [] })
    expect(receivableMaturities([acc('274000', 100_000), acc('276800', 1_000)]).uncovered).toEqual(['274000'])
  })
})

describe('averageHeadcount (C. com. D123-200, CSS R130-1)', () => {
  const fy = { startDate: '2026-01-01', endDate: '2026-12-31' }

  it('the officer is not counted: a SASU whose président is paid has no employee', () => {
    expect(averageHeadcount(fy, [{ kind: 'corporate_officer', startDate: '2025-01-01', endDate: null, workingTimeShare: 1 }], true)).toBe(0)
  })

  it('no contract and no salary booked: no employee; salaries without a contract in Kledg: unknown', () => {
    expect(averageHeadcount(fy, [], false)).toBe(0)
    expect(averageHeadcount(fy, [], true)).toBeNull()
  })

  it('an employee full time from 1 July: months without anyone are left out (R130-1, I)', () => {
    expect(averageHeadcount(fy, [{ kind: 'permanent', startDate: '2026-07-01', endDate: null, workingTimeShare: 1 }], true)).toBe(1)
  })

  it('a half-time employee all year counts 0,5', () => {
    expect(averageHeadcount(fy, [{ kind: 'permanent', startDate: '2024-01-01', endDate: null, workingTimeShare: 0.5 }], true)).toBe(0.5)
  })
})
