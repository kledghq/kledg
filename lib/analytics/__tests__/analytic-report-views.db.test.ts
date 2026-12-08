/**
 * Views of the Résultat analytique against PostgreSQL (#197,
 * docs/analytique.md; skipped without the server): per month, against the
 * previous fiscal year, crossed with a second axis, and the grand livre of
 * the lines no tag of an axis received (drill-down of the "Sans étiquette"
 * row). Each view reconciles with the result per tag to the cent: months
 * add up to the period, the rows of the cross matrix to the result per tag
 * of the first axis and its columns to the second, every total to the
 * result of the compte de résultat (validated entries, closing excluded).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('analytic_report_views')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { BOOK_ACCOUNTS, seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let tagging: typeof import('../set-entry-analytics.service')
let reports: typeof import('../get-analytic-report.service')
let ledger: typeof import('@/lib/reports/ledger/ledger.service')

describe.skipIf(!available)('analytic report views (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('analytic_report_views')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    tagging = await import('../set-entry-analytics.service')
    reports = await import('../get-analytic-report.service')
    ledger = await import('@/lib/reports/ledger/ledger.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('analytic_report_views')
    books = await seedBooks(prisma, svc, { siren: '940000301', slug: 'views-a' })
    other = await seedBooks(prisma, svc, { siren: '940000302', slug: 'views-b' })
    await prisma.journal.create({ data: { companyId: books.companyId, code: 'CL', label: 'Clôture' } })
    books.accounts['120000'] = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '120000', label: "Résultat de l'exercice (bénéfice)" } })).id
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  type Entry = { id: string; lines: Array<{ id: string; account: { code: string } }> }
  const lineOf = (e: Entry, code: string) => e.lines.find((l) => l.account.code === code)!.id

  /** A validated entry of company A (or a closing one): debit one account, credit another, in the fiscal year's chart. */
  async function entry(date: string, debit: string, credit: string, amount: string, options: { accounts?: Record<string, string>; closing?: boolean } = {}): Promise<Entry> {
    const accounts = options.accounts ?? books.accounts
    const journalId = options.closing ? (await prisma.journal.findFirstOrThrow({ where: { companyId: books.companyId, code: 'CL' } })).id : books.journals.OD
    return (await svc.createEntry({
      companyId: books.companyId,
      journalId,
      date,
      description: `Écriture ${date}`,
      reference: null,
      status: 'validated',
      closingEntry: options.closing,
      lines: [
        { accountId: accounts[debit], debit: amount, credit: '0' },
        { accountId: accounts[credit], debit: '0', credit: amount },
      ],
    })) as unknown as Entry
  }

  async function axisWith(name: string, tags: string[]) {
    const axis = await manage.createAnalyticAxis(books.companyId, { name })
    const created = []
    for (const tag of tags) created.push(await manage.createAnalyticTag(books.companyId, axis.id, { name: tag }))
    return { axis, tags: created }
  }

  const query = (axisId: string, extra: Partial<import('../get-analytic-report.service').AnalyticReportQuery> = {}) => ({
    axisId,
    fiscalYearId: books.fiscalYearId,
    startDate: undefined,
    endDate: undefined,
    ...extra,
  })

  /** Two axes and lines tagged on one, the other, both (in thirds and halves, cents that do not divide) or neither. */
  async function crossedBooks() {
    const projet = await axisWith('Projet', ['P1', 'P2', 'P3'])
    const site = await axisWith('Site', ['Lyon', 'Paris'])
    const [p1, p2, p3] = projet.tags
    const [lyon, paris] = site.tags
    const sale = await entry('2026-03-02', '512000', '706000', '100.01')
    await tagging.setEntryAnalytics(books.companyId, sale.id, {
      lines: [
        {
          lineId: lineOf(sale, '706000'),
          axes: [
            { axisId: projet.axis.id, shares: [{ tagId: p1.id, percent: 33.33 }, { tagId: p2.id, percent: 33.33 }, { tagId: p3.id, percent: 33.34 }] },
            { axisId: site.axis.id, shares: [{ tagId: lyon.id, percent: 50 }, { tagId: paris.id, percent: 50 }] },
          ],
        },
      ],
    })
    const sale2 = await entry('2026-04-10', '512000', '707000', '77.77')
    await tagging.setEntryAnalytics(books.companyId, sale2.id, {
      lines: [
        {
          lineId: lineOf(sale2, '707000'),
          axes: [
            { axisId: projet.axis.id, shares: [{ tagId: p1.id, percent: 70 }, { tagId: p3.id, percent: 30 }] },
            { axisId: site.axis.id, shares: [{ tagId: lyon.id, percent: 33.33 }, { tagId: paris.id, percent: 66.67 }] },
          ],
        },
      ],
    })
    const supplies = await entry('2026-04-05', '6064', '512000', '300.00')
    await tagging.setEntryAnalytics(books.companyId, supplies.id, { lines: [{ lineId: lineOf(supplies, '6064'), axes: [{ axisId: projet.axis.id, shares: [{ tagId: p1.id, percent: 100 }] }] }] })
    const transport = await entry('2026-05-20', '6241', '512000', '50.00')
    await tagging.setEntryAnalytics(books.companyId, transport.id, { lines: [{ lineId: lineOf(transport, '6241'), axes: [{ axisId: site.axis.id, shares: [{ tagId: lyon.id, percent: 100 }] }] }] })
    await entry('2026-05-21', '6064', '512000', '20.00')
    await entry('2026-12-31', '706000', '120000', '100.01', { closing: true })
    return { projet, site }
  }

  describe('per month', () => {
    it('gives each tag its result month by month, the months adding up to the period', async () => {
      const { projet } = await crossedBooks()
      const total = await reports.getAnalyticReport(books.companyId, query(projet.axis.id))
      const monthly = await reports.getAnalyticReport(books.companyId, query(projet.axis.id, { view: 'monthly' }))
      expect(monthly.monthly!.months).toHaveLength(12)
      expect(monthly.monthly!.months[0]).toBe('2026-01')
      for (const row of total.rows) {
        const months = monthly.monthly!.rows.find((r) => r.tagId === row.tagId)!
        expect(months.monthsCents.reduce((s, v) => s + v, 0)).toBe(row.resultatCents)
      }
      expect(monthly.monthly!.totals.resultatCents).toBe(total.totals.resultatCents)
      const march = monthly.monthly!.months.indexOf('2026-03')
      // March: the sale of 100.01, split 33.33 / 33.33 / 33.35 (the last share takes the rest)
      expect(monthly.monthly!.rows.map((r) => [r.name, r.monthsCents[march]])).toEqual([
        ['P1', 3_333],
        ['P2', 3_333],
        ['P3', 3_335],
        ['Sans étiquette (Projet)', 0],
      ])
      expect(monthly.monthly!.totals.monthsCents[march]).toBe(10_001)
    })
  })

  describe('against the previous fiscal year', () => {
    it('compares with the previous year, the same days of it for a part of the year', async () => {
      const { projet } = await crossedBooks()
      // 2027, with the same chart, after 2026
      const fy2027 = await prisma.fiscalYear.create({ data: { companyId: books.companyId, year: 2027, startDate: new Date('2027-01-01T00:00:00Z'), endDate: new Date('2027-12-31T00:00:00Z') } })
      const accounts2027: Record<string, string> = {}
      for (const [code, label] of BOOK_ACCOUNTS) accounts2027[code] = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: fy2027.id, code, label } })).id
      const sale = await entry('2027-03-15', '512000', '706000', '500.00', { accounts: accounts2027 })
      await tagging.setEntryAnalytics(books.companyId, sale.id, { lines: [{ lineId: lineOf(sale, '706000'), axes: [{ axisId: projet.axis.id, shares: [{ tagId: projet.tags[1].id, percent: 100 }] }] }] })

      const previous = await reports.getAnalyticReport(books.companyId, query(projet.axis.id))
      const compared = await reports.getAnalyticReport(books.companyId, { ...query(projet.axis.id, { view: 'compare' }), fiscalYearId: fy2027.id })
      const comparison = compared.comparison!
      expect(comparison.previousFiscalYear).toMatchObject({ id: books.fiscalYearId, year: 2026 })
      expect(comparison.previousPeriod).toEqual({ startDate: '2026-01-01', endDate: '2026-12-31' })
      for (const row of previous.rows) expect(comparison.rows!.find((r) => r.tagId === row.tagId)!.previous.resultatCents).toBe(row.resultatCents)
      expect(comparison.rows!.find((r) => r.name === 'P2')).toMatchObject({ current: { resultatCents: 50_000 }, variationCents: 50_000 - previous.rows.find((r) => r.name === 'P2')!.resultatCents })
      expect(comparison.totals).toMatchObject({ current: { resultatCents: 50_000 }, previous: { resultatCents: previous.totals.resultatCents } })

      // March 2027 against March 2026
      const march = await reports.getAnalyticReport(books.companyId, {
        axisId: projet.axis.id,
        fiscalYearId: fy2027.id,
        startDate: new Date('2027-03-01T00:00:00Z'),
        endDate: new Date('2027-03-31T00:00:00Z'),
        view: 'compare',
      })
      expect(march.comparison!.previousPeriod).toEqual({ startDate: '2026-03-01', endDate: '2026-03-31' })
      expect(march.comparison!.totals!.previous.resultatCents).toBe(10_001)
    })

    it('says when there is no previous fiscal year', async () => {
      const projet = await axisWith('Projet', ['P1'])
      const first = await reports.getAnalyticReport(books.companyId, { ...query(projet.axis.id, { view: 'compare' }), fiscalYearId: books.closedFiscalYearId })
      expect(first.comparison).toEqual({ previousFiscalYear: null, previousPeriod: null })
    })
  })

  describe('crossed with a second axis', () => {
    it('gives a matrix whose rows and columns are the results per tag of each axis, to the cent', async () => {
      const { projet, site } = await crossedBooks()
      const byProjet = await reports.getAnalyticReport(books.companyId, query(projet.axis.id))
      const bySite = await reports.getAnalyticReport(books.companyId, query(site.axis.id))
      // Batches of 2 lines: the matrix is read over several queries
      const crossed = await reports.getAnalyticReport(books.companyId, query(projet.axis.id, { crossAxisId: site.axis.id }), { crossBatchSize: 2 })
      const cross = crossed.cross!
      expect(cross.axis).toMatchObject({ id: site.axis.id, name: 'Site' })
      expect(cross.rows.map((r) => r.name)).toEqual(['P1', 'P2', 'P3', 'Sans étiquette (Projet)'])
      expect(cross.columns.map((c) => c.name)).toEqual(['Lyon', 'Paris', 'Sans étiquette (Site)'])
      for (const row of cross.rows) {
        expect(row.resultatCents).toBe(byProjet.rows.find((r) => r.tagId === row.tagId)?.resultatCents ?? 0)
      }
      cross.columns.forEach((column, j) => {
        expect(cross.totals.cellsCents[j]).toBe(bySite.rows.find((r) => r.tagId === column.tagId)?.resultatCents ?? 0)
      })
      expect(cross.totals.resultatCents).toBe(byProjet.totals.resultatCents)
      expect(cross.totals.resultatCents).toBe(10_001 + 7_777 - 30_000 - 5_000 - 2_000)
      // A pair: P1 x Paris = 33.33 x 50.01 / 100.01 of the first sale plus 54.44 x 51.85 / 77.77 of the second
      const p1 = cross.rows.find((r) => r.name === 'P1')!
      const paris = cross.columns.findIndex((c) => c.name === 'Paris')
      expect(Math.abs(p1.cellsCents[paris] - ((3_333 * 5_001) / 10_001 + (5_443 * 5_185) / 7_777))).toBeLessThan(2)
      // The untagged corner: the 20.00 charge without any tag
      expect(cross.rows.at(-1)!.cellsCents.at(-1)).toBe(-2_000)

      const unbatched = await reports.getAnalyticReport(books.companyId, query(projet.axis.id, { crossAxisId: site.axis.id }))
      expect(unbatched.cross).toEqual(cross)
    })

    it('refuses the same axis twice and the axis of another company', async () => {
      const { projet } = await crossedBooks()
      await expect(reports.getAnalyticReport(books.companyId, query(projet.axis.id, { crossAxisId: projet.axis.id }))).rejects.toMatchObject({ statusCode: 400 })
      const foreign = await manage.createAnalyticAxis(other.companyId, { name: 'Site' })
      await expect(reports.getAnalyticReport(books.companyId, query(projet.axis.id, { crossAxisId: foreign.id }))).rejects.toMatchObject({ statusCode: 404 })
    })

    it('exports a sheet per view asked', async () => {
      const { projet, site } = await crossedBooks()
      const file = await reports.exportAnalyticReportExcel(books.companyId, query(projet.axis.id, { view: 'monthly', crossAxisId: site.axis.id }), new Date('2026-06-01T00:00:00Z'))
      const ExcelJS = (await import('exceljs')).default
      const workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(file.content as unknown as ArrayBuffer)
      expect(workbook.worksheets.map((s) => s.name)).toEqual(['Résultat par étiquette', 'Détail par compte', 'Résultat par mois', 'Croisement'])
      const crossSheet = workbook.getWorksheet('Croisement')!
      expect(crossSheet.getRow(3).values).toEqual([undefined, 'Projet / Site', 'Lyon', 'Paris', 'Sans étiquette (Site)', 'Total'])
    })
  })

  describe('grand livre of the lines without tag (drill-down)', () => {
    it('lists the class 6 and 7 lines no tag of the axis received, closing excluded, totalling the "Sans étiquette" row', async () => {
      const { projet, site } = await crossedBooks()
      const report = await reports.getAnalyticReport(books.companyId, query(site.axis.id))
      const untaggedRow = report.rows.find((r) => r.tagId === null)!
      const untagged = await ledger.getLedger({ companyId: books.companyId, fiscalYearId: books.fiscalYearId, withLines: true, analyticTag: { axisId: site.axis.id, tagId: 'none' } })
      expect(untagged.analyticTag).toEqual({ axisId: site.axis.id, axisName: 'Site', tagId: 'none', tagName: 'Sans étiquette' })
      expect(untagged.accounts.map((a) => [a.account.code, a.closing.balance, a.lines.length])).toEqual([['6064', 320, 2]])
      expect(untaggedRow.chargesCents).toBe(32_000)
      expect(untaggedRow.produitsCents).toBe(0)

      // On Projet: the 50.00 transport is untagged, the 20.00 charge too; the closing entry on 706000 is not
      const onProjet = await ledger.getLedger({ companyId: books.companyId, fiscalYearId: books.fiscalYearId, withLines: true, analyticTag: { axisId: projet.axis.id, tagId: 'none' } })
      expect(onProjet.accounts.map((a) => [a.account.code, a.closing.balance])).toEqual([
        ['6064', 20],
        ['6241', 50],
      ])
      await expect(ledger.getLedger({ companyId: other.companyId, fiscalYearId: other.fiscalYearId, analyticTag: { axisId: projet.axis.id, tagId: 'none' } })).rejects.toMatchObject({ statusCode: 404 })
    })
  })
})
