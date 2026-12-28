/**
 * The member states of the law of VAT (lib/invoices/oss.ts): TUE art. 52
 * (`Tue_52.etatMembre`) and, until the end of the transition period, the
 * United Kingdom (Withdrawal Agreement art. 127, 6,
 * `Accord_retrait_127.referenceAuxEtatsMembres`).
 */

import { describe, expect, it } from 'vitest'
import { LawNotHeldError } from '@/lib/law/held'
import { isOssCountry, isVatMemberState, paysOf, vatMemberStatesOn } from '../oss'

describe('member states of the law of VAT', () => {
  it('holds the 27 member states today, France included, and no other country', () => {
    const today = vatMemberStatesOn('2026-06-01')
    expect(today).toHaveLength(27)
    expect(today).toContain('FR')
    expect(today).toContain('HR')
    for (const country of ['GB', 'IS', 'LI', 'NO', 'CH', 'US']) expect(isVatMemberState(country, '2026-06-01'), country).toBe(false)
  })

  it('keeps the United Kingdom until the end of the transition period (2020-12-31)', () => {
    expect(isVatMemberState('GB', '2019-06-01')).toBe(true)
    // Out of the Union on 2020-02-01 (TUE art. 50), still a member state for the VAT law until 2020-12-31 (Withdrawal Agreement art. 127, 6)
    expect(isVatMemberState('GB', '2020-06-01')).toBe(true)
    expect(isVatMemberState('GB', '2020-12-31')).toBe(true)
    expect(isVatMemberState('GB', '2021-01-01')).toBe(false)
    expect(vatMemberStatesOn('2020-06-01')).toHaveLength(28)
  })

  it('reads EL as Greece, and Northern Ireland (XI) as a country outside the Union', () => {
    expect(paysOf('EL').tag).toBe('GR')
    expect(isVatMemberState('el', '2026-06-01')).toBe(true)
    expect(paysOf('XI').tag).toBe('AutrePays')
    expect(isVatMemberState('XI', '2026-06-01')).toBe(false)
  })

  it('declares through the one-stop shop another member state than France', () => {
    expect(isOssCountry('DE', '2026-06-01')).toBe(true)
    expect(isOssCountry('FR', '2026-06-01')).toBe(false)
    expect(isOssCountry(null, '2026-06-01')).toBe(false)
  })

  it('knows no list before the first version of the treaty held (2016-09-01)', () => {
    expect(() => isVatMemberState('DE', '2016-08-31')).toThrow(LawNotHeldError)
    expect(isVatMemberState('DE', '2016-09-01')).toBe(true)
  })
})
