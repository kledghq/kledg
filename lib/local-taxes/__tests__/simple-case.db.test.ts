/**
 * The local taxes of a simple SASU against PostgreSQL (session mocked,
 * clock on 14 December 2026; skipped without the server). Created on
 * 1 January 2025, domiciliated in Paris, then an office rented in Lyon from
 * 1 September 2026; 60 000 € of sales in 2025, nothing yet in 2026:
 * - CFE 2026, first taxed year (CGI art. 1478, II): taxed on the minimum
 *   base of the domiciliation (CGI art. 1647 D, II, 1), band 3 from the
 *   turnover of the year of creation (250 € to 2 509 €, the floor halved),
 *   the avis of 420 € on a base of 1 200 € checked, a 1447-C for the new
 *   establishment of Lyon by 31 December 2026 (CGI art. 1477, II, a), its
 *   worksheet as a PDF from the premises, with the cadres A3, B1 and C
 *   (areas by use of the office) checked by casesDeLaDeclaration of the Cfe1447c modules;
 * - CFE 2027: the rental value of the office, an amount from the rate of
 *   the avis 2026;
 * - CVAE: 60 000 €, nothing to file and why (CGI art. 1586 ter).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('local_taxes_simple')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import type { LocalTaxesView } from '../load-local-taxes.service'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { view: Record<'GET' | 'PUT', Handler>; declaration: Record<'GET', Handler> }
let worksheet: typeof import('../cfe-declaration.service')

const USERS = {
  owner: { id: 'u-sloc-owner', email: 'owner@sloc.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-sloc-viewer', email: 'viewer@sloc.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-sloc-outsider', email: 'other@sloc.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS

const NOW = new Date('2026-12-14T09:00:00Z')
const e = (euros: number) => Math.round(euros * 100)
let books: { companyId: string }

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown) {
  state.user = { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: books.companyId }) },
  )
}

const base = () => `/api/companies/${books.companyId}/local-taxes`

async function view(year: number): Promise<LocalTaxesView> {
  const response = await call('viewer', routes.view.GET, 'GET', `${base()}?year=${year}`)
  expect(response.status).toBe(200)
  return (await response.json()) as LocalTaxesView
}

async function pdfText(response: Response): Promise<string> {
  const lines = await pdfTextLines(new Uint8Array(await response.arrayBuffer()))
  return (lines ?? []).join(' ').replace(/\s+/g, ' ')
}

describe.skipIf(!available)('local taxes of a simple SASU (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('local_taxes_simple')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      view: (await import('@/app/api/companies/[id]/local-taxes/route')) as unknown as typeof routes.view,
      declaration: (await import('@/app/api/companies/[id]/local-taxes/cfe-declaration/route')) as unknown as typeof routes.declaration,
    }
    worksheet = await import('../cfe-declaration.service')

    // A SASU created on 1 January 2025, its first exercice with 60 000 € of sales, closed
    const company = await prisma.company.create({
      data: { name: 'Conseil Sloc', slug: 'sloc-a', siren: '980000301', legalType: 'SASU', vatRegime: 'franchise', corporateTaxRegime: 'simplified', foundationDate: new Date('2025-01-01T00:00:00Z'), activityCode: '6202A' },
    })
    books = { companyId: company.id }
    const fy2025 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2025, startDate: new Date('2025-01-01T00:00:00Z'), endDate: new Date('2025-12-31T00:00:00Z') } })
    await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: new Date('2026-01-01T00:00:00Z'), endDate: new Date('2026-12-31T00:00:00Z') } })
    const journal = await prisma.journal.create({ data: { companyId: company.id, code: 'VE', label: 'Ventes' } })
    const bank = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy2025.id, code: '512000', label: 'Banque' } })
    const sales = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy2025.id, code: '706000', label: 'Prestations de services' } })
    await svc.createEntry({
      companyId: company.id,
      journalId: journal.id,
      date: '2025-11-30',
      description: 'Prestations 2025',
      status: 'validated',
      lines: [
        { accountId: bank.id, debit: '60000.00', credit: '0' },
        { accountId: sales.id, debit: '0', credit: '60000.00' },
      ],
    })
    await prisma.fiscalYear.update({ where: { id: fy2025.id }, data: { isClosed: true, closedAt: new Date('2026-02-01T00:00:00Z') } })
    await seedMembership(prisma, USERS.owner.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')

    // Domiciliation in Paris, then an office rented in Lyon
    await prisma.premises.createMany({
      data: [
        { companyId: books.companyId, label: 'Domiciliation', street: '10 rue de la Paix', postalCode: '75002', city: 'Paris', occupancy: 'domiciliation', startOn: new Date('2025-01-01T00:00:00Z'), endOn: new Date('2026-08-31T00:00:00Z') },
        { companyId: books.companyId, label: 'Bureau de Lyon', street: '5 quai Saint-Antoine', postalCode: '69002', city: 'Lyon', occupancy: 'lease', lessorName: 'SCI Rhône', surfaceM2: 22, startOn: new Date('2026-09-01T00:00:00Z'), annualRent: 9_600 },
      ],
    })
  }, 120_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('expects the CFE 2026 on the minimum base of the domiciliation, band 3 of the year of creation', async () => {
    const v = await view(2026)
    expect(v.cfe.situation).toBe('half-base')
    expect(v.cfe.minimum).toMatchObject({ referenceYear: 2025, turnoverCents: e(60_000), band: 3, baseFloorCents: e(250), baseCeilingCents: e(2_509), exempt: false })
    expect(v.cfe.establishments).toEqual([expect.objectContaining({ label: '75002 Paris', minimumBaseOnly: true })])
    expect(v.cfe.check).toMatchObject({ basis: 'minimum-base', baseRange: { floorCents: e(125), ceilingCents: e(2_509) }, checks: [] })
    expect(v.cfe.payment?.balance).toEqual({ legalDate: '2026-12-15', dueOn: '2026-12-15', payableFrom: '2026-12-01' })
    expect(v.deadlines.find((d) => d.id === 'cfe:2026')).toMatchObject({ date: '2026-12-15' })
  })

  it('checks the avis entered with its base', async () => {
    expect((await call('owner', routes.view.PUT, 'PUT', base(), { year: 2026, cfe: { totalCents: e(420), baseCents: -1 } })).status).toBe(400)
    expect((await call('viewer', routes.view.PUT, 'PUT', base(), { year: 2026, cfe: { totalCents: e(420), baseCents: e(1_200) } })).status).toBe(403)
    expect((await call('owner', routes.view.PUT, 'PUT', base(), { year: 2026, cfe: { totalCents: e(420), baseCents: e(1_200), noticeOn: '2026-11-20' } })).status).toBe(200)
    const v = await view(2026)
    expect(v.cfe.avis).toMatchObject({ totalCents: e(420), baseCents: e(1_200) })
    expect(v.cfe.check.ratePercent).toBe(35)
    expect(v.cfe.check.checks).toEqual([expect.objectContaining({ level: 'ok', message: expect.stringMatching(/tranche 3/) })])
    expect(v.cfe.schedule).toMatchObject({ acompteCents: 0, balanceCents: e(420) })
  })

  it('asks the 1447-C of the new establishment of Lyon by 31 December, with its worksheet', async () => {
    const v = await view(2026)
    expect(v.cfe.declarations).toEqual([expect.objectContaining({ form: 'C', kind: 'new-establishment', dueOn: '2026-12-31', establishment: '69002 Lyon' })])
    const deadline = v.deadlines.find((d) => d.ruleId === 'cfe-1447c')
    expect(deadline).toMatchObject({ date: '2026-12-31', label: expect.stringMatching(/Lyon/) })

    const sheet = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'C' })
    expect(sheet).toMatchObject({ taxYear: 2027, dueOn: '2026-12-31', company: { siren: '980000301', activityCode: '6202A' } })
    expect(sheet.turnover).toMatchObject({ referenceYear: 2025, turnoverCents: e(60_000), twelveMonthsEuros: 60_000, exemptFromMinimum: false, band: 3, millesime: { millesime: 2026, requestedMillesime: 2026 } })
    expect(sheet.establishments[0]).toMatchObject({ label: '69002 Lyon', premises: [expect.objectContaining({ label: 'Bureau de Lyon', surface: '22 m²', localId: 'à renseigner' })] })
    expect(sheet.missing.join(' ')).toMatch(/Identifiant du local de Bureau de Lyon/)
    // Cadres A3, B1 and C as casesDeLaDeclaration checks them: a new establishment of a company created in 2025, no employee
    expect(sheet.cadres).toMatchObject({ origin: 'start', created: false, creationDate: '2025-01-01', employees: 0 })
    expect(sheet.cadres?.properties).toEqual([{ label: 'Bureau de Lyon', occupation: 'Locataire (bail)', occupiedFrom: '2026-09-01', occupiedUntil: null, totalArea: 22, areaByUseGiven: false }])
    expect(sheet.cadres?.checks).toMatchObject({ b1EmployeesConsistent: true, exemptFromMinimumContribution: false, propertiesConsistent: false })
    // B2: the single establishment at the end of the year is the principal one, with the employees of the company
    expect({ count: sheet.establishments.length, b2: sheet.cadres?.b2 }).toEqual({ count: 1, b2: { principal: true, employees: 0, from: 'single' } })
    expect(sheet.missing.join(' ')).toMatch(/Répartition de la surface de Bureau de Lyon par usage/)
    // The areas by use recorded on the premises (lines 8 to 15): 22 m² of offices
    const lyon = await prisma.premises.findFirstOrThrow({ where: { companyId: books.companyId, label: 'Bureau de Lyon' } })
    await prisma.premises.update({ where: { id: lyon.id }, data: { areaByUse: { professional: 22, offices: 22 } } })
    const split = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'C' })
    expect(split.cadres?.checks).toMatchObject({ propertiesConsistent: true })
    expect(split.establishments[0].premises[0].areaByUse).toBe('professionnelle 22 m², dont bureaux 22 m²')
    expect(split.missing.join(' ')).not.toMatch(/Répartition|Surfaces par usage/)
    // A split that does not make the total area is flagged
    await prisma.premises.update({ where: { id: lyon.id }, data: { areaByUse: { professional: 20, offices: 22 } } })
    expect((await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'C' })).missing.join(' ')).toMatch(/Surfaces par usage à revoir/)
    await prisma.premises.update({ where: { id: lyon.id }, data: { areaByUse: { professional: 22, offices: 22 } } })

    const response = await call('owner', routes.declaration.GET, 'GET', `${base()}/cfe-declaration?year=2026&form=C`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/pdf/)
    const text = await pdfText(response)
    expect(text).toMatch(/1447-C-SD/)
    expect(text).toMatch(/Bureau de Lyon/)
    expect(text).toMatch(/31\/12\/2026/)
    expect((await call('owner', routes.declaration.GET, 'GET', `${base()}/cfe-declaration?year=2026&form=X`)).status).toBe(400)
    expect((await call('outsider', routes.declaration.GET, 'GET', `${base()}/cfe-declaration?year=2026&form=C`)).status).toBeGreaterThanOrEqual(403)
  })

  it('expects the CFE 2027 on the rental value of the office, from the rate of the avis 2026', async () => {
    const v = await view(2027)
    expect(v.cfe.situation).toBe('normal')
    expect(v.cfe.establishments).toEqual([expect.objectContaining({ label: '69002 Lyon', minimumBaseOnly: false })])
    expect(v.cfe.check).toMatchObject({ basis: 'rental-value', previousRatePercent: 35, amountRange: { lowCents: e(87.5), highCents: null } })
    // No 1447-M: no premises taken or left beside another in 2026
    expect(v.cfe.declarations).toEqual([])
  })

  it('reads the premises for the deadlines: the 1447-C of Lyon and the years without acompte', async () => {
    const facts = await import('../load-cfe-facts.service')
    const premises = await facts.loadCfePremises(books.companyId)
    expect(premises.map((p) => [p.label, p.occupancy, p.startOn, p.endOn])).toEqual([
      ['Domiciliation', 'domiciliation', '2025-01-01', '2026-08-31'],
      ['Bureau de Lyon', 'lease', '2026-09-01', null],
    ])
    const { cfeDeclarations, cfeInstalmentNotDueYears } = facts.cfeDeadlineFacts({ premises, foundationYear: 2025, salesCentsByYear: { 2025: e(60_000) }, exercices: [{ startDate: '2025-01-01', endDate: '2025-12-31' }], today: '2026-12-14' })
    expect(cfeDeclarations.map((d) => [d.form, d.key, d.dueOn])).toEqual([
      ['C', '2025', '2025-12-31'],
      ['C', '2026:' + premises[1].id, '2026-12-31'],
    ])
    // 2026: no CFE in 2025, the year of creation; 2027: the CFE of 2026 on the domiciliation, band 3, cannot reach 3 000 €;
    // from 2028 the office of Lyon (rental value) leaves it to the avis or the setting
    expect(cfeInstalmentNotDueYears).toEqual([2026, 2027])
  })

  it('says why nothing is filed for the CVAE', async () => {
    const v = await view(2025)
    expect(v.cvae.obligation).toMatchObject({ declaration: 'not-required', cvaeDue: false })
    expect(v.cvae.obligation.text).toMatch(/60\s000/)
    expect(v.cvae.hints).toEqual([])
  })

  it('ticks the motifs of a 1447-M Kledg can tell: the headcount changed, then every premises given up (cessation)', async () => {
    // A first employee hired on 1 October 2026: 0 at the end of 2025, 1 at the end of 2026
    const employee = await prisma.employee.create({ data: { companyId: books.companyId, firstName: 'Lou', lastName: 'Martin' } })
    await prisma.employmentContract.create({ data: { companyId: books.companyId, employeeId: employee.id, startDate: new Date('2026-10-01T00:00:00Z'), monthlyGross: 3_000 } })
    const sheet = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'M' })
    expect(sheet.cadres).toMatchObject({ employees: 1, reasons: [{ kind: 'employeesChange', label: 'Variation des effectifs' }] })
    // The 1447-C counts the employees of the year (renvois 2 and 6, salariesDeLAnnee): 92 days of 365, so 0,25, in B1 and B2
    const initial = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'C' })
    expect(initial.cadres).toMatchObject({ employees: 0.25, b2: { principal: true, employees: 0.25, from: 'single' } })
    expect(await pdfText(await call('owner', routes.declaration.GET, 'GET', `${base()}/cfe-declaration?year=2026&form=C`))).toMatch(/Salariés de l’année, au prorata du temps de travail \(hors mandataire social\) 0,25/)
    // The office of Lyon given up on 30 November 2026: no premises at the end of the year
    await prisma.premises.updateMany({ where: { companyId: books.companyId, label: 'Bureau de Lyon' }, data: { endOn: new Date('2026-11-30T00:00:00Z') } })
    const closed = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'M' })
    expect(closed.cadres?.reasons.map((r) => r.label)).toEqual(['Variation des effectifs', 'Cessation d’activité le 30/11/2026'])
    expect(closed.cadres?.checks).not.toBeNull()
  })

  it('counts the apprentices and the disabled workers of B1 from the payroll annual facts, and B2 with several establishments from the registered office', async () => {
    // Lou Martin, under contract on 31 December 2026, signed an apprenticeship contract in 2025; another apprentice left
    await prisma.premises.updateMany({ where: { companyId: books.companyId, label: 'Bureau de Lyon' }, data: { endOn: null } })
    await prisma.payrollAnnualFacts.createMany({
      data: [
        { companyId: books.companyId, year: 2025, facts: { apprenticeContracts: [{ employeeName: 'MARTIN Lou', startDate: '2025-09-01' }, { employeeName: 'Sam Petit', startDate: '2025-09-01' }] } },
        { companyId: books.companyId, year: 2026, facts: { disabledBeneficiaries: 1 } },
      ],
    })
    const sheet = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'M' })
    expect(sheet.cadres).toMatchObject({ employees: 1, apprentices: 1, disabled: 1, b2: { principal: true, employees: null, from: 'single' } })
    expect(sheet.cadres?.checks).toMatchObject({ b1EmployeesConsistent: true })
    // A new establishment in Marseille, the registered office in Lyon: the 1447-C of Marseille is not the principal establishment, to check
    await prisma.premises.create({ data: { companyId: books.companyId, label: 'Atelier de Marseille', street: '1 quai du Port', postalCode: '13002', city: 'Marseille', occupancy: 'lease', surfaceM2: 40, startOn: new Date('2026-06-01T00:00:00Z') } })
    const seat = await prisma.address.create({ data: { companyId: books.companyId, street: '5 quai Saint-Antoine', postalCode: '69002', city: 'LYON' } })
    await prisma.company.update({ where: { id: books.companyId }, data: { headquartersAddressId: seat.id } })
    const several = await worksheet.loadCfeDeclaration(books.companyId, { year: 2026, form: 'C' })
    expect(several.establishments.map((x) => x.label)).toEqual(['13002 Marseille', '69002 Lyon'])
    expect(several.cadres?.b2).toEqual({ principal: false, employees: null, from: 'registered-office' })
    const text = await pdfText(await call('owner', routes.declaration.GET, 'GET', `${base()}/cfe-declaration?year=2026&form=C`))
    // Lou Martin, the apprentice, counts 0,25 of an employee on the 1447-C (hired on 1 October)
    expect(text).toMatch(/Dont apprentis 0,25/)
    expect(text).toMatch(/d’après la commune du siège/)
  })
})
