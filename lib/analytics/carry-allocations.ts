/**
 * Tags of a draft whose lines are replaced (updateDraftEntry, #197,
 * docs/analytique.md): editing a draft deletes and recreates its lines, so
 * their allocations would go with them. The shares of the old lines are read
 * first, then given back to the new lines that are the same (account,
 * debit, credit): editing the label, the date or another line of a draft
 * keeps its tags. A line whose account or amount changed loses its tags,
 * since its shares would no longer add up to it.
 */

import type { Prisma } from '@prisma/client'
import { parseCents } from '@/lib/utils/money'

type Db = Prisma.TransactionClient

const cents = (value: Prisma.Decimal) => parseCents(value.toString()) ?? 0

export type PreviousAllocations = Awaited<ReturnType<typeof allocationsOfEntryInTx>>

/** The tagged lines of an entry with their shares, before its lines are replaced. */
export async function allocationsOfEntryInTx(db: Db, entryId: string) {
  const lines = await db.entryLine.findMany({
    where: { accountingEntryId: entryId, allocations: { some: {} } },
    select: { accountId: true, debit: true, credit: true, allocations: { select: { companyId: true, axisId: true, tagId: true, amount: true } } },
  })
  return lines.map((l) => ({ accountId: l.accountId, debitCents: cents(l.debit), creditCents: cents(l.credit), allocations: l.allocations }))
}

/** Gives the shares back to the same lines; answers how many tagged lines lost their tags. */
export async function carryAllocationsInTx(db: Db, entryId: string, previous: PreviousAllocations): Promise<number> {
  if (previous.length === 0) return 0
  const lines = await db.entryLine.findMany({ where: { accountingEntryId: entryId }, select: { id: true, accountId: true, debit: true, credit: true } })
  const free = lines.map((l) => ({ id: l.id, accountId: l.accountId, debitCents: cents(l.debit), creditCents: cents(l.credit), used: false }))
  const creates: Prisma.EntryLineAllocationCreateManyInput[] = []
  for (const old of previous) {
    const match = free.find((l) => !l.used && l.accountId === old.accountId && l.debitCents === old.debitCents && l.creditCents === old.creditCents)
    if (!match) continue
    match.used = true
    for (const a of old.allocations) creates.push({ companyId: a.companyId, entryLineId: match.id, axisId: a.axisId, tagId: a.tagId, amount: a.amount })
  }
  if (creates.length > 0) await db.entryLineAllocation.createMany({ data: creates })
  return previous.length - free.filter((l) => l.used).length
}

/**
 * Tags of a contre-passation (reverseEntry): each line of the reversal takes
 * the shares of the line it cancels, negated, so the reversed amount leaves
 * the same tags it went to and the analytic result of each tag nets to
 * zero, like the books. `accountOf` maps an account of the original to the
 * account of the reversal (another fiscal year's chart, by number).
 */
export async function reverseAllocationsInTx(db: Db, originalEntryId: string, reversalEntryId: string, accountOf: (accountId: string) => string): Promise<void> {
  const tagged = await allocationsOfEntryInTx(db, originalEntryId)
  if (tagged.length === 0) return
  const lines = await db.entryLine.findMany({ where: { accountingEntryId: reversalEntryId }, select: { id: true, accountId: true, debit: true, credit: true } })
  const free = lines.map((l) => ({ id: l.id, accountId: l.accountId, debitCents: cents(l.debit), creditCents: cents(l.credit), used: false }))
  const creates: Prisma.EntryLineAllocationCreateManyInput[] = []
  for (const old of tagged) {
    const accountId = accountOf(old.accountId)
    const match = free.find((l) => !l.used && l.accountId === accountId && l.debitCents === old.creditCents && l.creditCents === old.debitCents)
    if (!match) continue
    match.used = true
    for (const a of old.allocations) creates.push({ companyId: a.companyId, entryLineId: match.id, axisId: a.axisId, tagId: a.tagId, amount: a.amount.negated() })
  }
  if (creates.length > 0) await db.entryLineAllocation.createMany({ data: creates })
}
