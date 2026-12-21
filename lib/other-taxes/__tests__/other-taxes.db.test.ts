/**
 * The other taxes against PostgreSQL (session mocked, roles from member
 * rows; skipped without the server). A SASU on 20 November 2026 (clock
 * faked): 25 M€ of sales booked on 706 in 2026, so the C3S of 2027 is due
 * by 15 May 2027 (CSS art. L137-30); an insurance premium of 1 000 € booked
 * on 616 with an insurer of Luxembourg on 10 November 2026, so the
 * insured pays the 2787 by 15 December (CGI art. 1000, 1001); the
 * crypto-asset accounts abroad of the exercice 2026, asked then dated with
 * the return (CGI art. 1649 bis C). Routes for every role, the facts saved
 * and the deadlines of the calendar. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('other_taxes')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { c3sContribution, insurancePremiumTax, printedAdvertisingTax } from '@kledg/law'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { liasseLegalDate } from '@/lib/deadlines/engine'
import type { OtherTaxesView } from '../load-other-taxes.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let service: typeof import('../load-other-taxes.service')
let route: Record<'GET' | 'PUT', Handler>

const USERS = {
  owner: { id: 'u-oth-owner', email: 'owner@othtax.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-oth-viewer', email: 'viewer@othtax.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-oth-outsider', email: 'other@othtax.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-11-20T09:00:00Z')
let books: Books
let other: Books
let insurerId: string
let unknownId: string

function call(who: Who, method: 'GET' | 'PUT', query = '', body?: unknown, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return route[method](
    new NextRequest(`http://localhost/api/companies/${companyId}/other-taxes${query}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

async function view(query = ''): Promise<OtherTaxesView> {
  const response = await call('viewer', 'GET', query)
  expect(response.status).toBe(200)
  return (await response.json()) as OtherTaxesView
}

describe.skipIf(!available)('other taxes (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('other_taxes')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    service = await import('../load-other-taxes.service')
    route = (await import('@/app/api/companies/[id]/other-taxes/route')) as unknown as typeof route
    books = await seedBooks(prisma, svc, { siren: '980000701', slug: 'othtax-a' })
    other = await seedBooks(prisma, svc, { siren: '980000702', slug: 'othtax-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
    // 25 M€ of services sold in 2026
    await svc.createEntry({ companyId: books.companyId, journalId: books.journals.VE, date: '2026-03-31', description: 'Ventes du trimestre', status: 'validated', lines: [{ accountId: books.accounts['411000'], debit: '25000000.00', credit: '0', auxiliaryAccountNumber: 'C00001' }, { accountId: books.accounts['706000'], debit: '0', credit: '25000000.00' }] })
    // A premium of an insurer of Luxembourg, without tax representative
    const address = await prisma.address.create({ data: { companyId: books.companyId, street: '1 rue du Fort', postalCode: '1724', city: 'Luxembourg', country: 'LU' } })
    insurerId = (await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'SUPPLIER', name: 'Assurances du Grand-Duché', auxiliaryAccountNumber: 'F00099', addressId: address.id } })).id
    const premiums = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '616000', label: 'Primes d’assurances' } })).id
    await svc.createEntry({ companyId: books.companyId, journalId: books.journals.AC, date: '2026-11-10', description: 'Prime multirisque', status: 'validated', lines: [{ accountId: premiums, debit: '1000.00', credit: '0' }, { accountId: books.accounts['401000'], debit: '0', credit: '1000.00', auxiliaryAccountNumber: 'F00099' }] })
    // 34 567,89 € of prospectuses in 2027 (catalogues et imprimés), the turnover of 2026 above 763 000 € (CIBS art. L454-36)
    const fy2027 = await prisma.fiscalYear.create({ data: { companyId: books.companyId, year: 2027, startDate: new Date('2027-01-01T00:00:00Z'), endDate: new Date('2027-12-31T00:00:00Z') } })
    const of2027 = async (code: string, label: string) => (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: fy2027.id, code, label } })).id
    await svc.createEntry({ companyId: books.companyId, journalId: books.journals.AC, date: '2027-09-15', description: 'Prospectus', status: 'validated', lines: [{ accountId: await of2027('623600', 'Catalogues et imprimés'), debit: '34567.89', credit: '0' }, { accountId: await of2027('401000', 'Fournisseurs'), debit: '0', credit: '34567.89', auxiliaryAccountNumber: 'F00001' }] })
    // A premium of an insurer Kledg knows nothing of (no address, no VAT number), on 2 November 2026
    unknownId = (await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'SUPPLIER', name: 'Syndicate 2001', auxiliaryAccountNumber: 'F00098' } })).id
    await svc.createEntry({ companyId: books.companyId, journalId: books.journals.AC, date: '2026-11-02', description: 'Prime pertes d’exploitation', status: 'validated', lines: [{ accountId: premiums, debit: '2000.00', credit: '0' }, { accountId: books.accounts['401000'], debit: '0', credit: '2000.00', auxiliaryAccountNumber: 'F00098' }] })
    // A premium of a French insurer stays out
    await svc.createEntry({ companyId: books.companyId, journalId: books.journals.AC, date: '2026-11-12', description: 'Prime RC', status: 'validated', lines: [{ accountId: premiums, debit: '500.00', credit: '0' }, { accountId: books.accounts['401000'], debit: '0', credit: '500.00', auxiliaryAccountNumber: 'F00001' }] })
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads by role only', async () => {
    expect((await call('anonymous', 'GET')).status).toBe(401)
    expect((await call('outsider', 'GET')).status).toBe(404)
    expect((await call('viewer', 'PUT', '', { crypto: [] })).status).toBe(403)
  })

  it('2026: the 2787 of the premium of the insurer abroad, on the 616 booked, with what to confirm', async () => {
    const v = await view('?year=2026')
    const law = insurancePremiumTax({ premiumDueDate: '2026-11-10', category: 'other', premiumsCents: 100_000, riskLocation: 'france', subscriberEstablishedInFrance: true, insurerPays: false })
    if (!law.applicable) throw new Error('not held')
    // The suppliers without address nor VAT number are listed apart (country null), without tax until said abroad
    expect(v.foreignInsurers.filter((f) => f.country !== null)).toEqual([{ tiersId: insurerId, name: 'Assurances du Grand-Duché', country: 'LU', premiumsCents: 100_000, recorded: null }])
    expect(v.foreignInsurers.filter((f) => f.country === null).map((f) => [f.name, f.premiumsCents])).toEqual([
      ['Syndicate 2001', 200_000],
      ['Papeterie Durand', 50_000],
    ])
    const item = v.items.find((i) => i.kind === 'insurance-premium')
    expect(item).toMatchObject({ id: 'insurance-premium:2026-11', amountCents: law.taxCents, dueDate: law.paymentDeadline, form: '2787' })
    expect(item?.toConfirm).toMatch(/Assurances du Grand-Duché/)
    expect(v.items.some((i) => i.kind === 'c3s')).toBe(false)
  })

  it('2027: the C3S on the turnover of 2026 by 15 May, and the question of the crypto-asset accounts of 2026', async () => {
    const v = await view('?year=2027')
    const law = c3sContribution({ year: 2027, legalForm: 'SAS', turnoverCents: 2_500_000_000 })
    if (!law.applicable) throw new Error('not held')
    expect(v.items.find((i) => i.kind === 'c3s')).toMatchObject({ amountCents: law.contributionCents, dueDate: law.deadline })
    expect(v.cryptoQuestions).toEqual([{ exerciceEnd: '2026-12-31', returnDueDate: liasseLegalDate('2026-12-31'), answer: null }])
  })

  it('2028: the tax on the printed advertising of 2027, on line 47 of the April return that Kledg fills (printedAdvertisingTax)', async () => {
    const law = printedAdvertisingTax({ expensesYear: 2027, expensesCents: 3_456_789, turnoverExpensesYearCents: 0, turnoverYearBeforeCents: 2_500_000_000 })
    if (!law.applicable) throw new Error('not held')
    expect(law).toMatchObject({ liable: true, taxCents: 34_568 })
    const v = await view('?year=2028')
    const item = v.items.find((i) => i.kind === 'printed-advertising')
    // The 2028 millésime of the annex is not known yet: the tax itself, with a notice
    expect(item).toMatchObject({ id: 'printed-advertising:2027', form: '3310-A', amountCents: law.taxCents })
    expect(v.notices.join(' ')).toMatch(/millésime 2028/)
    expect(item?.dueLabel).toMatch(/mars ou du 1er trimestre 2028/)
    expect(item?.dueLabel).toMatch(/Kledg la porte sur cette déclaration/)
    expect(await service.loadPrintedAdvertisingOfYear(books.companyId, 2027)).toMatchObject({ expensesYear: 2027, baseCents: 3_456_789, taxCents: law.taxCents })
    // The CA3 of March 2028, filed in April, carries it on line 47 of its annex and line 29
    expect(item?.dueDate).toBeNull()
    await prisma.company.update({ where: { id: books.companyId }, data: { vatRegime: 'normal', deadlineSettings: { vatFilingDay: 21, vatCa3Frequency: 'monthly' } } })
    // With the regime, printedAdvertisingReturn dates it: the CA3 of March 2028 filed on the company's day, also in the calendar
    const dated = (await view('?year=2028')).items.find((i) => i.kind === 'printed-advertising')
    expect(dated).toMatchObject({ dueDate: '2028-04-21', form: '3310-A' })
    // The 2028 millésime is not held: no line named
    expect(dated?.dueLabel).toMatch(/annexe 3310-A de la déclaration de TVA de mars 2028 \(base 34.567,89.€\), au plus tard le 21\/04\/2028/)
    expect(await service.loadOtherTaxDeadlines(books.companyId, '2028-01-10')).toContainEqual(expect.objectContaining({ ruleId: 'imprimes-publicitaires', key: '2027', legalDate: '2028-04-21' }))
    const { buildVatReturn } = await import('@/lib/vat-returns/load-vat-return.service')
    const { view: march } = await buildVatReturn(books.companyId, '2028-03', new Date('2028-04-10T09:00:00Z'))
    expect(march.computation?.annex?.lines.find((l) => l.line === '47')).toMatchObject({ amountCents: law.taxCents, amount: 346, status: 'computed' })
    expect(march.computation?.lines.find((l) => l.code === '29')).toMatchObject({ status: 'computed', amount: 346 })
    const { view: april } = await buildVatReturn(books.companyId, '2028-04', new Date('2028-05-10T09:00:00Z'))
    expect(april.computation?.annex ?? null).toBeNull()
    await prisma.company.update({ where: { id: books.companyId }, data: { vatRegime: null, deadlineSettings: {} } })
    // No expenses in 2026: nothing to carry on the return of April 2027; nothing for the other company
    expect(await service.loadPrintedAdvertisingOfYear(books.companyId, 2026)).toBeNull()
    expect(await service.loadPrintedAdvertisingOfYear(other.companyId, 2027)).toBeNull()
  })

  it('saves the facts: the insurer pays, the crypto-asset accounts are dated with the return; a supplier of another company is refused', async () => {
    expect((await call('owner', 'PUT', '', { insurers: [{ tiersId: other.supplierId, category: 'other', insurerPays: true }] })).status).toBe(400)
    expect((await call('owner', 'PUT', '', { crypto: [{ exerciceEnd: '2026-12-31', foreignAccounts: -1, declared: false }] })).status).toBe(400)
    const saved = await call('owner', 'PUT', '?year=2026', { insurers: [{ tiersId: insurerId, category: 'other', insurerPays: true }] })
    expect(saved.status).toBe(200)
    const v2026 = (await saved.json()) as OtherTaxesView
    expect(v2026.items.some((i) => i.kind === 'insurance-premium')).toBe(false)
    expect(v2026.foreignInsurers.find((f) => f.tiersId === insurerId)?.recorded).toEqual({ tiersId: insurerId, category: 'other', insurerPays: true })
    // The crypto list is kept when only the insurers are sent, and the other way round
    expect((await call('owner', 'PUT', '', { crypto: [{ exerciceEnd: '2026-12-31', foreignAccounts: 2, declared: false }] })).status).toBe(200)
    const v = await view('?year=2027')
    expect(v.facts.insurers).toHaveLength(1)
    expect(v.cryptoQuestions[0].answer).toMatchObject({ foreignAccounts: 2, declared: false })
    expect(v.items.find((i) => i.kind === 'crypto')).toMatchObject({ form: '3916-bis', dueDate: liasseLegalDate('2026-12-31'), amountCents: null })
  })

  it('taxes the premiums of an insurer without known country once said abroad, at the rate of its contract', async () => {
    const stored = (await view('?year=2026')).facts.insurers
    const saved = await call('owner', 'PUT', '?year=2026', { insurers: [...stored, { tiersId: unknownId, category: 'businessInterruptionIndustrialCommercialCraft', insurerPays: false, riskLocation: 'france', establishedAbroad: true }] })
    expect(saved.status).toBe(200)
    const v = (await saved.json()) as OtherTaxesView
    const law = insurancePremiumTax({ premiumDueDate: '2026-11-02', category: 'businessInterruptionIndustrialCommercialCraft', premiumsCents: 200_000, riskLocation: 'france', subscriberEstablishedInFrance: true, insurerPays: false, intermediaryPays: false })
    if (!law.applicable) throw new Error('not held')
    expect(v.items.find((i) => i.id === 'insurance-premium:2026-11')).toMatchObject({ amountCents: law.taxCents, toConfirm: null })
    // Back to the facts of the other tests
    expect((await call('owner', 'PUT', '', { insurers: stored })).status).toBe(200)
  })

  it('records the fleet facts: a car of the register (of this company only) and the vans', async () => {
    const car = await prisma.companyVehicle.create({ data: { companyId: books.companyId, registration: 'EV-001-AA', firstRegistrationDate: new Date('2026-01-10T00:00:00Z'), co2Scale: 'wltp', co2GramsPerKm: 0, pollutantCategory: 'E', usedFrom: new Date('2026-01-10T00:00:00Z'), holding: 'owned' } })
    const foreign = await prisma.companyVehicle.create({ data: { companyId: other.companyId, registration: 'XX-999-XX', firstRegistrationDate: new Date('2026-01-10T00:00:00Z'), co2Scale: 'wltp', co2GramsPerKm: 0, pollutantCategory: 'E', usedFrom: new Date('2026-01-10T00:00:00Z'), holding: 'owned' } })
    try {
      expect((await call('owner', 'PUT', '', { fleetVehicles: [{ vehicleId: foreign.id, lowCarbon: true, shortLease: false }] })).status).toBe(400)
      expect((await call('owner', 'PUT', '', { fleetVans: [{ registration: 'VU-1', usedFrom: '2026-05-01', usedTo: '2026-04-01', qualification: 'other', shortLease: false }] })).status).toBe(400)
      const saved = await call('owner', 'PUT', '?year=2027', { fleetVehicles: [{ vehicleId: car.id, lowCarbon: true, shortLease: false }], fleetVans: [{ registration: 'VU-1', usedFrom: '2026-03-01', usedTo: null, qualification: 'low-emission', shortLease: true }] })
      expect(saved.status).toBe(200)
      const v = (await saved.json()) as OtherTaxesView
      expect(v.fleet.year).toBe(2026)
      expect(v.fleet.vehicles).toEqual([
        expect.objectContaining({ id: car.id, category: 'tourist', registration: 'EV-001-AA', qualification: 'low-carbon', shortLease: false, readFromRegister: false }),
        expect.objectContaining({ id: 'van:VU-1', category: 'van', qualification: 'low-emission', shortLease: true }),
      ])
      // Two vehicles: far under the threshold of 100, no tax
      expect(v.items.some((i) => i.kind === 'fleet')).toBe(false)
      expect(v.facts.crypto).toHaveLength(1)
    } finally {
      await prisma.company.update({ where: { id: books.companyId }, data: { otherTaxFacts: { crypto: (await view()).facts.crypto, insurers: (await view()).facts.insurers } } })
      await prisma.companyVehicle.deleteMany({ where: { id: { in: [car.id, foreign.id] } } })
    }
  })

  it('gives the deadlines of the calendar: C3S, 3916-bis, and the 2787 only while the insured pays it', async () => {
    const deadlines = await service.loadOtherTaxDeadlines(books.companyId, '2026-11-20')
    expect(deadlines.map((d) => `${d.ruleId}:${d.key}`).sort()).toEqual(['3916-bis:2026-12-31', 'c3s:2027'])
    await prisma.company.update({ where: { id: books.companyId }, data: { otherTaxFacts: {} } })
    const again = await service.loadOtherTaxDeadlines(books.companyId, '2026-11-20')
    expect(again.find((d) => d.ruleId === 'tsca-2787')).toMatchObject({ key: '2026-11', legalDate: '2026-12-15' })
    // The other company sees none of them
    expect(await service.loadOtherTaxDeadlines(other.companyId, '2026-11-20')).toEqual([])
  })
})
