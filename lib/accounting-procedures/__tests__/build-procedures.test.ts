/**
 * The description of the accounting procedures (C. com. art. R123-172) of a
 * simple SASU, written from what Kledg holds, and the retention schedule of
 * its fiscal years from @kledg/law (Ccom_l123_22.conservation, C. com.
 * L123-22; Lpf_l102_b.conservation, LPF L102 B). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import * as Lpf_l102_b from '@kledg/law/Lpf_l102_b'
import { date, int, isoDate } from '@kledg/law/valeurs'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { buildProcedures, type ProceduresData } from '../build-procedures'
import { proceduresDocument, proceduresTopics } from '../law-missing'
import { retentionSchedule, taxRetentionWithTransition } from '../retention'

const YEARS = [
  { id: 'fy25', year: 2025, startDate: '2025-01-01', endDate: '2025-12-31' },
  { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
]

function data(overrides: Partial<ProceduresData> = {}): ProceduresData {
  return {
    generatedOn: '2026-12-14',
    company: { name: 'Atelier Martin', siren: '930000120', legalType: 'SASU' },
    members: [
      { name: 'Camille Martin', roles: ['companyAdmin'] },
      { name: 'Cabinet Durand', roles: ['accountant'] },
    ],
    journals: [
      { code: 'AC', label: 'Achats', validatedEntries: 120 },
      { code: 'BQ', label: 'Banque', validatedEntries: 1_340 },
      { code: 'VE', label: 'Ventes', validatedEntries: 48 },
    ],
    fiscalYears: [
      { ...YEARS[0], isClosed: true, lockedThrough: '2025-12-31', seals: 13 },
      { ...YEARS[1], isClosed: false, lockedThrough: '2026-10-31', seals: 10 },
    ],
    autoLock: { mode: 'monthly', delayDays: 20 },
    origins: { bank: 900, invoices: 60, expenseReports: 12, other: 30 },
    bankConnections: [{ provider: 'QONTO', accounts: 2 }],
    invoiceSeries: ['F'],
    receipts: { files: 412, electronicInvoices: 3, drivers: ['s3'] },
    retention: retentionSchedule(YEARS, '2026-12-14'),
    ...overrides,
  }
}

const text = (d: ProceduresData) => renderMarkdown(buildProcedures(d))

describe('retention schedule of each fiscal year (C. com. L123-22, LPF L102 B)', () => {
  it('counts both periods from the closing day, with the law of that day', () => {
    const schedule = retentionSchedule(YEARS, '2026-12-14')
    const books = Ccom_l123_22.conservation({ dateAppreciationIn: date('2025-12-31') })
    expect(schedule.years[0].books).toEqual({ years: int(books.dureeAnnees), keepUntil: isoDate(books.finDeConservation) })
    expect(schedule.years[0].books?.years).toBe(10)
    expect(schedule.years[0].kept).toBe(true)
    expect(schedule.sources.length).toBeGreaterThanOrEqual(2)
  })

  it('gives the ten years of LPF L102 B (2027) to a document whose six years expire after 2027-01-01 (loi n° 2026-534, art. 36, II)', () => {
    expect(int(Lpf_l102_b.conservation({ dateAppreciationIn: date('2025-12-31') }).dureeAnnees)).toBe(6)
    const schedule = retentionSchedule(YEARS, '2026-12-14')
    expect(schedule.years[0].tax).toEqual({ years: 10, keepUntil: '2035-12-31', electronicFormUntil: '2035-12-31' })
    expect(schedule.years[1].tax?.keepUntil).toBe('2036-12-31')
    expect(schedule.sources.map((s) => s.label)).toContain('Loi n° 2026-534 du 25 juin 2026, art. 36, II')
  })

  it('keeps the period of the version of its day for a document whose period expired before 2027', () => {
    const own = Lpf_l102_b.conservation({ dateAppreciationIn: date('2020-12-31') })
    expect(isoDate(own.finDeConservation) <= '2027-01-01').toBe(true)
    expect(taxRetentionWithTransition({ asOf: '2020-12-31', readOn: '2026-12-14' })).toMatchObject({ version: 'Lpfl102b2017_03_31', years: int(own.dureeAnnees), keepUntil: isoDate(own.finDeConservation), sources: [{ label: 'LPF, art. L102 B, I (version 2017-2021)' }] })
  })

  it('reads the version of LPF L102 B in force on the closing day for a year closed from 2027', () => {
    const schedule = retentionSchedule([{ id: 'fy27', year: 2027, startDate: '2027-01-01', endDate: '2027-12-31' }], '2026-12-14')
    const tax = Lpf_l102_b.conservation({ dateAppreciationIn: date('2027-12-31') })
    expect(schedule.years[0].tax).toEqual({ years: int(tax.dureeAnnees), keepUntil: isoDate(tax.finDeConservation), electronicFormUntil: isoDate(tax.finDeFormeInformatique) })
    expect(int(tax.dureeAnnees)).toBe(10)
  })

  it('says a year is no longer kept once both periods are over', () => {
    const schedule = retentionSchedule([{ id: 'old', year: 2010, startDate: '2010-01-01', endDate: '2010-12-31' }], '2026-12-14')
    expect(schedule.years[0].kept).toBe(false)
  })
})

describe('description of the accounting procedures (C. com. R123-172)', () => {
  it('is due for an accounting kept in Kledg and kept as long as the books', () => {
    expect(proceduresDocument({ asOf: '2026-06-01', computerised: true })).toMatchObject({ required: true, keptWithBooks: true })
  })

  it('follows every topic of the documentation of a computerised accounting', () => {
    const doc = buildProcedures(data())
    const headings = doc.blocks.filter((b) => b.kind === 'heading').map((b) => (b as { text: string }).text)
    expect(headings).toEqual(proceduresTopics().map((t, i) => `${i + 1}. ${t.title}`))
    expect(doc.fileName).toBe('Procedures_comptables_Atelier_Martin_2026-12-14')
    expect(doc.header).toContain('SIREN 930 000 120')
  })

  it('documents the analysis, the programming and the execution of the processing (LPF L13, IV), the storage place and the seals of the invoices', () => {
    const md = text(data({ software: { version: '0.13.0', commit: 'abcdef1234567890' }, storagePlace: 'Les factures sont stockées en France.', invoiceSeals: { sealed: 40, unsealed: 2 } }))
    expect(md).toContain('Documentation des traitements informatisés')
    expect(md).toContain('version 0.13.0 (révision abcdef123456)')
    expect(md).toContain('Lieu de stockage (LPF, art. L102 C) : Les factures sont stockées en France.')
    expect(md).toMatch(/40 factures scellées, 2 factures comptabilisées avant le scellement/)
    expect(md).toContain('LPF, art. L13, IV')
    expect(md).toContain('LPF, art. L102 B bis')
  })

  it('writes the organisation, journals, sources and settings of the company', () => {
    const md = text(data())
    expect(md).toContain('Camille Martin')
    expect(md).toContain('Comptable (saisit et valide les écritures')
    expect(md).toMatch(/1\s340/u)
    expect(md).toContain('Qonto (2 comptes)')
    expect(md).toContain('série chronologique et continue (F)')
    expect(md).toContain('Kledg clôture chaque mois 20 jours après sa fin')
    expect(md).toContain("Jusqu'au 31/10/2026")
    expect(md).toContain('412 fichiers, dont 3 factures électroniques reçues')
    expect(md).toContain('dans le stockage objet compatible S3')
    expect(md).toContain('930000120FECAAAAMMJJ')
  })

  it('dates the closing of a period with periodClosingDeadline (PCG art. 1031-4)', () => {
    // January 2026 is closed at the latest before the end of February 2026
    expect(text(data())).toContain("le premier mois de l'exercice 2026 au plus tard le 28/02/2026")
  })

  it('writes the retention of each fiscal year from the law', () => {
    const md = text(data())
    const keepUntil = isoDate(Ccom_l123_22.conservation({ dateAppreciationIn: date('2025-12-31') }).finDeConservation)
    expect(md).toContain(`10 ans, jusqu'au ${keepUntil.split('-').reverse().join('/')}`)
    expect(md).toContain('C. com., art. R123-172')
  })

  it('says what the company does itself when Kledg has no setting for it', () => {
    const md = text(data({ autoLock: { mode: 'off', delayDays: 0 }, bankConnections: [], invoiceSeries: [], members: [] }))
    expect(md).toContain('Clôture manuelle')
    expect(md).toContain('Aucune connexion bancaire')
    expect(md).toContain('numérotées par l’outil de facturation de la société')
    expect(md).toContain('Aucun membre')
    expect(md).toContain('Les sauvegardes de la base relèvent de l')
  })

  it('writes no em dash', () => {
    expect(text(data())).not.toContain('—')
  })
})
