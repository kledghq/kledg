/**
 * Pure parts of the archives of the ledger (CGI art. 286, I, 3° bis;
 * BOI-TVA-DECLA-30-10-30 § 220 to 260): the next closed period to archive,
 * the retention from @kledg/law (accountingRecordsRetention and
 * taxRecordsRetention, the later), the notice and the draft attestation of
 * the publisher (BOI-LETTRE-000242), never signed.
 */

import { describe, expect, it } from 'vitest'
import { accountingRecordsRetention, taxRecordsRetention } from '@kledg/law'
import { archiveKeepUntil, archiveNotice, nextArchivablePeriod } from '../ledger-archive.service'
import { attestationDraft, DRAFT_BANNER, majorRoot } from '../attestation-draft'
import { archiveLegalBasis, cashRegisterStatus } from '../cash-register'

const year = { startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, periodLockedThrough: null as string | null }

describe('nextArchivablePeriod', () => {
  it('waits for a closed period', () => {
    expect(nextArchivablePeriod(year, null)).toBeNull()
  })
  it('archives from the first day of the year to the closed day, then from the day after', () => {
    expect(nextArchivablePeriod({ ...year, periodLockedThrough: '2026-03-31' }, null)).toEqual({ reason: 'period_lock', periodStart: '2026-01-01', periodEnd: '2026-03-31' })
    expect(nextArchivablePeriod({ ...year, periodLockedThrough: '2026-06-30' }, '2026-03-31')).toEqual({ reason: 'period_lock', periodStart: '2026-04-01', periodEnd: '2026-06-30' })
    expect(nextArchivablePeriod({ ...year, periodLockedThrough: '2026-03-31' }, '2026-03-31')).toBeNull()
  })
  it('archives the rest of a closed year up to its last day', () => {
    expect(nextArchivablePeriod({ ...year, isClosed: true, periodLockedThrough: '2026-11-30' }, '2026-11-30')).toEqual({ reason: 'closing', periodStart: '2026-12-01', periodEnd: '2026-12-31' })
    expect(nextArchivablePeriod({ ...year, isClosed: true }, '2026-12-31')).toBeNull()
  })
})

describe('archiveKeepUntil', () => {
  it('keeps the archive until the later of the two retentions of @kledg/law', () => {
    const books = accountingRecordsRetention({ asOf: '2026-12-31' })
    const tax = taxRecordsRetention({ asOf: '2026-03-31' })
    if (!books.applicable || !tax.applicable) throw new Error('retention not held')
    expect(archiveKeepUntil('2026-12-31', '2026-03-31')).toBe(books.keepUntil > tax.keepUntil ? books.keepUntil : tax.keepUntil)
    expect(archiveKeepUntil('2026-12-31', '2026-03-31')).toBe('2036-12-31')
  })
})

describe('archiveNotice', () => {
  it('describes the content in French and cites the legal basis', () => {
    const notice = archiveNotice({ companyName: 'Boulangerie', siren: '123456789', fiscalYear: 2026, periodStart: '2026-01-01', periodEnd: '2026-01-31', fecName: '123456789FEC20260131.txt', entryCount: 2, keepUntil: '2036-12-31' })
    expect(notice).toContain('CGI, art. 286, I, 3° bis')
    expect(notice).toContain('123456789FEC20260131.txt')
    expect(notice).toContain("jusqu'au 31/12/2036")
    expect(notice).not.toMatch(/\u2014/)
  })
})

describe('attestationDraft', () => {
  const draft = attestationDraft({ version: '0.12.3', companyName: 'Boulangerie', today: '2026-12-19' })
  it('is marked unsigned and leaves the signatures blank', () => {
    expect(draft.startsWith(DRAFT_BANNER)).toBe(true)
    expect(draft).toContain('Volet 1')
    expect(draft).toContain('Volet 2')
    expect(draft.match(/Signature[^\r\n]*\[à compléter\]/g)).toHaveLength(2)
    expect(draft).toContain('C. pén., art. 441-1')
  })
  it('fills in what the software knows', () => {
    expect(draft).toContain('version n° 0.12.3')
    expect(draft).toContain('racine suivante\u00a0: 0')
    expect(draft).toContain('société Boulangerie')
    expect(draft).toContain('n’est pas un système de caisse')
  })
  it('takes the model and the penalty of a false attestation from @kledg/law, and says the attestation stops being accepted in 2027', () => {
    expect(draft).toContain('BOI-LETTRE-000242')
    expect(draft).toMatch(/puni de 3 ans d’emprisonnement et de 45\s000\s€ d’amende \(C\. pén\., art\. 441-1\)/)
    expect(draft).toContain('À partir du 1er janvier 2027, l’attestation de l’éditeur ne sera plus acceptée')
    const later = attestationDraft({ version: '0.12.3', companyName: 'Boulangerie', today: '2027-02-01' })
    expect(later).toContain('l’attestation de l’éditeur n’est plus acceptée')
  })
  it('takes the root of the major version', () => {
    expect(majorRoot('1.4.0')).toBe('1')
    expect(majorRoot('0.12.0-rc.1')).toBe('0')
  })
})

describe('cash register software (CGI art. 286, I, 3° bis; CGI art. 1770 duodecies; CIBS art. L216-40)', () => {
  it('requires the four conditions, accepts the attestation in 2026 and fines 7 500 € per software with sixty days to comply', () => {
    const status = cashRegisterStatus({ asOf: '2026-12-19', franchise: false })
    if (!status.applicable) throw new Error('rule not held')
    expect(status.exempt).toBe(false)
    expect(status.conditions.map((c) => c.id)).toEqual(['inalterability', 'security', 'conservation', 'archiving'])
    expect(status.proof).toMatchObject({ certificateAccepted: true, publisherAttestationAccepted: true })
    expect(status.fine).toMatchObject({ perSoftwareCents: 750_000, complyWithinDays: 60, newFineIfNotComplied: true })
    expect(status.fine?.sources[0].label).toMatch(/^CGI, art\. 1770 duodecies/)
  })
  it('announces that from 1 January 2027 only the certificate proves it', () => {
    const status = cashRegisterStatus({ asOf: '2026-12-19', franchise: false })
    if (!status.applicable) throw new Error('rule not held')
    expect(status.upcoming).toMatchObject({ asOf: '2027-01-01', certificateAccepted: true, publisherAttestationAccepted: false })
    const next = cashRegisterStatus({ asOf: '2027-03-01', franchise: false })
    if (!next.applicable) throw new Error('rule not held')
    expect(next.proof.publisherAttestationAccepted).toBe(false)
    expect(next.sources.map((s) => s.label)).toContain('CIBS, art. L216-40')
  })
  it('exempts the franchise en base until 2026, not from 2027 (exemptions left to the decree)', () => {
    const status = cashRegisterStatus({ asOf: '2026-06-30', franchise: true })
    if (!status.applicable) throw new Error('rule not held')
    expect(status.exempt).toBe(true)
    expect(status.upcoming).toMatchObject({ exempt: false })
  })
  it('holds no rule before 2022: nothing is assumed', () => {
    expect(cashRegisterStatus({ asOf: '2021-06-30', franchise: false })).toEqual({ asOf: '2021-06-30', applicable: false })
    expect(archiveLegalBasis('2021-06-30').map((s) => s.label)).toEqual(['CGI, art. 286, I, 3° bis', 'BOI-TVA-DECLA-30-10-30, § 220 à 260'])
  })
})
