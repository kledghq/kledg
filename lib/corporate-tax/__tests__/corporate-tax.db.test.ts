/**
 * Impôt sur les sociétés against PostgreSQL (session mocked, roles from
 * member rows; skipped without the server). A SAS at the régime simplifié,
 * calendar years, one natural person holding the whole capital:
 * - 2025 closed and filed (40 000 € taxed at 15 %);
 * - 2026: sales 200 000 €, purchases 50 000 €, a tax fine 1 000 € (6582),
 *   the vehicle tax 500 € (63514): tax result 150 000 €, IS 33 250 € once
 *   the capital is said paid up;
 * - the worksheet and its answers, the acomptes of 2027 (the first on 2025,
 *   regularised with the second), the balance against the acomptes paid,
 *   the IS charge and acompte payment drafts (idempotent), the filing, the
 *   deficits history, a company whose deficits absorb its profit, a SCI
 *   at the impôt sur le revenu with nothing to compute, a company without
 *   regime, the dividends of a subsidiary held at 60 %, the simple home,
 *   the routes for every role, the database constraints;
 * - the register of vehicles (routes by role, its checks) feeding the
 *   annual taxes and the depreciation cap of a car (CGI art. 39, 4), and
 *   the limit on the interest of partners' current accounts (art. 39, 1, 3°).
 * Fictitious data. Sources: CGI art. 39, 145, 209, 213, 216, 219, 1668;
 * BOI-IS-LIQ-20-10, BOI-IS-DECLA-20-10; forms 2033-B-SD, 2571-SD, 2572-SD.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import { cents as lawCents, date, money } from '@kledg/law/valeurs'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('corporate_tax')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { CorporateTaxView } from '../load-corporate-tax.service'
import type { CorporateTaxEntryResult } from '../prepare-corporate-tax-entries.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let load: typeof import('../load-corporate-tax.service')
let entries: typeof import('../prepare-corporate-tax-entries.service')
let record: typeof import('../record-corporate-tax.service')
let simpleHome: typeof import('@/lib/simple/load-simple-home.service')
let routes: {
  view: Record<'GET', Handler>
  exportFile: Record<'GET', Handler>
  inputs: Record<'PUT', Handler>
  filing: Record<'PUT' | 'DELETE', Handler>
  entries: Record<'POST', Handler>
}

const USERS = {
  owner: { id: 'u-is-owner', email: 'owner@is.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-is-accountant', email: 'compta@is.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-is-viewer', email: 'viewer@is.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-is-outsider', email: 'other@is.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

/** 10 February 2027: 2026 is closed in time, its balance due in May. */
const NOW = new Date('2027-02-10T09:00:00Z')
const k = (euros: number) => Math.round(euros * 100)

let books: Books
let fy2027: string
let small: Books
let sci: Books
let noRegime: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: books.companyId }) },
  )
}

const base = () => `/api/companies/${books.companyId}/corporate-tax`

async function book(target: Books, journal: string, date: string, description: string, lines: Array<[string, number, number]>, status: 'validated' | 'draft' = 'validated') {
  const entry = await svc.createEntry({
    companyId: target.companyId,
    journalId: target.journals[journal],
    date,
    description,
    status,
    lines: lines.map(([code, debit, credit]) => ({ accountId: target.accounts[code], debit: debit.toFixed(2), credit: credit.toFixed(2) })),
  })
  return entry.id
}

async function addAccounts(target: Books, fiscalYearId: string, list: Array<[string, string]>) {
  for (const [code, label] of list) {
    const id = (await prisma.account.create({ data: { companyId: target.companyId, fiscalYearId, code, label } })).id
    if (fiscalYearId === target.fiscalYearId) target.accounts[code] = id
  }
}

const IS_ACCOUNTS: Array<[string, string]> = [
  ['444', 'État - Impôts sur les bénéfices'],
  ['6582', 'Pénalités, amendes fiscales et pénales'],
  ['63514', 'Taxe sur les véhicules des sociétés'],
  ['695', 'Impôts sur les bénéfices'],
  ['761', 'Produits de participations'],
]

const lineOf = (view: CorporateTaxView, id: string) => view.computation?.lines.find((l) => l.id === id)

describe.skipIf(!available)('impôt sur les sociétés (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('corporate_tax')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    load = await import('../load-corporate-tax.service')
    entries = await import('../prepare-corporate-tax-entries.service')
    record = await import('../record-corporate-tax.service')
    simpleHome = await import('@/lib/simple/load-simple-home.service')
    routes = {
      view: (await import('@/app/api/companies/[id]/corporate-tax/route')) as unknown as typeof routes.view,
      exportFile: (await import('@/app/api/companies/[id]/corporate-tax/export/route')) as unknown as typeof routes.exportFile,
      inputs: (await import('@/app/api/companies/[id]/corporate-tax/inputs/route')) as unknown as typeof routes.inputs,
      filing: (await import('@/app/api/companies/[id]/corporate-tax/filing/route')) as unknown as typeof routes.filing,
      entries: (await import('@/app/api/companies/[id]/corporate-tax/entries/route')) as unknown as typeof routes.entries,
    }

    books = await seedBooks(prisma, svc, { siren: '960000101', slug: 'is-a' })
    small = await seedBooks(prisma, svc, { siren: '960000102', slug: 'is-small' })
    sci = await seedBooks(prisma, svc, { siren: '960000103', slug: 'is-sci' })
    noRegime = await seedBooks(prisma, svc, { siren: '960000104', slug: 'is-noregime' })
    const foundationDate = new Date('2020-01-01T00:00:00Z')
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate } })
    await prisma.company.update({ where: { id: small.companyId }, data: { legalType: 'SARL', corporateTaxRegime: 'simplified', foundationDate } })
    await prisma.company.update({ where: { id: sci.companyId }, data: { legalType: 'SCI', corporateTaxRegime: null, foundationDate } })
    await prisma.company.update({ where: { id: noRegime.companyId }, data: { legalType: 'SAS', corporateTaxRegime: null, foundationDate } })
    await addAccounts(books, books.fiscalYearId, IS_ACCOUNTS)
    await addAccounts(small, small.fiscalYearId, IS_ACCOUNTS)
    fy2027 = (
      await prisma.fiscalYear.create({
        data: { companyId: books.companyId, year: 2027, startDate: new Date('2027-01-01T00:00:00Z'), endDate: new Date('2027-12-31T00:00:00Z') },
      })
    ).id
    await addAccounts(books, fy2027, [['444', 'État - Impôts sur les bénéfices'], ['512000', 'Banque']])

    // One natural person holds the whole capital
    const person = await prisma.person.create({ data: { companyId: books.companyId, firstName: 'Claire', name: 'Martin' } })
    await prisma.shareholder.create({ data: { companyId: books.companyId, type: 'PHYSICAL', personId: person.id, sharePercentage: 100 } })

    // 2025, closed, filed: 40 000 € taxed at 15 %
    await prisma.corporateTaxReturn.create({
      data: {
        companyId: books.companyId,
        fiscalYearId: books.closedFiscalYearId,
        deficitsOpening: 0,
        filedOn: new Date('2026-05-05T00:00:00Z'),
        resultBeforeDeficits: 40_000,
        deficitsImputed: 0,
        corporateTax: 6_000,
        reducedRate: true,
      },
    })

    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) {
      await seedMembership(prisma, USERS[who].id, books.companyId, role)
    }
    await seedMembership(prisma, USERS.outsider.id, sci.companyId, 'companyAdmin')

    await book(books, 'BQ', '2026-03-10', 'Ventes', [['512000', 200_000, 0], ['706000', 0, 200_000]])
    await book(books, 'AC', '2026-04-10', 'Achats', [['6064', 50_000, 0], ['512000', 0, 50_000]])
    await book(books, 'OD', '2026-05-10', 'Majoration de retard', [['6582', 1_000, 0], ['512000', 0, 1_000]])
    await book(books, 'OD', '2026-06-10', 'Taxe sur les véhicules', [['63514', 500, 0], ['512000', 0, 500]])
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('computes the tax result and asks for the reduced rate conditions it cannot read', async () => {
    const { view } = await load.buildCorporateTax(books.companyId, {}, { now: NOW })
    expect(view.status).toBe('ready')
    expect(view.fiscalYear).toMatchObject({ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' })
    expect(view.regime).toBe('simplified')
    const c = view.computation!
    expect(c.accountingResultCents).toBe(k(148_500))
    expect(lineOf(view, 'books-penalties')).toMatchObject({ amountCents: k(1_000), formLine: '330' })
    expect(lineOf(view, 'books-vehicle-tax')).toMatchObject({ amountCents: k(500), formLine: '324' })
    expect(c.taxableProfitCents).toBe(k(150_000))
    // 75 % natural persons read from the shareholders; the capital is not known
    expect(view.answers.naturalPersons75).toEqual({ value: true, from: 'shareholders' })
    expect(view.answers.capitalPaidUp).toEqual({ value: null, from: null })
    expect(c.corporateTaxCents).toBe(k(37_500))
    expect(c.ifEligibleCents).toBe(k(33_250))
    expect(view.checks.find((x) => x.id === 'reduced-rate')?.severity).toBe('warning')
    expect(view.reliable).toBe(true)
    expect(view.deficits.history.map((h) => [h.year, h.basis, h.closingCents])).toEqual([
      [2025, 'filed', 0],
      [2026, 'worksheet', 0],
    ])

    await record.saveCorporateTaxInputs(books.companyId, { fiscalYearId: books.fiscalYearId, capitalPaidUp: true }, { now: NOW })
    const { view: after } = await load.buildCorporateTax(books.companyId, {}, { now: NOW })
    expect(after.computation?.reducedRate).toMatchObject({ applied: true, taxCents: k(6_375) })
    expect(after.computation?.corporateTaxCents).toBe(k(33_250))
    expect(after.checks.some((x) => x.id === 'reduced-rate')).toBe(false)
  })

  it('schedules the 2027 acomptes: the first on 2025, regularised with the second (CGI art. 1668)', async () => {
    const { view } = await load.buildCorporateTax(books.companyId, {}, { now: NOW })
    const acomptes = view.acomptes!
    expect(acomptes.exercice).toMatchObject({ year: 2027, exists: true, id: fy2027 })
    expect(acomptes.referenceTaxCents).toBe(k(33_250))
    // 2025: 6 000 € → 1 500 €; 2026: 33 250 € → 8 312,50 € rounded to 8 313 €
    expect(acomptes.items.map((i) => [i.number, i.date, i.amountCents, i.reference])).toEqual([
      [1, '2027-03-15', k(1_500), 'previous'],
      [2, '2027-06-15', k(2 * 8_313 - 1_500), 'current'],
      [3, '2027-09-15', k(8_313), 'current'],
      [4, '2027-12-15', k(8_313), 'current'],
    ])
    expect(acomptes.items[0].deadlineId).toBe('is-acompte:2027-12-31:1')
    expect(view.balance?.deadline?.legalDate).toBe('2027-05-15')
    expect(view.liasse?.legalDate).toBe('2027-05-04')
    // The calendar's acompte opens the worksheet that computes it
    const { view: fromDeadline } = await load.buildCorporateTax(books.companyId, { deadline: 'is-acompte:2027-12-31:2' }, { now: NOW })
    expect(fromDeadline.fiscalYear?.year).toBe(2026)
    const { view: fromSolde } = await load.buildCorporateTax(books.companyId, { deadline: 'is-solde:2026-12-31' }, { now: NOW })
    expect(fromSolde.fiscalYear?.year).toBe(2026)
  })

  it('records the acomptes paid and checks them against the 444 payments', async () => {
    const paid = [1, 2, 3, 4].map((number) => ({ number, paidOn: `2026-${String(number * 3).padStart(2, '0')}-15`, amountCents: k(1_500) }))
    await record.saveCorporateTaxInputs(books.companyId, { fiscalYearId: books.fiscalYearId, acomptesPaid: paid }, { now: NOW })
    let { view } = await load.buildCorporateTax(books.companyId, {}, { now: NOW })
    expect(view.balance).toMatchObject({ paidCents: k(6_000), balanceCents: k(27_250), acomptesBookedCents: 0 })
    expect(view.checks.find((x) => x.id === 'acomptes')?.severity).toBe('warning')

    await book(books, 'BQ', '2026-03-15', 'Acomptes d’IS', [['444', 6_000, 0], ['512000', 0, 6_000]])
    ;({ view } = await load.buildCorporateTax(books.companyId, {}, { now: NOW }))
    expect(view.balance?.acomptesBookedCents).toBe(k(6_000))
    expect(view.checks.some((x) => x.id === 'acomptes')).toBe(false)
  })

  it('prepares the IS charge as an idempotent draft that never changes the tax', async () => {
    const first = await entries.prepareCorporateTaxEntry(books.companyId, { kind: 'charge', fiscalYearId: books.fiscalYearId }, { now: NOW })
    expect(first).toMatchObject({ status: 'created', reference: 'IS-2026' })
    const entry = await prisma.accountingEntry.findUniqueOrThrow({
      where: { id: first.entryId as string },
      select: { status: true, date: true, journal: { select: { code: true } }, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } },
    })
    expect(entry.status).toBe('draft')
    expect(entry.journal.code).toBe('OD')
    expect(entry.date.toISOString().slice(0, 10)).toBe('2026-12-31')
    expect(entry.lines.map((l) => [l.account.code, l.debit.toFixed(2), l.credit.toFixed(2)]).sort()).toEqual([
      ['444', '0.00', '33250.00'],
      ['695', '33250.00', '0.00'],
    ])
    expect((await entries.prepareCorporateTaxEntry(books.companyId, { kind: 'charge', fiscalYearId: books.fiscalYearId }, { now: NOW })).status).toBe('unchanged')
    // The IS draft is not a draft of the year for the checks
    const { view } = await load.buildCorporateTax(books.companyId, {}, { now: NOW })
    expect(view.checks.find((x) => x.id === 'drafts')?.severity).toBe('ok')
    expect(view.charge).toMatchObject({ status: 'draft', entryId: first.entryId })

    // A purchase added: the draft is stale and replaced
    await book(books, 'AC', '2026-11-20', 'Achat complémentaire', [['6064', 1_000, 0], ['512000', 0, 1_000]])
    const replaced = await entries.prepareCorporateTaxEntry(books.companyId, { kind: 'charge', fiscalYearId: books.fiscalYearId }, { now: NOW })
    expect(replaced.status).toBe('replaced')
    expect(replaced.lines.find((l) => l.code === '695')?.debitCents).toBe(k(33_000))
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId, reference: 'IS-2026' } })).toBe(1)

    // Validated by the user: never touched again, and the IS stays the same (695 is reintegrated)
    await svc.validateEntries(books.companyId, [replaced.entryId as string])
    expect((await entries.prepareCorporateTaxEntry(books.companyId, { kind: 'charge', fiscalYearId: books.fiscalYearId }, { now: NOW })).status).toBe('validated')
    const { view: after } = await load.buildCorporateTax(books.companyId, {}, { now: NOW })
    expect(after.computation?.accountingResultCents).toBe(k(147_500 - 33_000))
    expect(lineOf(after, 'books-income-tax')).toMatchObject({ kind: 'reintegration', amountCents: k(33_000), formLine: '324' })
    expect(after.computation?.corporateTaxCents).toBe(k(33_000))
  })

  it('prepares an acompte payment in the year that pays it, idempotent', async () => {
    const result = await entries.prepareCorporateTaxEntry(books.companyId, { kind: 'acompte', fiscalYearId: books.fiscalYearId, number: 1 }, { now: NOW })
    expect(result).toMatchObject({ status: 'created', reference: 'IS-AC-2027-1' })
    const entry = await prisma.accountingEntry.findUniqueOrThrow({
      where: { id: result.entryId as string },
      select: { status: true, fiscalYearId: true, date: true, journal: { select: { code: true } }, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } },
    })
    expect(entry).toMatchObject({ status: 'draft', fiscalYearId: fy2027 })
    expect(entry.journal.code).toBe('BQ')
    expect(entry.date.toISOString().slice(0, 10)).toBe('2027-03-15')
    expect(entry.lines.map((l) => [l.account.code, l.debit.toFixed(2), l.credit.toFixed(2)]).sort()).toEqual([
      ['444', '1500.00', '0.00'],
      ['512000', '0.00', '1500.00'],
    ])
    expect((await entries.prepareCorporateTaxEntry(books.companyId, { kind: 'acompte', fiscalYearId: books.fiscalYearId, number: 1 }, { now: NOW })).status).toBe('unchanged')
    await expect(entries.prepareCorporateTaxEntry(books.companyId, { kind: 'acompte', fiscalYearId: books.fiscalYearId, number: 7 }, { now: NOW })).rejects.toThrow('Aucun acompte n° 7')
  })

  it('records the filing, refuses inconsistent amounts, and the next year reads it', async () => {
    const later = new Date('2027-05-10T09:00:00Z')
    await expect(
      record.recordCorporateTaxFiling(books.companyId, { fiscalYearId: books.fiscalYearId, filedOn: '2026-12-15', resultBeforeDeficitsCents: k(149_000), deficitsImputedCents: 0, corporateTaxCents: k(33_000), reducedRate: true }, { now: later }),
    ).rejects.toThrow('après la clôture')
    await expect(
      record.recordCorporateTaxFiling(books.companyId, { fiscalYearId: books.fiscalYearId, filedOn: '2027-05-03', resultBeforeDeficitsCents: k(1_000), deficitsImputedCents: k(2_000), corporateTaxCents: 0, reducedRate: true }, { now: later }),
    ).rejects.toThrow('ne peuvent pas dépasser')
    await record.recordCorporateTaxFiling(
      books.companyId,
      { fiscalYearId: books.fiscalYearId, filedOn: '2027-05-03', resultBeforeDeficitsCents: k(149_000), deficitsImputedCents: 0, corporateTaxCents: k(33_000), reducedRate: true },
      { now: later },
    )
    const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: fy2027 }, { now: later })
    expect(view.fiscalYear?.year).toBe(2027)
    expect(view.deficits.history.map((h) => [h.year, h.basis])).toEqual([
      [2025, 'filed'],
      [2026, 'filed'],
      [2027, 'worksheet'],
    ])
    expect(view.fiscalYears.find((y) => y.year === 2026)?.filed).toBe(true)
    // 2028's first acompte is computed on 2026 as filed: 33 000 € → 8 250 €
    expect(view.acomptes?.items[0]).toMatchObject({ amountCents: k(8_250), reference: 'previous' })
  })

  it('lets earlier deficits absorb a small profit, with no IS and no acompte', async () => {
    await book(small, 'BQ', '2026-05-10', 'Ventes', [['512000', 2_000, 0], ['706000', 0, 2_000]])
    await record.saveCorporateTaxInputs(small.companyId, { fiscalYearId: small.fiscalYearId, deficitsOpeningCents: k(5_000), capitalPaidUp: true, naturalPersons75: true }, { now: NOW })
    const { view } = await load.buildCorporateTax(small.companyId, { fiscalYearId: small.fiscalYearId }, { now: NOW })
    expect(view.computation?.deficits).toMatchObject({ known: true, openingCents: k(5_000), imputedCents: k(2_000), closingCents: k(3_000) })
    expect(view.computation?.corporateTaxCents).toBe(0)
    expect(view.acomptes?.exempt).toBe(true)
    expect(view.acomptes?.items.every((i) => i.amountCents === 0 || i.amountCents === null)).toBe(true)
    expect((await entries.prepareCorporateTaxEntry(small.companyId, { kind: 'charge', fiscalYearId: small.fiscalYearId }, { now: NOW })).status).toBe('nothing')
  })

  it('rolls the deficits of a filed year forward through Cgi_209.suiviDesDeficits (CGI art. 209, I)', async () => {
    // 2025 filed with a loss of 8 000 € and 1 000 € of deficits typed at its opening, none imputed
    await prisma.corporateTaxReturn.create({
      data: { companyId: small.companyId, fiscalYearId: small.closedFiscalYearId, deficitsOpening: 1_000, filedOn: new Date('2026-05-05T00:00:00Z'), resultBeforeDeficits: -8_000, deficitsImputed: 0, corporateTax: 0, reducedRate: true },
    })
    const { view } = await load.buildCorporateTax(small.companyId, { fiscalYearId: small.fiscalYearId }, { now: NOW })
    expect(view.deficits.history[0]).toMatchObject({ year: 2025, basis: 'filed', openingCents: k(1_000), imputedCents: 0, createdCents: k(8_000), closingCents: k(9_000) })
    const rolled = Cgi_209.suiviDesDeficits({ dateAppreciationIn: date('2025-12-31'), deficitsALOuvertureIn: money(k(1_000)), deficitsTransferesIn: money(0), deficitsImputesIn: money(0), resultatFiscalIn: money(-k(8_000)), deficitReporteEnArriereIn: money(0) })
    expect(lawCents(rolled.deficitsALaCloture)).toBe(k(9_000))
    await prisma.corporateTaxReturn.deleteMany({ where: { companyId: small.companyId, fiscalYearId: small.closedFiscalYearId } })
  })

  it('has nothing to compute for a SCI at the impôt sur le revenu, and asks for a missing regime', async () => {
    const { view } = await load.buildCorporateTax(sci.companyId, {}, { now: NOW })
    expect(view).toMatchObject({ status: 'not-subject', computation: null })
    await expect(entries.prepareCorporateTaxEntry(sci.companyId, { kind: 'charge', fiscalYearId: sci.fiscalYearId }, { now: NOW })).rejects.toThrow('pas soumise')
    await expect(record.saveCorporateTaxInputs(sci.companyId, { fiscalYearId: sci.fiscalYearId, capitalPaidUp: true }, { now: NOW })).rejects.toThrow('pas soumise')
    expect((await load.buildCorporateTax(noRegime.companyId, {}, { now: NOW })).view.status).toBe('missing-regime')
  })

  it('shows the estimate on the simple home, nothing for a company at the impôt sur le revenu', async () => {
    const during = new Date('2026-11-25T09:00:00Z')
    const home = await simpleHome.loadSimpleHome(books.companyId, { can: () => true, now: during })
    const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: during })
    expect(home.corporateTax).toEqual({ estimateCents: view.computation?.totalCents, reducedRate: true })
    expect(home.corporateTax?.estimateCents).toBe(k(33_000))
    expect((await simpleHome.loadSimpleHome(sci.companyId, { can: () => true, now: during })).corporateTax).toBeNull()
  })

  it('adds back the non-deductible amortisation of a fonds commercial and provisions, and flags a société patrimoniale (CGI art. 39, 1, 2° and 5°, 235 ter C)', async () => {
    const holding = await seedBooks(prisma, svc, { siren: '960000105', slug: 'is-holding' })
    await prisma.company.update({ where: { id: holding.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate: new Date('2018-01-01T00:00:00Z') } })
    await addAccounts(holding, holding.fiscalYearId, [
      ['101000', 'Capital'],
      ['151100', 'Provisions pour litiges'],
      ['207000', 'Fonds commercial'],
      ['261000', 'Titres de participation'],
      ['280700', 'Amortissements du fonds commercial'],
      ['635160', 'Taxe sur les actifs non professionnels'],
      ['681100', 'Dotations aux amortissements'],
      ['681500', 'Dotations aux provisions'],
      ['761000', 'Produits de participations'],
    ])
    await book(holding, 'OD', '2026-01-02', 'Apport', [['261000', 5_000_000, 0], ['207000', 50_000, 0], ['101000', 0, 5_050_000]])
    await book(holding, 'BQ', '2026-06-30', 'Dividendes', [['512000', 300_000, 0], ['761000', 0, 300_000]])
    await book(holding, 'BQ', '2026-07-31', 'Prestations', [['512000', 100_000, 0], ['706000', 0, 100_000]])
    await book(holding, 'OD', '2026-12-31', 'Taxe sur les actifs non professionnels', [['635160', 1_000, 0], ['512000', 0, 1_000]])
    // A fonds acquired in 2019, amortised over 10 years: its 5 000 € of 2026 are not deductible
    await prisma.fixedAsset.create({
      data: {
        companyId: holding.companyId,
        label: 'Fonds de la rue Haute',
        acquisitionDate: new Date('2019-01-01T00:00:00Z'),
        acquisitionValue: 50_000,
        depreciationMethod: 'linear',
        depreciationDuration: 10,
        depreciationStartDate: new Date('2019-01-01T00:00:00Z'),
        assetAccountId: holding.accounts['207000'],
        depreciationAccountId: holding.accounts['280700'],
        expenseAccountId: holding.accounts['681100'],
      },
    })
    await book(holding, 'OD', '2026-12-31', 'Amortissement du fonds', [['681100', 5_000, 0], ['280700', 0, 5_000]])
    // A provision for a fine marked not deductible (CGI art. 39, 2), its dotation of the year validated
    const provision = await prisma.provision.create({
      data: { companyId: holding.companyId, category: 'RISK_CHARGE', label: 'Amende contestée', justification: 'Redressement notifié', accountCode: '151100', taxDeductible: false, openedOn: new Date('2026-01-01T00:00:00Z') },
    })
    const entryId = await book(holding, 'OD', '2026-12-31', 'Dotation amende', [['681500', 4_000, 0], ['151100', 0, 4_000]])
    await prisma.provisionAssessment.create({ data: { companyId: holding.companyId, provisionId: provision.id, fiscalYearId: holding.fiscalYearId, amount: 4_000, entryId } })

    const { view } = await load.buildCorporateTax(holding.companyId, { fiscalYearId: holding.fiscalYearId }, { now: NOW })
    expect(lineOf(view, 'register-goodwill')).toMatchObject({ amountCents: k(5_000), formLine: '318' })
    expect(lineOf(view, 'provisions-dotations')).toMatchObject({ amountCents: k(4_000), formLine: '322' })
    expect(lineOf(view, 'books-non-professional-assets')).toMatchObject({ amountCents: k(1_000) })
    // 5,05 M€ of assets, 75 % of passive income: the conditions Kledg can read are met
    expect(view.checks.find((c) => c.id === 'non-professional-assets')?.severity).toBe('warning')
    expect(view.checks.some((c) => c.id === 'goodwill')).toBe(false)
    // The tax itself on the facts typed (nonProfessionalAssetsTax): a natural person holds 100 %, base of 5 000 000 €, 20 %
    expect(view.nonProfessionalAssets.tax).toMatchObject({ assetsFrom: 'books', shareFrom: null, due: false, taxCents: null })
    await record.saveCorporateTaxInputs(holding.companyId, { fiscalYearId: holding.fiscalYearId, nonProfessionalAssets: { assetsMarketValueCents: k(6_000_000), naturalPersonSharePercent: 100, baseCents: k(5_000_000) } }, { now: NOW })
    const stored = await prisma.corporateTaxReturn.findFirstOrThrow({ where: { companyId: holding.companyId, fiscalYearId: holding.fiscalYearId }, select: { nonProfessionalAssets: true } })
    expect(stored.nonProfessionalAssets).toEqual({ assetsMarketValueCents: k(6_000_000), naturalPersonSharePercent: 100, baseCents: k(5_000_000) })
    const { view: taxed } = await load.buildCorporateTax(holding.companyId, { fiscalYearId: holding.fiscalYearId }, { now: NOW })
    expect(taxed.nonProfessionalAssets.tax).toMatchObject({ assetsCents: k(6_000_000), assetsFrom: 'typed', sharePercent: 100, shareFrom: 'typed', due: true, ratePercent: 20, taxCents: k(1_000_000) })
    expect(taxed.checks.find((c) => c.id === 'non-professional-assets')).toMatchObject({ severity: 'warning', title: expect.stringMatching(/^Taxe sur les actifs non professionnels de 1\s000\s000,00\s€$/) })
    // nonProfessionalAssetsTaxFiling: an annex to the return, paid by the IS balance day, in the calendar
    expect(taxed.nonProfessionalAssets.tax?.filing).toEqual({ annexToResultReturn: true, paymentDeadline: '2027-05-15' })
    const { loadNonProfessionalAssetsDeadlines } = await import('../non-professional-assets-deadlines.service')
    expect(await loadNonProfessionalAssetsDeadlines(holding.companyId)).toEqual([expect.objectContaining({ ruleId: 'taxe-actifs-non-professionnels', legalDate: '2027-05-15' })])
  })

  it('computes the credits a small company meets and carries them to the 2069-RCI-SD and the 2572-SD, adds back the 209 B profit on its line (CGI art. 238 bis, 244 quater F and W, 209 B)', async () => {
    const credits = await seedBooks(prisma, svc, { siren: '960000191', slug: 'is-credits' })
    await prisma.company.update({ where: { id: credits.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate: new Date('2015-01-01T00:00:00Z') } })
    await book(credits, 'BQ', '2026-03-10', 'Ventes', [['512000', 1_000_000, 0], ['706000', 0, 1_000_000]])
    await record.saveCorporateTaxInputs(credits.companyId, {
      fiscalYearId: credits.fiscalYearId,
      capitalPaidUp: true,
      naturalPersons75: true,
      manualLines: [
        { id: 'don', kind: 'patronage', label: 'Dons à une fondation', amountCents: k(4_000) },
        { id: 'famille', kind: 'family-childcare', label: 'Crèche', amountCents: k(2_400) },
        { id: 'cfc-filiale-offshore-2026-12-31', kind: 'reintegration', label: 'Ancienne ligne proposée par Kledg', amountCents: k(100_000) },
      ],
      international: {
        overseasInvestments: [{ label: 'Machine à La Réunion', scheme: '244 quater W', creditBaseCents: k(100_000), inServiceOn: '2026-06-01' }],
        foreignEntities: [{ name: 'Filiale Offshore', form: 'entity', closingOn: '2026-12-31', holdingPercent: 100, notTaxed: true, localTaxCents: 0, frenchTaxCents: k(25_000), profitCents: k(100_000) }],
      },
    }, { now: NOW })
    const { view } = await load.buildCorporateTax(credits.companyId, { fiscalYearId: credits.fiscalYearId }, { now: NOW })
    // overseasInvestmentCredit: 35 % under the IS
    expect(view.overseasCredits).toEqual([{ label: 'Machine à La Réunion', baseCents: k(100_000), ratePercent: 35, creditCents: k(35_000) }])
    // form2069RciLines: patronage 60 % of 4 000 €, family and overseas in cadre 2, refundable
    expect(view.form2069Rci?.rows.map((r) => [r.line, r.amount, r.frame, r.category])).toEqual([
      ['Mecenat', 2_400, 1, 'reportable'],
      ['Famille', 1_200, 2, 'nonReportableRefundable'],
      ['OutreMerSecteurProductif', 35_000, 2, 'nonReportableRefundable'],
    ])
    expect(view.form2069Rci?.total).toBe(38_600)
    // The refundable credits on the 2572-SD, II-C
    expect(view.balance?.form?.lines.find((l) => l.code.startsWith('II-C24'))?.euros).toBe(36_200)
    // familyTaxCredit: 50 % of the childcare expenses
    expect(view.familyCredit).toMatchObject({ childcareCents: k(2_400), childcareRatePercent: 50, creditCents: k(1_200) })
    // 209 B: the profit of the entity added back on its line (liasseAdjustmentLine controlledForeignCompanyProfit, 330 on the 2033-B), once:
    // the manual line Kledg proposed before under the same id is dropped
    expect(lineOf(view, 'cfc-filiale-offshore-2026-12-31')).toMatchObject({ formLine: '330', amountCents: k(100_000) })
    expect(view.manualLines.map((l) => l.id)).toEqual(['don', 'famille'])
    expect(view.computation!.lines.filter((l) => l.amountCents === k(100_000))).toHaveLength(1)

    // The facts the books cannot tell: an expense paid to a payee under a privileged regime without proof, added back on 330
    const before = view.computation!.taxableProfitCents
    await record.saveCorporateTaxInputs(credits.companyId, {
      fiscalYearId: credits.fiscalYearId,
      facts: { researchSize: 'small', activityOperation: 'none', foreignExpenses: [{ label: 'Redevances Offshore', kind: 'royalties', amountCents: k(30_000_000), notTaxable: true }], exceptionalEstimate: { estimatedCents: k(1_000) } },
    }, { now: NOW })
    const stored = await prisma.corporateTaxReturn.findFirstOrThrow({ where: { companyId: credits.companyId, fiscalYearId: credits.fiscalYearId }, select: { facts: true } })
    expect(stored.facts).toMatchObject({ researchSize: 'small', foreignExpenses: [{ label: 'Redevances Offshore', amountCents: k(30_000_000) }] })
    const { view: after } = await load.buildCorporateTax(credits.companyId, { fiscalYearId: credits.fiscalYearId }, { now: NOW })
    expect(after.facts.researchSize).toBe('small')
    expect(after.foreignExpenses.rows).toEqual([expect.objectContaining({ label: 'Redevances Offshore', covered: 'privileged-regime', deductible: false, onStatement: false })])
    expect(lineOf(after, 'foreign-expense-1')).toMatchObject({ formLine: '330', amountCents: k(30_000_000) })
    expect(after.computation!.taxableProfitCents).toBe(before + k(30_000_000))
    expect(after.checks.find((c) => c.id === 'foreign-expenses')?.severity).toBe('warning')
  })

  it('keeps a register of vehicles that feeds the taxes and the depreciation cap, and limits the partners’ interest (CGI art. 39, 1, 3° and 4)', async () => {
    const fleet = await seedBooks(prisma, svc, { siren: '960000116', slug: 'is-fleet' })
    await prisma.company.update({ where: { id: fleet.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', vatRegime: 'normal', foundationDate: new Date('2020-01-01T00:00:00Z') } })
    await addAccounts(fleet, fleet.fiscalYearId, [
      ['218200', 'Matériel de transport'],
      ['281820', 'Amortissements du matériel de transport'],
      ['455000', 'Associés - comptes courants'],
      ['661500', 'Intérêts des comptes courants'],
      ['681100', 'Dotations aux amortissements'],
    ])
    await seedMembership(prisma, USERS.accountant.id, fleet.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, fleet.companyId, 'viewer')
    await book(fleet, 'BQ', '2026-03-10', 'Ventes', [['512000', 100_000, 0], ['706000', 0, 100_000]])
    await book(fleet, 'OD', '2026-12-31', 'Intérêts des comptes courants', [['661500', 6_000, 0], ['455000', 0, 6_000]])
    // A car bought on 2024-01-01 for 40 000 €, depreciated over 5 years: 8 000 € in 2026
    const asset = await prisma.fixedAsset.create({
      data: {
        companyId: fleet.companyId,
        label: 'Berline de direction',
        acquisitionDate: new Date('2024-01-01T00:00:00Z'),
        acquisitionValue: 40_000,
        depreciationMethod: 'linear',
        depreciationDuration: 5,
        depreciationStartDate: new Date('2024-01-01T00:00:00Z'),
        assetAccountId: fleet.accounts['218200'],
        depreciationAccountId: fleet.accounts['281820'],
        expenseAccountId: fleet.accounts['681100'],
      },
    })
    const other = await prisma.fixedAsset.findFirst({ where: { companyId: { not: fleet.companyId } }, select: { id: true } })

    const vehicles = (await import('@/app/api/companies/[id]/corporate-tax/vehicles/route')) as unknown as Record<'GET' | 'POST', Handler>
    const vehicle = (await import('@/app/api/companies/[id]/corporate-tax/vehicles/[vehicleId]/route')) as unknown as Record<'PUT' | 'DELETE', Handler>
    const path = `/api/companies/${fleet.companyId}/corporate-tax/vehicles`
    const send = (who: Who, handler: Handler, method: string, url: string, body?: unknown, vehicleId?: string) => {
      state.user = who === 'anonymous' ? null : { ...USERS[who] }
      return handler(
        new NextRequest(`http://localhost${url}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
        { params: Promise.resolve({ id: fleet.companyId, ...(vehicleId ? { vehicleId } : {}) }) },
      )
    }
    const car = { registration: 'ab-123-cd', label: 'Berline', firstRegistrationDate: '2024-01-01', co2Scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1', usedFrom: '2024-01-01', holding: 'owned', fixedAssetId: asset.id }

    expect((await send('viewer', vehicles.POST, 'POST', path, car)).status).toBe(403)
    expect((await send('outsider', vehicles.POST, 'POST', path, car)).status).toBe(404)
    const missing = await send('accountant', vehicles.POST, 'POST', path, { ...car, co2Scale: 'power', fiscalHorsepower: null })
    expect(missing.status).toBe(400)
    expect(((await missing.json()) as { error: string }).error).toContain('puissance fiscale')
    if (other) expect((await send('accountant', vehicles.POST, 'POST', path, { ...car, fixedAssetId: other.id })).status).toBe(400)
    expect((await send('accountant', vehicles.POST, 'POST', path, { ...car, holding: 'leased' })).status).toBe(400)
    expect((await send('accountant', vehicles.POST, 'POST', path, { ...car, usedFrom: '2023-12-31' })).status).toBe(400)
    const created = await send('accountant', vehicles.POST, 'POST', path, car)
    expect(created.status).toBe(201)
    const row = (await created.json()) as { id: string; registration: string; fixedAssetLabel: string }
    expect(row).toMatchObject({ registration: 'AB-123-CD', fixedAssetLabel: 'Berline de direction' })
    const leased = (await (await send('accountant', vehicles.POST, 'POST', path, { ...car, registration: 'LE-001-AS', holding: 'leased', fixedAssetId: null, co2Scale: 'nedc' })).json()) as { id: string }

    const register = await send('viewer', vehicles.GET, 'GET', path)
    expect(register.status).toBe(200)
    const view = (await register.json()) as import('../vehicle-register.service').VehicleRegisterView
    expect(view.vehicles).toHaveLength(2)
    const year2026 = view.years.find((y) => y.year === 2026)
    expect(year2026?.lines).toHaveLength(2)
    expect(year2026?.declaration.month).toBe('2027-01')
    expect(year2026?.co2Euros).toBe(Math.round(year2026!.co2Cents / 100))
    expect(view.assets.map((a) => a.id)).toEqual([asset.id])

    // The depreciation of the owned car above the cap of 18 300 €: 8 000 € x 21 700 / 40 000 = 4 340 €
    await record.saveCorporateTaxInputs(fleet.companyId, { fiscalYearId: fleet.fiscalYearId, capitalPaidUp: true, partnerLoansAverageCents: k(100_000), partnerRateBp: 477 })
    const is = (await load.buildCorporateTax(fleet.companyId, { fiscalYearId: fleet.fiscalYearId }, { now: NOW })).view
    expect(lineOf(is, 'vehicles-depreciation')).toMatchObject({ kind: 'reintegration', amountCents: k(4_340), formLine: '318' })
    expect(is.vehicles?.depreciation.leased).toEqual(['Berline (LE-001-AS)'])
    expect(is.checks.find((c) => c.id === 'vehicle-depreciation')?.items).toHaveLength(1)
    // 100 000 € at 4,48 %, the limit rate of 2026 from @kledg/law (the 4,77 % typed is not used): 4 480 € deductible, 1 520 € of the 6 000 € added back
    expect(is.partnerInterest).toMatchObject({ rateBp: 448, rateFrom: 'law' })
    expect(lineOf(is, 'partner-interest')).toMatchObject({ kind: 'reintegration', amountCents: k(1_520), formLine: '330' })
    expect(is.checks.some((c) => c.id === 'partner-interest')).toBe(false)

    // The statement of the passenger cars of CGI art. 54 bis: the affectation and the rents of the leased car are saved
    const withRent = await send('accountant', vehicle.PUT, 'PUT', `${path}/${leased.id}`, { ...car, registration: 'LE-001-AS', holding: 'leased', fixedAssetId: null, co2Scale: 'nedc', allocation: 'Visites des clients', rents: [{ year: 2026, amountCents: k(3_600) }] }, leased.id)
    expect(withRent.status).toBe(200)
    expect(await withRent.json()).toMatchObject({ allocation: 'Visites des clients', rents: [{ year: 2026, amountCents: k(3_600) }] })
    expect((await prisma.companyVehicle.findUniqueOrThrow({ where: { id: leased.id }, select: { rents: true } })).rents).toEqual({ '2026': k(3_600) })
    const ownedRent = await send('accountant', vehicle.PUT, 'PUT', `${path}/${row.id}`, { ...car, rents: [{ year: 2026, amountCents: 100 }] }, row.id)
    expect(ownedRent.status).toBe(400)
    expect(((await ownedRent.json()) as { error: string }).error).toContain('pris en location')
    const allocationRoute = (await import('@/app/api/companies/[id]/corporate-tax/vehicles/allocation-statement/route')) as unknown as Record<'GET', Handler>
    const allocationExport = (await import('@/app/api/companies/[id]/corporate-tax/vehicles/allocation-statement/export/route')) as unknown as Record<'GET', Handler>
    const read = await send('viewer', allocationRoute.GET, 'GET', `${path}/allocation-statement?fiscalYearId=${fleet.fiscalYearId}`)
    expect(read.status).toBe(200)
    const { statement } = (await read.json()) as import('../export-vehicle-allocation-statement.service').AllocationStatementView
    expect(statement?.required).toBe(true)
    expect(statement?.rows.find((r) => r.vehicleId === row.id)).toMatchObject({ allocation: null, costCents: k(40_000), depreciationCents: k(8_000), nonDeductibleCents: k(4_340) })
    expect(statement?.rows.find((r) => r.vehicleId === leased.id)).toMatchObject({ allocation: 'Visites des clients', rentCents: k(3_600) })
    expect(statement?.omissions).toEqual([{ vehicleId: row.id, vehicle: 'Berline (AB-123-CD)', missing: 'allocation' }])
    expect((await send('outsider', allocationRoute.GET, 'GET', `${path}/allocation-statement`)).status).toBe(404)
    // The liasse warns of the omission and its fine
    const { getLiasse } = await import('@/lib/liasse/get-liasse.service')
    const liasse = await getLiasse(fleet.companyId, fleet.fiscalYearId, null, NOW)
    expect(liasse.warnings.find((w) => w.includes('54 bis'))).toMatch(/Berline \(AB-123-CD\) \(affectation\)[\s\S]*1729 B/)
    // The export: CSV with its BOM and PDF for reports:export, refused to a viewer
    const csvFile = await send('accountant', allocationExport.GET, 'GET', `${path}/allocation-statement/export?fiscalYearId=${fleet.fiscalYearId}&format=csv`)
    expect(csvFile.status).toBe(200)
    expect(csvFile.headers.get('content-disposition')).toContain('Etat_vehicules_54bis_2026_')
    const csvBytes = Buffer.from(await csvFile.arrayBuffer())
    expect([...csvBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(csvBytes.toString('utf8')).toMatch(/AB-123-CD[^\n]*À compléter[^\n]*4340,00/)
    const pdfFile = await send('accountant', allocationExport.GET, 'GET', `${path}/allocation-statement/export?fiscalYearId=${fleet.fiscalYearId}&format=pdf`)
    expect(pdfFile.status).toBe(200)
    expect(Buffer.from(await pdfFile.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF')
    expect((await send('viewer', allocationExport.GET, 'GET', `${path}/allocation-statement/export?fiscalYearId=${fleet.fiscalYearId}&format=csv`)).status).toBe(403)
    expect((await send('accountant', allocationExport.GET, 'GET', `${path}/allocation-statement/export?format=csv`)).status).toBe(400)

    expect((await send('viewer', vehicle.DELETE, 'DELETE', `${path}/${leased.id}`, undefined, leased.id)).status).toBe(403)
    expect((await send('accountant', vehicle.PUT, 'PUT', `${path}/${row.id}`, { ...car, co2GramsPerKm: 15 }, row.id)).status).toBe(200)
    const lower = (await load.buildCorporateTax(fleet.companyId, { fiscalYearId: fleet.fiscalYearId }, { now: NOW })).view
    // Under 20 g/km the cap is 30 000 €: 8 000 € x 10 000 / 40 000 = 2 000 €
    expect(lineOf(lower, 'vehicles-depreciation')?.amountCents).toBe(k(2_000))
    expect((await send('accountant', vehicle.DELETE, 'DELETE', `${path}/${leased.id}`, undefined, leased.id)).status).toBe(200)
    expect((await send('accountant', vehicle.DELETE, 'DELETE', `${path}/${leased.id}`, undefined, leased.id)).status).toBe(404)
    // A vehicle of another company is not found
    expect((await send('accountant', vehicle.PUT, 'PUT', `${path}/unknown`, car, 'unknown')).status).toBe(404)
    // The database refuses a register line without the figure of its scale
    await expect(prisma.companyVehicle.create({ data: { companyId: fleet.companyId, registration: 'XX', firstRegistrationDate: new Date('2024-01-01T00:00:00Z'), co2Scale: 'power', pollutantCategory: '1', usedFrom: new Date('2024-01-01T00:00:00Z'), holding: 'owned' } })).rejects.toThrow()
  })

  it('limits the interest of a current account of a related enterprise recorded in the loans register (CGI art. 212, I)', async () => {
    const lent = await seedBooks(prisma, svc, { siren: '960000117', slug: 'is-related-lender' })
    await prisma.company.update({ where: { id: lent.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'normal', vatRegime: 'normal', foundationDate: new Date('2020-01-01T00:00:00Z') } })
    await addAccounts(lent, lent.fiscalYearId, [
      ['455100', 'Associés - comptes courants'],
      ['661500', 'Intérêts des comptes courants'],
    ])
    await seedMembership(prisma, USERS.accountant.id, lent.companyId, 'accountant')
    const holding = await prisma.company.create({ data: { name: 'Holding Lumen', slug: 'holding-lumen-212', siren: '960000118' } })
    await prisma.shareholder.create({ data: { companyId: lent.companyId, type: 'LEGAL', companyShareholderId: holding.id, sharePercentage: 100 } })
    await book(lent, 'BQ', '2026-01-01', 'Avance de la holding', [['512000', 200_000, 0], ['455100', 0, 200_000]])
    await book(lent, 'BQ', '2026-03-10', 'Ventes', [['512000', 100_000, 0], ['706000', 0, 100_000]])
    await book(lent, 'OD', '2026-12-31', 'Intérêts du compte courant', [['661500', 12_000, 0], ['455100', 0, 12_000]])
    await record.saveCorporateTaxInputs(lent.companyId, { fiscalYearId: lent.fiscalYearId, capitalPaidUp: true })

    // Before the lender is answered: the worksheet asks for it, nothing under art. 212, I
    const loans = (await import('@/app/api/companies/[id]/loans/route')) as unknown as Record<'POST', Handler>
    const body = { kind: 'associate-current-account', lenderName: 'Holding Lumen', accountCode: '455100', concludedOn: '2026-01-01', principalCents: k(200_000), rateBp: 600, repayment: 'on-demand' }
    state.user = { ...USERS.accountant }
    const post = (b: unknown) => loans.POST(new NextRequest(`http://localhost/api/companies/${lent.companyId}/loans`, { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id: lent.companyId }) })
    const first = await post(body)
    expect(first.status).toBe(201)
    const unanswered = (await load.buildCorporateTax(lent.companyId, { fiscalYearId: lent.fiscalYearId }, { now: NOW })).view
    expect(unanswered.checks.find((c) => c.id === 'related-lenders')?.detail).toContain('Holding Lumen')
    expect(lineOf(unanswered, 'related-interest')).toBeUndefined()
    // Art. 39, 1, 3° on the whole 6615: 200 032,88 € on average (the interest credited on 31 December counts one day) at 4,48 % = 8 961,47 € of 12 000 €
    expect(lineOf(unanswered, 'partner-interest')).toMatchObject({ amountCents: 303_853 })

    // The holding is a related enterprise: its current account leaves art. 39, 1, 3° and art. 212, I adds back the same excess on XZ
    const id = ((await first.json()) as { id: string }).id
    await prisma.loan.update({ where: { id }, data: { lenderLink: 'related' } })
    const view = (await load.buildCorporateTax(lent.companyId, { fiscalYearId: lent.fiscalYearId }, { now: NOW })).view
    expect(view.partnerInterest?.limits?.relatedLoans).toEqual([expect.objectContaining({ lenderName: 'Holding Lumen', lender: 'related', covered: true, sumsFrom: 'books', appliedRateBp: 448, averageSumsCents: 20_003_288, deductibleCents: 896_147, nonDeductibleCents: 303_853 })])
    expect(lineOf(view, 'partner-interest')).toBeUndefined()
    expect(lineOf(view, 'related-interest')).toMatchObject({ kind: 'reintegration', amountCents: 303_853, formLine: 'XZ' })
    expect(view.checks.some((c) => c.id === 'related-lenders' || c.id === 'related-interest')).toBe(false)
    // 1,5 times the equity (100 000 € of profit before tax, no capital booked) is below the 200 000 € lent: thinly capitalised
    expect(view.partnerInterest?.limits?.thinlyCapitalised).toBe(true)

    // A market rate of 6 % justified: nothing is added back
    await prisma.loan.update({ where: { id }, data: { marketRateBp: 600 } })
    const market = (await load.buildCorporateTax(lent.companyId, { fiscalYearId: lent.fiscalYearId }, { now: NOW })).view
    expect(lineOf(market, 'related-interest')).toBeUndefined()
    expect(market.partnerInterest?.limits?.relatedLoans[0]).toMatchObject({ appliedRateBp: 600, nonDeductibleCents: 0 })
  })

  it('pays no acompte resting on an exercice at the impôt sur le revenu (CGI art. 1668, 1)', async () => {
    const snc = await seedBooks(prisma, svc, { siren: '960000106', slug: 'is-snc' })
    await prisma.company.update({ where: { id: snc.companyId }, data: { legalType: 'SNC', corporateTaxRegime: null, foundationDate: new Date('2018-01-01T00:00:00Z') } })
    await prisma.taxRegimeHistory.createMany({
      data: [
        { companyId: snc.companyId, regimeType: 'corporateTax', regime: 'income_tax', startDate: new Date('2018-01-01T00:00:00Z'), endDate: new Date('2025-12-31T00:00:00Z') },
        { companyId: snc.companyId, regimeType: 'corporateTax', regime: 'simplified', startDate: new Date('2026-01-01T00:00:00Z'), endDate: null },
      ],
    })
    await addAccounts(snc, snc.fiscalYearId, IS_ACCOUNTS)
    await book(snc, 'BQ', '2026-03-10', 'Ventes', [['512000', 200_000, 0], ['706000', 0, 200_000]])
    const { view } = await load.buildCorporateTax(snc.companyId, { fiscalYearId: snc.fiscalYearId }, { now: NOW })
    expect(view.status).toBe('ready')
    expect(view.acomptes?.items[0]).toMatchObject({ number: 1, amountCents: 0, reference: 'none' })
    expect(view.acomptes?.items[1].amountCents).toBeGreaterThan(0)
  })

  it('reads the rents of the premises let for the contribution sur les revenus locatifs (CGI art. 234 nonies)', async () => {
    const lessor = await seedBooks(prisma, svc, { siren: '960000107', slug: 'is-lessor' })
    await prisma.company.update({ where: { id: lessor.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate: new Date('2018-01-01T00:00:00Z') } })
    await addAccounts(lessor, lessor.fiscalYearId, [...IS_ACCOUNTS, ['752000', 'Revenus des immeubles']])
    await book(lessor, 'BQ', '2026-03-10', 'Loyers', [['512000', 30_000, 0], ['752000', 0, 30_000]])
    const premises = (label: string, completed: string, subjectToVat: boolean) => ({
      companyId: lessor.companyId, label, street: '1 rue du Port', postalCode: '69002', city: 'Lyon', occupancy: 'owned', startOn: new Date('2015-01-01T00:00:00Z'),
      realEstate: { right: 'owner', ownBusinessUse: false, letting: { buildingCompletedOn: completed, subjectToVat, incomeAccountCode: subjectToVat ? '706' : '752' } },
    })
    await prisma.premises.create({ data: premises('Entrepôt', '1990-06-30', false) })
    // A recent building under VAT: outside the contribution
    await prisma.premises.create({ data: premises('Bureaux neufs', '2020-06-30', true) })
    const { view } = await load.buildCorporateTax(lessor.companyId, { fiscalYearId: lessor.fiscalYearId }, { now: NOW })
    expect(view.rentalIncome).toMatchObject({ from: 'premises', cents: k(30_000) })
    expect(view.rentalIncome?.premises?.lines.map((l) => [l.label, l.rentCents, l.scope?.liable])).toEqual([
      ['Entrepôt', k(30_000), true],
      ['Bureaux neufs', k(0), false],
    ])
    // The base feeds the 2572-SD (IV-A02: 2,5 % of 30 000 €) and line B01 of the last acompte of 2027
    expect(view.balance?.form?.lines.find((l) => l.code === 'IV-A02')?.euros).toBe(750)
    expect(view.acomptes?.rentalContribution).toMatchObject({ rentsCents: k(30_000), payableCents: k(750) })
    // Rents typed on the worksheet win
    await record.saveCorporateTaxInputs(lessor.companyId, { fiscalYearId: lessor.fiscalYearId, manualLines: [{ id: 'r', kind: 'rental-income', label: 'Loyers', amountCents: k(10_000) }] }, { now: NOW })
    const { view: typed } = await load.buildCorporateTax(lessor.companyId, { fiscalYearId: lessor.fiscalYearId }, { now: NOW })
    expect(typed.rentalIncome).toMatchObject({ from: 'typed', cents: k(10_000) })
  })

  it('fills the 2039-SD box by box on the page, the PDF and the CSV of a deficit carried back (CGI art. 220 quinquies)', async () => {
    const loss = await seedBooks(prisma, svc, { siren: '960000108', slug: 'is-carryback' })
    await prisma.company.update({ where: { id: loss.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate: new Date('2018-01-01T00:00:00Z') } })
    await addAccounts(loss, loss.fiscalYearId, IS_ACCOUNTS)
    await book(loss, 'AC', '2026-04-10', 'Achats', [['6064', 30_000, 0], ['512000', 0, 30_000]])
    // 2025 filed: 40 000 € at 15 %
    await prisma.corporateTaxReturn.create({ data: { companyId: loss.companyId, fiscalYearId: loss.closedFiscalYearId, deficitsOpening: 0, filedOn: new Date('2026-05-05T00:00:00Z'), resultBeforeDeficits: 40_000, deficitsImputed: 0, corporateTax: 6_000, reducedRate: true } })
    await record.saveCorporateTaxInputs(loss.companyId, { fiscalYearId: loss.fiscalYearId, manualLines: [{ id: 'cb', kind: 'carry-back', label: 'Report en arrière', amountCents: k(30_000) }] }, { now: NOW })
    const { view } = await load.buildCorporateTax(loss.companyId, { fiscalYearId: loss.fiscalYearId }, { now: NOW })
    const form = view.carryBackForm!
    expect(form.columns.find((l) => l.line === '2')).toMatchObject({ normal: 0, reduced: 40_000 })
    expect(form.columns.find((l) => l.line === '13')).toMatchObject({ normal: 0, reduced: 30_000 })
    expect(form.boxes.map((b) => [b.line, b.euros])).toEqual([['15', 30_000], ['16', 30_000], ['17', 30_000], ['18', 0], ['19', 4_500], ['20', 0]])
    const exporter = await import('../export-corporate-tax.service')
    const csv = await exporter.exportCorporateTax(loss.companyId, { fiscalYearId: loss.fiscalYearId, format: 'csv' }, { now: NOW })
    const text = String(csv.content)
    expect(text).toContain('Taux de 25\u202f% (€)')
    expect(text).toMatch(/Créance \(ligne 13 x taux de la colonne\);0;4500/)
    expect(text).toMatch(/19;Montant de la créance \(total des lignes 14\);4500/)
    const pdf = await exporter.exportCorporateTax(loss.companyId, { fiscalYearId: loss.fiscalYearId, format: 'pdf' }, { now: NOW })
    expect(Buffer.from(pdf.content as Uint8Array).subarray(0, 4).toString()).toBe('%PDF')
  })

  it('closes the last exercice on the cessation and dates its return sixty days later (CGI art. 201, 1 and 3)', async () => {
    const ceasing = await seedBooks(prisma, svc, { siren: '960000109', slug: 'is-ceasing' })
    await prisma.company.update({ where: { id: ceasing.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate: new Date('2018-01-01T00:00:00Z'), vatActivityEndedOn: new Date('2026-06-30T00:00:00Z'), cessationKind: 'closure' } })
    await addAccounts(ceasing, ceasing.fiscalYearId, IS_ACCOUNTS)
    await book(ceasing, 'BQ', '2026-03-10', 'Ventes', [['512000', 20_000, 0], ['706000', 0, 20_000]])
    const { view } = await load.buildCorporateTax(ceasing.companyId, { fiscalYearId: ceasing.fiscalYearId }, { now: NOW })
    // The exercice still runs to 31 December: blocking, it must close on 30 June
    expect(view.checks.find((c) => c.id === 'cessation')).toMatchObject({ severity: 'blocking', link: { page: 'fiscal-years' } })
    expect(view.reliable).toBe(false)
    await prisma.fiscalYear.update({ where: { id: ceasing.fiscalYearId }, data: { endDate: new Date('2026-06-30T00:00:00Z') } })
    const { view: short } = await load.buildCorporateTax(ceasing.companyId, { fiscalYearId: ceasing.fiscalYearId }, { now: NOW })
    expect(short.checks.find((c) => c.id === 'cessation')?.severity).toBe('warning')
    expect(short.liasse?.legalDate).toBe('2026-08-29')
    await expect(prisma.company.update({ where: { id: ceasing.companyId }, data: { cessationKind: 'bankruptcy' } })).rejects.toThrow()
  })

  it('deducts the dividends of a subsidiary held at 60 %, read with the user’s own access', async () => {
    const sub = await prisma.company.create({ data: { name: 'Filiale Lumen', slug: 'filiale-lumen', siren: '960000199' } })
    await prisma.shareholder.create({ data: { companyId: sub.id, type: 'LEGAL', companyShareholderId: books.companyId, sharePercentage: 60 } })
    await seedMembership(prisma, USERS.owner.id, sub.id, 'viewer')
    await book(books, 'BQ', '2026-07-01', 'Dividendes Filiale Lumen', [['512000', 10_000, 0], ['761', 0, 10_000]])

    const response = await call('owner', routes.view.GET, 'GET', `${base()}?fiscalYearId=${books.fiscalYearId}`)
    expect(response.status).toBe(200)
    const view = (await response.json()) as CorporateTaxView
    expect(lineOf(view, 'group-dividends')).toMatchObject({ kind: 'deduction', amountCents: k(10_000), formLine: '350' })
    expect(lineOf(view, 'group-quote-part')).toMatchObject({ kind: 'reintegration', amountCents: k(500), formLine: '330' })
    expect(view.parentSubsidiary.map((p) => [p.name, p.stakeBp])).toEqual([['Filiale Lumen', 6_000]])
    expect(view.computation?.taxableProfitCents).toBe(k(149_500))
    // Without a group access (the simple home), the dividends stay taxable and are flagged
    const { view: alone } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })
    expect(alone.computation?.taxableProfitCents).toBe(k(159_000))
    expect(alone.checks.find((x) => x.id === 'dividends')?.severity).toBe('warning')
  })

  describe('routes', () => {
    it('reads the worksheet for every member, 404 outside the company, 401 without a session', async () => {
      for (const who of ['owner', 'accountant', 'viewer'] as const) {
        const response = await call(who, routes.view.GET, 'GET', `${base()}?fiscalYearId=${books.fiscalYearId}`)
        expect(response.status, who).toBe(200)
        expect(((await response.json()) as CorporateTaxView).fiscalYear?.year).toBe(2026)
      }
      expect((await call('outsider', routes.view.GET, 'GET', base())).status).toBe(404)
      expect((await call('anonymous', routes.view.GET, 'GET', base())).status).toBe(401)
      expect((await call('owner', routes.view.GET, 'GET', `${base()}?deadline=tva-ca3:2026-09`)).status).toBe(400)
      expect((await call('owner', routes.view.GET, 'GET', `${base()}?fiscalYearId=unknown`)).status).toBe(404)
    })

    it('exports the worksheet as CSV and PDF (reports:export)', async () => {
      const csv = await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?fiscalYearId=${books.fiscalYearId}&format=csv`)
      expect(csv.status).toBe(200)
      expect(csv.headers.get('content-disposition')).toContain('IS_2026_is_a.csv')
      const bytes = Buffer.from(await csv.arrayBuffer())
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
      const text = bytes.toString('utf8')
      expect(text).toContain('Taux réduit de 15\u202f%')
      expect(text).toContain('Pénalités, amendes fiscales et pénales')
      const pdf = await call('owner', routes.exportFile.GET, 'GET', `${base()}/export?fiscalYearId=${books.fiscalYearId}&format=pdf`)
      expect(pdf.status).toBe(200)
      expect(pdf.headers.get('content-type')).toBe('application/pdf')
      expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF')
      expect((await call('viewer', routes.exportFile.GET, 'GET', `${base()}/export?format=csv`)).status).toBe(403)
    })

    it('saves the inputs for entries:create only, with French messages', async () => {
      const body = { fiscalYearId: books.fiscalYearId, manualLines: [{ id: 'l1', kind: 'reintegration', label: 'Dépenses somptuaires', amountCents: k(2_000) }] }
      expect((await call('viewer', routes.inputs.PUT, 'PUT', `${base()}/inputs`, body)).status).toBe(403)
      const saved = await call('accountant', routes.inputs.PUT, 'PUT', `${base()}/inputs`, body)
      expect(saved.status).toBe(200)
      const negative = await call('accountant', routes.inputs.PUT, 'PUT', `${base()}/inputs`, { fiscalYearId: books.fiscalYearId, deficitsOpeningCents: -1 })
      expect(negative.status).toBe(400)
      expect(((await negative.json()) as { error: string }).error).toContain('ne peuvent pas être négatifs')
      const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })
      expect(lineOf(view, 'manual-l1')).toMatchObject({ origin: 'manual', amountCents: k(2_000) })
      // The inputs the books cannot give: titres de participation (CGI art. 219, I, a quinquies), mécénat (art. 238 bis).
      const typed = {
        fiscalYearId: books.fiscalYearId,
        manualLines: [
          { id: 'g1', kind: 'participation-gain', label: 'Cession Filiale Azur', amountCents: k(10_000) },
          { id: 'p1', kind: 'patronage', label: 'Don à une association', amountCents: k(1_000) },
          { id: 'w1', kind: 'debt-waiver', label: 'Abandon en conciliation', amountCents: k(50_000) },
        ],
      }
      expect((await call('accountant', routes.inputs.PUT, 'PUT', `${base()}/inputs`, typed)).status).toBe(200)
      expect((await call('accountant', routes.inputs.PUT, 'PUT', `${base()}/inputs`, { fiscalYearId: books.fiscalYearId, manualLines: [{ id: 'x', kind: 'unknown', label: 'x', amountCents: 1 }] })).status).toBe(400)
      const after = (await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })).view
      expect(lineOf(after, 'participation-net-gain')).toMatchObject({ kind: 'deduction', amountCents: k(10_000) })
      expect(lineOf(after, 'participation-cost-share')).toMatchObject({ kind: 'reintegration', amountCents: k(1_200) })
      expect(lineOf(after, 'patronage-gifts')).toMatchObject({ kind: 'reintegration', amountCents: k(1_000) })
      expect(after.participation).toMatchObject({ grossGainsCents: k(10_000), costShareCents: k(1_200) })
      expect(after.patronage).toMatchObject({ giftsCents: k(1_000), reductionCents: k(600) })
      expect(after.computation?.deficits.waiversCents).toBe(k(50_000))
      expect(after.checks.map((c) => c.id)).toContain('patronage')
      expect(after.balance?.form?.lines.find((l) => l.code === 'II-B22')?.euros).toBe(600)
      // Back to the single line the tests after this one read.
      expect((await call('accountant', routes.inputs.PUT, 'PUT', `${base()}/inputs`, body)).status).toBe(200)
    })

    it('records and removes a filing', async () => {
      const filing = { fiscalYearId: books.closedFiscalYearId, filedOn: '2026-05-05', resultBeforeDeficitsCents: k(40_000), deficitsImputedCents: 0, corporateTaxCents: k(6_000), reducedRate: true }
      expect((await call('viewer', routes.filing.PUT, 'PUT', `${base()}/filing`, filing)).status).toBe(403)
      expect((await call('accountant', routes.filing.PUT, 'PUT', `${base()}/filing`, filing)).status).toBe(200)
      expect((await call('accountant', routes.filing.DELETE, 'DELETE', `${base()}/filing?fiscalYearId=${books.closedFiscalYearId}`)).status).toBe(200)
      expect((await call('accountant', routes.filing.DELETE, 'DELETE', `${base()}/filing?fiscalYearId=${books.closedFiscalYearId}`)).status).toBe(404)
    })

    it('prepares the drafts for entries:create only', async () => {
      expect((await call('viewer', routes.entries.POST, 'POST', `${base()}/entries`, { kind: 'acompte', fiscalYearId: books.fiscalYearId, number: 3 })).status).toBe(403)
      const created = await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { kind: 'acompte', fiscalYearId: books.fiscalYearId, number: 3 })
      expect(created.status).toBe(201)
      expect(((await created.json()) as CorporateTaxEntryResult).reference).toBe('IS-AC-2027-3')
      const again = await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { kind: 'acompte', fiscalYearId: books.fiscalYearId, number: 3 })
      expect(again.status).toBe(200)
      expect((await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { kind: 'other', fiscalYearId: books.fiscalYearId })).status).toBe(400)
    })

    it('refuses rows the database forbids, whatever the code path', async () => {
      // Filed amounts set without a date
      await expect(prisma.corporateTaxReturn.create({ data: { companyId: small.companyId, fiscalYearId: small.closedFiscalYearId, corporateTax: 10 } })).rejects.toThrow()
      // Negative deficits
      await expect(prisma.corporateTaxReturn.create({ data: { companyId: small.companyId, fiscalYearId: small.closedFiscalYearId, deficitsOpening: -1 } })).rejects.toThrow()
      // A fiscal year of another company
      await expect(prisma.corporateTaxReturn.create({ data: { companyId: small.companyId, fiscalYearId: books.fiscalYearId } })).rejects.toThrow()
    })
  })
})
