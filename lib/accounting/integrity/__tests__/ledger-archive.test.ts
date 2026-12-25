/**
 * Pure parts of the archives of the ledger (CGI art. 286, I, 3° bis;
 * BOI-TVA-DECLA-30-10-30 § 220 to 260): the next closed period to archive,
 * the retention from @kledg/law (Ccom_l123_22.conservation and
 * Lpf_l102_b.conservation, the later), the notice, and the obligation of the
 * company's own cash system (cash-register.ts).
 */

import { describe, expect, it } from 'vitest'
import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import * as Lpf_l102_b from '@kledg/law/Lpf_l102_b'
import { date, isoDate } from '@kledg/law/valeurs'
import { archiveKeepUntil, archiveNotice, nextArchivablePeriod } from '../ledger-archive.service'
import { cashRegisterStatus } from '../cash-register'
import { archiveLegalBasis } from '../archive-basis'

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
    const books = isoDate(Ccom_l123_22.conservation({ dateAppreciationIn: date('2026-12-31') }).finDeConservation)
    const tax = isoDate(Lpf_l102_b.conservation({ dateAppreciationIn: date('2026-03-31') }).finDeConservation)
    expect(archiveKeepUntil('2026-12-31', '2026-03-31')).toBe(books > tax ? books : tax)
    expect(archiveKeepUntil('2026-12-31', '2026-03-31')).toBe('2036-12-31')
  })
})

describe('archiveNotice', () => {
  it('describes the content in French and cites the legal basis', () => {
    const notice = archiveNotice({ companyName: 'Boulangerie', siren: '123456789', fiscalYear: 2026, periodStart: '2026-01-01', periodEnd: '2026-01-31', fecName: '123456789FEC20260131.txt', entryCount: 2, keepUntil: '2036-12-31' })
    expect(notice).toContain('Code de commerce, art. L123-22')
    expect(notice).toContain('LPF, art. L47 A')
    expect(notice).not.toContain('286')
    expect(notice).toContain('123456789FEC20260131.txt')
    expect(notice).toContain("jusqu'au 31/12/2036")
    expect(notice).not.toMatch(/\u2014/)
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
  it('lists what the attestation of the company\'s cash-system publisher must hold, while it is accepted (BOI-LETTRE-000242)', () => {
    const status = cashRegisterStatus({ asOf: '2026-12-19', franchise: false })
    if (!status.applicable || !status.attestationCheck) throw new Error('attestation not accepted')
    expect(status.attestationCheck.source.label).toMatch(/^BOI-LETTRE-000242/)
    expect(status.attestationCheck.publisherFields.map((f) => f.label)).toContain('Nom et références du logiciel ou système de caisse')
    expect(status.attestationCheck.companyFields.map((f) => f.label)).toContain('Raison sociale de l’entreprise utilisatrice')
    expect(status.attestationCheck).toMatchObject({ validOnlyWithPart2: true, falseAttestationPenalty: { prisonYears: 3, fineCents: 4_500_000 } })
    const next = cashRegisterStatus({ asOf: '2027-03-01', franchise: false })
    if (!next.applicable) throw new Error('rule not held')
    expect(next.attestationCheck).toBeNull()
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
  it('exempts the franchise en base before and after 2027: CGI art. 286, I, 3° bis is kept with its exemptions next to CIBS art. L216-40 (GAPS 278)', () => {
    const status = cashRegisterStatus({ asOf: '2026-06-30', franchise: true })
    if (!status.applicable) throw new Error('rule not held')
    expect(status.exempt).toBe(true)
    expect(status.upcoming).toBeNull()
    const next = cashRegisterStatus({ asOf: '2027-03-01', franchise: true })
    if (!next.applicable) throw new Error('rule not held')
    expect(next.exempt).toBe(true)
  })
  it('holds no rule before 2022: nothing is assumed', () => {
    expect(cashRegisterStatus({ asOf: '2021-06-30', franchise: false })).toEqual({ asOf: '2021-06-30', applicable: false })
  })
})

describe('archiveLegalBasis (Kledg\'s own books, not a cash system)', () => {
  it('rests on the accounting and FEC texts from @kledg/law, not on CGI art. 286', () => {
    const labels = archiveLegalBasis('2026-03-31').map((s) => s.label)
    expect(labels).toEqual(['PCG, art. 1031-3', 'Code de commerce, art. L123-22, al. 2', 'LPF, art. L102 B, I (version 2023-2026)', 'LPF, art. L47 A', 'CGI, art. 1734, premier alinéa', 'CGI, art. 1729 D'])
  })
  it('cites the article when @kledg/law holds no version that day', () => {
    const labels = archiveLegalBasis('2010-06-30').map((s) => s.label)
    expect(labels).toContain('LPF, art. L47 A, I')
    expect(labels).toContain('CGI, art. 1729 D')
    expect(labels.some((l) => l.includes('286'))).toBe(false)
  })
})
