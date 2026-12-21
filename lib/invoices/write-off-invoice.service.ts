/**
 * Write-off of an unpaid sales invoice (créance irrécouvrable): one draft
 * entry in the OD journal that takes the receivable out of the books, books
 * the loss excluding tax and takes back the collected VAT (write-off.ts for
 * the rule and its sources: PCG art. 1221-65, CGI art. 272, 1, CIBS art.
 * L214-14 from 2027-01-01).
 *
 * Invariants owned here:
 * - only a sales invoice (type 380) taxed in France, whose entry is
 *   validated, not lettered and not paid in full, is written off, once, for
 *   all that is left unpaid; the entry is linked to the invoice
 *   (Invoice.writeOffEntryId), which then shows "passée en perte" and
 *   accepts no payment;
 * - the collected VAT is taken back only under the conditions of the text
 *   in force on the day of the write-off (lostReceivableVat): otherwise the
 *   write-off is refused with what is missing, never booked with the VAT
 *   left out;
 * - the entry is dated on the day of the write-off, never before the
 *   invoice, in an open fiscal year and period that contain it, on the
 *   accounts of that year;
 * - the write-off is undone by deleting its draft entry (here, or from
 *   Écritures: the link is cleared with the entry); once validated it is
 *   corrected by a contre-passation (PCG art. 1031-3);
 * - writing off and undoing run under the invoice row lock and the lock of
 *   its payments, so a payment and a write-off never interleave.
 */

import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ensureAccounts, ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { loadRootAccount } from '@/lib/accounting/root-account'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { assertEntryWritableInFiscalYear, fiscalYearContaining, GUARDED_FISCAL_YEAR_SELECT } from '@/lib/accounting/entry-guards'
import { createEntryInTx, deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { calendarDay } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { collectivePrefixOf } from '@/lib/tiers/rules'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { accountByRoot, accountsByCode } from './ledger-accounts'
import { INVOICE_NOT_FOUND, invoiceName, lockInvoice } from './manage-invoices.service'
import { lockPayments } from './invoice-payments.service'
import { VAT_ACCOUNT_ROOTS } from './post-invoice.service'
import { movedVatCents, pendingVatOf, pendingVatRoot } from './vat-transfer'
import { lossAccountOf, planWriteOff, WRITE_OFF_EVENTS, type WriteOffEvent, type WriteOffPlan } from './write-off'

type Db = Prisma.TransactionClient | typeof prisma

/** Body of POST /api/invoices/[id]/write-off. */
export const WriteOffInvoiceBodySchema = z.object({
  date: calendarDay('Date du passage en perte invalide'),
  event: z.enum(WRITE_OFF_EVENTS, { error: 'Choisissez le motif du passage en perte' }),
  /** A duplicate of the invoice bearing the mention was sent to the customer. */
  invoiceCorrected: z.boolean().default(false),
  /** The loss is not habitual given the activity and is exceptional by its nature: 678 instead of 654 (PCG art. 1221-65 and 1221-67). */
  exceptional: z.boolean().default(false),
})
export type WriteOffInvoiceInput = Omit<z.infer<typeof WriteOffInvoiceBodySchema>, 'exceptional'> & { exceptional?: boolean }

/** ?date=&event=&invoiceCorrected= of GET /api/invoices/[id]/write-off (the preview). */
export const WriteOffPreviewQuerySchema = z.object({
  date: calendarDay('Date du passage en perte invalide'),
  event: z.enum(WRITE_OFF_EVENTS, { error: 'Choisissez le motif du passage en perte' }).default('irrecoverable'),
  invoiceCorrected: z.enum(['true', 'false']).default('false'),
  exceptional: z.enum(['true', 'false']).default('false'),
})

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

export interface WriteOffPreview extends WriteOffPlan {
  /** Account of the loss: 6541 (invoice of the fiscal year of the write-off) or 6544; 678 for an exceptional loss. */
  lossAccountCode: string
}

async function loadForWriteOff(db: Db, companyId: string, invoiceId: string) {
  const invoice = await db.invoice.findFirst({
    where: { id: invoiceId, companyId },
    select: {
      id: true,
      number: true,
      direction: true,
      typeCode: true,
      vatCountry: true,
      issueDate: true,
      totalInclTax: true,
      totalVat: true,
      writeOffEntryId: true,
      tiers: { select: { name: true, auxiliaryAccountNumber: true } },
      entry: {
        select: {
          id: true,
          status: true,
          fiscalYearId: true,
          lines: { select: { debit: true, credit: true, letteringCode: true, auxiliaryAccountNumber: true, account: { select: { code: true } } } },
        },
      },
      payments: { select: { amount: true, vatTransferEntryId: true } },
    },
  })
  if (!invoice) throw new NotFoundError(INVOICE_NOT_FOUND)
  const name = invoiceName(invoice)
  if (invoice.direction !== 'SALE') throw new ValidationError('Seule une facture de vente se passe en perte : c’est la créance sur le client qui est irrécouvrable.')
  if (invoice.typeCode !== '380') throw new ValidationError('Seule une facture (et non un avoir ou une facture d’acompte) se passe en perte.')
  if (invoice.vatCountry) throw new ValidationError('La TVA de cette vente est due dans un autre État membre (guichet unique) : Kledg ne la passe pas en perte, passez l’écriture à la main.')
  if (!invoice.entry) throw new ConflictError(`${name} n’est pas comptabilisée : il n’y a pas de créance à passer en perte.`)
  if (invoice.writeOffEntryId) throw new ConflictError(`${name} est déjà passée en perte.`)
  if (invoice.entry.status !== 'validated') throw new ConflictError(`Validez d’abord l’écriture de ${name.replace(/^La/, 'la')} : une créance se passe en perte sur une écriture définitive.`)
  const issueDay = calendarDayOf(invoice.issueDate) as string
  const customerHeading = collectivePrefixOf('CUSTOMER', issueDay)
  if (customerHeading === null) throw new ValidationError(`Kledg ne connaît pas la liste des comptes du PCG en vigueur le ${formatIsoDateFr(issueDay)} : la créance ne peut pas être passée en perte.`)
  const tiersLine = invoice.entry.lines.find((l) => l.account.code.startsWith(customerHeading) && l.auxiliaryAccountNumber === invoice.tiers.auxiliaryAccountNumber)
  if (!tiersLine) throw new ConflictError('L’écriture de cette facture n’a plus de ligne de tiers : vérifiez-la dans Écritures.')
  if (tiersLine.letteringCode) throw new ConflictError(`${name} est lettrée (${tiersLine.letteringCode}) : elle est payée, il n’y a rien à passer en perte.`)
  const totalInclTaxCents = cents(invoice.totalInclTax)
  const paidCents = invoice.payments.reduce((sum, p) => sum + cents(p.amount), 0)
  const remaining = totalInclTaxCents - paidCents
  if (remaining <= 0) throw new ConflictError(`${name} est payée : il n’y a rien à passer en perte.`)
  // VAT of services still waiting for the payment (44574), less what the payments already moved
  const pendingRoot = pendingVatRoot('SALE')
  const pending = pendingVatOf('SALE', invoice.entry.lines.filter((l) => l.account.code.startsWith(pendingRoot)))
  const transferIds = invoice.payments.map((p) => p.vatTransferEntryId).filter((id): id is string => !!id)
  const pendingVatCents = Math.max(0, pending - (await movedVatCents(db as Prisma.TransactionClient, 'SALE', transferIds)))
  return { invoice, tiersLine, totalInclTaxCents, totalVatCents: cents(invoice.totalVat), remaining, pendingVatCents, issueDay }
}

async function yearOfWriteOff(db: Db, companyId: string, day: string, issueDay: string) {
  if (day < issueDay) throw new ValidationError(`Le passage en perte ne peut pas précéder la facture du ${formatIsoDateFr(issueDay)}.`)
  const years = await db.fiscalYear.findMany({ where: { companyId }, select: GUARDED_FISCAL_YEAR_SELECT, orderBy: { startDate: 'asc' } })
  const fiscalYear = fiscalYearContaining(years, day)
  if (!fiscalYear) throw new ValidationError(`Aucun exercice ne contient le ${formatIsoDateFr(day)} : créez l’exercice avant de passer la créance en perte.`)
  assertEntryWritableInFiscalYear(fiscalYear, day, 'create')
  return fiscalYear
}

/** What the write-off would book, without writing anything: the amounts, the mention of the duplicate, what is missing. */
export async function previewInvoiceWriteOff(
  companyId: string,
  invoiceId: string,
  input: { date: string; event: WriteOffEvent; invoiceCorrected: boolean; exceptional?: boolean },
): Promise<WriteOffPreview> {
  const loaded = await loadForWriteOff(prisma, companyId, invoiceId)
  const fiscalYear = await yearOfWriteOff(prisma, companyId, input.date, loaded.issueDay)
  const plan = planWriteOff({
    day: input.date,
    event: input.event,
    invoiceCorrected: input.invoiceCorrected,
    totalInclTaxCents: loaded.totalInclTaxCents,
    totalVatCents: loaded.totalVatCents,
    remainingCents: loaded.remaining,
    pendingVatCents: loaded.pendingVatCents,
  })
  return { ...plan, lossAccountCode: lossAccountOf({ currentYear: loaded.invoice.entry!.fiscalYearId === fiscalYear.id, exceptional: input.exceptional ?? false }).code }
}

export interface WriteOffResult extends WriteOffPreview {
  invoiceId: string
  entryId: string
  entryNumber: string
}

export async function writeOffInvoice(companyId: string, invoiceId: string, input: WriteOffInvoiceInput, options: { source?: string } = {}): Promise<WriteOffResult> {
  const result = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, companyId, invoiceId)
    await lockPayments(tx, invoiceId)
    const { invoice, tiersLine, totalInclTaxCents, totalVatCents, remaining, pendingVatCents, issueDay } = await loadForWriteOff(tx, companyId, invoiceId)
    const fiscalYear = await yearOfWriteOff(tx, companyId, input.date, issueDay)
    const plan = planWriteOff({
      day: input.date,
      event: input.event,
      invoiceCorrected: input.invoiceCorrected,
      totalInclTaxCents,
      totalVatCents,
      remainingCents: remaining,
      pendingVatCents,
    })
    // The VAT is never left out: the write-off waits for the conditions of the text in force (CGI art. 272, 1)
    if (plan.refusal) throw new ValidationError(`${plan.refusal} Mention à porter sur le duplicata : « ${plan.mention} ».`)

    const loss = lossAccountOf({ currentYear: invoice.entry!.fiscalYearId === fiscalYear.id, exceptional: input.exceptional ?? false })
    // 6541 and 6544 are in the PCG list, yet a chart may hold 654 alone: opened in the year when missing (PCG art. 1131-1)
    const lossAccountId =
      (await loadRootAccount(tx, companyId, fiscalYear.id, loss.code))?.id ?? (await ensureAccounts(tx, companyId, fiscalYear.id, [{ code: loss.code, label: loss.label }])).get(loss.code)!
    const tiersAccount = (await accountsByCode(tx, companyId, fiscalYear, [tiersLine.account.code])).get(tiersLine.account.code)!
    const purpose = 'ce passage en perte'
    const number = invoice.number ?? ''
    const description = `Créance irrécouvrable, facture ${number} ${invoice.tiers.name}`.slice(0, 250)
    const debit = (accountId: string, amount: number, label: string) => ({ accountId, debit: centsToDecimal(amount), credit: centsToDecimal(0), description: label, auxiliaryAccountNumber: null, auxiliaryAccountLabel: null })
    const lines = [
      ...(plan.lossCents > 0 ? [debit(lossAccountId, plan.lossCents, description)] : []),
      ...(plan.collectedVatCents > 0
        ? [debit((await accountByRoot(tx, companyId, fiscalYear, VAT_ACCOUNT_ROOTS.collected.root, VAT_ACCOUNT_ROOTS.collected.label, purpose)).id, plan.collectedVatCents, `${description}, TVA collectée récupérée (${plan.source})`.slice(0, 250))]
        : []),
      ...(plan.pendingVatCents > 0
        ? [
            debit(
              (await accountByRoot(tx, companyId, fiscalYear, VAT_ACCOUNT_ROOTS.collectedPending.root, VAT_ACCOUNT_ROOTS.collectedPending.label, purpose)).id,
              plan.pendingVatCents,
              `${description}, TVA en attente d’encaissement annulée`.slice(0, 250),
            ),
          ]
        : []),
      {
        accountId: tiersAccount.id,
        debit: centsToDecimal(0),
        credit: centsToDecimal(plan.receivableCents),
        description,
        auxiliaryAccountNumber: invoice.tiers.auxiliaryAccountNumber,
        auxiliaryAccountLabel: invoice.tiers.name,
      },
    ]
    const journal = await ensureJournal(tx, companyId, { code: 'OD', label: 'Opérations diverses' })
    const entry = await createEntryInTx(tx, {
      companyId,
      journalId: journal.id,
      fiscalYearId: fiscalYear.id,
      date: input.date,
      pieceDate: input.date,
      description,
      reference: number.slice(0, 200) || null,
      status: 'draft',
      lines,
    })
    await tx.invoice.update({ where: { id: invoiceId }, data: { writeOffEntryId: entry.id } })
    const created = await tx.accountingEntry.findUniqueOrThrow({ where: { id: entry.id }, select: { entryNumber: true } })
    return { ...plan, lossAccountCode: loss.code, invoiceId, entryId: entry.id, entryNumber: created.entryNumber, number }
  }, TX_OPTIONS)
  await writeAuditLog('info', `Invoice written off: ${result.number}`, {
    action: 'WRITE_OFF_INVOICE',
    companyId,
    metadata: { invoiceId, entryId: result.entryId, event: input.event, source: options.source ?? 'web' },
  })
  const { number: _number, ...rest } = result
  return rest
}

/** Undoes a write-off whose entry is still a draft: the entry is deleted, the invoice is unpaid again. */
export async function cancelInvoiceWriteOff(companyId: string, invoiceId: string): Promise<{ invoiceId: string }> {
  await prisma.$transaction(async (tx) => {
    const locked = await lockInvoice(tx, companyId, invoiceId)
    await lockPayments(tx, invoiceId)
    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { writeOffEntry: { select: { id: true, status: true, entryNumber: true } } } })
    if (!invoice.writeOffEntry) throw new ConflictError(`${invoiceName(locked)} n’est pas passée en perte.`)
    if (invoice.writeOffEntry.status === 'validated') {
      throw new ConflictError(`L’écriture n° ${invoice.writeOffEntry.entryNumber} du passage en perte est validée (PCG art. 1031-3) : contre-passez-la depuis Écritures pour l’annuler.`)
    }
    await tx.invoice.update({ where: { id: invoiceId }, data: { writeOffEntryId: null } })
    await deleteDraftEntryInTx(tx, companyId, invoice.writeOffEntry.id)
  }, TX_OPTIONS)
  await writeAuditLog('info', 'Invoice write-off cancelled', { action: 'CANCEL_INVOICE_WRITE_OFF', companyId, metadata: { invoiceId } })
  return { invoiceId }
}
