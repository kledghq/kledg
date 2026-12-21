/**
 * What the user types for a VAT return period, and the returns of a
 * shifted exercice, against PostgreSQL (session mocked, roles from member
 * rows; skipped without the server). GAPS 5, 87, 88, 41, 54.
 * - a company at the réel normal, monthly CA3: the energy excise, the
 *   taxes assimilées, the payment group and typed lines of September
 *   saved through the route for every role, read back on the worksheet,
 *   in the totals (28, 32) and in the settlement entry;
 * - a company seated in La Réunion: press sold at 1,05 % on line T2
 *   (CGI art. 298 septies);
 * - a company at the réel simplifié whose exercice ends on 30 June: the
 *   CA12 of each exercice prepared on its days (CIBS art. D162-2), its
 *   taxes assimilées on line 55, its filing recorded.
 * Fictitious data. Sources: notices 3310-NOT-CA3-SD (n° 50449#29) and
 * 3517-S-NOT-SD (n° 51306#18).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('vat_adjustments')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { VatReturnView } from '../load-vat-return.service'
import type { VatAdjustmentsSaved } from '../adjustments.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let load: typeof import('../load-vat-return.service')
let adjust: typeof import('../adjustments.service')
let settle: typeof import('../prepare-vat-settlement.service')
let filing: typeof import('../record-vat-filing.service')
let route: Record<'PUT', Handler>

const USERS = {
  owner: { id: 'u-adj-owner', email: 'owner@adj.test', name: 'Gérante', role: 'user' },
  accountant: { id: 'u-adj-accountant', email: 'compta@adj.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-adj-viewer', email: 'viewer@adj.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-adj-outsider', email: 'other@adj.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

/** 5 October 2026: the September return is due this month. */
const NOW = new Date('2026-10-05T09:00:00Z')

let books: Books
let reunion: Books
let shiftedId: string
const shifted: { accounts: Record<string, string>; journal: string } = { accounts: {}, journal: '' }

function put(who: Who, companyId: string, body: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return route.PUT(
    new NextRequest(`http://localhost/api/companies/${companyId}/vat-returns/adjustments`, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

const lineOf = (view: VatReturnView, code: string) => view.computation?.lines.find((l) => l.code === code)

describe.skipIf(!available)('VAT return adjustments and shifted exercices (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('vat_adjustments')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    load = await import('../load-vat-return.service')
    adjust = await import('../adjustments.service')
    settle = await import('../prepare-vat-settlement.service')
    filing = await import('../record-vat-filing.service')
    route = (await import('@/app/api/companies/[id]/vat-returns/adjustments/route')) as unknown as typeof route

    books = await seedBooks(prisma, svc, { siren: '950000201', slug: 'adj-a' })
    reunion = await seedBooks(prisma, svc, { siren: '950000202', slug: 'adj-reunion' })
    const monthly = { legalType: 'SAS' as const, vatRegime: 'normal', deadlineSettings: { vatFilingDay: 21, vatCa3Frequency: 'monthly' } }
    await prisma.company.update({ where: { id: books.companyId }, data: monthly })
    const address = await prisma.address.create({ data: { companyId: reunion.companyId, street: '1 rue de Paris', postalCode: '97400', city: 'Saint-Denis' } })
    await prisma.company.update({ where: { id: reunion.companyId }, data: { ...monthly, addressId: address.id } })
    books.accounts['445510'] = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '445510', label: 'TVA à décaisser' } })).id
    await seedMembership(prisma, USERS.owner.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.accountant.id, books.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, reunion.companyId, 'companyAdmin')

    const entry = (target: Books, journal: string, date: string, lines: Array<[string, number, number]>) =>
      svc.createEntry({
        companyId: target.companyId,
        journalId: target.journals[journal],
        date,
        description: 'Écriture de test',
        status: 'validated',
        lines: lines.map(([code, debit, credit]) => ({ accountId: target.accounts[code], debit: debit.toFixed(2), credit: credit.toFixed(2) })),
      })
    // September: 5 000,00 of sales at 20 %, 1 000,00 of purchases
    await entry(books, 'VE', '2026-09-10', [['411000', 6_000, 0], ['706000', 0, 5_000], ['445710', 0, 1_000]])
    await entry(books, 'AC', '2026-09-12', [['6064', 1_000, 0], ['445660', 200, 0], ['401000', 0, 1_200]])
    // La Réunion: 10 000,00 of press at 1,05 %
    await entry(reunion, 'VE', '2026-09-10', [['411000', 10_105, 0], ['707000', 0, 10_000], ['445710', 0, 105]])

    // Réel simplifié, exercices from 1 July to 30 June
    const company = await prisma.company.create({ data: { name: 'adj-shifted', slug: 'adj-shifted', siren: '950000203', legalType: 'SAS', vatRegime: 'simplified', foundationDate: new Date('2024-07-01T00:00:00Z') } })
    shiftedId = company.id
    await prisma.fiscalYear.create({ data: { companyId: shiftedId, year: 2024, startDate: new Date('2024-07-01T00:00:00Z'), endDate: new Date('2025-06-30T00:00:00Z') } })
    await prisma.fiscalYear.create({ data: { companyId: shiftedId, year: 2025, startDate: new Date('2025-07-01T00:00:00Z'), endDate: new Date('2026-06-30T00:00:00Z') } })
    const current = await prisma.fiscalYear.create({ data: { companyId: shiftedId, year: 2026, startDate: new Date('2026-07-01T00:00:00Z'), endDate: new Date('2027-06-30T00:00:00Z') } })
    const first = await prisma.fiscalYear.findFirstOrThrow({ where: { companyId: shiftedId, year: 2025 } })
    shifted.journal = (await prisma.journal.create({ data: { companyId: shiftedId, code: 'VE', label: 'Ventes' } })).id
    await prisma.journal.create({ data: { companyId: shiftedId, code: 'OD', label: 'Opérations diverses' } })
    for (const [code, label] of [['411000', 'Clients'], ['706000', 'Prestations de services'], ['445710', 'TVA collectée']]) {
      shifted.accounts[code] = (await prisma.account.create({ data: { companyId: shiftedId, fiscalYearId: first.id, code, label } })).id
      await prisma.account.create({ data: { companyId: shiftedId, fiscalYearId: current.id, code, label } })
    }
    await seedMembership(prisma, USERS.owner.id, shiftedId, 'companyAdmin')
    // A sale of 25 000,00 at 20 % in the exercice closed on 30 June 2026
    await svc.createEntry({
      companyId: shiftedId,
      journalId: shifted.journal,
      date: '2026-03-10',
      description: 'Facture mars',
      status: 'validated',
      lines: [
        { accountId: shifted.accounts['411000'], debit: '30000.00', credit: '0.00' },
        { accountId: shifted.accounts['706000'], debit: '0.00', credit: '25000.00' },
        { accountId: shifted.accounts['445710'], debit: '0.00', credit: '5000.00' },
      ],
    })
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('leaves the lines to fill by hand and the totals without them while nothing is typed', async () => {
    const { view } = await load.buildVatReturn(books.companyId, '2026-09', NOW)
    expect(view.adjustments).toBeNull()
    for (const code of ['X5', '29', 'Z5', 'A5', 'F9']) expect(lineOf(view, code)?.status).toBe('manual')
    expect(lineOf(view, '28')?.amount).toBe(800)
    expect(lineOf(view, '32')?.amount).toBe(800)
    expect(view.computation?.result).toMatchObject({ dueEuros: 800, vatDueEuros: 800, totalToPayEuros: 800 })
  })

  it('saves the amounts for entries:create only: 403 for a viewer, 404 outside the company, 401 without a session', async () => {
    const body = { period: '2026-09', exciseCreditCents: 30_000, exciseDueCents: 5_049, assimilatedTaxesCents: 7_050, baseLines: { A5: 123_449, F9: 0 } }
    expect((await put('viewer', books.companyId, body)).status).toBe(403)
    expect((await put('outsider', books.companyId, body)).status).toBe(404)
    expect((await put('anonymous', books.companyId, body)).status).toBe(401)
    expect(await prisma.vatReturnAdjustment.count({ where: { companyId: books.companyId } })).toBe(0)
    const response = await put('accountant', books.companyId, body)
    expect(response.status).toBe(200)
    expect((await response.json()) as VatAdjustmentsSaved).toEqual({ period: '2026-09', kept: true, exciseCreditCents: 30_000, exciseDueCents: 5_049, assimilatedTaxesCents: 7_050, groupMember: false, baseLines: { A5: 123_449, F9: 0 } })
    const row = await prisma.vatReturnAdjustment.findUniqueOrThrow({ where: { companyId_periodKey: { companyId: books.companyId, periodKey: '2026-09' } } })
    expect(row).toMatchObject({ form: 'CA3', groupMember: false, baseLines: { A5: 123_449, F9: 0 }, updatedById: USERS.accountant.id })
    expect(row.exciseCredit?.toFixed(2)).toBe('300.00')
  })

  it('computes lines X5, 28, 29, Z5 and 32 and the typed lines of cadre A with them (notice 3310-NOT-CA3-SD)', async () => {
    const { view } = await load.buildVatReturn(books.companyId, '2026-09', NOW)
    expect(view.adjustments).toEqual({ exciseCreditCents: 30_000, exciseDueCents: 5_049, assimilatedTaxesCents: 7_050, groupMember: false, baseLines: { A5: 123_449, F9: 0 } })
    expect(lineOf(view, 'TD')?.amount).toBe(800)
    expect(lineOf(view, 'X5')).toMatchObject({ amount: 300, status: 'computed' })
    expect(lineOf(view, '28')?.amount).toBe(500)
    expect(lineOf(view, '29')).toMatchObject({ amount: 71, status: 'entered' })
    expect(lineOf(view, 'Z5')).toMatchObject({ amount: 50, status: 'entered' })
    expect(lineOf(view, '32')?.amount).toBe(621)
    expect(lineOf(view, 'A5')).toMatchObject({ base: 1_234, status: 'entered' })
    expect(lineOf(view, 'F9')).toMatchObject({ base: 0, status: 'entered' })
    expect(lineOf(view, 'B1')?.status).toBe('manual')
    expect(view.computation?.result).toMatchObject({ dueEuros: 500, vatDueEuros: 800, totalToPayEuros: 621 })
    // Another period keeps its own lines
    const { view: august } = await load.buildVatReturn(books.companyId, '2026-08', NOW)
    expect(august.adjustments).toBeNull()
  })

  it('books the VAT itself on 44551: the excise credit imputed is not in the VAT accounts', async () => {
    const result = await settle.prepareVatSettlement(books.companyId, '2026-09', { now: NOW })
    expect(result.status).toBe('created')
    const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: result.entryId as string }, select: { lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } } })
    expect(entry.lines.map((l) => [l.account.code, l.debit.toFixed(2), l.credit.toFixed(2)]).sort()).toEqual([
      ['445510', '0.00', '800.00'],
      ['445660', '0.00', '200.00'],
      ['445710', '1000.00', '0.00'],
    ])
  })

  it('refuses a line Kledg computes, a negative amount, a period without a return, and the payment group off a CA3', async () => {
    const computed = await put('owner', books.companyId, { period: '2026-09', baseLines: { A1: 100 } })
    expect(computed.status).toBe(400)
    expect(((await computed.json()) as { error: string }).error).toContain('Ligne inconnue ou calculée par Kledg : A1')
    expect((await put('owner', books.companyId, { period: '2026-09', exciseDueCents: -1 })).status).toBe(400)
    expect((await put('owner', books.companyId, { period: '2026-09', baseLines: { A5: -1 } })).status).toBe(400)
    expect((await put('owner', books.companyId, { period: '2019-01' })).status).toBe(400)
    expect((await put('owner', books.companyId, { period: 'septembre' })).status).toBe(400)
    const group = await put('owner', shiftedId, { period: 'exercice-2026-06-30', groupMember: true })
    expect(group.status).toBe(400)
    expect(((await group.json()) as { error: string }).error).toContain('la CA12 n’a pas de lignes AA et AB')
    // Nothing was changed by the refused requests
    expect((await load.buildVatReturn(books.companyId, '2026-09', NOW)).view.adjustments?.baseLines).toEqual({ A5: 123_449, F9: 0 })
    // The database refuses what the service does
    await expect(prisma.vatReturnAdjustment.create({ data: { companyId: books.companyId, form: 'CA3', periodKey: '2026-07', exciseDue: -1 } })).rejects.toThrow()
    await expect(prisma.vatReturnAdjustment.create({ data: { companyId: books.companyId, form: 'CA12', periodKey: '2025', groupMember: true } })).rejects.toThrow()
  })

  it('transfers the credit of a group member to line AA and keeps amounts above 2^31 cents', async () => {
    const saved = await adjust.saveVatAdjustments(books.companyId, { period: '2026-08', groupMember: true, assimilatedTaxesCents: 2 ** 32 + 50, baseLines: { F6: 2 ** 31 + 149 } }, { userId: USERS.owner.id, now: NOW })
    expect(saved).toMatchObject({ kept: true, groupMember: true, assimilatedTaxesCents: 2 ** 32 + 50 })
    const { view } = await load.buildVatReturn(books.companyId, '2026-08', NOW)
    expect(view.adjustments).toMatchObject({ groupMember: true, assimilatedTaxesCents: 2 ** 32 + 50, baseLines: { F6: 2 ** 31 + 149 } })
    expect(lineOf(view, '29')?.amount).toBe(42_949_673)
    expect(lineOf(view, 'F6')?.base).toBe(21_474_838)
    expect(lineOf(view, 'AB')).toMatchObject({ amount: 42_949_673, status: 'total' })
    expect(lineOf(view, '32')?.amount).toBe(0)
  })

  it('removes the row when nothing is typed any more', async () => {
    const cleared = await put('accountant', books.companyId, { period: '2026-08' })
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toMatchObject({ period: '2026-08', kept: false, groupMember: false, baseLines: {} })
    expect(await prisma.vatReturnAdjustment.count({ where: { companyId: books.companyId, periodKey: '2026-08' } })).toBe(0)
    expect((await load.buildVatReturn(books.companyId, '2026-08', NOW)).view.adjustments).toBeNull()
  })

  it('reads press at 1,05 % for a company seated in La Réunion: line T2 (CGI art. 298 septies)', async () => {
    const { view } = await load.buildVatReturn(reunion.companyId, '2026-09', NOW)
    expect(view.movements?.unidentified).toEqual([])
    expect(lineOf(view, 'T2')).toMatchObject({ box: '1110', base: 10_000, amount: 105, status: 'computed' })
    expect(lineOf(view, '16')?.amount).toBe(105)
    // The same entry on the mainland: the rate is not one of its rates, the VAT stays to identify
    await prisma.address.updateMany({ where: { companyId: reunion.companyId }, data: { postalCode: '75002' } })
    const { view: mainland } = await load.buildVatReturn(reunion.companyId, '2026-09', NOW)
    expect(mainland.movements?.unidentified).toHaveLength(1)
    expect(lineOf(mainland, 'T2')).toBeUndefined()
  })

  it('prepares the CA12 of each exercice of a company closing on 30 June, on its days (CIBS art. D162-2)', async () => {
    const { view } = await load.buildVatReturn(shiftedId, undefined, NOW)
    expect(view.status).toBe('ready')
    expect(view.periods.map((p) => [p.id, p.form, p.start, p.end, p.label])).toEqual([
      ['exercice-2027-06-30', 'CA12', '2026-07-01', '2027-06-30', 'du 01/07/2026 au 30/06/2027'],
      ['exercice-2026-06-30', 'CA12', '2025-07-01', '2026-06-30', 'du 01/07/2025 au 30/06/2026'],
      // No closing in 2024, the year the company started: a return to 31 December (3°), then from 1 January to the closing (1°)
      ['exercice-2025-06-30', 'CA12', '2025-01-01', '2025-06-30', 'du 01/01/2025 au 30/06/2025'],
      ['periode-2024-07-01-2024-12-31', 'CA12', '2024-07-01', '2024-12-31', 'du 01/07/2024 au 31/12/2024'],
    ])
    // The return shown first is the one due next: the exercice in progress
    expect(view.period?.id).toBe('exercice-2027-06-30')
    const { view: closed } = await load.buildVatReturn(shiftedId, 'exercice-2026-06-30', NOW)
    expect(closed.period).toMatchObject({ id: 'exercice-2026-06-30', form: 'CA12', start: '2025-07-01', end: '2026-06-30' })
    expect(closed.deadline).toMatchObject({ legalDate: '2026-09-30' })
    expect(lineOf(closed, '5A')).toMatchObject({ base: 25_000, amount: 5_000 })
    expect(lineOf(closed, '33')?.amount).toBe(5_000)
    // Not the last return: the regime lasts to the end of the exercice that includes 31 December 2026
    expect(closed.computation?.acomptes).toMatchObject({ regimeEnds: false, nextBaseEuros: 5_000, nextJulyEuros: 2_750, nextDecemberEuros: 2_000 })
    const { view: last } = await load.buildVatReturn(shiftedId, 'exercice-2027-06-30', NOW)
    expect(last.computation?.acomptes).toMatchObject({ regimeEnds: true, nextJulyEuros: 0 })
  })

  it('types the taxes assimilées of that CA12 (line 55, in line 56) and records its filing under the same key', async () => {
    const response = await put('owner', shiftedId, { period: 'exercice-2026-06-30', assimilatedTaxesCents: 12_000, baseLines: { '01': 50_000 } })
    expect(response.status).toBe(200)
    const { view } = await load.buildVatReturn(shiftedId, 'exercice-2026-06-30', NOW)
    expect(lineOf(view, '55')).toMatchObject({ amount: 120, status: 'entered' })
    expect(lineOf(view, '56')?.amount).toBe(5_120)
    expect(lineOf(view, '01')).toMatchObject({ base: 500, status: 'entered' })
    const unknown = await put('owner', shiftedId, { period: 'exercice-2026-06-30', baseLines: { A5: 100 } })
    expect(unknown.status).toBe(400)
    const saved = await filing.recordVatFiling(shiftedId, { period: 'exercice-2026-06-30', filedOn: '2026-09-28', amountDueCents: 500_000, creditCents: 0 }, { now: NOW })
    expect(saved).toMatchObject({ period: 'exercice-2026-06-30', amountDueCents: 500_000 })
    const { view: filed } = await load.buildVatReturn(shiftedId, 'exercice-2026-06-30', NOW)
    expect(filed.filing).toMatchObject({ filedOn: '2026-09-28', amountDueCents: 500_000 })
    expect(filed.periods.find((p) => p.id === 'exercice-2026-06-30')?.filed).toBe(true)
  })
})
