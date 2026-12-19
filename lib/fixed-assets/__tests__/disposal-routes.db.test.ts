/**
 * Exit of a fixed asset against PostgreSQL (session and roles mocked):
 * POST /api/fixed-assets/[id]/disposal computes the gain and prepares the
 * exit entry as a draft (28 and 657 debit, 2x credit, 462 and 757 for the
 * price; PCG chart amended by règlement ANC n° 2022-06), DELETE cancels it;
 * a validated exit is definitive (PCG art. 1031-3). The fixed asset report
 * then fills 2033-C-SD cadre III. Skipped without the test database server.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const ids = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('fixed_asset_disposal')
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
import type { DisposalPreview } from '@/lib/fixed-assets/disposal'

const available = await testDatabaseAvailable()

type Handler = (request: NextRequest, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Routes = Record<string, Handler>
let prisma: typeof import('@/lib/prisma').prisma
let disposalRoute: Routes
let assetRoute: Routes

function call(handler: Handler, method: string, path: string, body?: unknown, params?: Record<string, string>) {
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })
  return handler(request, params ? { params: Promise.resolve(params) } : undefined)
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

async function seed() {
  const company = await prisma.company.create({ data: { name: 'Atelier', slug: 'atelier', siren: '123456789', legalType: 'SAS' } })
  await seedMembership(prisma, 'user-1', company.id)
  const fy2025 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
  const fy2026 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  const accounts: Record<string, string> = {}
  for (const fy of [fy2025, fy2026]) {
    for (const [code, label] of [['218200', 'Matériel de transport'], ['281820', 'Amortissements du matériel de transport'], ['681120', 'Dotations aux amortissements'], ['261000', 'Titres de participation']]) {
      const a = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label } })
      if (fy === fy2025) accounts[code] = a.id
    }
  }
  // A van bought 2025-01-01 for 12 000 €, 5 years linear: 2 400 € a year
  const van = await prisma.fixedAsset.create({
    data: {
      companyId: company.id,
      label: 'Utilitaire',
      acquisitionDate: day('2025-01-01'),
      acquisitionValue: 12000,
      depreciationStartDate: day('2025-01-01'),
      depreciationDuration: 5,
      assetAccountId: accounts['218200'],
      depreciationAccountId: accounts['281820'],
      expenseAccountId: accounts['681120'],
    },
  })
  await prisma.fixedAssetDepreciation.create({
    data: { companyId: company.id, fixedAssetId: van.id, fiscalYearId: fy2025.id, periodType: 'year', year: 2025, amount: 2400 },
  })
  const shares = await prisma.fixedAsset.create({
    data: {
      companyId: company.id,
      label: 'Titres',
      acquisitionDate: day('2025-01-01'),
      acquisitionValue: 5000,
      depreciationMethod: 'none',
      depreciationStartDate: day('2025-01-01'),
      assetAccountId: accounts['261000'],
      depreciationAccountId: accounts['261000'],
      expenseAccountId: accounts['681120'],
    },
  })
  Object.assign(ids, { company: company.id, fy2025: fy2025.id, fy2026: fy2026.id, van: van.id, shares: shares.id })
}

describe.skipIf(!available)('fixed asset disposal routes', () => {
  beforeAll(async () => {
    await prepareTestDatabase('fixed_asset_disposal')
    ;({ prisma } = await import('@/lib/prisma'))
    disposalRoute = (await import('@/app/api/fixed-assets/[id]/disposal/route')) as unknown as Routes
    assetRoute = (await import('@/app/api/fixed-assets/[id]/route')) as unknown as Routes
    await seed()
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const post = (id: string, body: unknown) => call(disposalRoute.POST, 'POST', `/api/fixed-assets/${id}/disposal`, body, { id })

  it('previews the sale: depreciation to the day of exit, gain short term under IS, nothing written', async () => {
    const res = await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: '9000', dryRun: true })
    expect(res.status).toBe(200)
    const preview = (await res.json()) as DisposalPreview
    // 2 400 € recorded for 2025, then the plan to 2026-06-30 (181 days of 2026)
    const year2026 = preview.depreciationCents - 240_000
    expect(year2026).toBe(Math.round((240_000 * 181) / 365))
    expect(preview).toMatchObject({ grossCents: 1_200_000, priceCents: 900_000, entry: null })
    const nbv = 1_200_000 - preview.depreciationCents
    expect(preview.result).toMatchObject({ netBookValueCents: nbv, gainCents: 900_000 - nbv, shortTermCents: 900_000 - nbv, longTermCents: 0 })
    expect(preview.lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['281820', preview.depreciationCents, 0],
      ['657', nbv, 0],
      ['218200', 0, 1_200_000],
      ['462', 900_000, 0],
      ['757', 0, 900_000],
    ])
    expect(preview.warnings.some((w) => w.includes("n'est pas encore comptabilisée"))).toBe(true)
    expect(preview.warnings.some((w) => w.includes('TVA'))).toBe(true)
    const asset = await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.van } })
    expect(asset.disposalKind).toBeNull()
    expect(await prisma.accountingEntry.count({ where: { companyId: ids.company } })).toBe(0)
  })

  it('records the exit with its draft entry in the OD journal, and replaces the draft when recorded again', async () => {
    const first = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000 })).json()) as DisposalPreview
    expect(first.entry?.id).toBeTruthy()
    const second = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, priceRecorded: true })).json()) as DisposalPreview
    expect(second.lines.map((l) => l.code)).toEqual(['281820', '657', '218200'])
    expect(await prisma.accountingEntry.count({ where: { id: first.entry!.id } })).toBe(0)

    const entry = await prisma.accountingEntry.findUniqueOrThrow({
      where: { id: second.entry!.id },
      include: { journal: true, lines: { include: { account: true } } },
    })
    expect(entry).toMatchObject({ status: 'draft', fiscalYearId: ids.fy2026, journal: { code: 'OD' } })
    expect(entry.date.toISOString().slice(0, 10)).toBe('2026-06-30')
    expect(entry.lines.map((l) => l.account.code).sort()).toEqual(['218200', '281820', '657'])
    const asset = await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.van } })
    expect(asset).toMatchObject({ disposalKind: 'sale', disposalEntryId: entry.id })
    expect(asset.disposalPrice?.toString()).toBe('9000')
    expect(asset.disposalDate?.toISOString().slice(0, 10)).toBe('2026-06-30')

    // The date belongs to the exit now: the asset form cannot move it
    const patch = await call(assetRoute.PATCH, 'PATCH', `/api/fixed-assets/${ids.van}`, { disposalDate: '2026-07-31' }, { id: ids.van })
    expect(patch.status).toBe(400)
  })

  it('fills 2033-C-SD cadre III of the year of exit', async () => {
    const { getFixedAssetMovements } = await import('@/lib/annexe/get-fixed-asset-movements.service')
    const report = await getFixedAssetMovements(ids.company, ids.fy2026)
    const [row] = report.disposals.rows
    expect(report.disposals.rows).toHaveLength(1)
    expect(row).toMatchObject({ label: 'Utilitaire', grossCents: 1_200_000, priceCents: 900_000 })
    expect(row.residualCents).toBe(row.grossCents - row.depreciationCents)
    expect(row.shortTermCents).toBe(row.gainCents)
    expect(row.gainCents).toBe(900_000 - row.residualCents)
    expect(report.disposals.form2033c.find((t) => t.box === '584')?.cents).toBe(900_000)
  })

  it('cancels a draft exit: the entry is deleted, the asset is back in the assets', async () => {
    const asset = await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.van } })
    const res = await call(disposalRoute.DELETE, 'DELETE', `/api/fixed-assets/${ids.van}/disposal`, undefined, { id: ids.van })
    expect(await res.json()).toEqual({ deletedEntry: true, deletedVatEntry: false })
    const back = await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.van } })
    expect(back).toMatchObject({ disposalKind: null, disposalDate: null, disposalPrice: null, disposalEntryId: null })
    expect(await prisma.accountingEntry.count({ where: { id: asset.disposalEntryId! } })).toBe(0)
    expect((await call(disposalRoute.DELETE, 'DELETE', `/api/fixed-assets/${ids.van}/disposal`, undefined, { id: ids.van })).status).toBe(400)
  })

  it('previews a sale of titres de participation: 6671 and 7671, and what the tax return takes (CGI art. 219, I, a quinquies)', async () => {
    // Bought 2025-01-01, sold 2026-06-30: held less than two years, short term
    const early = (await (await post(ids.shares, { disposalDate: '2026-06-30', kind: 'sale', price: 6000, dryRun: true })).json()) as DisposalPreview
    expect(early.lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['6671', 500_000, 0],
      ['261000', 0, 500_000],
      ['462', 600_000, 0],
      ['7671', 0, 600_000],
    ])
    expect(early.result).toMatchObject({ heldTwoYears: false, shortTermCents: 100_000, longTermCents: 0 })
    expect(early.vatRegularisation).toBeNull()
    // Held two years: long term at 0 %, share of costs of 12 % of the gain
    await prisma.fixedAsset.update({ where: { id: ids.shares }, data: { acquisitionDate: day('2024-06-30') } })
    const late = (await (await post(ids.shares, { disposalDate: '2026-06-30', kind: 'sale', price: 6000, dryRun: true })).json()) as DisposalPreview
    expect(late.result).toMatchObject({ heldTwoYears: true, shortTermCents: 0, longTermCents: 100_000 })
    expect(late.result.participationLongTerm).toEqual({ rateBp: 0, deductedGainCents: 100_000, addedBackLossCents: 0, costShareCents: 12_000, costShareBp: 1_200 })
    expect(late.warnings.some((w) => w.includes('a quinquies') && w.includes('120,00'))).toBe(true)
    // The cost price of CGI art. 219, I, a sexies-0 (highCostSharesThreshold) and the 5 % of the parent-company regime (parentSubsidiaryThresholds)
    expect(late.warnings.some((w) => /22\s800\s000\s€ sans 5\s% du capital/.test(w))).toBe(true)
    await prisma.fixedAsset.update({ where: { id: ids.shares }, data: { acquisitionDate: day('2025-01-01') } })
  })

  it('computes the global VAT regularisation of the exit when the VAT borne is recorded (CGI ann. II art. 207, III)', async () => {
    // Without the VAT borne: flagged, not computed
    const unknown = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, dryRun: true })).json()) as DisposalPreview
    expect(unknown.vatRegularisation).toBeNull()
    expect(unknown.warnings.some((w) => w.includes('art. 207, III') && w.includes('Renseignez la TVA'))).toBe(true)
    // 2 400 € of VAT deducted in full in 2025; sold in 2026: 2027, 2028 and 2029 left
    await prisma.fixedAsset.update({ where: { id: ids.van }, data: { initialVat: 2400 } })
    const withVat = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: true, dryRun: true })).json()) as DisposalPreview
    expect(withVat.vatRegularisation).toEqual({ regime: 'cgi-ann2-207', event: 'sale_with_vat', remainingYears: 3, regularisationCents: 0, certificateVatCents: 0, residualCents: null, treatment: null })
    expect(withVat.vatLines).toEqual([])
    const withoutVat = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false, dryRun: true })).json()) as DisposalPreview
    // 2 400 x 3 / 5 = 1 440 € to pay back
    expect(withoutVat.vatRegularisation).toEqual({ regime: 'cgi-ann2-207', event: 'sale_without_vat', remainingYears: 3, regularisationCents: -144_000, certificateVatCents: 144_000, residualCents: null, treatment: null })
    expect(withoutVat.vatLines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['6352', 144_000, 0],
      ['44562', 0, 144_000],
    ])
    expect(withoutVat.warnings.some((w) => w.includes('préparée en brouillon avec la sortie'))).toBe(true)
    expect(withoutVat.warnings.some((w) => w.includes('reversement') && w.includes('1 440,00'))).toBe(true)
    // Not said: computed with VAT, and the other case is given
    const unsaid = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, dryRun: true })).json()) as DisposalPreview
    expect(unsaid.vatRegularisation?.event).toBe('sale_with_vat')
    expect(unsaid.warnings.some((w) => w.includes("n'est pas soumise à la TVA") && w.includes('1 440,00'))).toBe(true)
    // Scrap: the asset leaves taxable operations; destruction with proof: none
    const scrap = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'scrap', dryRun: true })).json()) as DisposalPreview
    expect(scrap.vatRegularisation).toMatchObject({ event: 'no_longer_taxable', regularisationCents: -144_000 })
    const destroyed = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'destruction', dryRun: true })).json()) as DisposalPreview
    expect(destroyed.vatRegularisation).toBeNull()
    expect(destroyed.warnings.some((w) => w.includes('détruit'))).toBe(true)
    // Transfer of a universality (CGI art. 257 bis, vatBusinessTransfer): no regularisation, the buyer continues (ann. II art. 207, III, 4)
    const universality = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false, universalityTransfer: true, dryRun: true })).json()) as DisposalPreview
    expect(universality.vatRegularisation).toEqual({ regime: 'cgi-ann2-207', event: 'sale_without_vat', remainingYears: 3, regularisationCents: 0, certificateVatCents: 0, residualCents: null, treatment: null })
    expect(universality.vatLines).toEqual([])
    expect(universality.warnings.some((w) => w.includes('universalité') && w.includes('art. 257 bis') && w.includes('III, 4'))).toBe(true)
    // A buyer not liable to VAT before 2027: not a universality of art. 257 bis, the 1 440 € are paid back
    const notLiable = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false, universalityTransfer: true, buyerLiableToVat: false, dryRun: true })).json()) as DisposalPreview
    expect(notLiable.vatRegularisation?.regularisationCents).toBe(-144_000)
  })

  it('prepares the draft of the VAT regularisation with the exit, replaces it, and deletes it with the exit (CGI ann. II art. 207, III)', async () => {
    const reference = `COEF-TVA-SORTIE-${ids.van.slice(-8)}`
    const vatDrafts = () =>
      prisma.accountingEntry.findMany({ where: { companyId: ids.company, reference }, include: { journal: true, lines: { include: { account: true } } } })
    // Sale without VAT: 1 440 € to pay back, booked 6352 / 44562 on the day of exit
    const sold = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false })).json()) as DisposalPreview
    expect(sold.vatEntry).toMatchObject({ status: 'draft' })
    let drafts = await vatDrafts()
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({ id: sold.vatEntry!.id, status: 'draft', fiscalYearId: ids.fy2026, journal: { code: 'OD' } })
    expect(drafts[0].date.toISOString().slice(0, 10)).toBe('2026-06-30')
    expect(drafts[0].lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort()).toEqual([
      ['44562', 0, 1440],
      ['6352', 1440, 0],
    ])
    // The VAT return reads it as a reversal of deduction: reference under COEF-TVA-
    expect(reference.startsWith('COEF-TVA-')).toBe(true)

    // Recorded again with the same answer: the draft is kept
    const again = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false })).json()) as DisposalPreview
    expect(again.vatEntry?.id).toBe(sold.vatEntry!.id)
    // The sale bears VAT after all: nothing is due, the draft goes
    const taxed = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: true })).json()) as DisposalPreview
    expect(taxed.vatEntry).toBeNull()
    expect(await vatDrafts()).toHaveLength(0)

    // Scrap: 1 440 € again, then the exit is cancelled and the draft with it
    const scrapped = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'scrap' })).json()) as DisposalPreview
    expect(scrapped.vatEntry).toBeTruthy()
    const cancelled = await call(disposalRoute.DELETE, 'DELETE', `/api/fixed-assets/${ids.van}/disposal`, undefined, { id: ids.van })
    expect(await cancelled.json()).toEqual({ deletedEntry: true, deletedVatEntry: true })
    drafts = await vatDrafts()
    expect(drafts).toHaveLength(0)
    await prisma.fixedAsset.update({ where: { id: ids.van }, data: { initialVat: null } })
  })

  it('keeps the transfer of a universality on the asset for the cessation deadline (vatBusinessTransfer), and clears it with the exit', async () => {
    await prisma.fixedAsset.update({ where: { id: ids.van }, data: { initialVat: 2_400 } })
    const { loadBusinessTransfers } = await import('../business-transfers.service')
    expect(await loadBusinessTransfers(ids.company)).toEqual([])
    await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false, universalityTransfer: true })
    expect(await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.van }, select: { disposalUniversalityTransfer: true, disposalBuyerLiableToVat: true } })).toEqual({ disposalUniversalityTransfer: true, disposalBuyerLiableToVat: true })
    expect(await loadBusinessTransfers(ids.company)).toEqual([{ day: '2026-06-30', beneficiaryContinues: true }])
    // The deadline calendar: the last return within the days of CGI art. 287, 4, on a condition
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const input = await loadDeadlineContext(ids.company)
    expect(input.businessTransfers).toEqual([{ day: '2026-06-30', beneficiaryContinues: true }])
    // A buyer not liable to VAT before 2027: not a universality of 257 bis
    await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 9000, saleSubjectToVat: false, universalityTransfer: true, buyerLiableToVat: false })
    expect(await loadBusinessTransfers(ids.company)).toEqual([{ day: '2026-06-30', beneficiaryContinues: false }])
    // Cancelled: nothing left
    await call(disposalRoute.DELETE, 'DELETE', `/api/fixed-assets/${ids.van}/disposal`, undefined, { id: ids.van })
    expect(await prisma.fixedAsset.findUniqueOrThrow({ where: { id: ids.van }, select: { disposalUniversalityTransfer: true, disposalBuyerLiableToVat: true } })).toEqual({ disposalUniversalityTransfer: null, disposalBuyerLiableToVat: null })
    expect(await loadBusinessTransfers(ids.company)).toEqual([])
    await prisma.fixedAsset.update({ where: { id: ids.van }, data: { initialVat: null } })
  })

  it('refuses a day outside the fiscal years and a date before the acquisition', async () => {
    expect((await post(ids.van, { disposalDate: '2027-06-30', kind: 'sale' })).status).toBe(400)
    expect((await post(ids.van, { disposalDate: '2024-06-30', kind: 'sale' })).status).toBe(400)
    expect((await post(ids.van, { disposalDate: '2026-06-30', kind: 'donation' })).status).toBe(400)
  })
  it('refuses to change, cancel or delete a validated exit (PCG art. 1031-3)', async () => {
    const recorded = (await (await post(ids.van, { disposalDate: '2026-06-30', kind: 'scrap' })).json()) as DisposalPreview
    const { validateEntryInTx } = await import('@/lib/accounting/services/entry-lifecycle.service')
    await prisma.$transaction((tx) => validateEntryInTx(tx, recorded.entry!.id, ids.company))
    expect((await post(ids.van, { disposalDate: '2026-06-30', kind: 'sale', price: 100 })).status).toBe(409)
    expect((await call(disposalRoute.DELETE, 'DELETE', `/api/fixed-assets/${ids.van}/disposal`, undefined, { id: ids.van })).status).toBe(409)
    expect((await call(assetRoute.DELETE, 'DELETE', `/api/fixed-assets/${ids.van}`, undefined, { id: ids.van })).status).toBe(409)
  })

  it('from 2027, computes the residual tax of the exit and books its regularisation (CIBS art. L223-29, L223-35, L223-41 and L223-42)', async () => {
    const fy2027 = await prisma.fiscalYear.create({ data: { companyId: ids.company, year: 2027, startDate: day('2027-01-01'), endDate: day('2027-12-31') } })
    const fy2028 = await prisma.fiscalYear.create({ data: { companyId: ids.company, year: 2028, startDate: day('2028-01-01'), endDate: day('2028-12-31') } })
    const accounts: Record<string, string> = {}
    for (const fy of [fy2027, fy2028]) {
      for (const [code, label] of [['215400', 'Matériel industriel'], ['281540', 'Amortissements du matériel industriel'], ['681120', 'Dotations aux amortissements']]) {
        const a = await prisma.account.create({ data: { companyId: ids.company, fiscalYearId: fy.id, code, label } })
        if (fy === fy2027) accounts[code] = a.id
      }
    }
    // A press bought in 2027 with 30 000 000 € of VAT (above 2^31 cents), 80 % deducted: 6 000 000 € allocated to each year of 2027 to 2031
    const press = await prisma.fixedAsset.create({
      data: {
        companyId: ids.company,
        label: 'Presse',
        acquisitionDate: day('2027-02-01'),
        acquisitionValue: 150_000_000,
        depreciationStartDate: day('2027-02-01'),
        depreciationDuration: 10,
        assetAccountId: accounts['215400'],
        depreciationAccountId: accounts['281540'],
        expenseAccountId: accounts['681120'],
        initialVat: 30_000_000,
        vatTaxationPercent: 80,
      },
    })
    // Exit in 2028: residual tax of 2029, 2030 and 2031 = 18 000 000 €, of which 14 400 000 € were deducted
    const withVat = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'sale', price: 100_000_000, saleSubjectToVat: true, dryRun: true })).json()) as DisposalPreview
    expect(withVat.vatRegularisation).toEqual({
      regime: 'cibs-l223-35',
      event: 'sale_with_vat',
      treatment: 'fully_deductible',
      remainingYears: 3,
      regularisationCents: 360_000_000,
      certificateVatCents: 0,
      residualCents: 1_800_000_000,
    })
    expect(withVat.vatLines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['44562', 360_000_000, 0],
      ['758', 0, 360_000_000],
    ])
    expect(withVat.warnings.some((w) => w.includes('art. L223-41') && w.includes('déduction complémentaire'))).toBe(true)
    expect(withVat.warnings.some((w) => w.includes('ne calcule pas'))).toBe(false)

    // Exempt with a right to deduct (an export): fully deductible as a taxed sale (art. L223-41)
    const exported = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'sale', price: 100_000_000, saleSubjectToVat: false, saleExemptWithDeduction: true, dryRun: true })).json()) as DisposalPreview
    expect(exported.vatRegularisation).toMatchObject({ event: 'sale_with_vat', treatment: 'fully_deductible', regularisationCents: 360_000_000 })
    // Without a right to deduct, the buyer not said: not deductible, nothing passes to the buyer (art. L223-42, 1°), the question is asked
    const unsaidBuyer = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'sale', price: 100_000_000, saleSubjectToVat: false, dryRun: true })).json()) as DisposalPreview
    expect(unsaidBuyer.vatRegularisation).toMatchObject({ treatment: 'not_deductible', regularisationCents: -1_440_000_000, certificateVatCents: 0 })
    expect(unsaidBuyer.warnings.some((w) => w.includes('L223-39') && w.includes('indiquez-le'))).toBe(true)

    const withoutVat = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'sale', price: 100_000_000, saleSubjectToVat: false, buyerHoldsAsInvestmentGood: true })).json()) as DisposalPreview
    expect(withoutVat.vatRegularisation).toEqual({
      regime: 'cibs-l223-35',
      event: 'sale_without_vat',
      treatment: 'transferred_to_buyer',
      remainingYears: 3,
      regularisationCents: -1_440_000_000,
      certificateVatCents: 1_800_000_000,
      residualCents: 1_800_000_000,
    })
    expect(withoutVat.warnings.some((w) => w.includes('L223-40') && w.includes('18 000 000,00'))).toBe(true)
    const draft = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: withoutVat.vatEntry!.id }, include: { lines: { include: { account: true } } } })
    expect(draft).toMatchObject({ status: 'draft', fiscalYearId: fy2028.id, reference: `COEF-TVA-SORTIE-${press.id.slice(-8)}` })
    expect(draft.lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort()).toEqual([
      ['44562', 0, 14_400_000],
      ['6352', 14_400_000, 0],
    ])

    // A validated regularisation is never rewritten: the exit says so
    const { validateEntryInTx } = await import('@/lib/accounting/services/entry-lifecycle.service')
    await prisma.$transaction((tx) => validateEntryInTx(tx, draft.id, ids.company))
    const changed = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'sale', price: 100_000_000, saleSubjectToVat: true })).json()) as DisposalPreview
    expect(changed.vatEntry).toMatchObject({ id: draft.id, status: 'validated' })
    expect(changed.warnings.some((w) => w.includes('déjà validée'))).toBe(true)

    // Destruction: no payback computed (art. L223-38 and L221-17); last year of the period: nothing
    const destroyed = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'destruction', dryRun: true })).json()) as DisposalPreview
    expect(destroyed.vatRegularisation).toBeNull()
    expect(destroyed.warnings.some((w) => w.includes('L221-17'))).toBe(true)
    // A scrap, or a theft said to leave the activity: the link is broken, the residual tax is not deductible (L223-35, 5°; L223-42, 2°)
    const scrapped = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'scrap', dryRun: true })).json()) as DisposalPreview
    expect(scrapped.vatRegularisation).toMatchObject({ event: 'no_longer_taxable', treatment: 'not_deductible', regularisationCents: -1_440_000_000 })
    const stolen = (await (await post(press.id, { disposalDate: '2028-06-30', kind: 'theft', vatLinkBroken: true, dryRun: true })).json()) as DisposalPreview
    expect(stolen.vatRegularisation).toMatchObject({ treatment: 'not_deductible', regularisationCents: -1_440_000_000 })
  })
})
