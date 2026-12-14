/**
 * Tax audit and standing checks against PostgreSQL (skipped without the
 * server), for a simple SASU with calendar years:
 * - an invoice carries the purchase order, the delivery note and a billing
 *   address of its own (C. com. L441-9, I; CGI ann. II 242 nonies A), into
 *   its e-invoice (EN 16931 BT-13, BT-16, a REG note for the address);
 * - posting seals it (SHA-256 of its content, LPF L102 B bis); a change
 *   made outside Kledg is found, unposting removes the seal and posting
 *   again seals the new content; old invoices without a seal are sealed
 *   once;
 * - the pack of a fiscal year for the administration (LPF L81, L85): the
 *   FEC, the balance, the grand livre, the invoices with their seal, the
 *   procedures and a LISEZMOI naming the SHA-256 of every file;
 * - the standing checks: no bank account (C. com. L123-24), an associé
 *   current account in debit (CGI 111 a; C. com. L227-12).
 * Fictitious data.
 */

import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('tax_audit')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { NextRequest } from 'next/server'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { enforceRateLimit } from '@/lib/rate-limit'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let invoices: typeof import('@/lib/invoices/manage-invoices.service')
let posting: typeof import('@/lib/invoices/post-invoice.service')
let integrity: typeof import('@/lib/invoices/verify-invoices-integrity.service')
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let books: Books

const line = { label: 'Conseil', quantity: '1', unitPriceCents: 100_000, vatRateBp: 2000, accountCode: null, nature: 'SERVICES' as const, fixedAsset: false }
const BILLING = { street: '3 rue du Siège', postalCode: '69002', city: 'Lyon', country: 'FR' }

/** The files of a ZIP without compression, read from its central directory. */
function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.byteLength - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const offset = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    const localName = view.getUint16(offset + 26, true)
    const data = bytes.subarray(offset + 30 + localName, offset + 30 + localName + size)
    expect(crc32(data) >>> 0, name).toBe(crc)
    files.set(name, data)
    at += 46 + nameLength
  }
  return files
}

describe.skipIf(!available)('tax audit (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('tax_audit')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    invoices = await import('@/lib/invoices/manage-invoices.service')
    posting = await import('@/lib/invoices/post-invoice.service')
    integrity = await import('@/lib/invoices/verify-invoices-integrity.service')
    books = await seedBooks(prisma, svc, { siren: '930000120', slug: 'tax-audit' })
    const seat = await prisma.address.create({ data: { companyId: books.companyId, street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', country: 'FR' } })
    await prisma.company.update({ where: { id: books.companyId }, data: { name: 'Atelier Martin', legalType: 'SASU', shareCapital: 1000, rcsCity: 'Paris', vatNumber: 'FR42930000120', vatRegime: 'normal', headquartersAddressId: seat.id } })
    const customerAddress = await prisma.address.create({ data: { companyId: books.companyId, street: '8 quai des Chartrons', postalCode: '33000', city: 'Bordeaux', country: 'FR' } })
    await prisma.tiers.update({ where: { id: books.customerId }, data: { name: 'Papeterie Durand', siren: '930000104', vatNumber: 'FR91930000104', addressId: customerAddress.id } })
    for (const [id, role] of [['u-tax-owner', 'companyAdmin'], ['u-tax-viewer', 'viewer']] as const) await seedMembership(prisma, id, books.companyId, role)
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const sale = (number: string, extra: Record<string, unknown> = {}) =>
    invoices.createInvoice(
      books.companyId,
      invoices.CreateInvoiceBodySchema.parse({ direction: 'SALE', numbering: 'recorded', tiersId: books.customerId, number, issueDate: '2026-09-15', dueDate: '2026-10-15', typeCode: '380', lines: [line], ...extra }),
    )

  it('keeps the purchase order, the delivery note and the billing address of a sale, and writes them in its e-invoice', async () => {
    const created = await sale('F-1', { purchaseOrderReference: 'BC-42', deliveryNoteReference: 'BL-7', billingAddress: BILLING })
    expect(created).toMatchObject({ purchaseOrderReference: 'BC-42', deliveryNoteReference: 'BL-7', billingAddress: expect.objectContaining({ city: 'Lyon' }), seal: null })
    await expect(
      invoices.createInvoice(books.companyId, invoices.CreateInvoiceBodySchema.parse({ direction: 'PURCHASE', tiersId: books.supplierId, number: 'A-1', issueDate: '2026-09-02', dueDate: '2026-10-02', typeCode: '380', lines: [line], billingAddress: BILLING })),
    ).rejects.toThrow('Seule une facture de vente')

    const { exportEInvoice } = await import('@/lib/e-invoicing/export-e-invoice.service')
    const text = async (format: 'cii' | 'ubl') => {
      const { content } = await exportEInvoice(books.companyId, created.id, format)
      return typeof content === 'string' ? content : new TextDecoder().decode(content)
    }
    const cii = await text('cii')
    expect(cii).toMatch(/<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>BC-42<\/ram:IssuerAssignedID><\/ram:BuyerOrderReferencedDocument>/)
    expect(cii).toMatch(/<ram:DespatchAdviceReferencedDocument><ram:IssuerAssignedID>BL-7<\/ram:IssuerAssignedID><\/ram:DespatchAdviceReferencedDocument>/)
    expect(cii).toContain('Adresse de facturation')
    const ubl = await text('ubl')
    expect(ubl).toMatch(/<cac:OrderReference><cbc:ID>BC-42<\/cbc:ID><\/cac:OrderReference>/)
    expect(ubl).toMatch(/<cac:DespatchDocumentReference><cbc:ID>BL-7<\/cbc:ID><\/cac:DespatchDocumentReference>/)
  })

  it('seals an invoice at posting, finds a change made outside Kledg, and seals again after unposting', async () => {
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, number: 'F-1' }, select: { id: true } })
    await posting.postInvoice(books.companyId, invoice.id)
    const posted = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { contentSha256: true, sealedAt: true } })
    expect(posted.contentSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(posted.sealedAt).toBeInstanceOf(Date)
    expect((await invoices.getInvoice(books.companyId, invoice.id)).seal?.sha256).toBe(posted.contentSha256)
    expect(await integrity.verifyInvoicesIntegrity(books.companyId)).toMatchObject({ verified: 1, altered: [], unsealed: 0, ok: true })

    // A change straight in the database (not through Kledg)
    await prisma.$executeRaw`UPDATE "invoices" SET "purchaseOrderReference" = 'BC-99' WHERE "id" = ${invoice.id}`
    const report = await integrity.verifyInvoicesIntegrity(books.companyId)
    expect(report).toMatchObject({ verified: 0, ok: false, altered: [{ id: invoice.id, number: 'F-1', direction: 'SALE', issueDate: '2026-09-15' }] })

    // Unposting removes the seal, posting again seals the content as it is
    await posting.unpostInvoice(books.companyId, invoice.id)
    expect(await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { contentSha256: true, sealedAt: true } })).toEqual({ contentSha256: null, sealedAt: null })
    await posting.postInvoice(books.companyId, invoice.id)
    expect(await integrity.verifyInvoicesIntegrity(books.companyId)).toMatchObject({ verified: 1, ok: true })
  })

  it('seals once the invoices posted before the seal existed', async () => {
    const old = await sale('F-2', { issueDate: '2026-09-20', dueDate: '2026-10-20' })
    await posting.postInvoice(books.companyId, old.id)
    await prisma.invoice.update({ where: { id: old.id }, data: { contentSha256: null, sealedAt: null } })
    expect((await integrity.verifyInvoicesIntegrity(books.companyId)).unsealed).toBe(1)
    expect(await integrity.sealPostedInvoices(books.companyId)).toEqual({ sealed: 1 })
    expect(await integrity.sealPostedInvoices(books.companyId)).toEqual({ sealed: 0 })
    expect(await integrity.verifyInvoicesIntegrity(books.companyId)).toMatchObject({ verified: 2, unsealed: 0, ok: true })
    await expect(prisma.invoice.update({ where: { id: old.id }, data: { contentSha256: 'not-a-hash' } })).rejects.toThrow()
  })

  it('packs the documents of a fiscal year with the SHA-256 of every file', async () => {
    const { exportAuditPack } = await import('../export-audit-pack.service')
    const pack = await exportAuditPack(books.companyId, books.fiscalYearId, { now: new Date('2026-12-14T09:00:00Z') })
    expect(pack).toMatchObject({ fileName: '930000120-documents-exercice-2026.zip', contentType: 'application/zip' })
    const files = unzip(pack.content as Uint8Array)
    const names = [...files.keys()]
    expect(names).toEqual(expect.arrayContaining(['930000120FEC20261231.txt', 'balance-2026-01-01_2026-12-31.csv', 'grand-livre-2026-01-01_2026-12-31.csv', 'factures-2026-01-01_2026-12-31.csv', 'LISEZMOI.txt']))
    expect(names.some((n) => n.endsWith('.pdf') && !n.startsWith('factures'))).toBe(true)
    const list = new TextDecoder().decode(files.get('factures-2026-01-01_2026-12-31.csv'))
    expect(list).toMatch(/Émise;F-1;2026-09-15;Papeterie Durand;BC-99;BL-7;1000,00;200,00;1200,00;[0-9a-f]{64};\d{4}-\d{2}-\d{2};oui/)
    const readme = new TextDecoder().decode(files.get('LISEZMOI.txt'))
    const fec = files.get('930000120FEC20261231.txt') as Uint8Array
    expect(readme).toContain(`${createHash('sha256').update(fec).digest('hex')}  930000120FEC20261231.txt`)
    expect(readme).toContain('CGI, art. 1734')
    expect(pack.summary.files.map((f) => f.name)).toEqual(names.filter((n) => n !== 'LISEZMOI.txt'))
  })

  it('reads the tax audit view: storage place, integrity, retention, fiscal years', async () => {
    const { getTaxAudit } = await import('../get-tax-audit.service')
    vi.stubEnv('KLEDG_DATA_COUNTRY', 'FR')
    const view = await getTaxAudit(books.companyId, { now: new Date('2026-12-14T09:00:00Z') })
    vi.unstubAllEnvs()
    expect(view.storagePlace).toMatchObject({ country: 'FR', status: 'france', declarationRequired: false })
    expect(view.integrity).toMatchObject({ ok: true, required: false, requiredFrom: '2027-01-01' })
    expect(view.fiscalYears.map((fy) => fy.year)).toEqual([2026, 2025])
    expect(view.retention.years.map((y) => y.year)).toEqual([2025, 2026])
    expect(view.communicationFineCents).toBe(1_000_000)
  })

  it('warns of an associé current account in debit and of a company without a bank account', async () => {
    const { loadCompanyChecks } = await import('@/lib/company-checks/load-company-checks.service')
    const now = new Date('2026-12-14T09:00:00Z')
    expect((await loadCompanyChecks(books.companyId, { now })).checks).toEqual([])

    const partner = await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '455100', label: 'Associé, compte courant' } })
    await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.BQ,
      date: '2026-11-03',
      description: 'Avance à l’associé',
      status: 'draft',
      lines: [
        { accountId: partner.id, debit: '2500', credit: '0' },
        { accountId: books.accounts['512000'], debit: '0', credit: '2500' },
      ],
    } as never)
    const [check] = (await loadCompanyChecks(books.companyId, { now })).checks
    expect(check).toMatchObject({ id: 'partner-current-account-debit', severity: 'danger', title: 'Compte courant d’associé débiteur (455100)' })
    expect(check.message).toMatch(/débiteur de 2\s500,00\s€ sur l’exercice 2026/)
    expect(check.message).toContain('CGI, art. 111, a')
    expect(check.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 111', 'CGI, art. 117', 'CGI, art. 1759']))

    const bare = await prisma.company.create({ data: { name: 'Sans banque', slug: 'tax-audit-no-bank', siren: '930000138', legalType: 'SASU' } })
    await prisma.fiscalYear.create({ data: { companyId: bare.id, year: 2026, startDate: new Date('2026-01-01T00:00:00Z'), endDate: new Date('2026-12-31T00:00:00Z') } })
    expect((await loadCompanyChecks(bare.id, { now })).checks).toEqual([expect.objectContaining({ id: 'bank-account', severity: 'warning', action: { label: 'Connecter une banque', path: 'banking/connect' } })])
  })

  it('serves the page, the pack, the sealing and the checks through their routes, by role', async () => {
    type Handler = (request: Request) => Promise<Response>
    const call = (who: 'owner' | 'viewer' | null, handler: Handler, method: string, path: string, body?: unknown) => {
      state.user = who ? { id: `u-tax-${who}`, email: `${who}@tax.test`, name: who, role: 'user' } : null
      return handler(new NextRequest(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }))
    }
    const page = (await import('@/app/api/tax-audit/route')).GET as Handler
    const pack = (await import('@/app/api/tax-audit/pack/route')).GET as Handler
    const seal = (await import('@/app/api/tax-audit/seal-invoices/route')).POST as Handler
    const checks = (await import('@/app/api/company-checks/route')).GET as Handler
    const c = books.companyId

    const view = await call('viewer', page, 'GET', `/api/tax-audit?companyId=${c}`)
    expect(view.status).toBe(200)
    expect(((await view.json()) as { integrity: { ok: boolean } }).integrity.ok).toBe(true)
    expect((await call(null, page, 'GET', `/api/tax-audit?companyId=${c}`)).status).toBe(401)

    const zip = await call('owner', pack, 'GET', `/api/tax-audit/pack?companyId=${c}&fiscalYearId=${books.fiscalYearId}`)
    expect(zip.status).toBe(200)
    expect(zip.headers.get('content-type')).toBe('application/zip')
    expect(unzip(new Uint8Array(await zip.arrayBuffer())).has('LISEZMOI.txt')).toBe(true)
    expect(vi.mocked(enforceRateLimit)).toHaveBeenCalledWith('export', 'u-tax-owner')
    expect((await call('viewer', pack, 'GET', `/api/tax-audit/pack?companyId=${c}&fiscalYearId=${books.fiscalYearId}`)).status).toBe(403)
    expect((await call('owner', pack, 'GET', `/api/tax-audit/pack?companyId=${c}&fiscalYearId=missing`)).status).toBe(404)

    expect((await call('viewer', seal, 'POST', '/api/tax-audit/seal-invoices', { companyId: c })).status).toBe(403)
    const sealed = await call('owner', seal, 'POST', '/api/tax-audit/seal-invoices', { companyId: c })
    expect(sealed.status).toBe(200)
    expect(await sealed.json()).toEqual({ sealed: 0 })

    const read = await call('viewer', checks, 'GET', `/api/company-checks?companyId=${c}`)
    expect(read.status).toBe(200)
    expect(((await read.json()) as { checks: Array<{ id: string }> }).checks.map((x) => x.id)).toEqual(['partner-current-account-debit'])
  })
})
