/**
 * The e-invoicing reform against PostgreSQL (session mocked, roles from
 * member rows; skipped without the server). A SASU at the réel normal on
 * 5 October 2026 (clock faked), selling in September 2026:
 * - F-1 to a French business (SIREN, address in Bordeaux): consulting
 *   1 000 € at 20 % and a book 100 € at 5,5 %, delivered in Lyon, paid
 *   600 € on 20 September;
 * - F-2 to a consumer: 200 € of services at 20 %, paid 240 € on 12 September;
 * - F-3 to a German business: 500 € of services at 0 % (autoliquidation);
 * - F-4 to a French customer known by its VAT number only (no SIREN).
 * The e-invoice of F-1 (Factur-X, CII, UBL) reads back through the
 * reception parser and imports at the customer as a purchase; F-4 is
 * refused (SIREN of the customer); the statuses, the derived encaissée,
 * the e-reporting data by decade and by month, the readiness and its
 * settings, the platform test double (deposit, statuses, inbox), rights
 * by role and company. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('e_invoicing')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/storage', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage')>()), configuredStorageDriver: () => 'postgres' }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { parseEInvoice } from '@/lib/invoices/e-invoice/parse-e-invoice'
import type { EInvoicingView } from '../load-e-invoicing.service'
import type { EReport } from '../e-reporting'
import type { StatusEventView } from '../lifecycle.service'
import { TestPlatform } from '../platform/test-double'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  readiness: Record<'GET' | 'PUT', Handler>
  eReporting: Record<'GET', Handler>
  eReportingExport: Record<'GET', Handler>
  eInvoice: Record<'GET', Handler>
  statuses: Record<'GET' | 'POST', Handler>
  status: Record<'DELETE', Handler>
}

const USERS = {
  owner: { id: 'u-einv-owner', email: 'owner@einv.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-einv-accountant', email: 'compta@einv.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-einv-viewer', email: 'viewer@einv.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-einv-outsider', email: 'other@einv.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')
/** Fictitious SIREN with a valid key (lib/invoices/e-invoice/__tests__/fixtures.ts). */
const SELLER_SIREN = '930000120'
const BUYER_SIREN = '930000104'

let books: Books
let customerBooks: Books
const inv: Record<'f1' | 'f2' | 'f3' | 'f4' | 'purchase', string> = { f1: '', f2: '', f3: '', f4: '', purchase: '' }

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve(params) },
  )
}

const company = () => ({ id: books.companyId })
const base = () => `/api/companies/${books.companyId}/e-invoicing`

interface LineSeed {
  label: string
  quantity: number
  unitPrice: number
  vatRateBp: number
  nature: 'GOODS' | 'SERVICES'
}

async function sale(tiersId: string, number: string, day: string, lines: LineSeed[], extra: Record<string, unknown> = {}): Promise<string> {
  const byRate = new Map<number, { base: number; vat: number }>()
  for (const l of lines) {
    const row = byRate.get(l.vatRateBp) ?? { base: 0, vat: 0 }
    row.base += l.quantity * l.unitPrice
    byRate.set(l.vatRateBp, row)
  }
  for (const [rate, row] of byRate) row.vat = Math.round(row.base * rate) / 10_000
  const ht = [...byRate.values()].reduce((s, r) => s + r.base, 0)
  const vat = [...byRate.values()].reduce((s, r) => s + r.vat, 0)
  const created = await prisma.invoice.create({
    data: {
      companyId: books.companyId,
      direction: 'SALE',
      tiersId,
      number,
      issueDate: new Date(`${day}T00:00:00Z`),
      dueDate: new Date('2026-10-31T00:00:00Z'),
      totalExclTax: ht,
      totalVat: vat,
      totalInclTax: ht + vat,
      lines: { create: lines.map((l, i) => ({ position: i + 1, label: l.label, quantity: l.quantity, unitPrice: l.unitPrice, vatRateBp: l.vatRateBp, totalExclTax: l.quantity * l.unitPrice, nature: l.nature, accountCode: l.nature === 'GOODS' ? '707000' : '706000' })) },
      vatBreakdown: { create: [...byRate].map(([vatRateBp, r]) => ({ vatRateBp, baseAmount: r.base, vatAmount: r.vat })) },
      ...extra,
    },
  })
  return created.id
}

async function pay(invoiceId: string, day: string, amount: string) {
  const entryLineId = await books.payment('customer', day, amount)
  await prisma.invoicePayment.create({ data: { invoiceId, entryLineId, amount } })
}

describe.skipIf(!available)('e-invoicing (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('e_invoicing')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      readiness: (await import('@/app/api/companies/[id]/e-invoicing/route')) as unknown as typeof routes.readiness,
      eReporting: (await import('@/app/api/companies/[id]/e-invoicing/e-reporting/route')) as unknown as typeof routes.eReporting,
      eReportingExport: (await import('@/app/api/companies/[id]/e-invoicing/e-reporting/export/route')) as unknown as typeof routes.eReportingExport,
      eInvoice: (await import('@/app/api/invoices/[id]/e-invoice/route')) as unknown as typeof routes.eInvoice,
      statuses: (await import('@/app/api/invoices/[id]/e-invoice/statuses/route')) as unknown as typeof routes.statuses,
      status: (await import('@/app/api/invoices/[id]/e-invoice/statuses/[eventId]/route')) as unknown as typeof routes.status,
    }
    books = await seedBooks(prisma, svc, { siren: SELLER_SIREN, slug: 'einv-seller' })
    customerBooks = await seedBooks(prisma, svc, { siren: BUYER_SIREN, slug: 'einv-buyer' })
    const seat = await prisma.address.create({ data: { companyId: books.companyId, street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', country: 'FR' } })
    await prisma.company.update({
      where: { id: books.companyId },
      data: { name: 'Atelier Martin', legalType: 'SASU', shareCapital: 1000, vatNumber: 'FR42930000120', vatRegime: 'normal', headquartersAddressId: seat.id },
    })
    await prisma.company.update({ where: { id: customerBooks.companyId }, data: { name: 'Papeterie Durand', vatNumber: 'FR91930000104' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)
    await seedMembership(prisma, USERS.outsider.id, customerBooks.companyId, 'companyAdmin')

    const address = (street: string, postalCode: string, city: string, country = 'FR') => prisma.address.create({ data: { companyId: books.companyId, street, postalCode, city, country } })
    const durand = await prisma.tiers.update({
      where: { id: books.customerId },
      data: { name: 'Papeterie Durand', siren: BUYER_SIREN, vatNumber: 'FR91930000104', addressId: (await address('8 quai des Chartrons', '33000', 'Bordeaux')).id },
    })
    const consumer = await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'CUSTOMER', name: 'Jeanne Petit', auxiliaryAccountNumber: 'C00002', addressId: (await address('4 rue Neuve', '69002', 'Lyon')).id } })
    const german = await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'CUSTOMER', name: 'Müller GmbH', vatNumber: 'DE123456789', auxiliaryAccountNumber: 'C00003', addressId: (await address('Hauptstraße 1', '10115', 'Berlin', 'DE')).id } })
    const noSiren = await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'CUSTOMER', name: 'Client sans SIREN', vatNumber: 'FR91930000104', auxiliaryAccountNumber: 'C00004', addressId: (await address('2 place Bellecour', '69002', 'Lyon')).id } })

    inv.f1 = await sale(
      durand.id,
      'F-1',
      '2026-09-15',
      [
        { label: 'Conseil', quantity: 1, unitPrice: 1000, vatRateBp: 2000, nature: 'SERVICES' },
        { label: 'Livre', quantity: 1, unitPrice: 100, vatRateBp: 550, nature: 'GOODS' },
      ],
      { deliveryDate: new Date('2026-09-10T00:00:00Z'), deliveryAddress: { street: '3 rue du Dépôt', street2: null, postalCode: '69001', city: 'Lyon', country: 'FR' } },
    )
    inv.f2 = await sale(consumer.id, 'F-2', '2026-09-12', [{ label: 'Atelier', quantity: 1, unitPrice: 200, vatRateBp: 2000, nature: 'SERVICES' }])
    inv.f3 = await sale(german.id, 'F-3', '2026-09-25', [{ label: 'Audit', quantity: 1, unitPrice: 500, vatRateBp: 0, nature: 'SERVICES' }])
    inv.f4 = await sale(noSiren.id, 'F-4', '2026-09-28', [{ label: 'Conseil', quantity: 1, unitPrice: 100, vatRateBp: 2000, nature: 'SERVICES' }])
    inv.purchase = (
      await prisma.invoice.create({
        data: { companyId: books.companyId, direction: 'PURCHASE', tiersId: books.supplierId, number: 'A-1', issueDate: new Date('2026-09-02T00:00:00Z'), dueDate: new Date('2026-10-02T00:00:00Z'), totalExclTax: 10, totalVat: 2, totalInclTax: 12 },
      })
    ).id
    await pay(inv.f1, '2026-09-20', '600.00')
    await pay(inv.f2, '2026-09-12', '240.00')
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('gives the e-invoice of a sale in the three formats, read back as the same invoice', async () => {
    const path = (format: string) => `/api/invoices/${inv.f1}/e-invoice?format=${format}`
    expect((await call('anonymous', routes.eInvoice.GET, 'GET', path('cii'), undefined, { id: inv.f1 })).status).toBe(401)
    expect((await call('outsider', routes.eInvoice.GET, 'GET', path('cii'), undefined, { id: inv.f1 })).status).toBe(404)
    for (const format of ['factur-x', 'cii', 'ubl']) {
      const response = await call('accountant', routes.eInvoice.GET, 'GET', path(format), undefined, { id: inv.f1 })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe(format === 'factur-x' ? 'application/pdf' : 'application/xml')
      const bytes = new Uint8Array(await response.arrayBuffer())
      const parsed = parseEInvoice(bytes)
      expect(parsed.kind).toBe('ok')
      if (parsed.kind !== 'ok') continue
      expect(parsed.invoice.number).toBe('F-1')
      expect(parsed.invoice.seller).toMatchObject({ siren: SELLER_SIREN, vatNumber: 'FR42930000120' })
      expect(parsed.invoice.buyer).toMatchObject({ siren: BUYER_SIREN })
      expect(parsed.invoice.totals.totalInclTaxCents).toBe(130_550)
      expect(parsed.invoice.deliveryDate).toBe('2026-09-10')
      if (format === 'cii') {
        const xml = new TextDecoder().decode(bytes)
        // Mixed invoice M1 (8° bis), delivery address (7° bis), payment mentions
        expect(xml).toContain('<ram:ID>M1</ram:ID>')
        expect(xml).toMatch(/<ram:ShipToTradeParty>[\s\S]*Lyon/)
        expect(xml).toContain('<ram:SubjectCode>PMT</ram:SubjectCode>')
      }
    }
  })

  it('reads a sale as the EN 16931 model, with its frame, its delivery address and the seller mentions', async () => {
    const { loadOutboundInvoice, deliveryAddressOf } = await import('../load-document.service')
    const { document } = await loadOutboundInvoice(books.companyId, inv.f1)
    expect(document.billingFramework).toBe('M1')
    expect(document.deliveryAddress).toMatchObject({ postalCode: '69001', city: 'Lyon', country: 'FR' })
    expect(document.buyer).toMatchObject({ siren: BUYER_SIREN })
    expect(document.lines.map((l) => [l.category, l.rateBp])).toEqual([
      ['S', 2000],
      ['S', 550],
    ])
    expect(deliveryAddressOf({ street: ' ', city: 'Lyon' })).toBeNull()
    await expect(loadOutboundInvoice(customerBooks.companyId, inv.f1)).rejects.toThrow()
  })

  it('refuses the e-invoice of a French business customer without SIREN, and of a purchase', async () => {
    const missing = await call('accountant', routes.eInvoice.GET, 'GET', `/api/invoices/${inv.f4}/e-invoice?format=ubl`, undefined, { id: inv.f4 })
    expect(missing.status).toBe(400)
    const body = (await missing.json()) as { error: string; issues: Array<{ rule: string }> }
    expect(body.issues.map((i) => i.rule)).toContain('FR-SIREN-CLIENT')
    expect(body.error).toMatch(/SIREN du client/)
    const purchase = await call('accountant', routes.eInvoice.GET, 'GET', `/api/invoices/${inv.purchase}/e-invoice`, undefined, { id: inv.purchase })
    expect(purchase.status).toBe(400)
  })

  it('writes the autoliquidation of a service to a business of another member state', async () => {
    const response = await call('accountant', routes.eInvoice.GET, 'GET', `/api/invoices/${inv.f3}/e-invoice?format=cii`, undefined, { id: inv.f3 })
    expect(response.status).toBe(200)
    const xml = await response.text()
    expect(xml).toContain('<ram:CategoryCode>AE</ram:CategoryCode>')
    expect(xml).toContain('Autoliquidation')
  })

  it('imports the Factur-X at the customer as a purchase invoice (reception)', async () => {
    const { exportEInvoice } = await import('../export-e-invoice.service')
    const { importEInvoice } = await import('@/lib/invoices/import-e-invoice.service')
    const file = await exportEInvoice(books.companyId, inv.f1, 'factur-x')
    const imported = await importEInvoice(customerBooks.companyId, { bytes: file.content as Uint8Array, fileName: file.fileName })
    expect(imported.created).toBe(true)
    const row = await prisma.invoice.findUniqueOrThrow({ where: { id: imported.invoiceId }, select: { direction: true, number: true, totalInclTax: true, source: true } })
    expect(row).toMatchObject({ direction: 'PURCHASE', number: 'F-1', source: 'E_INVOICE' })
    expect(row.totalInclTax.toString()).toBe('1305.5')
  })

  it('lists the statuses with the encaissée derived from the receipts of services, and records the user’s', async () => {
    const path = `/api/invoices/${inv.f1}/e-invoice/statuses`
    const list = async () => ((await (await call('viewer', routes.statuses.GET, 'GET', path, undefined, { id: inv.f1 })).json()) as { statuses: StatusEventView[] }).statuses
    // 600 € paid on 1 305,50 €: the services part (1 200 € TTC of 1 305,50 €), 551,51 € and the cent left to the largest part (allocateCents)
    expect(await list()).toEqual([{ id: null, status: 'encaissee', label: 'Encaissée', occurredOn: '2026-09-20', source: 'kledg', reason: null, amountCents: 55_152 }])
    expect((await call('viewer', routes.statuses.POST, 'POST', path, { status: 'deposee', occurredOn: '2026-09-15' }, { id: inv.f1 })).status).toBe(403)
    expect((await call('accountant', routes.statuses.POST, 'POST', path, { status: 'refusee', occurredOn: '2026-09-16' }, { id: inv.f1 })).status).toBe(400)
    expect((await call('accountant', routes.statuses.POST, 'POST', path, { status: 'deposee', occurredOn: '2026-11-01' }, { id: inv.f1 })).status).toBe(400)
    const created = await call('accountant', routes.statuses.POST, 'POST', path, { status: 'refusee', occurredOn: '2026-09-16', reason: 'Prix erroné' }, { id: inv.f1 })
    expect(created.status).toBe(201)
    const event = (await created.json()) as StatusEventView
    expect((await list()).map((s) => s.status)).toEqual(['refusee', 'encaissee'])
    // A purchase never takes the seller's statuses
    expect((await call('accountant', routes.statuses.POST, 'POST', `/api/invoices/${inv.purchase}/e-invoice/statuses`, { status: 'encaissee', occurredOn: '2026-09-16', amountCents: 100 }, { id: inv.purchase })).status).toBe(400)
    const deleted = await call('accountant', routes.status.DELETE, 'DELETE', `${path}/${event.id}`, undefined, { id: inv.f1, eventId: event.id as string })
    expect(deleted.status).toBe(204)
    expect((await list()).map((s) => s.status)).toEqual(['encaissee'])
  })

  it('computes the e-reporting data by decade (réel normal monthly) and the receipts by month', async () => {
    const path = `${base()}/e-reporting?from=2026-09-01&to=2026-09-30`
    expect((await call('outsider', routes.eReporting.GET, 'GET', path, undefined, company())).status).toBe(404)
    const response = await call('viewer', routes.eReporting.GET, 'GET', path, undefined, company())
    expect(response.status).toBe(200)
    const report = (await response.json()) as EReport
    expect(report.regime).toBe('normal-monthly')
    expect(report.transactionPeriods.map((p) => [p.period.start, p.period.end, p.period.dueOn])).toEqual([
      ['2026-09-01', '2026-09-10', '2026-09-20'],
      ['2026-09-11', '2026-09-20', '2026-09-30'],
      ['2026-09-21', '2026-09-30', '2026-10-10'],
    ])
    // F-2 to the consumer in the second decade; F-1 and F-4 are e-invoiced, F-3 international in the third
    expect(report.transactionPeriods[1].transactions).toEqual([{ day: '2026-09-12', category: 'TPS1', vatRateBp: 2000, baseCents: 20_000, vatCents: 4_000, count: 1 }])
    expect(report.transactionPeriods[2].international.map((r) => [r.number, r.customerVatNumber, r.totalCents])).toEqual([['F-3', 'DE123456789', 50_000]])
    expect(report.paymentPeriods).toHaveLength(1)
    expect(report.paymentPeriods[0].payments.map((p) => [p.day, p.number, p.vatRateBp, p.amountCents])).toEqual([
      ['2026-09-12', 'F-2', 2000, 24_000],
      ['2026-09-20', 'F-1', 2000, 55_152],
    ])
    const csv = await call('accountant', routes.eReportingExport.GET, 'GET', `${base()}/e-reporting/export?from=2026-09-01&to=2026-09-30&format=csv`, undefined, company())
    expect(csv.status).toBe(200)
    const text = await csv.text()
    expect(text).toContain('10.3;2026-09-11;2026-09-20;2026-09-12;;;TPS1;20,00;200,00;40,00;;1')
    const json = await call('accountant', routes.eReportingExport.GET, 'GET', `${base()}/e-reporting/export?from=2026-09-01&to=2026-09-30`, undefined, company())
    const exported = (await json.json()) as { format: string; debitsOption: boolean; categories: Array<{ code: string; label: string }> }
    expect(exported.format).toBe('kledg-e-reporting/1')
    // 242 nonies M from eReportingTransactionData: the categories and whether the company opted for the debits
    expect(exported.debitsOption).toBe(false)
    expect(exported.categories.find((c) => c.code === 'TPS1')?.label).toBe('Prestations de services soumises à la taxe sur la valeur ajoutée')
    // No e-reporting before the texts (242 nonies M to P from 2026-07-29)
    expect((await call('viewer', routes.eReporting.GET, 'GET', `${base()}/e-reporting?from=2026-07-01&to=2026-07-28`, undefined, company())).status).toBe(400)
  })

  it('tells the obligations and their dates from the category, and saves the settings', async () => {
    const get = async () => (await (await call('viewer', routes.readiness.GET, 'GET', base(), undefined, company())).json()) as EInvoicingView
    let view = await get()
    // Reference year 2025 found, headcount unknown: counted as exceeding, the earliest dates
    expect(view.referenceYear?.end).toBe('2025-12-31')
    expect(view.category).toBe('ge')
    expect(view.calendar).toMatchObject({ receptionFrom: '2026-09-01', issuanceFrom: '2026-09-01' })
    expect(view.obligations.find((o) => o.id === 'reception')?.inForce).toBe(true)
    // The mentions in the words of 242 nonies A, I (Cgian2_242_nonies_a.mentionsAjoutees, Decret_2022_1299_3.datesDApplication, Loi_2022_1157_26.calendrierDeLaReforme of @kledg/law), the periodicity from eReportingSchedule
    expect(view.mentions.map((m) => m.paragraph)).toEqual(['1°', '7° bis', '8° bis', '11° bis'])
    expect(view.mentions.find((m) => m.id === 'debitsOption')?.label).toBe("Option pour le paiement de la taxe d'après les débits")
    expect(view.reporting.schedule).toMatchObject({ transactions: 'decade', payments: 'month' })
    // CGI ann. IV 41 septies C, D and G (eInvoiceFormats, Cgian4_41_septies_d.listeDesDonnees, Cgian4_41_septies_g.statutsDeTraitement, Cgian4_41_septies_g.auteurDuStatut of @kledg/law)
    expect(view.formats.filter((f) => f.writtenByKledg).map((f) => f.id)).toEqual(['cii-en16931', 'ubl-en16931', 'mixed-cii-pdfa3'])
    expect(view.invoiceData).toMatchObject({ baseDataFrom: '2026-09-01', additionalDataFrom: '2027-09-01' })
    expect(view.statuses.filter((st) => st.mandatory).map((st) => st.status)).toEqual(['deposee', 'refusee', 'encaissee', 'rejetee'])
    expect(view.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['Décret n° 2008-1354 du 18 décembre 2008, art. 3', 'Loi n° 2022-1157 du 16 août 2022, art. 26, III', 'CGI, annexe IV, art. 41 septies G']))
    expect(view.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, annexe II, art. 242 nonies A, I', 'CGI, annexe II, art. 242 nonies O']))
    expect(new Set(view.sources.map((s) => s.url)).size).toBe(view.sources.length)
    expect(view.checks.find((c) => c.id === 'customer-siren')).toMatchObject({ ok: false })
    expect(view.checks.find((c) => c.id === 'platform')).toMatchObject({ ok: false })
    expect(view.platformConnected).toBe(false)
    const settings = { headcount: 2, category: null, singleTaxableMember: false, platformName: 'Plateforme test' }
    expect((await call('viewer', routes.readiness.PUT, 'PUT', base(), settings, company())).status).toBe(403)
    expect((await call('owner', routes.readiness.PUT, 'PUT', base(), { ...settings, category: 'xl' }, company())).status).toBe(400)
    expect((await call('owner', routes.readiness.PUT, 'PUT', base(), settings, company())).status).toBe(200)
    view = await get()
    expect(view.category).toBe('micro')
    expect(view.calendar.issuanceFrom).toBe('2027-09-01')
    expect(view.obligations.find((o) => o.id === 'issuance')?.inForce).toBe(false)
    expect(view.checks.find((c) => c.id === 'platform')).toMatchObject({ ok: true })
  })

  it('puts the obligations and the e-reporting periods in the deadline calendar', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.eInvoicing).toMatchObject({ issuanceFrom: '2027-09-01', regime: 'normal-monthly', transactions: true, payments: true })
    const deadlines = computeDeadlines({ ...context, from: '2027-09-01', to: '2027-10-31' }).filter((d) => d.ruleId.startsWith('facturation-'))
    expect(deadlines.map((d) => [d.ruleId, d.legalDate])).toEqual(
      expect.arrayContaining([
        ['facturation-emission', '2027-09-01'],
        ['facturation-e-reporting', '2027-09-20'],
        ['facturation-encaissements', '2027-10-10'],
      ]),
    )
  })

  it('deposits a sale and records the statuses of the platform once, through the test double only', async () => {
    const { depositSale, syncPlatform } = await import('../platform/sync.service')
    const { platformConnector } = await import('../platform/connector')
    expect(platformConnector()).toBeNull()
    await expect(depositSale(books.companyId, inv.f2, null)).rejects.toThrow(/Aucune plateforme agréée/)
    const platform = new TestPlatform()
    const deposited = await depositSale(books.companyId, inv.f2, platform, { now: NOW })
    expect(deposited.status).toBe('deposee')
    expect(platform.deposited[0].fileName).toBe('facture-F_2-facturx.pdf')
    platform.pendingStatuses.push({ platformRef: 'ST-9', invoicePlatformRef: deposited.platformRef, status: 'mise_a_disposition', occurredOn: '2026-10-05', reason: null, amountCents: null })
    expect(await syncPlatform(books.companyId, platform, '2026-10-01')).toEqual({ imported: 0, statuses: 1, skipped: 0 })
    expect(await syncPlatform(books.companyId, platform, '2026-10-01')).toEqual({ imported: 0, statuses: 0, skipped: 1 })
    const events = await prisma.eInvoiceStatusEvent.findMany({ where: { invoiceId: inv.f2 }, orderBy: { createdAt: 'asc' }, select: { status: true, source: true } })
    expect(events).toEqual([
      { status: 'deposee', source: 'platform' },
      { status: 'mise_a_disposition', source: 'platform' },
    ])
    // The customer's platform hands it the invoice: imported once
    const { exportEInvoice } = await import('../export-e-invoice.service')
    const file = await exportEInvoice(books.companyId, inv.f1, 'cii')
    const inbox = new TestPlatform()
    inbox.inbox.push({ platformRef: 'IN-1', fileName: file.fileName, bytes: new TextEncoder().encode(file.content as string), receivedOn: '2026-10-02' })
    expect((await syncPlatform(customerBooks.companyId, inbox, '2026-10-01')).imported).toBe(0)
  })

  it('keeps the statuses in their company (row level security, constraint)', async () => {
    await expect(prisma.eInvoiceStatusEvent.create({ data: { companyId: books.companyId, invoiceId: inv.f1, status: 'unknown', occurredOn: NOW, source: 'user' } })).rejects.toThrow()
    await expect(prisma.eInvoiceStatusEvent.create({ data: { companyId: customerBooks.companyId, invoiceId: inv.f1, status: 'deposee', occurredOn: NOW, source: 'user' } })).rejects.toThrow()
    await expect(prisma.invoice.update({ where: { id: inv.purchase }, data: { deliveryAddress: { street: 'x', postalCode: '1', city: 'y' } } })).rejects.toThrow()
  })
})
