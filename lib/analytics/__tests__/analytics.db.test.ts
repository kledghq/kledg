/**
 * Analytic accounting against PostgreSQL (#197, docs/analytique.md; skipped
 * without the server): axes and tags of a company, tags on the class 6 and 7
 * lines of validated entries without touching the entry (PCG 2026 art.
 * 1131-1; the FEC stays the same, DGFiP FEC FAQ Q6), each change in the
 * audit log, the closed year locked by the service and by the database
 * (PCG art. 1031-4), tags carried when a draft is edited and negated on a
 * contre-passation, ids of another company refused (IDOR), and the report:
 * validated entries only, closing entries excluded, total equal to the
 * result of the period.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('analytics')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let tagging: typeof import('../set-entry-analytics.service')
let reports: typeof import('../get-analytic-report.service')

describe.skipIf(!available)('analytic accounting (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('analytics')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    tagging = await import('../set-entry-analytics.service')
    reports = await import('../get-analytic-report.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('analytics')
    books = await seedBooks(prisma, svc, { siren: '940000201', slug: 'analytic-a' })
    other = await seedBooks(prisma, svc, { siren: '940000202', slug: 'analytic-b' })
    await prisma.journal.create({ data: { companyId: books.companyId, code: 'CL', label: 'Clôture' } })
    books.accounts['120000'] = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '120000', label: "Résultat de l'exercice (bénéfice)" } })).id
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  /** An entry of company A: debit one account, credit another. */
  async function entry(date: string, debit: string, credit: string, amount: string, options: { status?: 'draft' | 'validated'; closing?: boolean } = {}) {
    const journalId = options.closing ? (await prisma.journal.findFirstOrThrow({ where: { companyId: books.companyId, code: 'CL' } })).id : books.journals.OD
    return svc.createEntry({
      companyId: books.companyId,
      journalId,
      date,
      description: `Écriture ${date}`,
      reference: null,
      status: options.status ?? 'validated',
      closingEntry: options.closing,
      lines: [
        { accountId: books.accounts[debit], debit: amount, credit: '0' },
        { accountId: books.accounts[credit], debit: '0', credit: amount },
      ],
    })
  }

  async function projectAxis() {
    const axis = await manage.createAnalyticAxis(books.companyId, { name: 'Projet' })
    const north = await manage.createAnalyticTag(books.companyId, axis.id, { name: 'Nord' })
    const south = await manage.createAnalyticTag(books.companyId, axis.id, { name: 'Sud' })
    return { axis, north, south }
  }

  const lineOf = (e: { lines: Array<{ id: string; account: { code: string } }> }, code: string) => e.lines.find((l) => l.account.code === code)!.id

  describe('axes and tags', () => {
    it('creates, renames, archives and lists axes with their tags', async () => {
      const { axis, north } = await projectAxis()
      await manage.updateAnalyticAxis(books.companyId, axis.id, { name: 'Chantier' })
      await manage.updateAnalyticTag(books.companyId, north.id, { archived: true })
      const [listed] = await manage.listAnalyticAxes(books.companyId)
      expect(listed.name).toBe('Chantier')
      // Archived tags come last
      expect(listed.tags.map((t) => [t.name, t.archived])).toEqual([
        ['Sud', false],
        ['Nord', true],
      ])
      expect(await prisma.auditLog.count({ where: { companyId: books.companyId, action: { startsWith: 'ANALYTIC_' } } })).toBe(5)
    })

    it('refuses a name already used, whatever its case', async () => {
      const { axis } = await projectAxis()
      await expect(manage.createAnalyticAxis(books.companyId, { name: 'PROJET' })).rejects.toMatchObject({ statusCode: 409 })
      await expect(manage.createAnalyticTag(books.companyId, axis.id, { name: 'nord' })).rejects.toMatchObject({ statusCode: 409 })
    })

    it('refuses to delete a tag or an axis in use, and deletes them once unused', async () => {
      const { axis, north } = await projectAxis()
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] })
      await expect(manage.deleteAnalyticTag(books.companyId, north.id)).rejects.toMatchObject({ statusCode: 409 })
      await expect(manage.deleteAnalyticAxis(books.companyId, axis.id)).rejects.toMatchObject({ statusCode: 409 })
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [] }] }] })
      await manage.deleteAnalyticTag(books.companyId, north.id)
      await manage.deleteAnalyticAxis(books.companyId, axis.id)
      expect(await prisma.analyticAxis.count({ where: { companyId: books.companyId } })).toBe(0)
    })

    it('answers 404 for the axis or tag of another company', async () => {
      const { axis, north } = await projectAxis()
      await expect(manage.updateAnalyticAxis(other.companyId, axis.id, { name: 'X' })).rejects.toMatchObject({ statusCode: 404 })
      await expect(manage.createAnalyticTag(other.companyId, axis.id, { name: 'X' })).rejects.toMatchObject({ statusCode: 404 })
      await expect(manage.deleteAnalyticTag(other.companyId, north.id)).rejects.toMatchObject({ statusCode: 404 })
    })
  })

  describe('tags on entry lines', () => {
    it('refuses a request of more shares than any entry needs, before any lookup', () => {
      // 300 lines, 20 axes, one share each: within the bounds of a line, beyond the bound of a request
      const lines = Array.from({ length: 300 }, (_, i) => ({
        lineId: `l${i}`,
        axes: Array.from({ length: 20 }, (_, j) => ({ axisId: `a${j}`, shares: [{ tagId: `t${i}-${j}`, percent: 100 }] })),
      }))
      const parsed = tagging.SetEntryAnalyticsBodySchema.safeParse({ lines })
      expect(parsed.success).toBe(false)
      expect(parsed.error?.issues[0].message).toBe(`${tagging.MAX_SHARES_PER_REQUEST} parts au maximum par enregistrement`)
      expect(tagging.SetEntryAnalyticsBodySchema.safeParse({ lines: lines.slice(0, 250) }).success).toBe(true)
    })

    it('tags a validated entry without changing the entry, and logs the change', async () => {
      const { axis, north, south } = await projectAxis()
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      const before = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: e.id } })
      const saved = await tagging.setEntryAnalytics(books.companyId, e.id, {
        lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 33.33 }, { tagId: south.id, percent: 66.67 }] }] }],
      })
      const line = saved.lines.find((l) => l.accountCode === '6064')!
      expect(line.allocations.map((a) => [a.tagName, a.amountCents])).toEqual([
        ['Nord', 3333],
        ['Sud', 6667],
      ])
      expect(await prisma.accountingEntry.findUniqueOrThrow({ where: { id: e.id } })).toEqual(before)
      expect(saved.history).toHaveLength(1)
      expect(saved.history[0].changes[0]).toMatchObject({ axisName: 'Projet', before: [], after: [{ tagName: 'Nord', amountCents: 3333 }, { tagName: 'Sud', amountCents: 6667 }] })
    })

    it('stores a credit line negative and replaces the shares of an axis', async () => {
      const { axis, north, south } = await projectAxis()
      const e = await entry('2026-03-02', '512000', '706000', '250.00')
      const lineId = lineOf(e, '706000')
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId, axes: [{ axisId: axis.id, shares: [{ tagId: north.id, amountCents: 25_000 }] }] }] })
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId, axes: [{ axisId: axis.id, shares: [{ tagId: north.id, amountCents: 5_000 }, { tagId: south.id, amountCents: 20_000 }] }] }] })
      const rows = await prisma.entryLineAllocation.findMany({ where: { entryLineId: lineId }, orderBy: { amount: 'asc' } })
      expect(rows.map((r) => [r.tagId, r.amount.toString()])).toEqual([
        [south.id, '-200'],
        [north.id, '-50'],
      ])
      expect((await tagging.getEntryAnalytics(books.companyId, e.id)).history).toHaveLength(2)
    })

    it('refuses a balance sheet line, shares that are not the line, an archived tag and a tag of another axis', async () => {
      const { axis, north } = await projectAxis()
      const region = await manage.createAnalyticAxis(books.companyId, { name: 'Région' })
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      const set = (lineId: string, axisId: string, shares: Array<{ tagId: string; amountCents?: number; percent?: number }>) =>
        tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId, axes: [{ axisId, shares }] }] })
      await expect(set(lineOf(e, '512000'), axis.id, [{ tagId: north.id, percent: 100 }])).rejects.toMatchObject({ statusCode: 400 })
      await expect(set(lineOf(e, '6064'), axis.id, [{ tagId: north.id, amountCents: 9_000 }])).rejects.toMatchObject({ statusCode: 400 })
      await expect(set(lineOf(e, '6064'), region.id, [{ tagId: north.id, percent: 100 }])).rejects.toBeTruthy()
      await manage.updateAnalyticTag(books.companyId, north.id, { archived: true })
      await expect(set(lineOf(e, '6064'), axis.id, [{ tagId: north.id, percent: 100 }])).rejects.toBeTruthy()
      expect(await prisma.entryLineAllocation.count()).toBe(0)
    })

    it('answers 404 for the entry of another company', async () => {
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      await expect(tagging.getEntryAnalytics(other.companyId, e.id)).rejects.toMatchObject({ statusCode: 404 })
    })

    it('locks the tags once the fiscal year is closed, in the service and in the database', async () => {
      const { axis, north } = await projectAxis()
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] })
      await prisma.fiscalYear.update({ where: { id: books.fiscalYearId }, data: { isClosed: true, closedAt: new Date('2027-02-01T00:00:00Z') } })
      expect((await tagging.getEntryAnalytics(books.companyId, e.id)).editable).toBe(false)
      await expect(
        tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [] }] }] }),
      ).rejects.toMatchObject({ statusCode: 409 })
      await expect(prisma.entryLineAllocation.deleteMany({ where: { entryLineId: lineOf(e, '6064') } })).rejects.toThrow()
      expect(await prisma.entryLineAllocation.count()).toBe(1)
    })

    it('refuses to update an allocation in place', async () => {
      const { axis, north } = await projectAxis()
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] })
      await expect(prisma.entryLineAllocation.updateMany({ data: { amount: 1 } })).rejects.toThrow(/KLEDG_ALLOCATION_IMMUTABLE/)
    })

    it('carries the tags of a draft line kept by an edit', async () => {
      const { axis, north } = await projectAxis()
      const e = await entry('2026-03-02', '6064', '512000', '100.00', { status: 'draft' })
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] })
      const edited = await svc.updateDraftEntry(
        e.id,
        {
          description: 'Fournitures',
          lines: [
            { accountId: books.accounts['6064'], debit: '100.00', credit: '0' },
            { accountId: books.accounts['512000'], debit: '0', credit: '100.00' },
          ],
        },
        books.companyId,
      )
      const rows = await prisma.entryLineAllocation.findMany({ where: { entryLineId: lineOf(edited, '6064') } })
      expect(rows.map((r) => [r.tagId, r.amount.toString()])).toEqual([[north.id, '100']])
    })

    it('copies the tags negated onto a contre-passation', async () => {
      const { axis, north } = await projectAxis()
      const e = await entry('2026-03-02', '6064', '512000', '100.00')
      await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] })
      const reversal = await svc.reverseEntry(books.companyId, e.id)
      const rows = await prisma.entryLineAllocation.findMany({ where: { entryLineId: lineOf(reversal, '6064') } })
      expect(rows.map((r) => [r.tagId, r.amount.toString()])).toEqual([[north.id, '-100']])
    })
  })

  describe('result per tag', () => {
    it('splits the validated result of the period, closing entries excluded, the total equal to the result', async () => {
      const { axis, north, south } = await projectAxis()
      const sale = await entry('2026-03-02', '512000', '706000', '1000.00')
      const supplies = await entry('2026-03-05', '6064', '512000', '300.00')
      await entry('2026-04-01', '6064', '512000', '50.00')
      await entry('2026-04-02', '6064', '512000', '999.00', { status: 'draft' })
      await entry('2026-12-31', '706000', '120000', '1000.00', { closing: true })
      await tagging.setEntryAnalytics(books.companyId, sale.id, {
        lines: [{ lineId: lineOf(sale, '706000'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 60 }, { tagId: south.id, percent: 40 }] }] }],
      })
      await tagging.setEntryAnalytics(books.companyId, supplies.id, {
        lines: [{ lineId: lineOf(supplies, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, amountCents: 30_000 }] }] }],
      })

      const report = await reports.getAnalyticReport(books.companyId, { axisId: axis.id, fiscalYearId: books.fiscalYearId, startDate: undefined, endDate: undefined })
      expect(report.rows.map((r) => [r.name, r.produitsCents, r.chargesCents, r.resultatCents])).toEqual([
        ['Nord', 60_000, 30_000, 30_000],
        ['Sud', 40_000, 0, 40_000],
        ['Sans étiquette (Projet)', 0, 5_000, -5_000],
      ])
      expect(report.totals).toEqual({ produitsCents: 100_000, chargesCents: 35_000, resultatCents: 65_000 })

      const march = await reports.getAnalyticReport(books.companyId, {
        axisId: axis.id,
        fiscalYearId: books.fiscalYearId,
        startDate: new Date('2026-03-01T00:00:00Z'),
        endDate: new Date('2026-03-31T00:00:00Z'),
      })
      expect(march.totals.resultatCents).toBe(70_000)
      expect(march.rows.some((r) => r.tagId === null)).toBe(false)
    })

    it('exports the report as a workbook', async () => {
      const { axis } = await projectAxis()
      await entry('2026-03-02', '512000', '706000', '1000.00')
      const file = await reports.exportAnalyticReportExcel(books.companyId, { axisId: axis.id, fiscalYearId: books.fiscalYearId, startDate: undefined, endDate: undefined }, new Date('2026-06-01T00:00:00Z'))
      expect(file.fileName).toBe('Analytique_Projet_analytic_a_2026-06-01.xlsx')
      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(file.content as unknown as ArrayBuffer)
      expect(workbook.worksheets.map((s) => s.name)).toEqual(['Résultat par étiquette', 'Détail par compte'])
    })

    it('answers 404 for the axis of another company', async () => {
      const { axis } = await projectAxis()
      await expect(reports.getAnalyticReport(other.companyId, { axisId: axis.id, fiscalYearId: other.fiscalYearId, startDate: undefined, endDate: undefined })).rejects.toMatchObject({ statusCode: 404 })
    })
  })
})
