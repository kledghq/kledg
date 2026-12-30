/**
 * The member states of the law of VAT (lib/invoices/oss.ts): TUE art. 52
 * (`Tue_52.etatMembre`) and, until the end of the transition period, the
 * United Kingdom (Withdrawal Agreement art. 127, 6), and Northern Ireland
 * for goods from 2021-01-01 (Protocol on Ireland and Northern Ireland art. 8
 * and 13, `Protocole_irlande_13.referenceAuxEtatsMembres`).
 */

import { describe, expect, it } from 'vitest'
import { LawNotHeldError } from '@/lib/law/held'
import { isOssCountry, isVatMemberState, memberStateLabel, natureOfLines, paysOf, vatMemberStatesOn } from '../oss'

describe('member states of the law of VAT', () => {
  it('holds the 27 member states today, France included, and no other country', () => {
    const today = vatMemberStatesOn('2026-06-01', 'SERVICES')
    expect(today).toHaveLength(27)
    expect(today).toContain('FR')
    expect(today).toContain('HR')
    for (const country of ['GB', 'IS', 'LI', 'NO', 'CH', 'US', 'XI']) expect(isVatMemberState(country, '2026-06-01', 'SERVICES'), country).toBe(false)
    for (const country of ['GB', 'IS', 'LI', 'NO', 'CH', 'US']) expect(isVatMemberState(country, '2026-06-01', 'GOODS'), country).toBe(false)
  })

  it('keeps the United Kingdom until the end of the transition period (2020-12-31)', () => {
    expect(isVatMemberState('GB', '2019-06-01', 'SERVICES')).toBe(true)
    // Out of the Union on 2020-02-01 (TUE art. 50), still a member state for the VAT law until 2020-12-31 (Withdrawal Agreement art. 127, 6)
    expect(isVatMemberState('GB', '2020-06-01', 'SERVICES')).toBe(true)
    expect(isVatMemberState('GB', '2020-12-31', 'GOODS')).toBe(true)
    expect(isVatMemberState('GB', '2021-01-01', 'SERVICES')).toBe(false)
    expect(isVatMemberState('GB', '2021-01-01', 'GOODS')).toBe(false)
    // The United Kingdom, Northern Ireland (XI) within it and not listed apart
    expect(vatMemberStatesOn('2020-06-01', 'SERVICES')).toHaveLength(28)
    expect(vatMemberStatesOn('2020-12-31', 'GOODS')).not.toContain('XI')
    expect(vatMemberStatesOn('2021-01-01', 'GOODS')).toContain('XI')
  })

  it('reads EL as Greece', () => {
    expect(paysOf('EL').tag).toBe('GR')
    expect(isVatMemberState('el', '2026-06-01', 'SERVICES')).toBe(true)
  })

  it('holds Northern Ireland (XI) for goods from 2021-01-01, never for services after the transition', () => {
    expect(paysOf('xi').tag).toBe('XI')
    // Part of the United Kingdom during the transition period, for goods and services
    expect(isVatMemberState('XI', '2020-12-31', 'GOODS')).toBe(true)
    expect(isVatMemberState('XI', '2020-12-31', 'SERVICES')).toBe(true)
    // Protocol on Ireland and Northern Ireland art. 8 and 13: the Union law on VAT for goods
    expect(isVatMemberState('XI', '2021-01-01', 'GOODS')).toBe(true)
    expect(isVatMemberState('XI', '2021-01-01', 'SERVICES')).toBe(false)
    expect(isVatMemberState('XI', '2026-06-01', 'GOODS')).toBe(true)
    expect(isVatMemberState('XI', '2026-06-01', 'SERVICES')).toBe(false)
    expect(vatMemberStatesOn('2026-06-01', 'GOODS')).toEqual([...vatMemberStatesOn('2026-06-01', 'SERVICES'), 'XI'].sort())
    expect(memberStateLabel('XI')).toBe('Irlande du Nord (XI)')
    expect(memberStateLabel('DE')).toBe('DE')
  })

  it('reads an invoice as goods only when every line is goods', () => {
    expect(natureOfLines([{ nature: 'GOODS' }, { nature: 'GOODS' }])).toBe('GOODS')
    expect(natureOfLines([{ nature: 'GOODS' }, { nature: 'SERVICES' }])).toBe('SERVICES')
    expect(natureOfLines([])).toBe('SERVICES')
  })

  it('declares through the one-stop shop another member state than France', () => {
    expect(isOssCountry('DE', '2026-06-01', 'SERVICES')).toBe(true)
    expect(isOssCountry('FR', '2026-06-01', 'GOODS')).toBe(false)
    expect(isOssCountry(null, '2026-06-01', 'SERVICES')).toBe(false)
    // A distance sale of goods to Northern Ireland, not a B2C service
    expect(isOssCountry('XI', '2026-06-01', 'GOODS')).toBe(true)
    expect(isOssCountry('XI', '2026-06-01', 'SERVICES')).toBe(false)
  })

  it('knows no list before the first version of the treaty held (2016-09-01)', () => {
    expect(() => isVatMemberState('DE', '2016-08-31', 'SERVICES')).toThrow(LawNotHeldError)
    expect(isVatMemberState('DE', '2016-09-01', 'SERVICES')).toBe(true)
  })
})
