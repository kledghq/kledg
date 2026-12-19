/**
 * Preview of the reports with the draft entries (#269) against PostgreSQL:
 * the general ledger, the trial balance, the balance sheet and the income
 * statement recomputed with the drafts of the year when asked, the lines the
 * drafts touch flagged, « État provisoire » in the Excel exports and the PDF
 * data, the default reports unchanged, and the FEC and the entries left
 * alone by the preview. Services, then the routes (session and roles
 * mocked). Skipped without the test database server.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const ids = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('rep_draft_preview')
  return {} as Record<string, string>
})

vi.mock('@/lib/session', () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ id: 'user-1', email: 'compta@example.com', name: null, role: null }),
}))
vi.mock('@/lib/rbac/authorize', async () => {
  const actual = await vi.importActual<typeof import('@/lib/rbac/authorize')>('@/lib/rbac/authorize')
  return {
    ...actual,
    getUserRolesForCompany: vi.fn(async (_userId: string, companyId: string) => (companyId === ids.company ? ['companyAdmin'] : [])),
    isGlobalAdmin: vi.fn().mockReturnValue(false),
  }
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { getGrandLivre } from '@/lib/reports/ledger/grand-livre'
import { getTrialBalanceFor } from '@/lib/reports/trial-balance/get-trial-balance.service'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet/generate-balance-sheet.service'
import { generateBalanceSheetExcel } from '@/lib/reports/balance-sheet/generate-excel-export.service'
import { generateIncomeStatement } from '@/lib/reports/income-statement/generate-income-statement.service'
import { generateIncomeStatementExcel } from '@/lib/reports/income-statement/generate-excel-export.service'
import { generateIncomeStatementPDFData } from '@/lib/pdf/generate-income-statement-pdf-data.service'
import { exportFec } from '@/lib/fec/export'
import { PROVISIONAL_BANNER } from '@/lib/reports/draft-preview'
import { readWorkbook, rowsOf } from './helpers/workbook'

const available = await testDatabaseAvailable()

type Handler = (request: NextRequest, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
let prisma: typeof import('@/lib/prisma').prisma
const routes = {} as Record<string, Record<string, Handler>>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function call(handler: Handler, path: string) {
  return handler(new NextRequest(`http://localhost${path}`), { params: Promise.resolve({ id: ids.company }) })
}

function flat<T extends { children?: T[] }>(lines: T[]): T[] {
  return lines.flatMap((line) => [line, ...flat(line.children ?? [])])
}

/** What the preview must never change: every entry with its status, number and validation. */
async function entriesSnapshot() {
  return prisma.accountingEntry.findMany({
    where: { companyId: ids.company },
    select: { id: true, status: true, entryNumber: true, validatedAt: true, updatedAt: true },
    orderBy: { id: 'asc' },
  })
}

async function seed() {
  const { createEntry } = await import('@/lib/accounting/services/entry-lifecycle.service')
  const company = await prisma.company.create({ data: { name: 'Atelier Brouillon', slug: 'atelier-brouillon', siren: '552100554' } })
  await seedMembership(prisma, 'user-1', company.id)
  const fy = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
  const journal = await prisma.journal.create({ data: { companyId: company.id, code: 'OD', label: 'Opérations diverses' } })
  const account = async (code: string, label: string) =>
    (await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label } })).id
  const a = {
    capital: await account('101000', 'Capital'),
    customers: await account('411000', 'Clients'),
    vat: await account('445710', 'TVA collectée'),
    bank: await account('512000', 'Banque'),
    postage: await account('626000', 'Frais postaux'),
    sales: await account('706000', 'Prestations de services'),
  }
  const entry = (status: 'draft' | 'validated', date: string, description: string, lines: Array<[string, string, string]>) =>
    createEntry({
      companyId: company.id,
      journalId: journal.id,
      date,
      description,
      status,
      lines: lines.map(([accountId, debit, credit]) => ({ accountId, debit, credit })),
    })

  await entry('validated', '2025-01-05', 'Apport en capital', [[a.bank, '5000.00', '0'], [a.capital, '0', '5000.00']])
  await entry('validated', '2025-03-10', 'Facture FA-1', [[a.customers, '1440.00', '0'], [a.sales, '0', '1200.00'], [a.vat, '0', '240.00']])
  // Not validated yet: 100,00 of postage paid from the bank.
  const draft = await entry('draft', '2025-05-02', 'Affranchissement', [[a.postage, '100.00', '0'], [a.bank, '0', '100.00']])

  Object.assign(ids, { company: company.id, fy: fy.id, draft: draft.id, bank: a.bank, postage: a.postage, sales: a.sales })
}

describe.skipIf(!available)('reports with the draft entries (#269)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('rep_draft_preview')
    ;({ prisma } = await import('@/lib/prisma'))
    const modules: Record<string, Promise<unknown>> = {
      trialBalance: import('@/app/api/reports/trial-balance/route'),
      grandLivre: import('@/app/api/reports/grand-livre/route'),
      balanceSheet: import('@/app/api/companies/[id]/balance-sheet/route'),
      compare: import('@/app/api/companies/[id]/balance-sheet/compare/route'),
      balanceSheetExcel: import('@/app/api/companies/[id]/balance-sheet/export-excel/route'),
      balanceSheetPdf: import('@/app/api/companies/[id]/balance-sheet/export-pdf/route'),
      incomeStatement: import('@/app/api/companies/[id]/income-statement/route'),
      incomeStatementExcel: import('@/app/api/companies/[id]/income-statement/export-excel/route'),
      incomeStatementPdf: import('@/app/api/companies/[id]/income-statement/export-pdf/route'),
    }
    for (const [name, load] of Object.entries(modules)) routes[name] = (await load) as Record<string, Handler>
    await seed()
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  describe('services', () => {
    it('general ledger: validated lines only by default, the draft lines flagged with includeDrafts', async () => {
      const validated = await getGrandLivre({ companyId: ids.company, fiscalYearId: ids.fy })
      expect(validated.provisional).toBeUndefined()
      expect(validated.accounts.map((a) => a.account.code)).toEqual(['101000', '411000', '445710', '512000', '706000'])
      expect(JSON.stringify(validated)).not.toMatch(/draft|hasDrafts|provisional/i)

      const preview = await getGrandLivre({ companyId: ids.company, fiscalYearId: ids.fy, includeDrafts: true })
      expect(preview.provisional).toBe(true)
      const bank = preview.accounts.find((a) => a.account.code === '512000')!
      expect(bank.hasDrafts).toBe(true)
      expect(bank.entryLines.map((l) => [l.description, l.draft ?? false, l.runningBalance])).toEqual([
        ['Apport en capital', false, 5000],
        ['Affranchissement', true, 4900],
      ])
      expect(preview.accounts.find((a) => a.account.code === '626000')?.closing.balance).toBe(100)
      expect(preview.accounts.find((a) => a.account.code === '706000')?.hasDrafts).toBeUndefined()
      // Still balanced with the draft
      expect(preview.grandTotals).toEqual({ debit: 6540, credit: 6540 })
    })

    it('trial balance: the accounts the drafts touch are flagged, their balances include the drafts', async () => {
      const validated = await getTrialBalanceFor({ companyId: ids.company, fiscalYearId: ids.fy })
      expect(validated.provisional).toBeUndefined()
      expect(validated.balances.find((b) => b.code === '512000')).toMatchObject({ balance: 5000 })
      expect(validated.balances.some((b) => 'hasDrafts' in b)).toBe(false)

      const preview = await getTrialBalanceFor({ companyId: ids.company, fiscalYearId: ids.fy, includeDrafts: true })
      expect(preview.provisional).toBe(true)
      const byCode = new Map(preview.balances.map((b) => [b.code, b]))
      expect(byCode.get('512000')).toMatchObject({ balance: 4900, hasDrafts: true })
      expect(byCode.get('626000')).toMatchObject({ balance: 100, hasDrafts: true })
      expect(byCode.get('706000')?.hasDrafts).toBeUndefined()
      expect(preview.totals.closing.debit).toBe(preview.totals.closing.credit)
    })

    it('income statement and balance sheet: provisional result, lines touched by drafts flagged', async () => {
      const is = await generateIncomeStatement(ids.company, ids.fy, 'simplified')
      expect([is.netResult, is.provisional]).toEqual([1200, undefined])
      const isPreview = await generateIncomeStatement(ids.company, ids.fy, 'simplified', { includeDrafts: true })
      expect([isPreview.netResult, isPreview.provisional]).toEqual([1100, true])
      const isLines = flat([...isPreview.charges.lines, ...isPreview.produits.lines])
      const isLine = (formCode: string) => isLines.find((l) => l.formCode === formCode)
      expect(isLine('242')).toMatchObject({ value: 100, hasDrafts: true }) // Autres charges externes: 626
      expect(isLine('218')?.hasDrafts).toBeUndefined() // the sale is validated

      const bs = await generateBalanceSheet(ids.company, ids.fy, 'simplified')
      expect(bs.provisional).toBeUndefined()
      expect(JSON.stringify(bs)).not.toMatch(/hasDrafts|provisional/)
      const bsPreview = await generateBalanceSheet(ids.company, ids.fy, 'simplified', { includeDrafts: true })
      expect(bsPreview.provisional).toBe(true)
      expect([bsPreview.actifTotal, bsPreview.passifTotal, bsPreview.netResult]).toEqual([6340, 6340, 1100])
      const bsLines = flat([...bsPreview.actif.lines, ...bsPreview.passif.lines])
      const bsLine = (formCode: string) => bsLines.find((l) => l.formCode === formCode)
      expect(bsLine('084')).toMatchObject({ net: 4900, hasDrafts: true }) // Disponibilités
      expect(bsLine('136')).toMatchObject({ net: 1100, hasDrafts: true }) // Résultat de l'exercice
      expect(bsLine('120')?.hasDrafts).toBeUndefined() // Capital social
    })

    it('Excel exports and PDF data say « État provisoire » and mark the lines; the default exports do not', async () => {
      const book = await readWorkbook(await generateIncomeStatementExcel(await generateIncomeStatement(ids.company, ids.fy, 'simplified', { includeDrafts: true })))
      for (const sheet of book.worksheets) expect(rowsOf(sheet)[0], sheet.name).toEqual([PROVISIONAL_BANNER])
      expect(PROVISIONAL_BANNER).toMatch(/^État provisoire\. /)
      expect(rowsOf(book.getWorksheet('CHARGES')).some((row) => String(row[0]).includes('[242]') && String(row[0]).endsWith(' *'))).toBe(true)

      const plain = await readWorkbook(await generateIncomeStatementExcel(await generateIncomeStatement(ids.company, ids.fy, 'simplified')))
      expect(rowsOf(plain.getWorksheet('PRODUITS'))[0]).toEqual(['Libellé', 'Montant'])
      expect(JSON.stringify(plain.worksheets.map(rowsOf))).not.toContain('provisoire')

      const bsBook = await readWorkbook(await generateBalanceSheetExcel(await generateBalanceSheet(ids.company, ids.fy, 'simplified', { includeDrafts: true })))
      expect(rowsOf(bsBook.getWorksheet('ACTIF'))[0]).toEqual([PROVISIONAL_BANNER])

      const pdf = await generateIncomeStatementPDFData(ids.company, ids.fy, 'simplified', { includeDrafts: true })
      expect(pdf.incomeStatement.provisional).toBe(true)
      expect((await generateIncomeStatementPDFData(ids.company, ids.fy, 'simplified')).incomeStatement.provisional).toBeUndefined()
    })
  })

  describe('routes', () => {
    it('reads includeDrafts=1 on the ledger, the balance and the statements; nothing else turns it on', async () => {
      const q = `companyId=${ids.company}&fiscalYearId=${ids.fy}`
      const ledger = await (await call(routes.grandLivre.GET, `/api/reports/grand-livre?${q}&includeDrafts=1`)).json()
      expect(ledger.provisional).toBe(true)
      for (const off of ['', '&includeDrafts=0', '&includeDrafts=oui']) {
        const body = await (await call(routes.trialBalance.GET, `/api/reports/trial-balance?${q}${off}`)).json()
        expect(body.provisional, off).toBeUndefined()
      }
      const balance = await (await call(routes.trialBalance.GET, `/api/reports/trial-balance?${q}&includeDrafts=true`)).json()
      expect(balance.provisional).toBe(true)

      const statement = `?fiscalYearId=${ids.fy}&variant=simplified`
      const is = await (await call(routes.incomeStatement.GET, `/x${statement}&includeDrafts=1`)).json()
      expect([is.netResult, is.provisional]).toEqual([1100, true])
      const bs = await (await call(routes.balanceSheet.GET, `/x${statement}`)).json()
      expect([bs.actifTotal, bs.provisional]).toEqual([6440, undefined])
      const compare = await (await call(routes.compare.GET, `/x?currentFiscalYearId=${ids.fy}&previousFiscalYearId=${ids.fy}&includeDrafts=1`)).json()
      expect([compare.current.provisional, compare.previous.provisional]).toEqual([true, true])
    })

    it('names the provisional exports _provisoire and opens the workbook with the banner', async () => {
      const statement = `?fiscalYearId=${ids.fy}&variant=simplified&includeDrafts=1`
      const excel = await call(routes.incomeStatementExcel.GET, `/x${statement}`)
      expect(excel.status).toBe(200)
      expect(excel.headers.get('content-disposition')).toMatch(/Compte_de_resultat_Atelier_Brouillon_\d{4}-\d{2}-\d{2}_provisoire\.xlsx/)
      const book = await readWorkbook(Buffer.from(await excel.arrayBuffer()))
      expect(rowsOf(book.getWorksheet('Résultat'))[0]).toEqual([PROVISIONAL_BANNER])

      const bsExcel = await call(routes.balanceSheetExcel.GET, `/x${statement}`)
      expect(bsExcel.headers.get('content-disposition')).toMatch(/Bilan_Atelier_Brouillon_\d{4}-\d{2}-\d{2}_provisoire\.xlsx/)
      for (const route of ['balanceSheetPdf', 'incomeStatementPdf']) {
        const pdf = await call(routes[route].GET, `/x${statement}`)
        expect(pdf.status, route).toBe(200)
        expect(pdf.headers.get('content-disposition'), route).toMatch(/_2025_\d{4}-\d{2}-\d{2}_provisoire\.pdf/)
      }
      const plain = await call(routes.balanceSheetPdf.GET, `/x?fiscalYearId=${ids.fy}&variant=simplified`)
      expect(plain.headers.get('content-disposition')).not.toContain('provisoire')
    })
  })

  describe('FEC and validation', () => {
    it('leaves the entries and the FEC alone: the FEC keeps the validated entries only', async () => {
      const before = await entriesSnapshot()
      const fecBefore = await exportFec(ids.company, ids.fy)
      expect([fecBefore.entries, fecBefore.lines, fecBefore.drafts]).toEqual([2, 5, 1])
      expect(fecBefore.content).not.toContain('Affranchissement')

      // Every preview, through the services and the routes
      await getGrandLivre({ companyId: ids.company, fiscalYearId: ids.fy, includeDrafts: true })
      await getTrialBalanceFor({ companyId: ids.company, fiscalYearId: ids.fy, includeDrafts: true })
      await generateBalanceSheet(ids.company, ids.fy, 'complete', { includeDrafts: true })
      await generateIncomeStatement(ids.company, ids.fy, 'complete', { includeDrafts: true })
      await call(routes.balanceSheetExcel.GET, `/x?fiscalYearId=${ids.fy}&includeDrafts=1`)

      expect(await entriesSnapshot()).toEqual(before)
      const fecAfter = await exportFec(ids.company, ids.fy)
      expect(fecAfter.content).toBe(fecBefore.content)
      expect([fecAfter.entries, fecAfter.drafts]).toEqual([2, 1])
    })

    it('once the draft is validated, the validated reports match the preview and the FEC has the entry', async () => {
      const preview = await getTrialBalanceFor({ companyId: ids.company, fiscalYearId: ids.fy, includeDrafts: true })
      const { validateEntries } = await import('@/lib/accounting/services/entry-lifecycle.service')
      const { errors } = await validateEntries(ids.company, [ids.draft])
      expect(errors).toEqual([])

      const validated = await getTrialBalanceFor({ companyId: ids.company, fiscalYearId: ids.fy })
      const strip = (rows: typeof preview.balances) =>
        rows.map((row) => {
          const copy = { ...row }
          delete copy.hasDrafts
          return copy
        })
      expect(strip(validated.balances)).toEqual(strip(preview.balances))
      expect(validated.totals).toEqual(preview.totals)

      const fec = await exportFec(ids.company, ids.fy)
      expect([fec.entries, fec.drafts]).toEqual([3, 0])
      expect(fec.content).toContain('Affranchissement')
    })
  })
})
