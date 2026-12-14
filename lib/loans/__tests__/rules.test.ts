/**
 * Rules of the 2062 (lib/loans/rules.ts): the yearly schedule of a loan,
 * which contracts of a year are declared (CGI ann. III art. 49 B; ann. IV
 * art. 23 L: dispensed at 5 000 € or less, and for bank loans; contracts
 * of the year counted together), and whether the books show loans the
 * register lacks.
 */

import { describe, expect, it } from 'vitest'
import { coveredBy, loanDeclarations, loanReturnStatus, loanSchedule, type BookLoanMovement, type RegisteredLoan } from '../rules'

const loan = (id: string, over: Partial<RegisteredLoan> = {}): RegisteredLoan => ({ id, kind: 'associate-current-account', intermediaryName: null, principalCents: 1_000_000, concludedOn: '2026-03-01', accountCode: null, ...over })
const move = (over: Partial<BookLoanMovement> = {}): BookLoanMovement => ({ accountCode: '455100', auxiliary: null, creditCents: 1_000_000, debitCents: 0, firstCreditOn: '2026-03-01', kind: 'associate-current-account', ...over })

describe('loanSchedule', () => {
  it('splits constant instalments by calendar year, the principal repaid in full', () => {
    const rows = loanSchedule({ principalCents: 1_200_000, rateBp: 600, durationMonths: 24, repayment: 'constant-instalments', concludedOn: '2026-10-15', firstRepaymentOn: null })
    expect(rows.map((r) => r.year)).toEqual([2026, 2027, 2028])
    expect(rows.reduce((s, r) => s + r.principalCents, 0)).toBe(1_200_000)
    // Two instalments in 2026 (15/11 and 15/12): interest of the first month is 12 000 € × 6 % / 12 = 60 €
    expect(rows[0].interestCents).toBeGreaterThan(6_000)
    expect(rows[0].interestCents).toBeLessThan(12_000)
  })

  it('repays in fine at the last month, with interest each month', () => {
    const rows = loanSchedule({ principalCents: 1_000_000, rateBp: 1200, durationMonths: 12, repayment: 'in-fine', concludedOn: '2026-01-01', firstRepaymentOn: '2026-01-31' })
    expect(rows).toEqual([{ year: 2026, principalCents: 1_000_000, interestCents: 120_000 }])
  })

  it('repays linear parts, the remainder on the last one', () => {
    const rows = loanSchedule({ principalCents: 1_000_000, rateBp: null, durationMonths: 3, repayment: 'linear', concludedOn: '2026-11-30', firstRepaymentOn: null })
    expect(rows).toEqual([
      { year: 2026, principalCents: 333_333, interestCents: 0 },
      { year: 2027, principalCents: 666_667, interestCents: 0 },
    ])
  })

  it('gives no schedule for a current account repaid on demand', () => {
    expect(loanSchedule({ principalCents: 1_000_000, rateBp: 100, durationMonths: null, repayment: 'on-demand', concludedOn: '2026-01-01', firstRepaymentOn: null })).toEqual([])
  })
})

describe('loanDeclarations', () => {
  it('declares a contract above 5 000 € and leaves one at 5 000 € or less', () => {
    expect(loanDeclarations(2026, [loan('a', { principalCents: 500_001 })]).declarations.get('a')).toBe('to-declare')
    expect(loanDeclarations(2026, [loan('a', { principalCents: 500_000 })]).declarations.get('a')).toBe('under-threshold')
  })

  it('counts the contracts of the year together (49 B, 2, b)', () => {
    const { declarations, totalCents } = loanDeclarations(2026, [loan('a', { principalCents: 300_000 }), loan('b', { principalCents: 300_000, kind: 'associate-loan' })])
    expect(totalCents).toBe(600_000)
    expect([...declarations.values()]).toEqual(['to-declare', 'to-declare'])
  })

  it('dispenses a bank loan and leaves one through an intermediary to it, and ignores other years', () => {
    const { declarations, totalCents } = loanDeclarations(2026, [loan('bank', { kind: 'bank', principalCents: 5_000_000 }), loan('int', { intermediaryName: 'Notaire' }), loan('old', { concludedOn: '2025-12-31' })])
    expect(declarations.get('bank')).toBe('exempt')
    expect(declarations.get('int')).toBe('intermediary')
    expect(declarations.has('old')).toBe(false)
    expect(totalCents).toBe(0)
  })
})

describe('loanReturnStatus', () => {
  it('is required when a contract of the year is to declare', () => {
    expect(loanReturnStatus(2026, [loan('a')], [move()]).status).toBe('required')
  })

  it('asks to check sums lent by an associate the register does not cover', () => {
    const result = loanReturnStatus(2026, [], [move({ creditCents: 800_000 })])
    expect(result.status).toBe('to-check')
    expect(result.uncovered).toHaveLength(1)
  })

  it('never asks for a bank loan of the books', () => {
    expect(loanReturnStatus(2026, [], [move({ accountCode: '164000', kind: 'bank', creditCents: 5_000_000 })]).status).toBe('not-required')
  })

  it('matches a movement by the account of the register row, else by its kind', () => {
    expect(coveredBy(move({ accountCode: '455110' }), [loan('a', { accountCode: '4551' })])?.id).toBe('a')
    expect(coveredBy(move({ accountCode: '168800', kind: 'other-loan' }), [loan('b', { kind: 'associate-loan' })])?.id).toBe('b')
    expect(coveredBy(move({ accountCode: '168800', kind: 'other-loan' }), [loan('c', { accountCode: '455' })])).toBeNull()
  })
})
