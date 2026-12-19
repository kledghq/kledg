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
import { CGI_1770_DUODECIES, COMPLY_WITHIN_DAYS, MISSING_ATTESTATION_FINE_CENTS } from '../anti-fraud-law-missing'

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
  it('takes the root of the major version', () => {
    expect(majorRoot('1.4.0')).toBe('1')
    expect(majorRoot('0.12.0-rc.1')).toBe('0')
  })
})

describe('fine without a certificate or an attestation', () => {
  it('is 7 500 € per software, with sixty days to comply (CGI art. 1770 duodecies)', () => {
    expect(MISSING_ATTESTATION_FINE_CENTS).toBe(750_000)
    expect(COMPLY_WITHIN_DAYS).toBe(60)
    expect(CGI_1770_DUODECIES.label).toBe('CGI, art. 1770 duodecies')
  })
})
