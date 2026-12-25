/**
 * Fixed asset routes against PostgreSQL (session and roles mocked): the
 * register, its totals, depreciation records and their booking as a
 * validated OD entry (debit 6811, credit 28, PCG art. 214-13). Input is
 * validated with French messages; another company's asset is a 404.
 * Skipped without the test database server.
 */

import { businessPurchaseDutyOf } from '@/lib/registration-duties/law'
import { loadRegistrationDeadlines } from '@/lib/registration-duties/load-registration-deadlines.service'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const ids = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('fixed_asset_routes')
  return {} as Record<string, string>
})

vi.mock('@/lib/session', () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ id: 'user-1', email: 'compta@example.com', name: null, role: null }),
}))
vi.mock('@/lib/rbac/authorize', async () => {
  const actual = await vi.importActual<typeof import('@/lib/rbac/authorize')>('@/lib/rbac/authorize')
  // Member of the seeded company only: another company is a 404.
  return {
    ...actual,
    getUserRolesForCompany: vi.fn(async (_userId: string, companyId: string) => (companyId === ids.company ? ['companyAdmin'] : [])),
    isGlobalAdmin: vi.fn().mockReturnValue(false),
  }
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'

const available = await testDatabaseAvailable()

type Handler = (request: NextRequest, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Routes = Record<string, Handler>
let prisma: typeof import('@/lib/prisma').prisma
const routes = {} as Record<'assets' | 'asset' | 'stats' | 'status' | 'records' | 'record' | 'candidates' | 'post', Routes>

function call(handler: Handler, method: string, path: string, body?: unknown, params?: Record<string, string>) {
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })
  return handler(request, params ? { params: Promise.resolve(params) } : undefined)
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

async function seed() {
  const company = await prisma.company.create({ data: { name: 'Atelier', slug: 'atelier', siren: '123456789' } })
  // The mocked session user is a member in the database too (row level security).
  await seedMembership(prisma, 'user-1', company.id)
  const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre', siren: '987654321' } })
  const fy = await prisma.fiscalYear.create({
    data: { companyId: company.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') },
  })
  const otherFy = await prisma.fiscalYear.create({
    data: { companyId: other.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') },
  })
  const account = (code: string, label: string) =>
    prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label } })
  const asset = await account('218300', 'Matériel informatique')
  const depreciation = await account('281830', 'Amortissements du matériel informatique')
  const expense = await account('681120', 'Dotations aux amortissements')
  const otherAccount = await prisma.account.create({ data: { companyId: other.id, fiscalYearId: otherFy.id, code: '218300', label: 'Autre' } })
  const otherAsset = await prisma.fixedAsset.create({
    data: {
      companyId: other.id,
      label: 'Autre',
      acquisitionDate: day('2025-01-01'),
      acquisitionValue: 100,
      depreciationStartDate: day('2025-01-01'),
      depreciationDuration: 1,
      assetAccountId: otherAccount.id,
      depreciationAccountId: otherAccount.id,
      expenseAccountId: otherAccount.id,
    },
  })
  Object.assign(ids, {
    company: company.id,
    fy: fy.id,
    otherFy: otherFy.id,
    asset: asset.id,
    depreciation: depreciation.id,
    expense: expense.id,
    otherAccount: otherAccount.id,
    otherAsset: otherAsset.id,
  })
}

describe.skipIf(!available)('fixed asset routes', () => {
  beforeAll(async () => {
    await prepareTestDatabase('fixed_asset_routes')
    ;({ prisma } = await import('@/lib/prisma'))
    const load = async (path: Promise<unknown>) => (await path) as Routes
    Object.assign(routes, {
      assets: await load(import('@/app/api/fixed-assets/route')),
      asset: await load(import('@/app/api/fixed-assets/[id]/route')),
      stats: await load(import('@/app/api/fixed-assets/stats/route')),
      status: await load(import('@/app/api/fixed-assets/[id]/depreciation-status/route')),
      records: await load(import('@/app/api/fixed-assets/[id]/depreciation/route')),
      record: await load(import('@/app/api/fixed-assets/[id]/depreciation/[entryId]/route')),
      candidates: await load(import('@/app/api/fixed-assets/[id]/depreciation/[entryId]/candidates/route')),
      post: await load(import('@/app/api/fixed-assets/[id]/depreciation/[entryId]/post/route')),
    })
    await seed()
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const newAsset = () => ({
    companyId: ids.company,
    label: 'Ordinateur',
    acquisitionDate: '2025-03-15',
    acquisitionValue: 1200,
    depreciationMethod: 'linear',
    depreciationDuration: 3,
    depreciationStartDate: '2025-03-15',
    assetAccountId: ids.asset,
    depreciationAccountId: ids.depreciation,
    expenseAccountId: ids.expense,
    isFullyPaid: true,
  })

  it('creates, lists, reads and updates a fixed asset', async () => {
    const created = await call(routes.assets.POST, 'POST', '/api/fixed-assets', newAsset())
    expect(created.status).toBe(201)
    const asset = (await created.json()) as { id: string; acquisitionValue: string; assetAccount: { code: string } }
    expect(asset.acquisitionValue).toBe('1200')
    expect(asset.assetAccount.code).toBe('218300')
    ids.fixedAsset = asset.id

    const list = (await (await call(routes.assets.GET, 'GET', `/api/fixed-assets?companyId=${ids.company}`)).json()) as Array<{ id: string }>
    expect(list.map((a) => a.id)).toEqual([asset.id])

    const read = await call(routes.asset.GET, 'GET', `/api/fixed-assets/${asset.id}`, undefined, { id: asset.id })
    expect(read.status).toBe(200)

    const updated = await call(
      routes.asset.PATCH,
      'PATCH',
      `/api/fixed-assets/${asset.id}`,
      { companyId: ids.company, comment: 'Poste 3', amortizableAmount: '1000.50', depreciationDuration: '4' },
      { id: asset.id },
    )
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({ comment: 'Poste 3', amortizableAmount: '1000.5', depreciationDuration: 4, label: 'Ordinateur' })
  })

  it('refuses invalid fixed asset input with French messages', async () => {
    const missing = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { companyId: ids.company, label: 'x' })
    expect(missing.status).toBe(400)
    expect((await missing.json()).error).toMatch(/^Champs obligatoires manquants/)

    const wrongType = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 12 })
    expect(wrongType.status).toBe(400)
    expect((await wrongType.json()).error).toBe('label: Libellé invalide')

    const badAmount = await call(
      routes.asset.PATCH,
      'PATCH',
      `/api/fixed-assets/${ids.fixedAsset}`,
      { acquisitionValue: '12,345' },
      { id: ids.fixedAsset },
    )
    expect(badAmount.status).toBe(400)
    expect((await badAmount.json()).error).toBe("Valeur d'acquisition : montant invalide (deux décimales au plus)")

    const badMethod = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { depreciationMethod: 'fast' }, { id: ids.fixedAsset })
    expect(badMethod.status).toBe(400)

    const foreignAccount = await call(
      routes.asset.PATCH,
      'PATCH',
      `/api/fixed-assets/${ids.fixedAsset}`,
      { assetAccountId: ids.otherAccount },
      { id: ids.fixedAsset },
    )
    expect(foreignAccount.status).toBe(404)
  })

  it('refuses the declining method for a normal duration of use under three years (CGI ann. II art. 22)', async () => {
    const short = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), depreciationMethod: 'declining', depreciationDuration: 2 })
    expect(short.status).toBe(400)
    expect((await short.json()).error).toMatch(/au moins 3 ans/)
    // The asset of the first test lasts 4 years: declining allowed, then a duration of 2 years refused
    const allowed = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { depreciationMethod: 'declining' }, { id: ids.fixedAsset })
    expect(allowed.status).toBe(200)
    const shorter = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { depreciationDuration: '2' }, { id: ids.fixedAsset })
    expect(shorter.status).toBe(400)
    // Already used when acquired: excluded from the declining method (same article, last paragraph)
    const used = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), depreciationMethod: 'declining', depreciationDuration: 5, acquiredUsed: true })
    expect(used.status).toBe(400)
    expect((await used.json()).error).toMatch(/déjà usagé/)
    const becomesUsed = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { acquiredUsed: true }, { id: ids.fixedAsset })
    expect(becomesUsed.status).toBe(400)
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { depreciationMethod: 'linear' }, { id: ids.fixedAsset })).status).toBe(200)
    // In linear, a used asset is recorded as such
    const linearUsed = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { acquiredUsed: true }, { id: ids.fixedAsset })
    expect(linearUsed.status).toBe(200)
    expect((await linearUsed.json()).acquiredUsed).toBe(true)
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { depreciationMethod: 'declining' }, { id: ids.fixedAsset })).status).toBe(400)
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { acquiredUsed: false }, { id: ids.fixedAsset })).status).toBe(200)
  })

  it('gives the registration duties of a fonds commercial bought, its deadline and its entry (CGI art. 719, 638; businessPurchaseDuty)', async () => {
    const goodwill = await prisma.account.create({ data: { companyId: ids.company, fiscalYearId: ids.fy, code: '207000', label: 'Fonds commercial' } })
    const created = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 'Fonds de commerce', acquisitionDate: '2025-03-15', acquisitionValue: 150000, depreciationMethod: 'none', assetAccountId: goodwill.id, depreciationAccountId: null, expenseAccountId: null })
    expect(created.status).toBe(201)
    const body = (await created.json()) as { id: string; pcgWarnings: Array<{ code: string; message: string }> }
    const duty = body.pcgWarnings.find((w) => w.code === 'RULE-CGI-719')?.message.replace(/[\u00a0\u202f]/g, ' ') ?? ''
    // 2 % of 84 000 + 0,60 % of 43 000 (1 938 €), 0,60 % then 1,40 % (1 106 €), 0,40 % then 1 % (766 €)
    expect(duty).toContain('soit 3 810 €')
    expect(duty).toContain('formulaire 2672 au plus tard le 15/04/2025')
    expect(duty).toContain('débit 6354')
    const deadlines = await loadRegistrationDeadlines(ids.company)
    expect(deadlines.filter((d) => d.ruleId === 'enregistrement-fonds').map((d) => [d.key, d.legalDate])).toEqual([[body.id, '2025-04-15']])
    // The commune recorded on the asset: 1595 bis instead of 1584 (businessPurchaseDuty with communeOver5000 false)
    const small = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${body.id}`, { registrationFacts: { communeOver5000: false, zone: null, fiveYearUndertaking: false, deMinimisRespected: false } }, { id: body.id })
    expect(small.status).toBe(200)
    expect((await small.json()).registrationFacts).toEqual({ communeOver5000: false, zone: null, fiveYearUndertaking: false, deMinimisRespected: false })
    const law = businessPurchaseDutyOf({ asOf: '2025-03-15', taxableValueCents: 15_000_000, communeOver5000: false, byAct: false })
    if (!law) throw new Error('not held')
    const note = (await loadRegistrationDeadlines(ids.company)).find((d) => d.key === body.id)?.note.replace(/[\u00a0\u202f]/g, ' ') ?? ''
    expect(note).toContain(`soit ${(law.amountDueCents / 100).toLocaleString('fr-FR').replace(/[\u00a0\u202f]/g, ' ')} €`)
    expect(note).toContain('Commune de 5 000 habitants au plus')
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${body.id}`, { registrationFacts: { zone: 'nowhere' } }, { id: body.id })).status).toBe(400)
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${body.id}`, { registrationFacts: null }, { id: body.id })).status).toBe(200)
    expect((await prisma.fixedAsset.findUniqueOrThrow({ where: { id: body.id }, select: { registrationFacts: true } })).registrationFacts).toBeNull()
    // Another asset: no duty
    const computer = (await (await call(routes.assets.POST, 'POST', '/api/fixed-assets', newAsset())).json()) as { id: string; pcgWarnings: Array<{ code: string }> }
    expect(computer.pcgWarnings.some((w) => w.code === 'RULE-CGI-719')).toBe(false)
    await prisma.fixedAsset.deleteMany({ where: { id: { in: [body.id, computer.id] } } })
  })

  it('warns on a new declining asset about the listed categories, and refuses a depreciable amount above the gross value (PCG art. 214-4)', async () => {
    const created = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 'Presse', depreciationMethod: 'declining', depreciationDuration: 5 })
    expect(created.status).toBe(201)
    const body = (await created.json()) as { id: string; pcgWarnings: Array<{ code: string; message: string }> }
    expect(body.pcgWarnings.some((w) => w.code === 'RULE-CGI-ann-II-22' && w.message.includes('article 22'))).toBe(true)
    await prisma.fixedAsset.delete({ where: { id: body.id } })
    const above = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), amortizableAmount: 1200.01 })
    expect(above.status).toBe(400)
    expect((await above.json()).error).toMatch(/214-4/)
    const patched = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { amortizableAmount: 999999 }, { id: ids.fixedAsset })
    expect(patched.status).toBe(400)
  })

  it('records the VAT borne and its reference coefficients (CGI ann. II art. 207, V), whole percents from 0 to 100', async () => {
    const saved = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { initialVat: '240,00', vatTaxationPercent: 80 }, { id: ids.fixedAsset })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ initialVat: '240', vatTaxationPercent: 80, vatLiabilityPercent: null, vatAdmissionPercent: null })
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { vatTaxationPercent: 101 }, { id: ids.fixedAsset })).status).toBe(400)
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { vatAdmissionPercent: 79.5 }, { id: ids.fixedAsset })).status).toBe(400)
    const cleared = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${ids.fixedAsset}`, { initialVat: null, vatTaxationPercent: null }, { id: ids.fixedAsset })
    expect(await cleared.json()).toMatchObject({ initialVat: null, vatTaxationPercent: null })
  })

  it('records how the asset entered the books and checks it by its article (PCG art. 213-1 to 213-3), and warns on an update like on a creation', async () => {
    // An exchange: market value, with the reminder of art. 213-3; above 2^31 cents
    const created = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 'Machine échangée', acquisitionValue: 30_000_000.25, acquisitionType: 'exchange' })
    expect(created.status).toBe(201)
    const body = (await created.json()) as { id: string; acquisitionType: string; acquisitionValue: string; pcgWarnings: Array<{ code: string; article: string; message: string }> }
    expect(body).toMatchObject({ acquisitionType: 'exchange', acquisitionValue: '30000000.25' })
    expect(body.pcgWarnings).toContainEqual(expect.objectContaining({ code: 'PCG-213-3', article: '213-3', message: expect.stringContaining('substance commerciale') }))
    // With the facts of the exchange, the value entered is the one assetEntryValue gives (art. 213-3): without commercial
    // substance, the carrying amount of the asset given; all four facts or none
    const facts = { exchangeCommercialSubstance: false, exchangeMarketValueReliable: true, exchangeMarketValue: 30_000, exchangeCarryingAmountGiven: 12_000 }
    const wrong = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 'Presse', acquisitionValue: 30_000, acquisitionType: 'exchange', ...facts })
    expect(wrong.status).toBe(400)
    expect((await wrong.json()).error).toMatch(/12 000,00 € \(valeur comptable de l'actif remis, Art\. 213-3\)/)
    const partial = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), acquisitionType: 'exchange', exchangeCommercialSubstance: true })
    expect(partial.status).toBe(400)
    const exchanged = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 'Presse', acquisitionValue: 12_000, acquisitionType: 'exchange', ...facts })
    expect(exchanged.status).toBe(201)
    const exchangedBody = (await exchanged.json()) as { id: string; pcgWarnings: Array<{ code: string }> }
    expect(exchangedBody.pcgWarnings.filter((w) => w.code.startsWith('PCG-213'))).toEqual([])
    await prisma.fixedAsset.delete({ where: { id: exchangedBody.id } })
    // A purchase by default, with no warning on its entry value
    const purchase = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), label: 'Écran' })
    const purchased = (await purchase.json()) as { id: string; acquisitionType: string; pcgWarnings: Array<{ code: string }> }
    expect(purchased.acquisitionType).toBe('purchase')
    expect(purchased.pcgWarnings.filter((w) => w.code.startsWith('PCG-213'))).toEqual([])
    // Another value is refused, on creation and on update
    const refused = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...newAsset(), acquisitionType: 'lease' })
    expect(refused.status).toBe(400)
    expect((await refused.json()).error).toMatch(/Mode d'entrée invalide/)
    expect((await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${body.id}`, { acquisitionType: 'lease' }, { id: body.id })).status).toBe(400)
    const patched = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${body.id}`, { acquisitionType: 'contribution', depreciationMethod: 'declining', depreciationDuration: 5 }, { id: body.id })
    expect(patched.status).toBe(200)
    const updated = (await patched.json()) as { acquisitionType: string; pcgWarnings: Array<{ code: string }> }
    expect(updated.acquisitionType).toBe('contribution')
    expect(updated.pcgWarnings.map((w) => w.code)).toEqual(['RULE-CGI-ann-II-22'])
    await prisma.fixedAsset.deleteMany({ where: { id: { in: [body.id, purchased.id] } } })
  })

  it('takes the depreciation booked before Kledg for an older asset, and the year suggests only the rest (issue #30)', async () => {
    // 3 000 € over 3 years from 1 January 2023: full years booked, 2 000 € at 1 January 2025, 1 000 € left
    const older = { ...newAsset(), label: 'Serveur', acquisitionDate: '2023-01-01', acquisitionValue: 3000, depreciationStartDate: '2023-01-01' }
    const half = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...older, openingDepreciation: 2000 })
    expect(half.status).toBe(400)
    expect((await half.json()).error).toMatch(/Indiquez le montant des amortissements cumulés/)
    const above = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...older, openingDepreciation: 3500, openingDepreciationDate: '2025-01-01' })
    expect(above.status).toBe(400)

    const created = await call(routes.assets.POST, 'POST', '/api/fixed-assets', { ...older, openingDepreciation: '2000', openingDepreciationDate: '2025-01-01' })
    expect(created.status).toBe(201)
    const asset = (await created.json()) as { id: string; openingDepreciation: string }
    expect(Number(asset.openingDepreciation)).toBe(2000)

    // The 2025 allowance is what is left, not the plan's 1 000 € plus the prorata gap of 2023
    const record = await call(routes.records.POST, 'POST', `/api/fixed-assets/${asset.id}/depreciation`, { fiscalYearId: ids.fy, periodType: 'year' }, { id: asset.id })
    expect(record.status).toBe(201)
    expect(Number(((await record.json()) as { amount: string }).amount)).toBe(1000)

    // Cleared by an empty amount; the database refuses an amount without its day
    const cleared = await call(routes.asset.PATCH, 'PATCH', `/api/fixed-assets/${asset.id}`, { openingDepreciation: null, openingDepreciationDate: null }, { id: asset.id })
    expect(cleared.status).toBe(200)
    expect(((await cleared.json()) as { openingDepreciation: string | null }).openingDepreciation).toBeNull()
    await expect(prisma.fixedAsset.update({ where: { id: asset.id }, data: { openingDepreciation: 10 } })).rejects.toThrow()
    await prisma.fixedAssetDepreciation.deleteMany({ where: { fixedAssetId: asset.id } })
    await prisma.fixedAsset.delete({ where: { id: asset.id } })
  })

  it('records depreciation, replaces it, and refuses invalid periods', async () => {
    const path = `/api/fixed-assets/${ids.fixedAsset}/depreciation`
    const params = { id: ids.fixedAsset }

    // Without amount: the plan's amount for March 2025 (17 days of 1000.50 / 4 years).
    const suggested = await call(routes.records.POST, 'POST', path, { companyId: ids.company, fiscalYearId: ids.fy, periodType: 'month', monthIndex: 2 }, params)
    expect(suggested.status).toBe(201)
    const march = (await suggested.json()) as { id: string; amount: string; year: number; monthIndex: number }
    expect(march).toMatchObject({ year: 2025, monthIndex: 2 })
    expect(Number(march.amount)).toBeGreaterThan(0)

    const yearly = await call(routes.records.POST, 'POST', path, { fiscalYearId: ids.fy, periodType: 'year', amount: 200.1 }, params)
    expect(yearly.status).toBe(201)
    const record = (await yearly.json()) as { id: string; amount: string }
    expect(record.amount).toBe('200.1')

    // Same period again: the record is replaced, not duplicated.
    // A third decimal is refused, never rounded (#135)
    expect((await call(routes.records.POST, 'POST', path, { fiscalYearId: ids.fy, periodType: 'year', amount: 200.123 }, params)).status).toBe(400)
    const replaced = await call(routes.records.POST, 'POST', path, { fiscalYearId: ids.fy, periodType: 'year', amount: 200.12 }, params)
    expect(((await replaced.json()) as { id: string; amount: string })).toMatchObject({ id: record.id, amount: '200.12' })
    ids.record = record.id

    const cases: Array<[unknown, number, string | RegExp]> = [
      [{ periodType: 'year' }, 400, /^fiscalYearId: Choisissez l'exercice/],
      [{ fiscalYearId: ids.fy, periodType: 'week' }, 400, /^periodType: Type de période invalide/],
      [{ fiscalYearId: ids.fy, periodType: 'month' }, 400, "Indiquez le mois (0 à 11) d'un amortissement mensuel"],
      [{ fiscalYearId: ids.fy, periodType: 'year', amount: -5 }, 400, 'Montant négatif'],
      [{ fiscalYearId: ids.otherFy, periodType: 'year' }, 404, 'Exercice fiscal introuvable'],
    ]
    for (const [body, status, message] of cases) {
      const response = await call(routes.records.POST, 'POST', path, body, params)
      expect(response.status, JSON.stringify(body)).toBe(status)
      expect((await response.json()).error).toMatch(message)
    }
  })

  it('reports the depreciation status and the totals in cents', async () => {
    const status = await call(routes.status.GET, 'GET', `/api/fixed-assets/${ids.fixedAsset}/depreciation-status`, undefined, { id: ids.fixedAsset })
    expect(status.status).toBe(200)
    const body = (await status.json()) as { baseAmount: number; totalPosted: number; fiscalYears: Array<{ year: number; virtual: boolean; postedAmount: number }> }
    expect(body.baseAmount).toBe(1000.5)
    expect(body.fiscalYears[0]).toMatchObject({ year: 2025, virtual: false })
    expect(body.fiscalYears.slice(1).every((y) => y.virtual)).toBe(true)
    expect(body.fiscalYears[0].postedAmount).toBe(body.totalPosted)

    const stats = await (await call(routes.stats.GET, 'GET', `/api/fixed-assets/stats?companyId=${ids.company}`)).json()
    expect(stats).toEqual({ totalAssets: 1200, previousDepreciation: 0, currentDepreciation: body.totalPosted })
  })

  it('books a record as a validated OD entry once, then lists it as a link candidate', async () => {
    const params = { id: ids.fixedAsset, entryId: ids.record }
    const posted = await call(routes.post.POST, 'POST', `/api/fixed-assets/${ids.fixedAsset}/depreciation/${ids.record}/post`, { companyId: ids.company }, params)
    expect(posted.status).toBe(200)
    const { accountingEntry } = (await posted.json()) as { accountingEntry: { id: string; date: string } }
    expect(accountingEntry.date).toBe('2025-12-31T00:00:00.000Z')
    const entry = await prisma.accountingEntry.findUniqueOrThrow({
      where: { id: accountingEntry.id },
      include: { journal: true, lines: { include: { account: true } } },
    })
    expect(entry.status).toBe('validated')
    expect(entry.journal.code).toBe('OD')
    expect(entry.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()])).toEqual([
      ['681120', '200.12', '0'],
      ['281830', '0', '200.12'],
    ])

    const again = await call(routes.post.POST, 'POST', `/api/fixed-assets/${ids.fixedAsset}/depreciation/${ids.record}/post`, {}, params)
    expect(again.status).toBe(409)

    const candidates = await call(routes.candidates.GET, 'GET', `/api/fixed-assets/${ids.fixedAsset}/depreciation/${ids.record}/candidates`, undefined, params)
    const list = (await candidates.json()) as { recordAmount: number; candidates: Array<{ id: string; total: number; looksLikeAmortization: boolean }> }
    expect(list.recordAmount).toBe(200.12)
    expect(list.candidates[0]).toMatchObject({ id: entry.id, total: 200.12, looksLikeAmortization: true })
  })

  it('keeps a booked record linked to its validated entry, and links only to an entry of its fiscal year', async () => {
    const params = { id: ids.fixedAsset, entryId: ids.record }
    const path = `/api/fixed-assets/${ids.fixedAsset}/depreciation/${ids.record}`
    const entryId = (await prisma.fixedAssetDepreciation.findUniqueOrThrow({ where: { id: ids.record } })).accountingEntryId

    // Unlinked, the next generation would book a second allowance (#135)
    const unlinked = await call(routes.record.PATCH, 'PATCH', path, { accountingEntryId: null }, params)
    expect(unlinked.status).toBe(409)

    const linked = await call(routes.record.PATCH, 'PATCH', path, { accountingEntryId: entryId }, params)
    expect(((await linked.json()) as { accountingEntryId: string | null }).accountingEntryId).toBe(entryId)

    const unknown = await call(routes.record.PATCH, 'PATCH', path, { accountingEntryId: 'nope' }, params)
    expect(unknown.status).toBe(404)
    expect((await unknown.json()).error).toBe('Écriture introuvable')
  })

  it("answers 404 on another company's asset and on a record of another asset", async () => {
    const foreign = await call(routes.asset.GET, 'GET', `/api/fixed-assets/${ids.otherAsset}`, undefined, { id: ids.otherAsset })
    expect(foreign.status).toBe(404)
    const wrongRecord = await call(routes.record.DELETE, 'DELETE', '/x', undefined, { id: ids.fixedAsset, entryId: 'missing' })
    expect(wrongRecord.status).toBe(404)
    expect((await wrongRecord.json()).error).toBe('Amortissement introuvable')
  })

  it('deletes a record, then refuses to delete the asset while its booked entry stands', async () => {
    const monthRecord = await prisma.fixedAssetDepreciation.findFirstOrThrow({ where: { fixedAssetId: ids.fixedAsset, periodType: 'month' } })
    const deleted = await call(routes.record.DELETE, 'DELETE', '/x', undefined, { id: ids.fixedAsset, entryId: monthRecord.id })
    expect(await deleted.json()).toEqual({ success: true })
    expect(await prisma.fixedAssetDepreciation.count({ where: { id: monthRecord.id } })).toBe(0)

    const refused = await call(routes.asset.DELETE, 'DELETE', `/api/fixed-assets/${ids.fixedAsset}`, undefined, { id: ids.fixedAsset })
    expect(refused.status).toBe(409)
  })
})
