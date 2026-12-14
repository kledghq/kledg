/**
 * Where the instance stores the invoices (LPF art. L102 C): France needs
 * nothing, another EU state is allowed with online access and declared
 * with the 2065, a state outside the EU needs a convention of mutual
 * assistance; unknown asks the administrator for KLEDG_DATA_COUNTRY.
 */

import { describe, expect, it } from 'vitest'
import { invoiceStoragePlace } from '../storage-place'
import { invoiceStoragePlaceRule, invoiceIntegrityRequired, communicationRefusalFine, computerisedProcessingDocumentation, bankAccountRequired, partnerAdvancePresumedDistributed } from '../law-missing'

describe('invoiceStoragePlace', () => {
  it('reads the country the administrator declares first', () => {
    expect(invoiceStoragePlace({ KLEDG_DATA_COUNTRY: 'fr', KLEDG_S3_REGION: 'eu-central-1' })).toMatchObject({ country: 'FR', declaredBy: 'KLEDG_DATA_COUNTRY', status: 'france', declarationRequired: false })
  })

  it('falls back on the region of an S3 bucket whose country is certain', () => {
    expect(invoiceStoragePlace({ KLEDG_S3_REGION: 'eu-west-3' })).toMatchObject({ country: 'FR', declaredBy: 'KLEDG_S3_REGION', status: 'france' })
    const frankfurt = invoiceStoragePlace({ KLEDG_S3_REGION: 'eu-central-1' })
    expect(frankfurt).toMatchObject({ country: 'DE', status: 'eu', declarationRequired: true })
    expect(frankfurt.message).toContain('déclaration de résultats (2065)')
    expect(invoiceStoragePlace({ KLEDG_S3_REGION: 'auto' })).toMatchObject({ country: null, status: 'unknown' })
  })

  it('asks to check a state outside the European Union', () => {
    const place = invoiceStoragePlace({ KLEDG_DATA_COUNTRY: 'US' })
    expect(place).toMatchObject({ country: 'US', status: 'check', declarationRequired: true })
    expect(place.message).toContain('convention d’assistance mutuelle')
  })

  it('says it does not know without configuration, and ignores a malformed country', () => {
    for (const env of [{}, { KLEDG_DATA_COUNTRY: 'France' }]) {
      const place = invoiceStoragePlace(env)
      expect(place).toMatchObject({ country: null, declaredBy: null, status: 'unknown', declarationRequired: null })
      expect(place.message).toContain('KLEDG_DATA_COUNTRY')
      expect(place.sources.map((s) => s.label)).toEqual(['LPF, art. L102 C'])
    }
  })
})

describe('LAW-MISSING rules of the tax audit', () => {
  it('storage place (LPF L102 C)', () => {
    expect(invoiceStoragePlaceRule({ country: 'FR', electronic: false, euMember: true })).toMatchObject({ allowed: true, declarationRequired: false })
    expect(invoiceStoragePlaceRule({ country: 'BE', electronic: false, euMember: true })).toMatchObject({ allowed: false, declarationRequired: true })
    expect(invoiceStoragePlaceRule({ country: 'BE', electronic: true, euMember: true })).toMatchObject({ allowed: true, declarationRequired: true })
    expect(invoiceStoragePlaceRule({ country: 'US', electronic: true, euMember: false })).toMatchObject({ allowed: null, declarationRequired: true })
  })

  it('integrity of invoices from 2027 (LPF L102 B bis), documentation of the processing (LPF L13, IV), fine of CGI 1734', () => {
    expect(invoiceIntegrityRequired({ asOf: '2026-12-31' }).required).toBe(false)
    expect(invoiceIntegrityRequired({ asOf: '2027-01-01' })).toMatchObject({ required: true, from: '2027-01-01' })
    expect(computerisedProcessingDocumentation({ computerised: true })).toMatchObject({ required: true, contents: ['analysis', 'programming', 'execution'] })
    expect(communicationRefusalFine().fineCents).toBe(1_000_000)
  })

  it('bank account of a commercial company (C. com. L123-24), associé advances (CGI 111 a, 117, 1759)', () => {
    expect(bankAccountRequired({ commercial: true }).required).toBe(true)
    expect(bankAccountRequired({ commercial: false }).required).toBe(false)
    expect(partnerAdvancePresumedDistributed({ debitCents: 1 })).toMatchObject({ presumedDistributed: true, answerDays: 30, fineRateBp: 10_000 })
    expect(partnerAdvancePresumedDistributed({ debitCents: 0 }).presumedDistributed).toBe(false)
  })
})
