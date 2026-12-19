import { describe, expect, it } from 'vitest'
import { collectiveAccountOfTiers, tiersKindOfAccount } from '../entry-line-tiers'

describe('tiersKindOfAccount (#268)', () => {
  it('takes a customer on a 41 account and a supplier on a 40 account (PCG art. 932-1)', () => {
    expect(tiersKindOfAccount('411')).toBe('CUSTOMER')
    expect(tiersKindOfAccount('411000')).toBe('CUSTOMER')
    expect(tiersKindOfAccount('419100')).toBe('CUSTOMER')
    expect(tiersKindOfAccount('401')).toBe('SUPPLIER')
    expect(tiersKindOfAccount('404000')).toBe('SUPPLIER')
  })

  it('takes no tiers on other accounts', () => {
    expect(tiersKindOfAccount('421')).toBeNull()
    expect(tiersKindOfAccount('706000')).toBeNull()
    expect(tiersKindOfAccount('')).toBeNull()
    expect(tiersKindOfAccount(undefined)).toBeNull()
  })
})

describe('collectiveAccountOfTiers (#268)', () => {
  const chart = [{ code: '401000' }, { code: '411' }, { code: '4111' }, { code: '706000' }]

  it('uses the collective account set on the tiers', () => {
    expect(collectiveAccountOfTiers({ kind: 'CUSTOMER', collectiveAccountCode: '4111' }, chart)).toEqual({ code: '4111' })
  })

  it('falls back to the 411 or 401 root of the chart, like the invoices', () => {
    expect(collectiveAccountOfTiers({ kind: 'CUSTOMER', collectiveAccountCode: null }, chart)).toEqual({ code: '411' })
    expect(collectiveAccountOfTiers({ kind: 'SUPPLIER' }, chart)).toEqual({ code: '401000' })
  })

  it('answers null when the chart has no such account', () => {
    expect(collectiveAccountOfTiers({ kind: 'CUSTOMER', collectiveAccountCode: '4119' }, chart)).toBeNull()
    expect(collectiveAccountOfTiers({ kind: 'SUPPLIER' }, [{ code: '411' }])).toBeNull()
  })
})
