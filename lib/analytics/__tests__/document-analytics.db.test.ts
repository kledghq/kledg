/**
 * Analytic tags of documents and the tag filter of the reports against
 * PostgreSQL (#197 phase 3, docs/analytique.md; skipped without the server):
 * an invoice keeps a tag or key per axis until it is posted, posting gives
 * them to the class 7 lines of its entry (PCG 2026 art. 1131-1: the analytic
 * split never changes the entry), they are read only once posted and come
 * back after unposting, a tag an invoice uses is not deleted, a
 * reconciliation that keeps a rule's suggestion takes its tags, and the
 * general ledger and trial balance filtered on a tag show its share only.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('document_analytics')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let keys: typeof import('../manage-keys.service')
let tagging: typeof import('../set-entry-analytics.service')
let documents: typeof import('../document-analytics.service')
let invoices: typeof import('@/lib/invoices/manage-invoices.service')
let posting: typeof import('@/lib/invoices/post-invoice.service')
let rules: typeof import('@/lib/transactions/manage-rules.service')
let reconciliation: typeof import('@/lib/reconciliation/service')
let ledger: typeof import('@/lib/reports/ledger/ledger.service')
let trialBalance: typeof import('@/lib/reports/trial-balance/get-trial-balance.service')

const line = (label: string, unitPriceCents: number) => ({ label, quantity: '1', unitPriceCents, vatRateBp: 2000, accountCode: null, nature: 'SERVICES' as const, fixedAsset: false })

describe.skipIf(!available)('document analytics and the tag filter (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('document_analytics')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    keys = await import('../manage-keys.service')
    tagging = await import('../set-entry-analytics.service')
    documents = await import('../document-analytics.service')
    invoices = await import('@/lib/invoices/manage-invoices.service')
    posting = await import('@/lib/invoices/post-invoice.service')
    rules = await import('@/lib/transactions/manage-rules.service')
    reconciliation = await import('@/lib/reconciliation/service')
    ledger = await import('@/lib/reports/ledger/ledger.service')
    trialBalance = await import('@/lib/reports/trial-balance/get-trial-balance.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('document_analytics')
    books = await seedBooks(prisma, svc, { siren: '940000501', slug: 'docs-a' })
    other = await seedBooks(prisma, svc, { siren: '940000502', slug: 'docs-b' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function setup() {
    const site = await manage.createAnalyticAxis(books.companyId, { name: 'Établissement', tags: ['Lyon', 'Paris'] })
    const [lyon, paris] = site.tags
    const key = await keys.createAnalyticKey(books.companyId, site.id, {
      name: 'Moitié',
      shares: [
        { tagId: lyon.id, percent: 75 },
        { tagId: paris.id, percent: 25 },
      ],
    })
    const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet', tags: ['Nord'] })
    return { site, lyon, paris, key, project, nord: project.tags[0] }
  }

  async function sale(number: string, cents = 100_000) {
    return invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number, numbering: 'recorded', issueDate: '2026-03-01', typeCode: '380', lines: [line('Vente', cents)] })
  }

  it('gives the invoice’s tag and key to its sales line when posted, read only until it is unposted', async () => {
    const { site, project, key, nord } = await setup()
    const invoice = await sale('V1')
    const set = await documents.setDocumentAnalytics('invoice', books.companyId, invoice.id, [
      { axisId: site.id, keyId: key.id },
      { axisId: project.id, tagId: nord.id },
    ])
    expect(set.editable).toBe(true)
    expect(set.analytics.map((a) => [a.axisName, a.name]).sort()).toEqual([
      ['Projet', 'Nord'],
      ['Établissement', 'Moitié'],
    ])

    const posted = await posting.postInvoice(books.companyId, invoice.id)
    const analytics = await tagging.getEntryAnalytics(books.companyId, posted.entryId)
    const sales = analytics.lines.find((l) => l.accountCode.startsWith('7'))!
    expect(sales.allocations.map((a) => `${a.tagName} ${Math.abs(a.amountCents)}`).sort()).toEqual(['Lyon 75000', 'Nord 100000', 'Paris 25000'])
    // The customer and VAT lines are never tagged
    expect(analytics.lines.filter((l) => !l.accountCode.startsWith('7')).every((l) => l.allocations.length === 0)).toBe(true)
    expect(analytics.history[0].source).toEqual({ kind: 'invoice', invoiceId: invoice.id, number: 'V1' })

    const read = await documents.getDocumentAnalytics('invoice', books.companyId, invoice.id)
    expect(read).toMatchObject({ editable: false, entryId: posted.entryId })
    await expect(documents.setDocumentAnalytics('invoice', books.companyId, invoice.id, [])).rejects.toMatchObject({ statusCode: 409 })

    await posting.unpostInvoice(books.companyId, invoice.id)
    expect((await documents.getDocumentAnalytics('invoice', books.companyId, invoice.id)).editable).toBe(true)
    await documents.setDocumentAnalytics('invoice', books.companyId, invoice.id, [{ axisId: project.id, tagId: nord.id }])
    const again = await posting.postInvoice(books.companyId, invoice.id)
    const retagged = await tagging.getEntryAnalytics(books.companyId, again.entryId)
    expect(retagged.lines.find((l) => l.accountCode.startsWith('7'))!.allocations.map((a) => a.tagName)).toEqual(['Nord'])
    expect(await prisma.auditLog.count({ where: { companyId: books.companyId, action: 'ANALYTIC_DOCUMENT_UPDATE' } })).toBe(2)
  })

  it('refuses an axis twice, a tag of another company, and the invoice of another company', async () => {
    const { site, lyon, paris } = await setup()
    const invoice = await sale('V2')
    await expect(
      documents.setDocumentAnalytics('invoice', books.companyId, invoice.id, [
        { axisId: site.id, tagId: lyon.id },
        { axisId: site.id, tagId: paris.id },
      ]),
    ).rejects.toMatchObject({ statusCode: 400 })
    const foreign = await manage.createAnalyticAxis(other.companyId, { name: 'Site', tags: ['A'] })
    await expect(documents.setDocumentAnalytics('invoice', books.companyId, invoice.id, [{ axisId: foreign.id, tagId: foreign.tags[0].id }])).rejects.toMatchObject({ statusCode: 404 })
    await expect(documents.getDocumentAnalytics('invoice', other.companyId, invoice.id)).rejects.toMatchObject({ statusCode: 404 })
    await expect(documents.setDocumentAnalytics('invoice', other.companyId, invoice.id, [])).rejects.toMatchObject({ statusCode: 404 })
    expect(await prisma.invoiceAnalytic.count()).toBe(0)
  })

  it('blocks deleting a tag, key or axis an invoice uses, and lets the invoice go', async () => {
    const { site, key, project, nord } = await setup()
    const invoice = await sale('V3')
    await documents.setDocumentAnalytics('invoice', books.companyId, invoice.id, [
      { axisId: site.id, keyId: key.id },
      { axisId: project.id, tagId: nord.id },
    ])
    await expect(manage.deleteAnalyticTag(books.companyId, nord.id)).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/1 facture/) })
    await expect(keys.deleteAnalyticKey(books.companyId, key.id)).rejects.toMatchObject({ statusCode: 409 })
    await expect(manage.deleteAnalyticAxis(books.companyId, project.id)).rejects.toMatchObject({ statusCode: 409 })
    await invoices.deleteInvoice(books.companyId, invoice.id)
    expect(await prisma.invoiceAnalytic.count()).toBe(0)
    await manage.deleteAnalyticTag(books.companyId, nord.id)
  })

  it('tags a reconciliation that keeps the suggestion of a rule, and ignores the rule of another company', async () => {
    const { project, nord } = await setup()
    const rule = await rules.createRule(books.companyId, {
      name: 'Fournitures',
      journalCode: 'BQ',
      conditions: [{ conditionType: 'label', operator: 'contains', value: 'PAPETERIE' }],
      entryLines: [{ accountCode: '6064', lineType: 'auto', amountType: 'full', order: 0 }],
      analytics: [{ axisId: project.id, tagId: nord.id }],
    })
    const foreignRule = await rules.createRule(other.companyId, {
      name: 'Autre',
      journalCode: 'BQ',
      conditions: [{ conditionType: 'label', operator: 'contains', value: 'X' }],
      entryLines: [{ accountCode: '6064', lineType: 'auto', amountType: 'full', order: 0 }],
    })
    const account = await prisma.bankAccount.findFirstOrThrow({ where: { bankConnection: { companyId: books.companyId } } })
    const reconcile = async (n: number, ruleId: string) => {
      const tx = await prisma.bankTransaction.create({
        data: { bankAccountId: account.id, externalTransactionId: `tx-${n}`, amount: '120.00', side: 'debit', date: new Date('2026-03-15T00:00:00Z'), label: 'CB PAPETERIE' },
      })
      const result = await reconciliation.reconcileWithNewEntry(books.companyId, tx.id, {
        journalId: books.journals.BQ,
        date: '2026-03-15',
        lines: [{ accountId: books.accounts['6064'], debit: 12_000, credit: null }],
        ruleId,
      })
      return tagging.getEntryAnalytics(books.companyId, result.id)
    }

    const tagged = await reconcile(1, rule.id)
    expect(tagged.lines.find((l) => l.accountCode === '6064')!.allocations.map((a) => [a.tagName, a.amountCents])).toEqual([['Nord', 12_000]])
    expect(tagged.history[0].source).toEqual({ kind: 'rule', ruleId: rule.id, ruleName: 'Fournitures' })
    const untouched = await reconcile(2, foreignRule.id)
    expect(untouched.lines.every((l) => l.allocations.length === 0)).toBe(true)
  })

  it('filters the general ledger and the trial balance on the share of a tag', async () => {
    const { site, key, lyon } = await setup()
    const keyed = await sale('V4', 100_000)
    await documents.setDocumentAnalytics('invoice', books.companyId, keyed.id, [{ axisId: site.id, keyId: key.id }])
    const first = await posting.postInvoice(books.companyId, keyed.id)
    // An untagged sale stays out of the filtered reports
    const second = await posting.postInvoice(books.companyId, (await sale('V5', 50_000)).id)
    // The reports count validated entries only
    await svc.validateEntries(books.companyId, [first.entryId, second.entryId])

    const period = { companyId: books.companyId, startDate: new Date('2026-01-01T00:00:00Z'), endDate: new Date('2026-12-31T00:00:00Z') }
    const filtered = await ledger.getLedger({ ...period, withLines: true, analyticTag: { axisId: site.id, tagId: lyon.id } })
    expect(filtered.analyticTag).toMatchObject({ axisName: 'Établissement', tagName: 'Lyon' })
    expect(filtered.accounts.map((a) => [a.account.code, a.movements.debit, a.movements.credit])).toEqual([['706000', 0, 750]])

    const unfiltered = await trialBalance.getTrialBalance(books.companyId, period.startDate, period.endDate)
    expect(unfiltered.balances.find((b) => b.code === '706000')!.movementCredit).toBe(1500)
    const balance = await trialBalance.getTrialBalance(books.companyId, period.startDate, period.endDate, { axisId: site.id, tagId: lyon.id })
    expect(balance.balances.map((b) => [b.code, b.movementCredit])).toEqual([['706000', 750]])
    expect(balance.analyticTag?.tagName).toBe('Lyon')

    // A tag of another axis or another company is 404
    const foreign = await manage.createAnalyticAxis(other.companyId, { name: 'Site', tags: ['A'] })
    await expect(ledger.getLedger({ ...period, analyticTag: { axisId: foreign.id, tagId: foreign.tags[0].id } })).rejects.toMatchObject({ statusCode: 404 })
  })
})
