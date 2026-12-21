/**
 * Rules lib/accounting takes from @kledg/law: double entry (PCG art. 1031-1),
 * account classes (art. 1111-1), labels of the list (art. 1121-1),
 * retention of the books (Code de commerce L123-22), the result (art.
 * 1211-12). Entry mentions (R123-174): lib/import excel-import.db.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { entryBalance } from '../entry-balance'
import { isAccountCode, isAccountReference } from '../account-code'
import { OPENING_PRESETS, checkOpeningLines } from '../opening-balance/opening-lines'
import { companyHasBooksMessage } from '../errors'
import { computeClosingEntry } from '../fiscal-year-closure/closing-entries'

describe('entryBalance', () => {
  it('balances two lines and refuses one line or unequal sides', () => {
    expect(entryBalance([{ debitCents: 100, creditCents: 0 }, { debitCents: 0, creditCents: 100 }])).toMatchObject({ atLeastTwoLines: true, sidesEqual: true })
    expect(entryBalance([{ debitCents: 100, creditCents: 100 }])).toMatchObject({ atLeastTwoLines: false, sidesEqual: true })
    expect(entryBalance([{ debitCents: 100, creditCents: 0 }, { debitCents: 0, creditCents: 99 }]).sidesEqual).toBe(false)
    expect(entryBalance([{ debitCents: 0, creditCents: 0 }, { debitCents: 0, creditCents: 0 }])).toMatchObject({ atLeastTwoLines: true, sidesEqual: true, tooLarge: false })
    // 2^31 cents and more stay exact
    expect(entryBalance([{ debitCents: 3_000_000_000_00, creditCents: 0 }, { debitCents: 0, creditCents: 3_000_000_000_00 }]).sidesEqual).toBe(true)
  })

  it('refuses as too large an entry past 2^53 cents, which the law cannot read, with exact sums', () => {
    const max = 999_999_999_999_999 // 9 999 999 999 999,99 €
    const lines = [
      ...Array.from({ length: 100 }, () => ({ debitCents: max, creditCents: 0 })),
      ...Array.from({ length: 100 }, (_, i) => ({ debitCents: 0, creditCents: i === 0 ? max - 1 : max })),
    ]
    const check = entryBalance(lines)
    expect(check).toMatchObject({ tooLarge: true, sidesEqual: false, atLeastTwoLines: true })
    expect(check.totalDebitCents - check.totalCreditCents).toBe(BigInt(1))
    expect(entryBalance(lines.map((l) => ({ ...l, creditCents: l.creditCents === max - 1 ? max : l.creditCents }))).tooLarge).toBe(true)
  })
})

describe('account numbers', () => {
  it('accepts classes 1 to 8 for a new account, class 9 only for an existing one', () => {
    expect(isAccountCode('411000')).toBe(true)
    expect(isAccountCode('801')).toBe(true)
    expect(isAccountCode('901')).toBe(false)
    expect(isAccountCode('011')).toBe(false)
    expect(isAccountCode('4')).toBe(false)
    expect(isAccountReference('901')).toBe(true)
    expect(isAccountReference('011')).toBe(false)
  })
})

describe('opening balances', () => {
  it('labels the presets as the list of PCG art. 1121-1', () => {
    expect(OPENING_PRESETS.find((p) => p.accountCode === '120')?.label).toBe("Résultat de l'exercice - bénéfice")
    expect(OPENING_PRESETS.find((p) => p.accountCode === '512')?.label).toBe('Banques')
    expect(OPENING_PRESETS).toHaveLength(13)
  })

  it('refuses a class 6 account and an unbalanced opening', () => {
    const check = checkOpeningLines([
      { accountCode: '512', debitCents: 1000, creditCents: 0 },
      { accountCode: '606', debitCents: 0, creditCents: 900 },
    ])
    expect(check.errors.join(' ')).toContain('606')
    expect(check.errors.join(' ')).toContain('équilibré')
  })
})

describe('retention of the books (L123-22)', () => {
  it('says ten years', () => {
    expect(companyHasBooksMessage('2026-12-13')).toContain('conservés 10 ans')
  })
})

describe('result of the year (PCG art. 1211-12)', () => {
  it('books a loss to 129 and a profit to 120', () => {
    const loss = computeClosingEntry([
      { code: '606', debitCents: 30_000, creditCents: 0 },
      { code: '706', debitCents: 0, creditCents: 10_000 },
    ])
    expect(loss.resultCents).toBe(-20_000)
    expect(loss.lines.at(-1)).toEqual({ code: '129', debitCents: 20_000, creditCents: 0 })
    const profit = computeClosingEntry([
      { code: '706', debitCents: 0, creditCents: 300_000_000_000 },
      { code: '606', debitCents: 100_000_000_000, creditCents: 0 },
    ])
    expect(profit.lines.at(-1)).toEqual({ code: '120', debitCents: 0, creditCents: 200_000_000_000 })
  })
})
