/**
 * The premises and the DECLOYER against PostgreSQL (session mocked, roles
 * from member rows; skipped without the server). A SASU at the IS on
 * 10 February 2027 (clock faked): an office rented since June 2025,
 * 12 000 € of rent booked on 613200 in 2026. The DECLOYER of 2027 is due
 * with the return of results of 2026 (CGI art. 1498 bis), 15 days more
 * online, even though nothing changed. Routes for every role, the PDF and
 * the facts of the deadlines. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('premises')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import { liasseLegalDate } from '@/lib/deadlines/engine'
import { addIsoDays } from '@/lib/utils/date'
import type { PremisesView } from '../load-premises.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: { list: Record<'GET' | 'POST', Handler>; one: Record<'PUT' | 'DELETE', Handler>; exportFile: Record<'GET', Handler> }

const USERS = {
  owner: { id: 'u-decl-owner', email: 'owner@decloyer.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-decl-accountant', email: 'compta@decloyer.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-decl-viewer', email: 'viewer@decloyer.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-decl-outsider', email: 'other@decloyer.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2027-02-10T09:00:00Z')
const OFFICE = { label: 'Bureau de Lyon', street: '8 quai Saint-Antoine', postalCode: '69002', city: 'Lyon', occupancy: 'lease', surfaceM2: 40, startOn: '2025-06-01' }

let books: Books
let other: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: companyId, ...params }) },
  )
}

const base = () => `/api/companies/${books.companyId}/premises`

async function view(query = ''): Promise<PremisesView> {
  const response = await call('viewer', routes.list.GET, 'GET', `${base()}${query}`)
  expect(response.status).toBe(200)
  return (await response.json()) as PremisesView
}

describe.skipIf(!available)('premises and DECLOYER (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('premises')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      list: (await import('@/app/api/companies/[id]/premises/route')) as unknown as typeof routes.list,
      one: (await import('@/app/api/companies/[id]/premises/[premisesId]/route')) as unknown as typeof routes.one,
      exportFile: (await import('@/app/api/companies/[id]/premises/export/route')) as unknown as typeof routes.exportFile,
    }
    books = await seedBooks(prisma, svc, { siren: '980000601', slug: 'decloyer-a' })
    other = await seedBooks(prisma, svc, { siren: '980000602', slug: 'decloyer-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'simplified' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
    const rent = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '613200', label: 'Locations immobilières' } })).id
    for (const month of ['03', '06', '09', '12']) {
      await svc.createEntry({ companyId: books.companyId, journalId: books.journals.BQ, date: `2026-${month}-01`, description: 'Loyer du trimestre', status: 'validated', lines: [{ accountId: rent, debit: '3000.00', credit: '0' }, { accountId: books.accounts['512000'], debit: '0', credit: '3000.00' }] })
    }
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('asks to check rents booked with no premises recorded', async () => {
    expect((await call('anonymous', routes.list.GET, 'GET', base())).status).toBe(401)
    expect((await call('outsider', routes.list.GET, 'GET', base())).status).toBe(404)
    const v = await view()
    expect(v.year).toBe(2027)
    expect(v.status).toBe('to-check')
    expect(v.booksRent).toMatchObject({ account: '6132', amountCents: 1_200_000, year: 2026 })
    expect(v.warnings.join(' ')).toMatch(/aucun local n’est enregistré/)
  })

  it('records the office; the DECLOYER of 2027 is due with the rent booked, nothing changed since 2026', async () => {
    expect((await call('viewer', routes.list.POST, 'POST', base(), OFFICE)).status).toBe(403)
    expect((await call('accountant', routes.list.POST, 'POST', base(), { ...OFFICE, postalCode: '6902' })).status).toBe(400)
    expect((await call('accountant', routes.list.POST, 'POST', base(), { ...OFFICE, endOn: '2025-01-01' })).status).toBe(400)
    const created = await call('accountant', routes.list.POST, 'POST', base(), OFFICE)
    expect(created.status).toBe(201)
    const office = (await created.json()) as { id: string }
    let v = await view()
    expect(v.status).toBe('required')
    expect(v.unchanged).toBe(true)
    expect(v.due).toEqual({ date: liasseLegalDate('2026-12-31'), extendedDate: addIsoDays(liasseLegalDate('2026-12-31'), 15), exerciceEnd: '2026-12-31' })
    expect(v.declared).toHaveLength(1)
    expect(v.declared[0].rent).toEqual({ cents: 1_200_000, origin: 'books' })
    expect(v.declared[0].missing).toEqual(['Identifiant du local (numéro invariant)', 'Nom du bailleur'])
    expect(v.warnings.join(' ')).toMatch(/Rien n’a changé/)
    // Completed with the identifier, the lessor and the rent
    const path = `${base()}/${office.id}`
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...OFFICE, localId: '69123ab4567', lessorName: 'SCI Quai' }, { premisesId: office.id })).status).toBe(400)
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...OFFICE, localId: '6912345678', lessorName: 'SCI Quai', annualRentCents: 1_150_000 }, { premisesId: office.id })).status).toBe(200)
    v = await view()
    expect(v.declared[0]).toMatchObject({ localId: '6912345678', rent: { cents: 1_150_000, origin: 'entered' }, missing: [] })
    // The areas by use of the 1447 (cadre C, lines 8 to 15): kept, a negative one refused, cleared with null
    const areas = { professional: 40, offices: 35, other: 5 }
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...OFFICE, localId: '6912345678', lessorName: 'SCI Quai', annualRentCents: 1_150_000, areaByUse: { offices: -1 } }, { premisesId: office.id })).status).toBe(400)
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...OFFICE, localId: '6912345678', lessorName: 'SCI Quai', annualRentCents: 1_150_000, areaByUse: areas }, { premisesId: office.id })).status).toBe(200)
    expect((await view()).premises[0].areaByUse).toEqual(areas)
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...OFFICE, localId: '6912345678', lessorName: 'SCI Quai', annualRentCents: 1_150_000, areaByUse: null }, { premisesId: office.id })).status).toBe(200)
    expect((await view()).premises[0].areaByUse).toBeNull()
    expect((await call('outsider', routes.one.PUT, 'PUT', path, OFFICE, { premisesId: office.id }, other.companyId)).status).toBe(404)
    // Before the office: nothing to declare on 1 January 2025
    expect((await view('?year=2025')).declared).toEqual([])
  })

  it('exports the PDF worksheet, never for a viewer', async () => {
    const path = `${base()}/export?year=2027`
    expect((await call('viewer', routes.exportFile.GET, 'GET', path)).status).toBe(403)
    const pdf = await call('accountant', routes.exportFile.GET, 'GET', path)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-disposition')).toContain('DECLOYER_2027_')
    const text = ((await pdfTextLines(new Uint8Array(await pdf.arrayBuffer()))) ?? []).join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('Bureau de Lyon')
    expect(text).toContain('6912345678')
  })

  it('tells the deadlines the years of filing whose DECLOYER is due', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.decloyerYears).toMatchObject({ 2027: 'required' })
    const due = computeDeadlines({ ...context, from: '2027-01-01', to: '2027-12-31' }).find((d) => d.id === 'decloyer:2027')
    expect(due).toMatchObject({ form: 'DECLOYER', date: liasseLegalDate('2026-12-31'), extendedDate: addIsoDays(liasseLegalDate('2026-12-31'), 15) })
  })

  it('derives the real-estate taxes of owned premises: page, deadlines and the checks shown to the président', async () => {
    const owned = {
      ...OFFICE,
      label: 'Appartement de Lyon',
      occupancy: 'owned',
      startOn: '2025-01-01',
      realEstate: {
        marketValueCents: 30_000_000,
        dwelling: true,
        furnishedNotMainResidence: true,
        notices: [{ year: 2026, tax: 'propertyTax', amountCents: 3_000_000_000_00, assessedOn: '2026-08-31', paidOn: '2026-11-02' }],
        changes: [{ label: 'Véranda', completedOn: '2026-12-01' }],
      },
    }
    expect((await call('accountant', routes.list.POST, 'POST', base(), { ...owned, realEstate: { idf: { district: 7 } } })).status).toBe(400)
    const created = await call('accountant', routes.list.POST, 'POST', base(), owned)
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const v = await view('?year=2026')
    expect(v.realEstate.propertyTax).toEqual([expect.objectContaining({ premisesId: id, chargeAccount: expect.objectContaining({ number: '63512' }), payment: expect.objectContaining({ lastDayWithoutSurcharge: '2026-10-15', surchargeCents: 3_000_000_000_0 }) })])
    expect(v.realEstate.housingTax).toHaveLength(1)
    expect(v.realEstate.occupancy).toEqual(expect.objectContaining({ dueDate: '2026-06-30', fineCents: 15_000 }))
    expect(v.realEstate.changes).toEqual([expect.objectContaining({ dueDate: '2027-03-01', late: false })])
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const deadlines = computeDeadlines({ ...(await loadDeadlineContext(books.companyId)), from: '2027-01-01', to: '2027-12-31' })
    expect(deadlines).toContainEqual(expect.objectContaining({ id: `taxe-fonciere:2027-${id}`, category: 'immobilier', legalDate: '2027-10-15', estimated: true }))
    expect(deadlines).toContainEqual(expect.objectContaining({ id: `declaration-1406:${id}-0`, legalDate: '2027-03-01' }))
    expect(deadlines).toContainEqual(expect.objectContaining({ id: 'occupation-logements:2027', legalDate: '2027-06-30' }))
    const { loadCompanyChecks } = await import('@/lib/company-checks/load-company-checks.service')
    const checks = (await loadCompanyChecks(books.companyId, { now: NOW })).checks.filter((c) => c.id === 'real-estate-penalty')
    expect(checks.map((c) => c.title)).toEqual(expect.arrayContaining([expect.stringContaining('Majoration de 10 %'), expect.stringContaining('occupation des logements 2026')]))
    expect((await call('owner', routes.one.DELETE, 'DELETE', `${base()}/${id}`, undefined, { premisesId: id })).status).toBe(204)
  })

  it('deletes a premises of the company only', async () => {
    const office = await prisma.premises.findFirstOrThrow({ where: { companyId: books.companyId }, select: { id: true } })
    const path = `${base()}/${office.id}`
    expect((await call('viewer', routes.one.DELETE, 'DELETE', path, undefined, { premisesId: office.id })).status).toBe(403)
    expect((await call('outsider', routes.one.DELETE, 'DELETE', path, undefined, { premisesId: office.id }, other.companyId)).status).toBe(404)
    expect((await call('owner', routes.one.DELETE, 'DELETE', path, undefined, { premisesId: office.id })).status).toBe(204)
    expect(await prisma.premises.count({ where: { companyId: books.companyId } })).toBe(0)
  })
})
