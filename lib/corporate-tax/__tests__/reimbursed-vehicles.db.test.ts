/**
 * The car of the président reimbursed by mileage allowances (CIBS art.
 * L. 421-95, 2°) and the yearly statement of the vehicles, against
 * PostgreSQL (session mocked, roles from member rows; skipped without the
 * server): a SASU whose président is a claimant of the expense reports.
 * - the register refuses a claimant of another company and a claimant on an
 *   owned vehicle;
 * - the kilometres of the year are those of his validated car allowances
 *   (a draft report and a moped trip do not count), and typed kilometres win;
 * - the statement route (reports:export) gives the PDF and the CSV, with the
 *   share of art. L. 421-110 and the minoration of art. L. 421-111.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('reimbursed_vehicles')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { isoDateToUtc } from '@/lib/utils/date'
import type { VehicleBody } from '../vehicle-register.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let register: typeof import('../vehicle-register.service')
let statementRoute: Record<'GET', Handler>

const USERS = {
  owner: { id: 'u-rv-owner', email: 'owner@rv.test', name: 'Président', role: 'user' },
  viewer: { id: 'u-rv-viewer', email: 'viewer@rv.test', name: 'Associé', role: 'user' },
} as const

let books: Books
let other: Books
let claimantId: string
let otherClaimantId: string

const CAR: VehicleBody = {
  registration: 'GH-321-JK',
  label: 'Voiture du président',
  firstRegistrationDate: '2022-05-01',
  co2Scale: 'wltp',
  co2GramsPerKm: 150,
  fiscalHorsepower: null,
  e85: false,
  pollutantCategory: '1',
  exemption: null,
  usedFrom: '2026-01-01',
  usedTo: null,
  purchasePriceCents: null,
  holding: 'reimbursed',
  fixedAssetId: null,
}

async function report(status: 'VALIDATED' | 'DRAFT', trips: Array<{ date: string; km: number; vehicleType?: string }>) {
  const created = await prisma.expenseReport.create({
    data: {
      companyId: books.companyId,
      claimantId,
      number: `NDF-${status}-${trips[0].date}`,
      periodStart: isoDateToUtc(trips[0].date),
      periodEnd: isoDateToUtc(trips[trips.length - 1].date),
      status,
      totalInclTax: 0,
      recoverableVat: 0,
      totalExpense: 0,
    },
  })
  await prisma.expenseLine.createMany({
    data: trips.map((t, position) => ({
      reportId: created.id,
      position,
      kind: 'MILEAGE' as const,
      date: isoDateToUtc(t.date),
      label: 'Déplacement client',
      category: 'MILEAGE',
      amountInclTax: 0,
      vehicleType: t.vehicleType ?? 'CAR',
      fiscalPower: 5,
      distanceKm: t.km,
      scaleYear: 2026,
    })),
  })
}

function exportCall(who: keyof typeof USERS, query: string) {
  state.user = { ...USERS[who] }
  return statementRoute.GET(new NextRequest(`http://localhost/api/companies/${books.companyId}/corporate-tax/vehicles/statement${query}`), { params: Promise.resolve({ id: books.companyId }) })
}

describe.skipIf(!available)('reimbursed vehicles and the yearly statement (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('reimbursed_vehicles')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    register = await import('../vehicle-register.service')
    statementRoute = (await import('@/app/api/companies/[id]/corporate-tax/vehicles/statement/route')) as unknown as typeof statementRoute
    books = await seedBooks(prisma, svc, { siren: '950000302', slug: 'rv-a' })
    other = await seedBooks(prisma, svc, { siren: '950000303', slug: 'rv-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', vatRegime: 'simplified' } })
    claimantId = (await prisma.expenseClaimant.create({ data: { companyId: books.companyId, kind: 'DIRIGEANT', name: 'Camille Martin', auxiliaryAccountNumber: 'D00001' } })).id
    otherClaimantId = (await prisma.expenseClaimant.create({ data: { companyId: other.companyId, kind: 'DIRIGEANT', name: 'Autre', auxiliaryAccountNumber: 'D00001' } })).id
    await seedMembership(prisma, USERS.owner.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('refuses a claimant of another company, and a claimant or kilometres on a vehicle the company holds', async () => {
    await expect(register.createVehicle(books.companyId, { ...CAR, claimantId: otherClaimantId }, { userId: USERS.owner.id })).rejects.toThrow(/introuvable/)
    await expect(register.createVehicle(books.companyId, { ...CAR, holding: 'owned', claimantId }, { userId: USERS.owner.id })).rejects.toThrow(/remboursés/)
    await expect(register.createVehicle(books.companyId, { ...CAR, holding: 'leased', reimbursedKm: { '2026': 100 } }, { userId: USERS.owner.id })).rejects.toThrow(/remboursés/)
  })

  it('reads the kilometres of the validated car allowances of the président, and typed kilometres win', async () => {
    const saved = await register.createVehicle(books.companyId, { ...CAR, claimantId }, { userId: USERS.owner.id })
    expect(saved).toMatchObject({ holding: 'reimbursed', claimantId, claimantName: 'Camille Martin', reimbursedKm: {} })
    await report('VALIDATED', [
      { date: '2026-02-10', km: 9_000 },
      { date: '2026-06-10', km: 9_000 },
      { date: '2026-07-01', km: 4_000, vehicleType: 'MOPED' },
    ])
    await report('DRAFT', [{ date: '2026-09-10', km: 30_000 }])
    const vehicles = await register.loadVehicles(books.companyId)
    const km = await register.loadReimbursedKm(books.companyId, vehicles, [2025, 2026])
    expect(km[saved.id]).toEqual({ 2025: null, 2026: { km: 18_000, source: 'expense-reports' } })

    const view = await register.loadVehicleRegister(books.companyId)
    expect(view.claimants).toEqual([{ id: claimantId, name: 'Camille Martin', kind: 'DIRIGEANT' }])
    const y2026 = view.years.find((y) => y.year === 2026)!
    expect(y2026.lines[0].reimbursed).toEqual({ km: 18_000, source: 'expense-reports', percent: 25 })
    expect(y2026.lines[0].co2Cents).toBeGreaterThan(0)
    // Under 15 000 € of taxes: the minoration leaves nothing due
    expect(y2026.reimbursed).toMatchObject({ minorationCents: 1_500_000, co2Cents: 0, pollutantsCents: 0 })
    expect(y2026.co2Euros + y2026.pollutantsEuros).toBe(0)

    const typed = await register.updateVehicle(books.companyId, saved.id, { ...CAR, claimantId, reimbursedKm: { '2026': 50_000 } })
    expect(typed.reimbursedKm).toEqual({ '2026': 50_000 })
    const again = await register.loadReimbursedKm(books.companyId, await register.loadVehicles(books.companyId), [2026])
    expect(again[saved.id][2026]).toEqual({ km: 50_000, source: 'entered' })
  })

  it('exports the statement of the year as PDF and CSV for reports:export', async () => {
    const csv = await exportCall('owner', '?year=2026&format=csv')
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-type')).toContain('text/csv')
    const text = await csv.text()
    expect(text).toContain('GH-321-JK')
    expect(text).toContain('Camille Martin')
    expect(text).toContain('50000')
    expect(text).toContain('Véhicules remboursés après minoration')
    const pdf = await exportCall('owner', '?year=2026')
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    expect((await exportCall('owner', '?year=2021')).status).toBe(400)
    expect((await exportCall('owner', '?year=2024')).status).toBe(404)
  })
})
