/**
 * The declaration of fees (DAS2) against PostgreSQL (session mocked, roles
 * from member rows; skipped without the server). A SASU at the IS on
 * 10 February 2027 (clock faked), payments of 2026:
 * - Cabinet Leroy, lawyer (F00002, SIRET and address on its tiers record):
 *   invoice of 2 500 € HT, 3 000 € TTC on 1 February, paid on 1 March:
 *   3 000 € of fees, more than the 2 400 € of BOI-BIC-DECLA-30-70-20 § 140;
 * - Expert Petit (F00003): 1 000 € of fees, paid: under the threshold;
 * - a notary paid straight from the bank on 622600: no beneficiary;
 * - Papeterie Durand (F00001): supplies, not a fee supplier.
 * Routes for every role, the profession entered, a supplier left out, the
 * PDF and the CSV, the facts of the deadlines. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('fees_return')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import { liasseLegalDate } from '@/lib/deadlines/engine'
import type { FeesReturnView } from '../load-fees-return.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: { view: Record<'GET', Handler>; exportFile: Record<'GET', Handler>; beneficiary: Record<'PUT', Handler> }

const USERS = {
  owner: { id: 'u-das2-owner', email: 'owner@das2.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-das2-accountant', email: 'compta@das2.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-das2-viewer', email: 'viewer@das2.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-das2-outsider', email: 'other@das2.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2027-02-10T09:00:00Z')

let books: Books
let other: Books
let lawyerId: string

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: companyId, ...params }) },
  )
}

const base = (companyId = books.companyId) => `/api/companies/${companyId}/fees-return`

async function view(who: Who = 'viewer', query = ''): Promise<FeesReturnView> {
  const response = await call(who, routes.view.GET, 'GET', `${base()}${query}`)
  expect(response.status).toBe(200)
  return (await response.json()) as FeesReturnView
}

describe.skipIf(!available)('declaration of fees, DAS2 (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('fees_return')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      view: (await import('@/app/api/companies/[id]/fees-return/route')) as unknown as typeof routes.view,
      exportFile: (await import('@/app/api/companies/[id]/fees-return/export/route')) as unknown as typeof routes.exportFile,
      beneficiary: (await import('@/app/api/companies/[id]/fees-return/beneficiaries/[tiersId]/route')) as unknown as typeof routes.beneficiary,
    }
    books = await seedBooks(prisma, svc, { siren: '980000401', slug: 'das2-a' })
    other = await seedBooks(prisma, svc, { siren: '980000402', slug: 'das2-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'simplified' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) {
      await seedMembership(prisma, USERS[who].id, books.companyId, role)
    }
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')

    const address = await prisma.address.create({ data: { companyId: books.companyId, street: '12 rue de la Paix', postalCode: '75002', city: 'Paris' } })
    lawyerId = (await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'SUPPLIER', name: 'Cabinet Leroy', auxiliaryAccountNumber: 'F00002', siret: '73282932000074', addressId: address.id } })).id
    await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'SUPPLIER', name: 'Expert Petit', auxiliaryAccountNumber: 'F00003' } })
    const fees = await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '622600', label: 'Honoraires' } })
    const a = books.accounts
    const entry = (journal: string, date: string, description: string, lines: Array<{ accountId: string; debit: string; credit: string; auxiliaryAccountNumber?: string }>) =>
      svc.createEntry({ companyId: books.companyId, journalId: books.journals[journal], date, description, status: 'validated', lines })
    // The lawyer: 2 500 € HT + 500 € of VAT, paid
    await entry('AC', '2026-02-01', 'Facture Cabinet Leroy', [
      { accountId: fees.id, debit: '2500.00', credit: '0' },
      { accountId: a['445660'], debit: '500.00', credit: '0' },
      { accountId: a['401000'], debit: '0', credit: '3000.00', auxiliaryAccountNumber: 'F00002' },
    ])
    await books.payment('supplier', '2026-03-01', '3000.00', { aux: 'F00002' })
    // The expert: 1 000 €, paid
    await entry('AC', '2026-04-01', 'Facture Expert Petit', [
      { accountId: fees.id, debit: '1000.00', credit: '0' },
      { accountId: a['401000'], debit: '0', credit: '1000.00', auxiliaryAccountNumber: 'F00003' },
    ])
    await books.payment('supplier', '2026-04-20', '1000.00', { aux: 'F00003' })
    // A notary paid from the bank, no supplier account
    await entry('BQ', '2026-05-10', 'Honoraires notaire', [
      { accountId: fees.id, debit: '600.00', credit: '0' },
      { accountId: a['512000'], debit: '0', credit: '600.00' },
    ])
    // Supplies, paid
    await entry('AC', '2026-06-01', 'Fournitures', [
      { accountId: a['6064'], debit: '5000.00', credit: '0' },
      { accountId: a['401000'], debit: '0', credit: '5000.00', auxiliaryAccountNumber: 'F00001' },
    ])
    await books.payment('supplier', '2026-06-10', '5000.00', { aux: 'F00001' })
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads the DAS2 of the previous year for every role of the company', async () => {
    expect((await call('anonymous', routes.view.GET, 'GET', base())).status).toBe(401)
    expect((await call('outsider', routes.view.GET, 'GET', base())).status).toBe(404)
    expect((await call('viewer', routes.view.GET, 'GET', `${base()}?year=1990`)).status).toBe(400)
    const v = await view()
    expect(v.year).toBe(2026)
    expect(v.corporateTax).toBe(true)
    expect(v.threshold?.amountCents).toBe(240_000)
    // With the results return of the exercice closed on 31 December 2026
    expect(v.due).toMatchObject({ date: liasseLegalDate('2026-12-31'), withResultsReturn: true })
    expect(v.beneficiaries.map((b) => [b.auxiliary, b.name, b.totalCents, b.aboveThreshold, b.declared])).toEqual([
      ['F00002', 'Cabinet Leroy', 300_000, true, true],
      ['F00003', 'Expert Petit', 100_000, false, false],
    ])
    const lawyer = v.beneficiaries[0]
    expect(lawyer.amounts.fees).toBe(300_000)
    expect(lawyer.tiers).toMatchObject({ id: lawyerId, siret: '73282932000074', address: '12 rue de la Paix, 75002 Paris', profession: null, excluded: false })
    expect(lawyer.missing).toEqual(['Profession ou qualité du bénéficiaire'])
    expect(v.declaredCount).toBe(1)
    expect(v.totals).toMatchObject({ fees: 300_000, all: 300_000 })
    expect(v.unidentified).toEqual([expect.objectContaining({ date: '2026-05-10', description: 'Honoraires notaire', totalCents: 60_000 })])
    expect(v.warnings.join(' ')).toMatch(/sans compte fournisseur/)
    expect(v.fines).toMatchObject({ paperPerBeneficiaryCents: 1_500, undeclaredRateBp: 5_000 })
    // The columns in the words of CGI art. 240, 1 and 1 bis (feesReturnAmounts), the form-only ones provisional
    expect(v.natures.map((n) => n.label)).toEqual(['Honoraires occasionnels ou non et vacations', 'Commissions', 'Courtages', 'Ristournes commerciales ou autres', 'Jetons de présence', 'Droits d’auteur', 'Droits d’inventeur', 'Autres rémunérations', 'Indemnités ou remboursements pour frais', 'Valeur réelle des avantages en nature'])
    // Nothing paid in 2025
    expect((await view('viewer', '?year=2025')).beneficiaries).toEqual([])
  })

  it('saves the profession of a beneficiary and leaves a supplier out, for the roles that write', async () => {
    const path = `${base()}/beneficiaries/${lawyerId}`
    expect((await call('viewer', routes.beneficiary.PUT, 'PUT', path, { profession: 'Avocat' }, { tiersId: lawyerId })).status).toBe(403)
    // A tiers of another company
    const foreign = await prisma.tiers.findFirstOrThrow({ where: { companyId: other.companyId }, select: { id: true } })
    expect((await call('accountant', routes.beneficiary.PUT, 'PUT', `${base()}/beneficiaries/${foreign.id}`, { profession: 'Avocat' }, { tiersId: foreign.id })).status).toBe(404)
    for (let i = 0; i < 2; i++) expect((await call('accountant', routes.beneficiary.PUT, 'PUT', path, { profession: 'Avocat' }, { tiersId: lawyerId })).status).toBe(200)
    let lawyer = (await view()).beneficiaries[0]
    expect(lawyer.tiers?.profession).toBe('Avocat')
    expect(lawyer.missing).toEqual([])
    // Left out: not declared, the profession kept
    expect((await call('owner', routes.beneficiary.PUT, 'PUT', path, { excluded: true, note: 'Test' }, { tiersId: lawyerId })).status).toBe(200)
    lawyer = (await view()).beneficiaries[0]
    expect(lawyer).toMatchObject({ declared: false, tiers: { profession: 'Avocat', excluded: true, note: 'Test' } })
    expect((await call('owner', routes.beneficiary.PUT, 'PUT', path, { excluded: false, note: null }, { tiersId: lawyerId })).status).toBe(200)
    expect(await prisma.feesReturnBeneficiary.count({ where: { companyId: books.companyId } })).toBe(1)
  })

  it('exports the PDF worksheet and the CSV of the online form, never for a viewer', async () => {
    const pdfPath = `${base()}/export?year=2026&format=pdf`
    expect((await call('viewer', routes.exportFile.GET, 'GET', pdfPath)).status).toBe(403)
    expect((await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?year=2026&format=xml`)).status).toBe(400)
    const pdf = await call('accountant', routes.exportFile.GET, 'GET', pdfPath)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    const text = ((await pdfTextLines(new Uint8Array(await pdf.arrayBuffer()))) ?? []).join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('Déclaration des honoraires, commissions et droits d’auteur versés en 2026 (DAS2)')
    expect(text).toContain('Cabinet Leroy')
    expect(text).toContain('SIRET 73282932000074')
    const csv = await call('owner', routes.exportFile.GET, 'GET', `${base()}/export?year=2026&format=csv`)
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-disposition')).toContain('DAS2_2026_')
    const rows = (await csv.text()).replace(/^﻿/, '').trim().split(/\r?\n/)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain('Profession ou qualité')
    expect(rows[1]).toContain('Cabinet Leroy')
    expect(rows[1]).toContain('Avocat')
    expect(rows[1]).toContain('3000,00')
  })

  it('tells the deadlines the years with a supplier billed above the threshold', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.settings.das2).toBe(false)
    expect(context.feesReturnYears).toEqual([2026])
    const das2 = computeDeadlines({ ...context, from: '2027-01-01', to: '2027-12-31' }).find((d) => d.id === 'das2:2026')
    expect(das2).toMatchObject({ form: 'DAS2', date: liasseLegalDate('2026-12-31') })
  })
})
