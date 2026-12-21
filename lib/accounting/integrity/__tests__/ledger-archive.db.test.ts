/**
 * Archives of Kledg's own books by closed period against PostgreSQL
 * (archive-basis.ts: C. com. L123-22, LPF L102 B and L47 A): a closed period is
 * archived once, with the FEC of its entries, a notice and a manifest; the
 * archive cannot change; verifying it finds an entry changed in the
 * database. Skipped without the test database server.
 */

import { crc32 } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('ledger_archive')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { NextRequest } from 'next/server'
import { seedMembership } from '@/lib/__tests__/helpers/membership'

import { prepareTestDatabase, queryAsOwner, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'

const available = await testDatabaseAvailable()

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

const text = (data: Uint8Array | undefined) => new TextDecoder().decode(data)

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let archives: typeof import('../ledger-archive.service')

const ids = {} as Record<string, string>

describe.skipIf(!available)('ledger archives (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('ledger_archive')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    archives = await import('../ledger-archive.service')
    const company = await prisma.company.create({ data: { name: 'Boulangerie', slug: 'boulangerie', siren: '123456789' } })
    const fy = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: new Date('2026-01-01T00:00:00Z'), endDate: new Date('2026-12-31T00:00:00Z') } })
    const journal = await prisma.journal.create({ data: { companyId: company.id, code: 'VE', label: 'Ventes' } })
    const bank = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code: '530000', label: 'Caisse' } })
    const sales = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code: '707000', label: 'Ventes de marchandises' } })
    Object.assign(ids, { company: company.id, fy: fy.id, journal: journal.id, bank: bank.id, sales: sales.id })
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const book = (date: string, amount: string) =>
    svc.createEntry({
      companyId: ids.company,
      journalId: ids.journal,
      date,
      description: `Ventes du ${date}`,
      reference: `Z-${date}`,
      status: 'validated',
      lines: [
        { accountId: ids.bank, debit: amount, credit: 0 },
        { accountId: ids.sales, debit: 0, credit: amount },
      ],
    })

  it('archives each closed period once, freezes it and finds a later change', async () => {
    await book('2026-01-10', '100.00')
    await book('2026-01-20', '40.00')
    await book('2026-02-05', '60.00')

    // Nothing closed yet
    expect((await archives.listLedgerArchives(ids.company)).archivable).toEqual([])
    await expect(archives.archiveLedgerPeriod(ids.company, ids.fy, null)).rejects.toThrow(/Aucune période de l'exercice 2026 n'est clôturée/)

    const { lockPeriod } = await import('@/lib/accounting/period-lock/lock-period.service')
    await lockPeriod(ids.company, ids.fy, '2026-01-31', 'user-1')
    expect((await archives.listLedgerArchives(ids.company)).archivable).toEqual([
      { fiscalYearId: ids.fy, fiscalYear: 2026, reason: 'period_lock', periodStart: '2026-01-01', periodEnd: '2026-01-31' },
    ])

    const first = await archives.archiveLedgerPeriod(ids.company, ids.fy, null)
    expect(first).toMatchObject({ periodStart: '2026-01-01', periodEnd: '2026-01-31', entryCount: 2, reason: 'period_lock', fileName: '123456789_archive_20260101_20260131.zip' })
    // The later of C. com. L123-22 (10 years from the closing) and LPF L102 B (6 years from the period), from @kledg/law
    expect(first.keepUntil).toBe('2036-12-31')
    // It rests on a seal of its period alone (GAPS 238): the two entries of January, while the seal of the period lock covers the year (three)
    const seals = await prisma.ledgerSeal.findMany({ where: { fiscalYearId: ids.fy }, orderBy: { createdAt: 'asc' }, select: { id: true, entryCount: true, periodStart: true, periodEnd: true, sealHash: true } })
    expect(seals.map((seal) => [seal.entryCount, seal.periodStart?.toISOString().slice(0, 10) ?? null, seal.periodEnd?.toISOString().slice(0, 10) ?? null])).toEqual([
      [3, null, null],
      [2, '2026-01-01', '2026-01-31'],
    ])
    const archived = await prisma.ledgerArchive.findUniqueOrThrow({ where: { id: first.id }, select: { sealId: true, sealHash: true } })
    expect(archived).toEqual({ sealId: seals[1].id, sealHash: seals[1].sealHash })
    await expect(archives.archiveLedgerPeriod(ids.company, ids.fy, null)).rejects.toThrow(/archivé jusqu'au 31\/01\/2026/)

    const zip = await archives.readLedgerArchive(ids.company, first.id)
    const files = unzip(zip.content)
    expect([...files.keys()].sort()).toEqual(['123456789FEC20260131.txt', 'LISEZMOI.txt', 'manifeste.json'])
    const fec = text(files.get('123456789FEC20260131.txt'))
    expect(fec).toContain('Z-2026-01-10')
    expect(fec).toContain('Z-2026-01-20')
    expect(fec).not.toContain('Z-2026-02-05')
    expect(text(files.get('LISEZMOI.txt'))).toContain('période du 01/01/2026 au 31/01/2026')
    const manifest = JSON.parse(text(files.get('manifeste.json')))
    expect(manifest).toMatchObject({ entries: { count: 2 }, period: { start: '2026-01-01', end: '2026-01-31', closedBy: 'period_lock' }, seal: { id: seals[1].id, sha256: seals[1].sealHash }, keepUntil: '2036-12-31' })
    expect(text(files.get('LISEZMOI.txt'))).toContain('Le scellement est l’empreinte chaînée des écritures validées datées dans la période'.replace('’', "'"))

    // Append only
    await expect(prisma.ledgerArchive.delete({ where: { id: first.id } })).rejects.toThrow(/KLEDG_IMMUTABLE_ARCHIVE/)
    await expect(prisma.ledgerArchive.update({ where: { id: first.id }, data: { sha256: 'f'.repeat(64) } })).rejects.toThrow(/KLEDG_IMMUTABLE_ARCHIVE/)

    expect(await archives.verifyLedgerArchive(ids.company, first.id)).toMatchObject({ ok: true, fileIntact: true, entriesMatch: true, ledgerProblems: [] })

    // The next closed period starts the day after
    await lockPeriod(ids.company, ids.fy, '2026-02-28', 'user-1')
    const second = await archives.archiveLedgerPeriod(ids.company, ids.fy, null)
    expect(second).toMatchObject({ periodStart: '2026-02-01', periodEnd: '2026-02-28', entryCount: 1 })

    // Someone with the database itself changes the description of an archived entry, past the triggers
    await queryAsOwner('ledger_archive', `
      ALTER TABLE "accounting_entries" DISABLE TRIGGER USER;
      UPDATE "accounting_entries" SET "description" = 'Modifiée' WHERE "reference" = 'Z-2026-01-10';
      ALTER TABLE "accounting_entries" ENABLE TRIGGER USER;`)
    const check = await archives.verifyLedgerArchive(ids.company, first.id)
    expect(check.ok).toBe(false)
    expect(check.fileIntact).toBe(true)
    expect(check.ledgerProblems.length).toBeGreaterThan(0)

    // The audit trail of the generation (BOI § 240)
    expect(await prisma.auditLog.count({ where: { companyId: ids.company, action: 'LEDGER_ARCHIVED' } })).toBe(2)
  }, 60_000)

  it('serves the archives, the archiving, the download, and the check through their routes, by role', async () => {
    for (const [id, role] of [['u-arc-owner', 'companyAdmin'], ['u-arc-viewer', 'viewer']] as const) await seedMembership(prisma, id, ids.company, role)
    type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>
    const call = (who: 'owner' | 'viewer' | null, handler: Handler, method: string, path: string, params: Record<string, string>, body?: unknown) => {
      state.user = who ? { id: `u-arc-${who}`, email: `${who}@arc.test`, name: who, role: 'user' } : null
      return handler(new NextRequest(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }), { params: Promise.resolve(params) })
    }
    const list = await import('@/app/api/companies/[id]/ledger-archives/route')
    const one = (await import('@/app/api/companies/[id]/ledger-archives/[archiveId]/route')).GET as unknown as Handler
    const verify = (await import('@/app/api/companies/[id]/ledger-archives/[archiveId]/verify/route')).GET as unknown as Handler
    const c = ids.company
    const base = `/api/companies/${c}/ledger-archives`

    expect((await call(null, list.GET as unknown as Handler, 'GET', base, { id: c })).status).toBe(401)
    const view = await call('viewer', list.GET as unknown as Handler, 'GET', base, { id: c })
    expect(view.status).toBe(200)
    const body = (await view.json()) as { archives: Array<{ id: string; periodEnd: string }>; archivable: unknown[] }
    expect(body.archives.map((a) => a.periodEnd)).toEqual(['2026-02-28', '2026-01-31'])
    expect(body.archivable).toEqual([])

    // Archiving is a step of the closing: refused to a viewer, a conflict when nothing closed is left
    expect((await call('viewer', list.POST as unknown as Handler, 'POST', base, { id: c }, { fiscalYearId: ids.fy })).status).toBe(403)
    const again = await call('owner', list.POST as unknown as Handler, 'POST', base, { id: c }, { fiscalYearId: ids.fy })
    expect(again.status).toBe(409)

    const first = body.archives[1].id
    expect((await call('viewer', one, 'GET', `${base}/${first}`, { id: c, archiveId: first })).status).toBe(403)
    const zip = await call('owner', one, 'GET', `${base}/${first}`, { id: c, archiveId: first })
    expect(zip.status).toBe(200)
    expect(zip.headers.get('content-type')).toBe('application/zip')
    expect(unzip(new Uint8Array(await zip.arrayBuffer())).has('manifeste.json')).toBe(true)
    expect((await call('owner', one, 'GET', `${base}/missing`, { id: c, archiveId: 'missing' })).status).toBe(404)

    const check = await call('viewer', verify, 'GET', `${base}/${first}/verify`, { id: c, archiveId: first })
    expect(check.status).toBe(200)
    expect(await check.json()).toMatchObject({ fileIntact: true, ok: false })
  }, 60_000)
})
