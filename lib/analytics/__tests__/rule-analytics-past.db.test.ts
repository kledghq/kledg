/**
 * A rule's tags given to the entries already created from the transactions
 * it matches (#197, docs/analytique.md; skipped without the server): only
 * the class 6 and 7 lines without tag on an axis of the rule, never a line
 * tagged by hand, never an entry of a transaction the rule does not match,
 * a preview that writes nothing, the rule as source in the history, and
 * nothing for a rule of another company or without tags.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('rule_analytics_past')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let past: typeof import('../rule-analytics-past.service')
let tagging: typeof import('../set-entry-analytics.service')
let rules: typeof import('@/lib/transactions/manage-rules.service')
let executor: typeof import('@/lib/transactions/rule-executor')

describe.skipIf(!available)('rule tags applied to past entries (PostgreSQL)', () => {
  let books: Books
  let other: Books
  let txCounter = 0

  beforeAll(async () => {
    await prepareTestDatabase('rule_analytics_past')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    past = await import('../rule-analytics-past.service')
    tagging = await import('../set-entry-analytics.service')
    rules = await import('@/lib/transactions/manage-rules.service')
    executor = await import('@/lib/transactions/rule-executor')
  })

  beforeEach(async () => {
    await prepareTestDatabase('rule_analytics_past')
    txCounter = 0
    books = await seedBooks(prisma, svc, { siren: '940000411', slug: 'past-a' })
    other = await seedBooks(prisma, svc, { siren: '940000412', slug: 'past-b' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function siteAxis() {
    const axis = await manage.createAnalyticAxis(books.companyId, { name: 'Établissement' })
    const lyon = await manage.createAnalyticTag(books.companyId, axis.id, { name: 'Lyon' })
    const paris = await manage.createAnalyticTag(books.companyId, axis.id, { name: 'Paris' })
    return { axis, lyon, paris }
  }

  const lineOf = (e: { lines: Array<{ id: string; account: { code: string } }> }, code: string) => e.lines.find((l) => l.account.code === code)!.id

  /** A bank debit of company A, for a rule to apply. */
  async function bankDebit(amount: string, label = 'PRLV LOYER') {
    txCounter += 1
    const connection =
      (await prisma.bankConnection.findFirst({ where: { companyId: books.companyId } })) ??
      (await prisma.bankConnection.create({ data: { companyId: books.companyId, login: 'login', secretKeyEncrypted: 'encrypted' } }))
    const account =
      (await prisma.bankAccount.findFirst({ where: { bankConnectionId: connection.id } })) ??
      (await prisma.bankAccount.create({ data: { bankConnectionId: connection.id, externalAccountId: 'ext', name: 'Compte courant' } }))
    const tx = await prisma.bankTransaction.create({
      data: { bankAccountId: account.id, externalTransactionId: `tx-${txCounter}`, amount, side: 'debit', date: new Date('2026-03-15T00:00:00Z'), label, reference: 'REF-1' },
    })
    return tx.id
  }

  function ruleInput(analytics: Array<{ axisId: string; tagId?: string; keyId?: string }>, word = 'LOYER') {
    return {
      name: word === 'LOYER' ? 'Loyer' : word,
      journalCode: 'BQ',
      conditions: [{ conditionType: 'label', operator: 'contains', value: word }],
      entryLines: [{ accountCode: '6064', lineType: 'auto', amountType: 'full', order: 0 }],
      analytics,
    }
  }

  it('tags the untagged lines of the entries the rule created, keeps a line tagged by hand, after a preview', async () => {
    const { axis, lyon, paris } = await siteAxis()
    const rule = await rules.createRule(books.companyId, ruleInput([]))
    const other = await rules.createRule(books.companyId, ruleInput([], 'EDF'))
    const first = await executor.applyRule(rule.id, await bankDebit('300.00'), books.companyId)
    const second = await executor.applyRule(rule.id, await bankDebit('120.00'), books.companyId)
    const elsewhere = await executor.applyRule(other.id, await bankDebit('80.00', 'PRLV EDF'), books.companyId)
    // Tagged by hand before the rule got tags: stays Paris
    const secondEntry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: second.entryId! }, include: { lines: { include: { account: true } } } })
    await tagging.setEntryAnalytics(books.companyId, second.entryId!, { lines: [{ lineId: lineOf(secondEntry, '6064'), axes: [{ axisId: axis.id, shares: [{ tagId: paris.id, percent: 100 }] }] }] })

    await expect(past.applyRuleAnalyticsToPast(books.companyId, rule.id, { dryRun: false })).rejects.toMatchObject({ statusCode: 409 })
    await rules.updateRule(books.companyId, rule.id, ruleInput([{ axisId: axis.id, tagId: lyon.id }]))

    const before = await prisma.entryLineAllocation.count()
    expect(await past.applyRuleAnalyticsToPast(books.companyId, rule.id, { dryRun: true })).toEqual({ entries: 1, lines: 1, remaining: 0, dryRun: true })
    expect(await prisma.entryLineAllocation.count()).toBe(before)

    expect(await past.applyRuleAnalyticsToPast(books.companyId, rule.id, { dryRun: false })).toEqual({ entries: 1, lines: 1, remaining: 0, dryRun: false })
    const tagsOf = async (entryId: string) => (await tagging.getEntryAnalytics(books.companyId, entryId)).lines.flatMap((l) => l.allocations.map((a) => `${l.accountCode} ${a.tagName} ${a.amountCents}`))
    expect(await tagsOf(first.entryId!)).toEqual(['6064 Lyon 30000'])
    expect(await tagsOf(second.entryId!)).toEqual(['6064 Paris 12000'])
    expect(await tagsOf(elsewhere.entryId!)).toEqual([])
    expect((await tagging.getEntryAnalytics(books.companyId, first.entryId!)).history[0].source).toEqual({ kind: 'rule', ruleId: rule.id, ruleName: 'Loyer' })

    // Nothing left: a second run changes nothing
    expect(await past.applyRuleAnalyticsToPast(books.companyId, rule.id, { dryRun: false })).toEqual({ entries: 0, lines: 0, remaining: 0, dryRun: false })
  })

  it('leaves the closed fiscal years, and finds nothing for a rule of another company', async () => {
    const { axis, lyon } = await siteAxis()
    const rule = await rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, tagId: lyon.id }]))
    await prisma.fiscalYear.update({ where: { id: books.fiscalYearId }, data: { isClosed: true } })
    await expect(past.applyRuleAnalyticsToPast(books.companyId, rule.id, { fiscalYearId: books.fiscalYearId, dryRun: true })).rejects.toMatchObject({ statusCode: 409 })
    expect(await past.applyRuleAnalyticsToPast(books.companyId, rule.id, { dryRun: true })).toMatchObject({ entries: 0, lines: 0 })
    await expect(past.applyRuleAnalyticsToPast(other.companyId, rule.id, { dryRun: true })).rejects.toMatchObject({ statusCode: 404 })
  })
})
