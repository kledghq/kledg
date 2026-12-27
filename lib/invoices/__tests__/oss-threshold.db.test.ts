/**
 * The 10 000 EUR threshold of sales to consumers of other member states
 * (lib/invoices/oss-threshold.service.ts, GAPS 44): CGI art. 258 A and
 * 259 D, II, 1 and 2 until 2026-12-31
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048835152),
 * CIBS art. L232-16 and L232-18 from 2027-01-01
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054524622).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('oss_threshold')
})

import * as Cgi_259_d from '@kledg/law/Cgi_259_d'
import { date, money } from '@kledg/law/valeurs'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'

const available = await testDatabaseAvailable()

describe('threshold judged on sums (pure)', () => {
  it('is the threshold of the law: 10 000 EUR, exceeded by either year', async () => {
    const { judgeOssThreshold } = await import('../oss-threshold.service')
    for (const [previousYearCents, currentYearCents] of [[0, 0], [1_000_000, 1_000_000], [1_000_001, 0], [0, 1_000_001], [0, 5_000_000_000]]) {
      const law = Cgi_259_d.seuil({ dateAppreciationIn: date('2026-06-01'), valeurAnneePrecedenteIn: money(previousYearCents), valeurAnneeEnCoursIn: money(currentYearCents) })
      if (!law.prevu) throw new Error('259 D applies in 2026')
      const judged = judgeOssThreshold({ asOf: '2026-06-01', previousYearCents, currentYearCents })!
      expect(judged.thresholdCents).toBe(1_000_000)
      expect(judged.exceeded).toBe(law.depasse)
      expect(judged.warning === null).toBe(law.depasse)
    }
    // Exactly 10 000,00: not exceeded ("n'a pas excédé")
    expect(judgeOssThreshold({ asOf: '2026-06-01', previousYearCents: 1_000_000, currentYearCents: 0 })!.exceeded).toBe(false)
    expect(judgeOssThreshold({ asOf: '2026-06-01', previousYearCents: 0, currentYearCents: 5_000_000_000 })!.exceeded).toBe(true)
  })

  it('cites the text in force on the day of the sale', async () => {
    const { judgeOssThreshold, ossThresholdSource } = await import('../oss-threshold.service')
    expect(ossThresholdSource('2026-12-31')).toBe('CGI art. 258 A et 259 D, II, 1 et 2')
    expect(ossThresholdSource('2027-01-01')).toBe('CIBS art. L232-16 et L232-18')
    expect(judgeOssThreshold({ asOf: '2026-06-01', previousYearCents: 0, currentYearCents: 50_000 })!.warning).toContain('CGI art. 258 A et 259 D, II, 1 et 2')
    expect(judgeOssThreshold({ asOf: '2027-03-01', previousYearCents: 0, currentYearCents: 50_000 })!.warning).toContain('CIBS art. L232-16 et L232-18')
    // No threshold before 2019
    expect(judgeOssThreshold({ asOf: '2018-06-01', previousYearCents: 0, currentYearCents: 50_000 })).toBeNull()
  })
})

describe.skipIf(!available)('threshold on the books (PostgreSQL)', () => {
  let books: Books
  let prisma: typeof import('@/lib/prisma').prisma
  let invoices: typeof import('../manage-invoices.service')
  let posting: typeof import('../post-invoice.service')
  let oss: typeof import('../oss-threshold.service')

  beforeAll(async () => {
    await prepareTestDatabase('oss_threshold')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    invoices = await import('../manage-invoices.service')
    posting = await import('../post-invoice.service')
    oss = await import('../oss-threshold.service')
    books = await seedBooks(prisma, svc, { slug: 'oss-threshold', siren: '900000144' })
    await prisma.company.update({ where: { id: books.companyId }, data: { invoiceNumbering: { mode: 'MANUAL' } } })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const line = (label: string, unitPriceCents: number) => ({ label, quantity: '1', unitPriceCents, vatRateBp: 2000, accountCode: null, nature: 'SERVICES' as const, fixedAsset: false })

  async function ossSale(number: string, issueDate: string, baseCents: number) {
    const created = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number, issueDate, typeCode: '380', lines: [line('Abonnement', baseCents)] })
    // As the Stripe import records it: the member state of consumption on the invoice
    await prisma.invoice.update({ where: { id: created.id }, data: { vatCountry: 'DE' } })
    return created.id
  }

  it('warns on a sale taxed abroad while the booked sales are below the threshold, and stops once they exceed it', async () => {
    const first = await ossSale('OSS-1', '2026-02-10', 400_000)
    // A draft counts itself
    const draft = await invoices.getInvoice(books.companyId, first)
    expect(draft.ossThresholdWarning).toMatch(/seuil de 10\s000,00\s€/)
    expect(draft.ossThresholdWarning).toContain('CGI art. 258 A et 259 D, II, 1 et 2')
    await posting.postInvoice(books.companyId, first)
    expect(await oss.ossThresholdOn(books.companyId, '2026-02-10')).toMatchObject({ previousYearCents: 0, currentYearCents: 400_000, exceeded: false })
    // Before the sale: nothing booked yet
    expect(await oss.ossThresholdOn(books.companyId, '2026-02-09')).toMatchObject({ currentYearCents: 0, exceeded: false })

    // A French sale does not count
    const french = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'FR-1', issueDate: '2026-02-20', typeCode: '380', lines: [line('Conseil', 2_000_000)] })
    await posting.postInvoice(books.companyId, french.id)
    expect((await invoices.getInvoice(books.companyId, french.id)).ossThresholdWarning).toBeNull()
    expect(await oss.ossThresholdOn(books.companyId, '2026-03-01')).toMatchObject({ currentYearCents: 400_000, exceeded: false })

    // The sale that takes the total above 10 000,00: taxed in the consumer's member state, no warning
    const second = await ossSale('OSS-2', '2026-03-15', 600_001)
    expect((await invoices.getInvoice(books.companyId, second)).ossThresholdWarning).toBeNull()
    await posting.postInvoice(books.companyId, second)
    expect(await oss.ossThresholdOn(books.companyId, '2026-03-15')).toMatchObject({ currentYearCents: 1_000_001, exceeded: true, warning: null })
    // The first sale, examined on its own day, was below
    expect((await invoices.getInvoice(books.companyId, first)).ossThresholdWarning).not.toBeNull()
  })

  it('lists the quarters of the one-stop shop returns from the first sale with another member state\'s VAT, nil quarters included', async () => {
    const { loadOssDeadlineQuarters } = await import('@/lib/vat-returns/oss-return.service')
    const quarters = await loadOssDeadlineQuarters(books.companyId, '2025-01-01', '2026-08-10')
    expect(quarters).toEqual([
      { quarter: '2026-T1', vatCents: 200_000 },
      { quarter: '2026-T2', vatCents: 0 },
      { quarter: '2026-T3', vatCents: 0 },
    ])
    expect(await loadOssDeadlineQuarters(books.companyId, '2026-04-01', '2026-05-10')).toEqual([{ quarter: '2026-T2', vatCents: 0 }])
  })
})

describe('place of the sale from @kledg/law (pure)', () => {
  it('places goods by CGI art. 258 A and services by CGI art. 259 D until 2026, both by CIBS art. L232-16 and L232-18 from 2027 (GAPS 279)', async () => {
    const { judgeOssThreshold } = await import('../oss-threshold.service')
    for (const nature of [{ goods: true, services: false }, { goods: false, services: true }, { goods: true, services: true }]) {
      expect(judgeOssThreshold({ asOf: '2026-06-01', previousYearCents: 0, currentYearCents: 500_000, nature })).toMatchObject({ exceeded: false })
      expect(judgeOssThreshold({ asOf: '2026-06-01', previousYearCents: 0, currentYearCents: 5_000_000_000, nature })).toMatchObject({ exceeded: true, warning: null })
      expect(judgeOssThreshold({ asOf: '2027-06-01', previousYearCents: 1_000_001, currentYearCents: 0, nature })).toMatchObject({ exceeded: true })
      expect(judgeOssThreshold({ asOf: '2027-06-01', previousYearCents: 0, currentYearCents: 500_000, nature })).toMatchObject({ exceeded: false })
    }
  })
})
