/**
 * Allocation keys and the analytic tags of assignment rules against
 * PostgreSQL (#197 phase 2, docs/analytique.md; skipped without the server):
 * a key adds up to exactly 100 % of tags of its own axis, applying it copies
 * its split onto the line (changing the key later leaves the line as it is),
 * an archived key is refused, a key, tag or axis a rule uses is not deleted,
 * a rule saves, replaces and duplicates its tags, and applying it tags the
 * class 6 and 7 lines of its draft (PCG 2026 art. 1131-1: the analytic split
 * never changes the entry), logged with the rule as source, skipping what
 * was archived since.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('analytic_keys')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let keys: typeof import('../manage-keys.service')
let tagging: typeof import('../set-entry-analytics.service')
let rules: typeof import('@/lib/transactions/manage-rules.service')
let executor: typeof import('@/lib/transactions/rule-executor')

describe.skipIf(!available)('allocation keys and rule analytics (PostgreSQL)', () => {
  let books: Books
  let other: Books
  let txCounter = 0

  beforeAll(async () => {
    await prepareTestDatabase('analytic_keys')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    keys = await import('../manage-keys.service')
    tagging = await import('../set-entry-analytics.service')
    rules = await import('@/lib/transactions/manage-rules.service')
    executor = await import('@/lib/transactions/rule-executor')
  })

  beforeEach(async () => {
    await prepareTestDatabase('analytic_keys')
    txCounter = 0
    books = await seedBooks(prisma, svc, { siren: '940000401', slug: 'keys-a' })
    other = await seedBooks(prisma, svc, { siren: '940000402', slug: 'keys-b' })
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

  async function rentKey() {
    const site = await siteAxis()
    const key = await keys.createAnalyticKey(books.companyId, site.axis.id, {
      name: 'Loyer',
      shares: [
        { tagId: site.lyon.id, percent: 66.67 },
        { tagId: site.paris.id, percent: 33.33 },
      ],
    })
    return { ...site, key }
  }

  const lineOf = (e: { lines: Array<{ id: string; account: { code: string } }> }, code: string) => e.lines.find((l) => l.account.code === code)!.id

  async function purchase(amount: string) {
    return svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.OD,
      date: '2026-03-02',
      description: 'Loyer mars',
      reference: null,
      status: 'validated',
      lines: [
        { accountId: books.accounts['6064'], debit: amount, credit: '0' },
        { accountId: books.accounts['512000'], debit: '0', credit: amount },
      ],
    })
  }

  /** A bank debit of company A, for a rule to apply. */
  async function bankDebit(amount: string) {
    txCounter += 1
    const connection = await prisma.bankConnection.create({ data: { companyId: books.companyId, login: `login-${txCounter}`, secretKeyEncrypted: 'encrypted' } })
    const account = await prisma.bankAccount.create({ data: { bankConnectionId: connection.id, externalAccountId: `ext-${txCounter}`, name: 'Compte courant' } })
    const tx = await prisma.bankTransaction.create({
      data: { bankAccountId: account.id, externalTransactionId: `tx-${txCounter}`, amount, side: 'debit', date: new Date('2026-03-15T00:00:00Z'), label: 'PRLV LOYER', reference: 'REF-1' },
    })
    return tx.id
  }

  function ruleInput(analytics: Array<{ axisId: string; tagId?: string; keyId?: string }>) {
    return {
      name: 'Loyer',
      journalCode: 'BQ',
      conditions: [{ conditionType: 'label', operator: 'contains', value: 'LOYER' }],
      entryLines: [{ accountCode: '6064', lineType: 'auto', amountType: 'full', order: 0 }],
      analytics,
    }
  }

  describe('keys', () => {
    it('creates a key of 100 %, lists it with its shares, renames and archives it', async () => {
      const { axis, key } = await rentKey()
      expect(key.shares.map((s) => [s.tagName, s.percent])).toEqual([
        ['Lyon', 66.67],
        ['Paris', 33.33],
      ])
      await keys.updateAnalyticKey(books.companyId, key.id, { name: 'Loyers', archived: true })
      const [listed] = await manage.listAnalyticAxes(books.companyId)
      expect(listed.id).toBe(axis.id)
      expect(listed.keys.map((k) => [k.name, k.archived, k.ruleCount])).toEqual([['Loyers', true, 0]])
      expect(await prisma.auditLog.count({ where: { companyId: books.companyId, action: { startsWith: 'ANALYTIC_KEY_' } } })).toBe(2)
      // The change is logged with the key as it was: rules apply it as it is when they run
      const update = await prisma.auditLog.findFirstOrThrow({ where: { companyId: books.companyId, action: 'ANALYTIC_KEY_UPDATE' } })
      expect(update.metadata).toMatchObject({ name: 'Loyers', archived: true, before: { name: key.name, archived: false } })
      expect((update.metadata as { before: { shares: unknown[] } }).before.shares).toHaveLength(2)
    })

    it('refuses a split that is not 100 %, a tag twice, a tag of another axis or an archived tag', async () => {
      const { axis, lyon, paris } = await siteAxis()
      const otherAxis = await manage.createAnalyticAxis(books.companyId, { name: 'Projet' })
      const project = await manage.createAnalyticTag(books.companyId, otherAxis.id, { name: 'Nord' })
      const create = (shares: Array<{ tagId: string; percent: number }>) => keys.createAnalyticKey(books.companyId, axis.id, { name: 'Clé', shares })
      await expect(create([{ tagId: lyon.id, percent: 50 }, { tagId: paris.id, percent: 49.99 }])).rejects.toThrow(/99,99 %|99,99 %/)
      await expect(create([{ tagId: lyon.id, percent: 50 }, { tagId: lyon.id, percent: 50 }])).rejects.toMatchObject({ statusCode: 400 })
      await expect(create([{ tagId: lyon.id, percent: 50 }, { tagId: project.id, percent: 50 }])).rejects.toMatchObject({ statusCode: 400 })
      await expect(create([{ tagId: lyon.id, percent: 50.001 }, { tagId: paris.id, percent: 49.999 }])).rejects.toMatchObject({ statusCode: 400 })
      await manage.updateAnalyticTag(books.companyId, paris.id, { archived: true })
      await expect(create([{ tagId: lyon.id, percent: 50 }, { tagId: paris.id, percent: 50 }])).rejects.toMatchObject({ statusCode: 409 })
      expect(await prisma.analyticKey.count()).toBe(0)
    })

    it('answers 404 for the key or axis of another company', async () => {
      const { axis, lyon, key } = await rentKey()
      await expect(keys.createAnalyticKey(other.companyId, axis.id, { name: 'X', shares: [{ tagId: lyon.id, percent: 100 }] })).rejects.toMatchObject({ statusCode: 404 })
      await expect(keys.updateAnalyticKey(other.companyId, key.id, { name: 'X' })).rejects.toMatchObject({ statusCode: 404 })
      await expect(keys.deleteAnalyticKey(other.companyId, key.id)).rejects.toMatchObject({ statusCode: 404 })
    })

    it('splits a line by a key to the cent, and keeps the split when the key changes', async () => {
      const { axis, lyon, paris, key } = await rentKey()
      const e = await purchase('1000.00')
      const saved = await tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, keyId: key.id }] }] })
      const line = saved.lines.find((l) => l.accountCode === '6064')!
      expect(line.allocations.map((a) => [a.tagName, a.amountCents])).toEqual([
        ['Lyon', 66_670],
        ['Paris', 33_330],
      ])
      expect(saved.history[0].changes[0].keyName).toBe('Loyer')

      await keys.updateAnalyticKey(books.companyId, key.id, { shares: [{ tagId: lyon.id, percent: 50 }, { tagId: paris.id, percent: 50 }] })
      const after = await tagging.getEntryAnalytics(books.companyId, e.id)
      expect(after.lines.find((l) => l.accountCode === '6064')!.allocations.map((a) => a.amountCents)).toEqual([66_670, 33_330])

      await keys.updateAnalyticKey(books.companyId, key.id, { archived: true })
      await expect(tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: axis.id, keyId: key.id }] }] })).rejects.toMatchObject({ statusCode: 409 })
      // Deleting a key leaves the lines it split as they are
      await keys.deleteAnalyticKey(books.companyId, key.id)
      expect((await tagging.getEntryAnalytics(books.companyId, e.id)).lines.find((l) => l.accountCode === '6064')!.allocations).toHaveLength(2)
    })

    it('refuses a key of another axis or another company on a line', async () => {
      const { key } = await rentKey()
      const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet', tags: ['Nord'] })
      const e = await purchase('100.00')
      await expect(tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: project.id, keyId: key.id }] }] })).rejects.toMatchObject({ statusCode: 400 })
      const foreign = await manage.createAnalyticAxis(other.companyId, { name: 'Site', tags: ['A'] })
      const foreignKey = await keys.createAnalyticKey(other.companyId, foreign.id, { name: 'K', shares: [{ tagId: foreign.tags[0].id, percent: 100 }] })
      await expect(tagging.setEntryAnalytics(books.companyId, e.id, { lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: project.id, keyId: foreignKey.id }] }] })).rejects.toMatchObject({ statusCode: 404 })
    })
  })

  describe('rules', () => {
    it('saves, keeps, replaces and duplicates the analytics of a rule', async () => {
      const { axis, lyon, key } = await rentKey()
      const created = await rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, keyId: key.id }]))
      expect(created.analytics.map((a) => [a.axis.name, a.key?.name])).toEqual([['Établissement', 'Loyer']])

      // Omitted: kept
      const renamed = await rules.updateRule(books.companyId, created.id, { name: 'Loyer bureaux' })
      expect(renamed.analytics).toHaveLength(1)
      // Given: replaced
      const retagged = await rules.updateRule(books.companyId, created.id, { analytics: [{ axisId: axis.id, tagId: lyon.id }] })
      expect(retagged.analytics.map((a) => a.tag?.name)).toEqual(['Lyon'])

      const { copy } = await rules.duplicateRule(books.companyId, created.id)
      expect(copy.analytics.map((a) => a.tagId)).toEqual([lyon.id])

      const cleared = await rules.updateRule(books.companyId, created.id, { analytics: [] })
      expect(cleared.analytics).toEqual([])
    })

    it('refuses an axis twice, an archived key and the tag of another company', async () => {
      const { axis, lyon, paris, key } = await rentKey()
      await expect(rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, tagId: lyon.id }, { axisId: axis.id, tagId: paris.id }]))).rejects.toMatchObject({ statusCode: 400 })
      await keys.updateAnalyticKey(books.companyId, key.id, { archived: true })
      await expect(rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, keyId: key.id }]))).rejects.toMatchObject({ statusCode: 409 })
      const foreign = await manage.createAnalyticAxis(other.companyId, { name: 'Site', tags: ['A'] })
      await expect(rules.createRule(books.companyId, ruleInput([{ axisId: foreign.id, tagId: foreign.tags[0].id }]))).rejects.toMatchObject({ statusCode: 404 })
      expect(await prisma.transactionRule.count({ where: { companyId: books.companyId } })).toBe(0)
    })

    it('blocks deleting a key, tag or axis a rule uses', async () => {
      const { axis, lyon, key } = await rentKey()
      const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet', tags: ['Nord'] })
      await rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, keyId: key.id }, { axisId: project.id, tagId: project.tags[0].id }]))
      await expect(keys.deleteAnalyticKey(books.companyId, key.id)).rejects.toMatchObject({ statusCode: 409 })
      await expect(manage.deleteAnalyticTag(books.companyId, project.tags[0].id)).rejects.toMatchObject({ statusCode: 409 })
      await expect(manage.deleteAnalyticAxis(books.companyId, axis.id)).rejects.toMatchObject({ statusCode: 409 })
      // A tag in a key is not deleted either
      await expect(manage.deleteAnalyticTag(books.companyId, lyon.id)).rejects.toMatchObject({ statusCode: 409 })
      expect((await manage.listAnalyticAxes(books.companyId)).find((a) => a.id === axis.id)!.keys[0].ruleCount).toBe(1)
    })

    it('tags the class 6 line of the draft a rule creates, by key, and logs the rule as source', async () => {
      const { axis, key } = await rentKey()
      const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet', tags: ['Nord'] })
      const rule = await rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, keyId: key.id }, { axisId: project.id, tagId: project.tags[0].id }]))
      const applied = await executor.applyRule(rule.id, await bankDebit('300.00'), books.companyId)
      expect(applied).toMatchObject({ success: true })

      const analytics = await tagging.getEntryAnalytics(books.companyId, applied.entryId!)
      const charge = analytics.lines.find((l) => l.accountCode === '6064')!
      expect(charge.allocations.map((a) => `${a.tagName} ${a.amountCents}`).sort()).toEqual(['Lyon 20001', 'Nord 30000', 'Paris 9999'])
      // The bank line (class 5) is never tagged
      expect(analytics.lines.filter((l) => l.accountCode !== '6064').every((l) => l.allocations.length === 0)).toBe(true)
      expect(analytics.history[0].source).toEqual({ kind: 'rule', ruleId: rule.id, ruleName: 'Loyer' })
    })

    it('skips what was archived since the rule was saved', async () => {
      const { axis, key } = await rentKey()
      const rule = await rules.createRule(books.companyId, ruleInput([{ axisId: axis.id, keyId: key.id }]))
      await keys.updateAnalyticKey(books.companyId, key.id, { archived: true })
      const applied = await executor.applyRule(rule.id, await bankDebit('100.00'), books.companyId)
      expect(applied).toMatchObject({ success: true })
      const analytics = await tagging.getEntryAnalytics(books.companyId, applied.entryId!)
      expect(analytics.lines.every((l) => l.allocations.length === 0)).toBe(true)
      const log = await prisma.auditLog.findFirstOrThrow({ where: { companyId: books.companyId, action: tagging.ANALYTIC_CHANGE_ACTION } })
      expect((log.metadata as { skipped: string[] }).skipped).toEqual(['clé « Loyer » archivée ou avec une étiquette archivée'])
    })
  })
})
