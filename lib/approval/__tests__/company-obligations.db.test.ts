/**
 * The commissaire aux comptes and the documents de gestion prévisionnelle
 * against PostgreSQL (skipped without the server). A SASU closing on
 * 31 December 2025 with 25 000 000 € of sales in its books (above 2^31
 * cents) and a bank balance of the same amount, no auditor recorded, that
 * holds 80 % of another company (its share register in Kledg):
 * - the approval pack reads the turnover and the balance sheet total of the
 *   books, the control link from the register, and requires an auditor
 *   (Ccom_l227_9_1.designation, Ccom_l821_43.designationGroupe, Ccom_l823_2_2.designationGroupe of @kledg/law: two of the three thresholds of D221-5);
 * - the company checks show it on the dashboard (auditor-required);
 * - the calendar lists the six documents de gestion prévisionnelle of 2026
 *   (provisionalDocuments: 18 M€ of turnover in R232-2), the first two by
 *   30 April 2026, each classed in the late obligations;
 * - a company below the thresholds gets neither.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('company_obligations')
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { LATE_OBLIGATION_RULES } from '@/lib/late-obligations/regimes'

const available = await testDatabaseAvailable()
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const NOW = new Date('2026-03-02T09:00:00.000Z')

async function company(name: string, siren: string, salesEuros: number) {
  const c = await prisma.company.create({ data: { name, slug: name.toLowerCase().replace(/\s+/g, '-'), siren, legalType: 'SASU', corporateTaxRegime: 'normal', shareCapital: 10000, totalShares: 1000 } })
  const fy = await prisma.fiscalYear.create({ data: { companyId: c.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
  await prisma.fiscalYear.create({ data: { companyId: c.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  const journal = await prisma.journal.create({ data: { companyId: c.id, code: 'VE', label: 'Ventes' } })
  const bank = await prisma.account.create({ data: { companyId: c.id, fiscalYearId: fy.id, code: '512000', label: 'Banque' } })
  const sales = await prisma.account.create({ data: { companyId: c.id, fiscalYearId: fy.id, code: '706000', label: 'Prestations de services' } })
  const e = await prisma.accountingEntry.create({ data: { companyId: c.id, fiscalYearId: fy.id, journalId: journal.id, entryNumber: '1', date: day('2025-06-30'), description: 'Ventes', status: 'draft' } })
  await prisma.entryLine.createMany({
    data: [
      { accountingEntryId: e.id, accountId: bank.id, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: salesEuros, credit: 0 },
      { accountingEntryId: e.id, accountId: sales.id, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: 0, credit: salesEuros },
    ],
  })
  await prisma.accountingEntry.update({ where: { id: e.id }, data: { status: 'validated' } })
  return { id: c.id, fy: fy.id }
}

describe.skipIf(!available)('commissaire aux comptes and documents de gestion prévisionnelle', () => {
  beforeAll(async () => {
    await prepareTestDatabase('company_obligations')
    ;({ prisma } = await import('@/lib/prisma'))
    const big = await company('Usine Orion', '970000301', 25_000_000)
    const small = await company('Atelier Vega', '970000302', 80_000)
    const subsidiary = await prisma.company.create({ data: { name: 'Filiale Lyra', slug: 'filiale-lyra', siren: '970000303', legalType: 'SAS', totalShares: 100 } })
    await prisma.shareholder.create({ data: { companyId: subsidiary.id, type: 'LEGAL', companyShareholderId: big.id, sharePercentage: 80, numberOfShares: 80 } })
    Object.assign(ids, { big: big.id, bigFy: big.fy, small: small.id, smallFy: small.fy })
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('requires an auditor from the books and lists the control link of the register', async () => {
    const { loadApprovalPack } = await import('../get-approval.service')
    const pack = await loadApprovalPack(ids.big, ids.bigFy, NOW)
    expect(pack.auditor).toMatchObject({
      required: true,
      figures: { balanceSheetTotalCents: 2_500_000_000, turnoverCents: 2_500_000_000 },
      controls: [{ name: 'Filiale Lyra', ownershipBp: 8_000 }],
      mandateExercices: 6,
    })
    expect(pack.auditor?.grounds.map((g) => g.id)).toContain('thresholds')
    expect(pack.warnings).toContain(pack.auditor?.warning)
    expect(pack.provisionalDocuments?.required).toBe(true)
    const small = await loadApprovalPack(ids.small, ids.smallFy, NOW)
    expect(small.auditor).toMatchObject({ required: false, warning: null })
    expect(small.provisionalDocuments?.required).toBe(false)
  })

  it('shows the auditor to appoint in the company checks', async () => {
    const { loadCompanyChecks } = await import('@/lib/company-checks/load-company-checks.service')
    const { checks } = await loadCompanyChecks(ids.big, { now: NOW })
    const check = checks.find((c) => c.id === 'auditor-required')
    expect(check).toMatchObject({ severity: 'danger', title: 'Commissaire aux comptes à désigner', action: { path: 'approval' } })
    expect(check?.message).toContain('aucun n’est enregistré')
    expect((await loadCompanyChecks(ids.small, { now: NOW })).checks.map((c) => c.id)).not.toContain('auditor-required')
  })

  it('reads the auditor of the company checks without the approval pack, with the same answer (GAPS 231)', async () => {
    const approval = await import('../get-approval.service')
    for (const [companyId, fiscalYearId] of [[ids.big, ids.bigFy], [ids.small, ids.smallFy]]) {
      expect(await approval.loadAuditorObligation(companyId, fiscalYearId)).toEqual((await approval.loadApprovalPack(companyId, fiscalYearId, NOW)).auditor)
    }
    // A form whose rule Kledg does not hold reads no figure: no auditor view
    const sarl = await prisma.company.create({ data: { name: 'Gamma SARL', slug: 'gamma-sarl', siren: '970000304', legalType: 'SARL' } })
    const fy = await prisma.fiscalYear.create({ data: { companyId: sarl.id, year: 2025, startDate: new Date('2025-01-01T00:00:00Z'), endDate: new Date('2025-12-31T00:00:00Z') } })
    expect(await approval.loadAuditorObligation(sarl.id, fy.id)).toBeNull()
  })

  it('lists the documents de gestion prévisionnelle in the calendar only when due', async () => {
    const { loadProvisionalDocumentDeadlines } = await import('../provisional-documents.service')
    const deadlines = await loadProvisionalDocumentDeadlines(ids.big, '2026-03-02')
    expect(deadlines.map((d) => [d.ruleId, d.legalDate])).toEqual([
      ['previsionnel-plan-financement', '2026-04-30'],
      ['previsionnel-compte-resultat', '2026-04-30'],
      ['previsionnel-situation-s1', '2026-10-31'],
      ['previsionnel-compte-resultat-revision', '2026-10-31'],
      ['previsionnel-situation-s2', '2027-04-30'],
      ['previsionnel-tableau-financement', '2027-04-30'],
    ])
    expect(deadlines[0].note).toContain('au plus tard le 08/05/2026')
    for (const d of deadlines) expect(LATE_OBLIGATION_RULES).toContain(d.ruleId)
    expect(await loadProvisionalDocumentDeadlines(ids.small, '2026-03-02')).toEqual([])
  })
})
