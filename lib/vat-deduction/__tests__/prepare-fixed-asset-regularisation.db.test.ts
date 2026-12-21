/**
 * Drafts of the VAT regularisations of fixed assets against PostgreSQL
 * (prepare-fixed-asset-regularisation.service.ts): the yearly ones of a
 * finished year, one draft by sign (CGI ann. II art. 207, II), through
 * POST /api/companies/[id]/vat-deduction/fixed-assets, and the global one
 * of a change of use (art. 207, III, 1, 3° and 4°; V, 2), through
 * POST /api/fixed-assets/[id]/vat-change. The view of the year is given:
 * its computation has its own tests (fixed-asset-rows.db.test.ts).
 * Skipped without the test database server.
 */

import { NextRequest } from 'next/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const ids = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('fixed_asset_vat_drafts')
  return {} as Record<string, string>
})

const view = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/lib/vat-deduction/load-vat-deduction.service', async (original) => ({
  ...(await original<typeof import('@/lib/vat-deduction/load-vat-deduction.service')>()),
  loadVatDeduction: vi.fn(async () => view.current),
}))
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
import type { FixedAssetVatRegularisationResult, VatChangeOfUseResult } from '../prepare-fixed-asset-regularisation.service'

const available = await testDatabaseAvailable()
type Handler = (request: NextRequest, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
let prisma: typeof import('@/lib/prisma').prisma
let yearRoute: { POST: Handler }
let changeRoute: { POST: Handler }
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const post = (handler: Handler, path: string, body: unknown, id: string) =>
  handler(new NextRequest(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id }) })

const row = (label: string, regularisationCents: number, due = true) => ({ fixedAssetId: label, label, due, regularisationCents })
const viewOf = (rows: Array<ReturnType<typeof row>>, over: Record<string, unknown> = {}) => ({
  year: 2026,
  mode: 'coefficient',
  yearClosed: true,
  taxationPercent: 60,
  regularisation: { entryDate: '2027-03-31' },
  fixedAssets: { rows, totalCents: rows.reduce((s, r) => s + r.regularisationCents, 0) },
  ...over,
})

const entriesOf = (reference: string) =>
  prisma.accountingEntry.findMany({ where: { companyId: ids.company, reference }, include: { journal: true, lines: { include: { account: true } } } })
const linesOf = (entry: { lines: Array<{ debit: unknown; credit: unknown; account: { code: string } }> }) =>
  entry.lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort()

describe.skipIf(!available)('drafts of the VAT regularisations of fixed assets', () => {
  beforeAll(async () => {
    await prepareTestDatabase('fixed_asset_vat_drafts')
    ;({ prisma } = await import('@/lib/prisma'))
    yearRoute = (await import('@/app/api/companies/[id]/vat-deduction/fixed-assets/route')) as unknown as { POST: Handler }
    changeRoute = (await import('@/app/api/fixed-assets/[id]/vat-change/route')) as unknown as { POST: Handler }
    const company = await prisma.company.create({ data: { name: 'Organisme', slug: 'organisme', siren: '222222222', legalType: 'SAS' } })
    await seedMembership(prisma, 'user-1', company.id)
    ids.company = company.id
    const accounts: Record<string, string> = {}
    for (const year of [2025, 2026, 2027]) {
      const fy = await prisma.fiscalYear.create({ data: { companyId: company.id, year, startDate: day(`${year}-01-01`), endDate: day(`${year}-12-31`) } })
      ids[`fy${year}`] = fy.id
      // The chart of the company details 44562 on six digits: the draft uses that account
      for (const code of ['215400', '445620']) {
        const a = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label: code === '445620' ? 'TVA sur immobilisations' : 'Matériel industriel' } })
        if (year === 2025) accounts[code] = a.id
      }
    }
    // 20 000 € of VAT deducted at 80 % in 2023: period 2023 to 2027
    const machine = await prisma.fixedAsset.create({
      data: {
        companyId: company.id,
        label: 'Machine',
        acquisitionDate: day('2023-06-10'),
        acquisitionValue: 100000,
        depreciationStartDate: day('2023-06-10'),
        depreciationDuration: 5,
        assetAccountId: accounts['215400'],
        depreciationAccountId: accounts['215400'],
        expenseAccountId: accounts['215400'],
        initialVat: 20000,
        vatTaxationPercent: 80,
      },
    })
    ids.machine = machine.id
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const prepareYear = async () => {
    const res = await post(yearRoute.POST, `/api/companies/${ids.company}/vat-deduction/fixed-assets`, { year: 2026 }, ids.company)
    return { status: res.status, body: (await res.json()) as FixedAssetVatRegularisationResult & { error?: string } }
  }

  it('books the complements and the VAT to pay back of the year in two drafts on 31 March (CGI ann. II art. 207, II)', async () => {
    // Two assets pay back 800 € and 25 000 000 € (above 2^31 cents), one deducts 300 € more, one is within the tolerance
    view.current = viewOf([row('Machine', -80_000), row('Usine', -2_500_000_000), row('Camion', 30_000), row('Bureau', 0, false)])
    const { status, body } = await prepareYear()
    expect(status).toBe(201)
    expect(body).toMatchObject({ year: 2026, complementCents: 30_000, reversalCents: 2_500_080_000 })
    expect(body.drafts.map((d) => [d.reference, d.status])).toEqual([
      ['COEF-TVA-IMMO-2026-COMP', 'created'],
      ['COEF-TVA-IMMO-2026-REV', 'created'],
    ])
    expect(body.message).toContain('31/03/2027')

    const [complement] = await entriesOf('COEF-TVA-IMMO-2026-COMP')
    expect(complement).toMatchObject({ status: 'draft', fiscalYearId: ids.fy2027, journal: { code: 'OD' } })
    expect(complement.date.toISOString().slice(0, 10)).toBe('2027-03-31')
    expect(linesOf(complement)).toEqual([
      ['445620', 300, 0],
      ['758', 0, 300],
    ])
    const [reversal] = await entriesOf('COEF-TVA-IMMO-2026-REV')
    expect(linesOf(reversal)).toEqual([
      ['445620', 0, 25_000_800],
      ['6352', 25_000_800, 0],
    ])
  })

  it('keeps a matching draft, replaces a stale one, deletes one that is no longer due, and leaves a validated entry alone', async () => {
    const before = await entriesOf('COEF-TVA-IMMO-2026-REV')
    const same = await prepareYear()
    expect(same.status).toBe(200)
    expect(same.body.drafts.map((d) => d.status)).toEqual(['unchanged', 'unchanged'])
    expect((await entriesOf('COEF-TVA-IMMO-2026-REV'))[0].id).toBe(before[0].id)

    // The factory left the books: only the machine pays back, and nothing is deducted any more
    view.current = viewOf([row('Machine', -80_000)])
    const changed = await prepareYear()
    expect(changed.body.drafts.map((d) => d.status)).toEqual(['deleted', 'replaced'])
    expect(await entriesOf('COEF-TVA-IMMO-2026-COMP')).toHaveLength(0)
    const [reversal] = await entriesOf('COEF-TVA-IMMO-2026-REV')
    expect(linesOf(reversal)).toEqual([
      ['445620', 0, 800],
      ['6352', 800, 0],
    ])

    const { validateEntryInTx } = await import('@/lib/accounting/services/entry-lifecycle.service')
    await prisma.$transaction((tx) => validateEntryInTx(tx, reversal.id, ids.company))
    view.current = viewOf([row('Machine', -90_000)])
    const kept = await prepareYear()
    expect(kept.body.drafts[1]).toMatchObject({ status: 'validated', entryId: reversal.id })
    expect(kept.body.message).toContain('contre-passez-la')
    expect(await entriesOf('COEF-TVA-IMMO-2026-REV')).toHaveLength(1)
  })

  it('refuses a year that is not over or without a coefficient, and writes nothing outside the coefficient mode', async () => {
    view.current = viewOf([row('Machine', -80_000)], { yearClosed: false })
    expect((await prepareYear()).status).toBe(409)
    view.current = viewOf([], { taxationPercent: null })
    expect((await prepareYear()).status).toBe(409)
    view.current = viewOf([], { mode: 'full' })
    const none = await prepareYear()
    expect(none.status).toBe(200)
    expect(none.body.drafts).toEqual([])
    expect((await post(yearRoute.POST, `/api/companies/${ids.company}/vat-deduction/fixed-assets`, { year: 'x' }, ids.company)).status).toBe(400)
  })

  const change = async (body: unknown) => {
    const res = await post(changeRoute.POST, `/api/fixed-assets/${ids.machine}/vat-change`, body, ids.machine)
    return { status: res.status, body: (await res.json()) as VatChangeOfUseResult & { error?: string } }
  }

  it('computes the change of use without writing, then books it and replaces the reference coefficient (CGI ann. II art. 207, III, 1, 4°; V, 2)', async () => {
    // The machine stops serving taxed sales in 2025: 20 000 x (0 - 0,80) x 2 / 5 = -6 400 €
    const preview = await change({ date: '2025-09-30', kind: 'taxation_change', newPercent: 0, dryRun: true })
    expect(preview.status).toBe(200)
    expect(preview.body).toMatchObject({ previousPercent: 80, newPercent: 0, remainingYears: 2, regularisationCents: -640_000, draft: null, referenceUpdated: false })
    expect(preview.body.lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['6352', 640_000, 0],
      ['44562', 0, 640_000],
    ])
    expect(preview.body.sources[0].url).toContain('LEGIARTI000046086720')
    expect((await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.machine } })).vatTaxationPercent).toBe(80)

    const done = await change({ date: '2025-09-30', kind: 'taxation_change', newPercent: 0 })
    expect(done.status).toBe(201)
    expect(done.body).toMatchObject({ regularisationCents: -640_000, referenceUpdated: true, draft: { status: 'created' } })
    const [entry] = await entriesOf(`COEF-TVA-USAGE-${ids.machine.slice(-8)}-2025-09-30`)
    expect(entry).toMatchObject({ status: 'draft', fiscalYearId: ids.fy2025, journal: { code: 'OD' } })
    expect(entry.date.toISOString().slice(0, 10)).toBe('2025-09-30')
    expect(linesOf(entry)).toEqual([
      ['445620', 0, 6400],
      ['6352', 6400, 0],
    ])
    expect((await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.machine } })).vatTaxationPercent).toBe(0)

    // Asked again: the reference already holds the new value, nothing is booked twice
    const again = await change({ date: '2025-09-30', kind: 'taxation_change', newPercent: 0 })
    expect(again.body).toMatchObject({ regularisationCents: 0, draft: null, referenceUpdated: false })
    expect(await entriesOf(`COEF-TVA-USAGE-${ids.machine.slice(-8)}-2025-09-30`)).toHaveLength(1)
  })

  it('books a change of the coefficient d’admission (3°) and refuses what the text excludes', async () => {
    // Back to 80 % of taxation, then the admission falls to 50 % in 2026: 20 000 x (0,80 x 0,50 - 0,80) x 1 / 5 = -1 600 €
    await prisma.fixedAsset.update({ where: { id: ids.machine }, data: { vatTaxationPercent: 80 } })
    const done = await change({ date: '2026-02-01', kind: 'admission_change', newPercent: 50 })
    expect(done.body).toMatchObject({ kind: 'admission_change', previousPercent: 100, newPercent: 50, remainingYears: 1, regularisationCents: -160_000, referenceUpdated: true })
    expect((await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.machine } })).vatAdmissionPercent).toBe(50)

    // 2027 is the last year of the period of the machine: no residual tax (CIBS art. L223-27)
    const cibs = await change({ date: '2027-02-01', kind: 'taxation_change', newPercent: 0 })
    expect(cibs.status).toBe(409)
    expect(cibs.body.error).toContain('L223-3')
    expect((await change({ date: '2022-02-01', kind: 'taxation_change', newPercent: 0 })).status).toBe(400)
    expect((await change({ date: '2026-02-01', kind: 'taxation_change', newPercent: 101 })).status).toBe(400)
    expect((await change({ date: '2026-02-01', kind: 'sale', newPercent: 10 })).status).toBe(400)
    await prisma.fixedAsset.update({ where: { id: ids.machine }, data: { initialVat: null } })
    const unknown = await change({ date: '2026-02-01', kind: 'taxation_change', newPercent: 0 })
    expect(unknown.status).toBe(409)
    expect(unknown.body.error).toContain('TVA supportée')
  })

  it('from 2027, regularises the residual tax at the new share and keeps the day of the change (CIBS art. L223-31 to L223-34, GAPS 113 and 115)', async () => {
    const asset = await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.machine } })
    // 20 000 € of VAT deducted at 80 %, in service in 2027: period 2027 to 2031, 4 000 € a year
    const press = await prisma.fixedAsset.create({
      data: {
        companyId: ids.company,
        label: 'Presse',
        acquisitionDate: day('2027-02-01'),
        acquisitionValue: 100000,
        depreciationStartDate: day('2027-02-01'),
        depreciationDuration: 5,
        assetAccountId: asset.assetAccountId,
        depreciationAccountId: asset.assetAccountId,
        expenseAccountId: asset.assetAccountId,
        initialVat: 20000,
        vatTaxationPercent: 80,
      },
    })
    const changeOf = async (body: unknown) => {
      const res = await post(changeRoute.POST, `/api/fixed-assets/${press.id}/vat-change`, body, press.id)
      return { status: res.status, body: (await res.json()) as VatChangeOfUseResult & { error?: string } }
    }
    // Change on 2027-09-30: 2028 to 2031 left, 16 000 €; 80 % to 30 %: 4 800 € deductible against 12 800 €, -8 000 €
    const done = await changeOf({ date: '2027-09-30', kind: 'taxation_change', newPercent: 30 })
    expect(done.status).toBe(201)
    expect(done.body).toMatchObject({ previousPercent: 80, newPercent: 30, remainingYears: 4, residualCents: 1_600_000, regularisationCents: -800_000, referenceUpdated: true })
    expect(done.body.message).toContain('L223-32')
    const [entry] = await entriesOf(`COEF-TVA-USAGE-${press.id.slice(-8)}-2027-09-30`)
    expect(linesOf(entry)).toEqual([
      ['445620', 0, 8000],
      ['6352', 8000, 0],
    ])
    const after = await prisma.fixedAsset.findUniqueOrThrow({ where: { id: press.id } })
    expect(after.vatTaxationPercent).toBe(30)
    expect(after.vatChangeOfUseDate?.toISOString().slice(0, 10)).toBe('2027-09-30')

    // A transfer between sectors: the residual tax and its new period are said, nothing is booked (L223-35, 2°; L223-39, 1°)
    const transfer = await changeOf({ date: '2027-11-30', kind: 'sector_transfer', dryRun: true })
    expect(transfer.status).toBe(200)
    expect(transfer.body).toMatchObject({ kind: 'sector_transfer', residualCents: 1_600_000, newPeriodFirstYear: 2028, draft: null, lines: [] })
    expect((await changeOf({ date: '2026-11-30', kind: 'sector_transfer', dryRun: true })).status).toBe(400)
    expect((await changeOf({ date: '2027-11-30', kind: 'taxation_change', dryRun: true })).status).toBe(400)
  })
})
