/**
 * The legal identity mentions against PostgreSQL (session mocked, roles from
 * member rows; skipped without the server). A SASU at the réel normal, seat
 * in Paris, capital 1 000 €, without the city of its greffe at first:
 * - the Mentions légales route lists the missing city, by role;
 * - its sales invoice exports with the warning FR-MENTIONS-SOCIETE, and the
 *   readiness of the e-invoicing page shows the check;
 * - once the city is saved (PATCH of the company, settings:update), the
 *   mentions are complete, the e-invoice carries "SAS au capital de
 *   1 000 €, 930 000 120 RCS Paris" in BT-33 and so do the annual accounts.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('legal_mentions')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { LegalMentionsView } from '../load-legal-mentions.service'
import type { EInvoicingView } from '@/lib/e-invoicing/load-e-invoicing.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { mentions: Record<'GET', Handler>; company: Record<'PATCH', Handler>; eInvoice: Record<'GET', Handler>; eInvoicing: Record<'GET', Handler> }

const USERS = {
  owner: { id: 'u-mnt-owner', email: 'owner@mnt.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-mnt-viewer', email: 'viewer@mnt.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-mnt-outsider', email: 'other@mnt.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NB = ' '
const SIREN = '930000120'
let books: Books
let other: Books
let invoiceId = ''

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve(params) },
  )
}

const mentions = async (who: Who = 'viewer') => call(who, routes.mentions.GET, 'GET', `/api/companies/${books.companyId}/legal-mentions`, undefined, { id: books.companyId })

describe.skipIf(!available)('legal mentions (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('legal_mentions')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      mentions: (await import('@/app/api/companies/[id]/legal-mentions/route')) as unknown as typeof routes.mentions,
      company: (await import('@/app/api/companies/[id]/route')) as unknown as typeof routes.company,
      eInvoice: (await import('@/app/api/invoices/[id]/e-invoice/route')) as unknown as typeof routes.eInvoice,
      eInvoicing: (await import('@/app/api/companies/[id]/e-invoicing/route')) as unknown as typeof routes.eInvoicing,
    }
    books = await seedBooks(prisma, svc, { siren: SIREN, slug: 'mnt-seller' })
    other = await seedBooks(prisma, svc, { siren: '930000104', slug: 'mnt-other' })
    const seat = await prisma.address.create({ data: { companyId: books.companyId, street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', country: 'FR' } })
    await prisma.company.update({ where: { id: books.companyId }, data: { name: 'Atelier Martin', legalType: 'SASU', shareCapital: 1000, vatNumber: 'FR42930000120', vatRegime: 'normal', headquartersAddressId: seat.id } })
    await seedMembership(prisma, USERS.owner.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')

    const customerAddress = await prisma.address.create({ data: { companyId: books.companyId, street: '8 quai des Chartrons', postalCode: '33000', city: 'Bordeaux', country: 'FR' } })
    await prisma.tiers.update({ where: { id: books.customerId }, data: { name: 'Papeterie Durand', siren: '930000104', vatNumber: 'FR91930000104', addressId: customerAddress.id } })
    invoiceId = (
      await prisma.invoice.create({
        data: {
          companyId: books.companyId,
          direction: 'SALE',
          tiersId: books.customerId,
          number: 'F-1',
          issueDate: new Date('2026-09-15T00:00:00Z'),
          dueDate: new Date('2026-10-15T00:00:00Z'),
          totalExclTax: 1000,
          totalVat: 200,
          totalInclTax: 1200,
          lines: { create: [{ position: 1, label: 'Conseil', quantity: 1, unitPrice: 1000, vatRateBp: 2000, totalExclTax: 1000, nature: 'SERVICES', accountCode: '706000' }] },
          vatBreakdown: { create: [{ vatRateBp: 2000, baseAmount: 1000, vatAmount: 200 }] },
        },
      })
    ).id
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('reads the mentions by role and lists the missing city of the greffe (C. com. R123-237, 2°)', async () => {
    expect((await mentions('anonymous')).status).toBe(401)
    expect((await mentions('outsider')).status).toBe(404)
    const response = await mentions('viewer')
    expect(response.status).toBe(200)
    const view = (await response.json()) as LegalMentionsView
    expect(view.complete).toBe(false)
    expect(view.missing.map((m) => m.field)).toEqual(['rcsCity'])
    expect(view.warning).toBe(`Mentions légales incomplètes${NB}: renseignez la ville du greffe d’immatriculation (RCS).`)
    expect(view.legalInfo).toBe(`SAS au capital de 1${NB}000${NB}€, SIREN 930 000 120`)
    expect(view.qontoInvoicing).toBe(false)
  })

  it('exports the e-invoice with a warning while the identity is incomplete, and shows the readiness check', async () => {
    const { checkEInvoice } = await import('@/lib/e-invoicing/export-e-invoice.service')
    const checked = await checkEInvoice(books.companyId, invoiceId)
    expect(checked.ready).toBe(true)
    expect(checked.issues).toContainEqual({ rule: 'FR-MENTIONS-SOCIETE', severity: 'warning', message: `Mentions de la société incomplètes (C. com. art. R123-237 et R123-238)${NB}: renseignez la ville du greffe d’immatriculation (RCS) dans Mentions légales.` })
    const exported = await call('owner', routes.eInvoice.GET, 'GET', `/api/invoices/${invoiceId}/e-invoice?format=cii`, undefined, { id: invoiceId })
    expect(exported.status).toBe(200)
    const view = (await (await call('viewer', routes.eInvoicing.GET, 'GET', `/api/companies/${books.companyId}/e-invoicing`, undefined, { id: books.companyId })).json()) as EInvoicingView
    expect(view.checks.find((c) => c.id === 'legal-mentions')).toMatchObject({ ok: false, action: 'Renseignez la ville du greffe d’immatriculation (RCS) dans Mentions légales.' })
  })

  it('saves the city of the greffe with the company (settings:update), then every document carries the full identity', async () => {
    const path = `/api/companies/${books.companyId}`
    expect((await call('viewer', routes.company.PATCH, 'PATCH', path, { rcsCity: 'Paris' }, { id: books.companyId })).status).toBe(403)
    expect((await call('owner', routes.company.PATCH, 'PATCH', path, { rcsCity: '  Paris ' }, { id: books.companyId })).status).toBe(200)
    expect((await prisma.company.findUniqueOrThrow({ where: { id: books.companyId }, select: { rcsCity: true } })).rcsCity).toBe('Paris')

    const view = (await (await mentions()).json()) as LegalMentionsView
    const identity = `SAS au capital de 1${NB}000${NB}€, 930 000 120 RCS Paris`
    expect(view).toMatchObject({ complete: true, warning: null, missing: [], registry: 'RCS Paris', seat: '1 rue de la Paix, 75002 Paris', legalInfo: identity })

    // The e-invoice: BT-33 of the seller (CII), no warning left
    const { checkEInvoice } = await import('@/lib/e-invoicing/export-e-invoice.service')
    expect((await checkEInvoice(books.companyId, invoiceId)).issues.map((i) => i.rule)).not.toContain('FR-MENTIONS-SOCIETE')
    const cii = await (await call('owner', routes.eInvoice.GET, 'GET', `/api/invoices/${invoiceId}/e-invoice?format=cii`, undefined, { id: invoiceId })).text()
    expect(cii).toContain(`<ram:Description>${identity}</ram:Description>`)
    const facturx = await call('owner', routes.eInvoice.GET, 'GET', `/api/invoices/${invoiceId}/e-invoice?format=factur-x`, undefined, { id: invoiceId })
    expect(facturx.status).toBe(200)

    // The annual accounts
    const { generateBalanceSheetPDFData } = await import('@/lib/pdf/generate-balance-sheet-pdf-data.service')
    const { generateIncomeStatementPDFData } = await import('@/lib/pdf/generate-income-statement-pdf-data.service')
    expect((await generateBalanceSheetPDFData(books.companyId, books.fiscalYearId)).company.identity).toBe(identity)
    expect((await generateIncomeStatementPDFData(books.companyId, books.fiscalYearId)).company.identity).toBe(identity)
  })
})
