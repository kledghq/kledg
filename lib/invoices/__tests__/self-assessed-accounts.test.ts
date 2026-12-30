/**
 * Accounts of self-assessed VAT (PCG art. 1214-44 through Pcg_1214_44.compteDeTaxe of
 * @kledg/law; GAPS 121 of kledg-law): 4452 for intra-Community VAT only,
 * sub-accounts of 4457 for the other self-assessments; the former
 * sub-accounts of 4452 are still read.
 */

import { describe, expect, it } from 'vitest'
import { isSelfAssessedDueCode, isSelfAssessedDueOf, SELF_ASSESSED_DUE_ACCOUNTS, selfAssessedKindOf, supplierInOtherMemberState } from '../self-assessed-accounts'

describe('self-assessed VAT accounts', () => {
  it('books intra-Community VAT on 4452 and the others on sub-accounts of 4457', () => {
    expect(Object.fromEntries(Object.entries(SELF_ASSESSED_DUE_ACCOUNTS).map(([k, a]) => [k, a.code]))).toEqual({
      intraCommunity: '4452',
      foreignServices: '44572',
      domestic: '44573',
      imports: '44575',
      art2831: '44576',
    })
    expect(SELF_ASSESSED_DUE_ACCOUNTS.intraCommunity.label).toBe('TVA due intracommunautaire')
  })

  it('reads the current and the former accounts, and their subdivisions', () => {
    for (const code of ['4452', '445200', '44526', '445730', '44527', '44575', '44528', '445760', '44572']) expect(isSelfAssessedDueCode(code), code).toBe(true)
    for (const code of ['44571', '445710', '44574', '44578', '44579', '44566']) expect(isSelfAssessedDueCode(code), code).toBe(false)
    expect(isSelfAssessedDueOf('domestic', '44526')).toBe(true)
    expect(isSelfAssessedDueOf('domestic', '445730')).toBe(true)
    expect(isSelfAssessedDueOf('imports', '44526')).toBe(false)
  })

  it('tells a supplier of another member state by its VAT number, else its country', () => {
    expect(supplierInOtherMemberState({ vatNumber: 'IE 6388047V' }, '2026-06-01', 'SERVICES')).toBe(true)
    expect(supplierInOtherMemberState({ vatNumber: 'EL094014201' }, '2026-06-01', 'SERVICES')).toBe(true)
    expect(supplierInOtherMemberState({ vatNumber: 'FR40303265045' }, '2026-06-01', 'SERVICES')).toBe(false)
    expect(supplierInOtherMemberState({ vatNumber: null, country: 'DE' }, '2026-06-01', 'SERVICES')).toBe(true)
    expect(supplierInOtherMemberState({ vatNumber: null, country: 'US' }, '2026-06-01', 'SERVICES')).toBe(false)
    expect(supplierInOtherMemberState({}, '2026-06-01', 'SERVICES')).toBe(false)
    // A British supplier was of a member state for the VAT law until the end of the transition period (Withdrawal Agreement art. 127, 6)
    expect(supplierInOtherMemberState({ vatNumber: 'GB123456789' }, '2020-12-31', 'SERVICES')).toBe(true)
    expect(supplierInOtherMemberState({ vatNumber: 'GB123456789' }, '2021-01-01', 'SERVICES')).toBe(false)
    // Northern Ireland (XI, address in GB): a member state for goods from 2021-01-01, not for services (Protocol on Ireland and Northern Ireland art. 8 and 13)
    expect(supplierInOtherMemberState({ vatNumber: 'XI123456789', country: 'GB' }, '2026-06-01', 'GOODS')).toBe(true)
    expect(supplierInOtherMemberState({ vatNumber: 'XI123456789', country: 'GB' }, '2026-06-01', 'SERVICES')).toBe(false)
    expect(supplierInOtherMemberState({ vatNumber: 'XI123456789' }, '2021-01-01', 'GOODS')).toBe(true)
    expect(supplierInOtherMemberState({ vatNumber: 'XI123456789' }, '2020-12-31', 'SERVICES')).toBe(true)
  })

  it('gives the kind of a reverse charged purchase', () => {
    expect(selfAssessedKindOf('INTRA_EU_ACQUISITION', {}, '2026-06-01')).toBe('intraCommunity')
    expect(selfAssessedKindOf('FOREIGN_SERVICES', { vatNumber: 'DE811569869' }, '2026-06-01')).toBe('intraCommunity')
    expect(selfAssessedKindOf('FOREIGN_SERVICES', { country: 'US' }, '2026-06-01')).toBe('foreignServices')
    expect(selfAssessedKindOf('DOMESTIC', { country: 'FR' }, '2026-06-01')).toBe('domestic')
  })
})
