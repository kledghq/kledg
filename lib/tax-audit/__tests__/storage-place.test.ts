/**
 * Where the instance stores the invoices (LPF art. L102 C): France needs
 * nothing, another EU state is allowed with online access and declared
 * with the 2065, a state outside the EU needs a convention of mutual
 * assistance; unknown asks the administrator for KLEDG_DATA_COUNTRY.
 */

import { describe, expect, it } from 'vitest'
import { invoiceStoragePlace } from '../storage-place'
import { partnerAdvancePresumedDistributed } from '../law-missing'
import { auditRules, invoiceIntegrityRule } from '../audit-rules'

const DAY = '2026-12-14'

describe('invoiceStoragePlace', () => {
  it('reads the country the administrator declares first', () => {
    expect(invoiceStoragePlace(DAY, { KLEDG_DATA_COUNTRY: 'fr', KLEDG_S3_REGION: 'eu-central-1' })).toMatchObject({ country: 'FR', declaredBy: 'KLEDG_DATA_COUNTRY', status: 'france', declarationRequired: false })
  })

  it('falls back on the region of an S3 bucket whose country is certain', () => {
    expect(invoiceStoragePlace(DAY, { KLEDG_S3_REGION: 'eu-west-3' })).toMatchObject({ country: 'FR', declaredBy: 'KLEDG_S3_REGION', status: 'france' })
    const frankfurt = invoiceStoragePlace(DAY, { KLEDG_S3_REGION: 'eu-central-1' })
    expect(frankfurt).toMatchObject({ country: 'DE', status: 'eu', declarationRequired: true })
    expect(frankfurt.message).toContain('déclaration de résultats (2065)')
    expect(invoiceStoragePlace(DAY, { KLEDG_S3_REGION: 'auto' })).toMatchObject({ country: null, status: 'unknown' })
  })

  it('asks to check a state outside the European Union', () => {
    const place = invoiceStoragePlace(DAY, { KLEDG_DATA_COUNTRY: 'US' })
    expect(place).toMatchObject({ country: 'US', status: 'check', declarationRequired: true })
    expect(place.message).toContain('convention d’assistance mutuelle')
  })

  it('reads Northern Ireland (XI) as outside the Union for the storage, not a rule on goods (Protocol on Ireland and Northern Ireland art. 8 and 13)', () => {
    expect(invoiceStoragePlace(DAY, { KLEDG_DATA_COUNTRY: 'XI' })).toMatchObject({ country: 'XI', status: 'check' })
  })

  it('says it does not know without configuration, and ignores a malformed country', () => {
    for (const env of [{}, { KLEDG_DATA_COUNTRY: 'France' }]) {
      const place = invoiceStoragePlace(DAY, env)
      expect(place).toMatchObject({ country: null, declaredBy: null, status: 'unknown', declarationRequired: null })
      expect(place.message).toContain('KLEDG_DATA_COUNTRY')
      expect(place.sources.map((s) => s.label)).toEqual(['LPF, art. L102 C'])
    }
  })
})

describe('rules of an audit of the books', () => {
  it('the FEC at a vérification (LPF L47 A) and an examen de comptabilité (L47 AA), its fine (CGI 1729 D), the documentation of the processing (L13, IV), the fine of CGI 1734', () => {
    expect(auditRules(DAY)).toMatchObject({
      fecAtAuditStart: true,
      copiesDays: 15,
      remote: { sendFecDays: 15, answerMonths: 6 },
      fecFine: { presentationCents: 500_000, reassessmentRatePercent: 10, transmissionCents: 500_000 },
      processingDocumentationRequired: true,
      communicationFineCents: 1_000_000,
    })
    expect(auditRules('2027-06-01').sources.map((s) => s.label)).toContain('LPF, art. L47 A')
  })

  it('integrity of invoices from 2027 (LPF L102 B bis), from what Kledg checks', () => {
    const clean = { unsealed: 0, alteredInvoices: 0, alteredFiles: 0 }
    expect(invoiceIntegrityRule({ asOf: '2026-12-31', ...clean })).toMatchObject({ required: false, requiredFrom: '2027-01-01', compliant: null })
    expect(invoiceIntegrityRule({ asOf: '2027-01-01', ...clean })).toMatchObject({ required: true, compliant: true })
    expect(invoiceIntegrityRule({ asOf: '2027-01-01', ...clean, alteredInvoices: 1 }).compliant).toBe(false)
    expect(invoiceIntegrityRule({ asOf: '2027-01-01', ...clean, unsealed: 3 }).compliant).toBe(false)
  })

  it('associé advances presumed distributed (CGI 111 a), with the days of CGI 117 and the fine of CGI 1759', () => {
    expect(partnerAdvancePresumedDistributed({ asOf: DAY, debitCents: 3_000_000_000 })).toMatchObject({ presumedDistributed: true, answerDays: 30, fineRateBp: 10_000 })
    expect(partnerAdvancePresumedDistributed({ asOf: DAY, debitCents: 0 }).presumedDistributed).toBe(false)
  })
})
