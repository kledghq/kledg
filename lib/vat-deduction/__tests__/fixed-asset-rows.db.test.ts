/**
 * Yearly VAT regularisations of the fixed assets of a company against
 * PostgreSQL (fixedAssetVatRows, load-vat-deduction.service.ts): the assets
 * whose VAT borne is recorded, inside their period, the year of acquisition
 * aside (CGI ann. II art. 207, II; CIBS art. L223-25 from 2027). Skipped
 * without the test database server.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('fixed_asset_vat_rows')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'

const available = await testDatabaseAvailable()
let prisma: typeof import('@/lib/prisma').prisma
let service: typeof import('@/lib/vat-deduction/load-vat-deduction.service')
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

describe.skipIf(!available)('fixedAssetVatRows', () => {
  beforeAll(async () => {
    await prepareTestDatabase('fixed_asset_vat_rows')
    ;({ prisma } = await import('@/lib/prisma'))
    service = await import('@/lib/vat-deduction/load-vat-deduction.service')
    const company = await prisma.company.create({ data: { name: 'Organisme', slug: 'organisme', siren: '222222222' } })
    const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre', siren: '333333333' } })
    ids.company = company.id
    for (const c of [company, other]) {
      const fy = await prisma.fiscalYear.create({ data: { companyId: c.id, year: 2024, startDate: day('2024-01-01'), endDate: day('2024-12-31') } })
      const accounts: Record<string, string> = {}
      for (const code of ['215400', '213100']) accounts[code] = (await prisma.account.create({ data: { companyId: c.id, fiscalYearId: fy.id, code, label: code } })).id
      const asset = (label: string, code: string, acquired: string, vat: number | null, extra: Record<string, unknown> = {}) =>
        prisma.fixedAsset.create({
          data: {
            companyId: c.id,
            label,
            acquisitionDate: day(acquired),
            acquisitionValue: 100000,
            depreciationStartDate: day(acquired),
            depreciationDuration: 5,
            assetAccountId: accounts[code],
            depreciationAccountId: accounts[code],
            expenseAccountId: accounts[code],
            initialVat: vat,
            ...extra,
          },
        })
      await asset('Machine', '215400', '2024-03-01', 20000, { vatTaxationPercent: 80 })
      await asset('Atelier', '213100', '2024-05-01', 400000, { vatTaxationPercent: 80 })
      await asset('Sans TVA suivie', '215400', '2024-03-01', null)
      await asset('Acquise dans l’année', '215400', '2026-02-01', 20000)
      await asset('Sortie avant', '215400', '2024-03-01', 20000, { disposalDate: day('2025-06-30') })
    }
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('regularises by fifths and twentieths the assets of the company, from the coefficients of the year', async () => {
    const rows = await service.fixedAssetVatRows(ids.company, 2026, { liabilityPercent: 100, taxationPercent: 60 })
    expect(rows.map((r) => [r.label, r.regime, r.firstYear, r.lastYear, r.due, r.regularisationCents, r.deadline])).toEqual([
      // 20 000 x (0,60 - 0,80) / 5 = -800 €
      ['Machine', 'cgi-ann2-207', 2024, 2028, true, -80_000, '2027-04-24'],
      // 400 000 x (0,60 - 0,80) / 20 = -4 000 €
      ['Atelier', 'cgi-ann2-207', 2024, 2043, true, -400_000, '2027-04-24'],
    ])
  })

  it('makes none within the tolerance of a tenth, and follows the CIBS regime from 2027', async () => {
    const within = await service.fixedAssetVatRows(ids.company, 2026, { liabilityPercent: 100, taxationPercent: 75 })
    expect(within.map((r) => [r.label, r.due, r.regularisationCents])).toEqual([
      ['Machine', false, 0],
      ['Atelier', false, 0],
    ])
    const cibs = await service.fixedAssetVatRows(ids.company, 2027, { liabilityPercent: 100, taxationPercent: 60 })
    expect(cibs.map((r) => [r.label, r.regime, r.deductibleCents, r.regularisationCents])).toEqual([
      // 20 % of 20 000 € = 4 000 € at 60 %: 2 400 € against 3 200 €
      ['Machine', 'cibs-l223-25', 240_000, -80_000],
      // 5 % of 400 000 € = 20 000 € at 60 %: 12 000 € against 16 000 €
      ['Atelier', 'cibs-l223-25', 1_200_000, -400_000],
      // 20 000 € deducted in full in 2026: 4 000 € at 60 % against 4 000 €
      ['Acquise dans l’année', 'cibs-l223-25', 240_000, -160_000],
    ])
  })
})
