/**
 * Payments of invoices, from the bank.
 *
 * A payment is the line of a validated entry reconciled with a bank
 * transaction (the reconciliation entry, or an entry linked to a
 * transaction) that settles the invoice's tiers line: same account number
 * (401..., 411...), opposite side, same auxiliary account or none (a
 * reconciliation line often has none), not lettered, not recorded on
 * another invoice.
 *
 * Invariants owned here:
 * - a line pays one invoice (unique entryLineId), for its whole amount, and
 *   never more than what is left to pay;
 * - Kledg has no partial lettering (docs/lettrage-et-tiers.md): a part
 *   payment is recorded without lettering and the invoice shows "payée
 *   partiellement"; once the payments cover the invoice, its tiers line and
 *   the payment lines are lettered together through the lettering service
 *   (lib/lettering/lettering.service.ts: validated entries, same fiscal year,
 *   balanced group, lock per account). When that is not possible yet (the
 *   invoice entry still a draft, a payment in the next fiscal year), the
 *   invoice is paid and the reason is returned; settleInvoice letters it later;
 * - a sale whose services VAT waits in 44574 (CGI art. 269, 2, c: VAT due
 *   when the price is received) gets, with each payment, a draft entry
 *   moving the VAT of that payment to 44571, dated on the payment, in the
 *   payment's fiscal year: pending VAT x payment / total, the payment that
 *   completes the invoice taking the rest, so the moves sum to the pending VAT
 *   (vat-transfer.ts, which also moves it for an invoice lettered in Lettrage);
 * - a payment received before the day of an invoice of goods is an advance
 *   payment: since 1 January 2023 it makes the VAT of the goods due when it
 *   is received, for its share of the price, while the invoice's entry books
 *   that VAT on the invoice day. Kledg has no deposit invoice (UNTDID 386):
 *   the payment is recorded as any other and the result carries a warning
 *   with the VAT due and its day when the two days are in different months
 *   (advancePaymentVat). Until 2026-12-31: CGI art. 269, 2, a
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827);
 *   from 2027-01-01: CIBS art. L214-2, 1°
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525657).
 *   A purchase is not warned: its VAT, deductible from the same day, is
 *   deducted later, on the invoice, which the buyer must hold anyway;
 * - recording and removing run under a lock per invoice.
 */

import { Prisma } from '@prisma/client'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as CibsL2142 from '@kledg/law/Cibs_l214_2'
import * as CibsL2167 from '@kledg/law/Cibs_l216_7'
import { cents as centsOf, date, money, UNIT } from '@kledg/law/valeurs'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { AccountingError, ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { assertEntryWritableInFiscalYear, GUARDED_FISCAL_YEAR_SELECT } from '@/lib/accounting/entry-guards'
import { createEntryInTx, deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { writeAuditLog } from '@/lib/audit'
import { letterLines } from '@/lib/lettering/lettering.service'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { centsToDecimal, formatCentsFr, parseCents } from '@/lib/utils/money'
import { accountByRoot } from './ledger-accounts'
import { INVOICE_NOT_FOUND, lockInvoice } from './manage-invoices.service'
import { VAT_ACCOUNT_ROOTS } from './post-invoice.service'
import { checkApprovedState } from '@/lib/approved-state/guard'
import { createVatTransfer, fixedAssetsPartInTx, movedVatCents, pendingVatOf, pendingVatRoot } from './vat-transfer'
import { NON_RESIDENT_WITHHOLDING_ACCOUNT } from './non-resident-withholding'

type Db = Prisma.TransactionClient | typeof prisma

/** Body of POST /api/invoices/[id]/payments. */
export const RecordPaymentBodySchema = z.object({
  entryLineId: z.string({ error: 'Choisissez le règlement' }).min(1, 'Choisissez le règlement').max(64),
})

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

/** Serializes the payments and the write-off of an invoice. */
export async function lockPayments(tx: Prisma.TransactionClient, invoiceId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:invoice-payments:${invoiceId}`}))`
}

/** A written-off invoice takes no payment, and keeps those it had: the write-off booked what they left (write-off-invoice.service.ts). */
const WRITTEN_OFF = (number: string | null) =>
  `La facture n° ${number} est passée en perte : annulez d’abord le passage en perte (ou contre-passez son écriture) pour modifier ses règlements.`

/** The invoice with its entry's tiers line, as the payment rules need it. */
async function loadSettlement(db: Db, companyId: string, invoiceId: string) {
  const invoice = await db.invoice.findFirst({
    where: { id: invoiceId, companyId },
    select: {
      id: true,
      number: true,
      direction: true,
      typeCode: true,
      totalInclTax: true,
      writeOffEntryId: true,
      tiers: { select: { auxiliaryAccountNumber: true } },
      entry: {
        select: {
          id: true,
          status: true,
          date: true,
          fiscalYearId: true,
          lines: {
            select: {
              id: true,
              debit: true,
              credit: true,
              letteringCode: true,
              auxiliaryAccountNumber: true,
              accountId: true,
              account: { select: { code: true } },
            },
          },
        },
      },
      payments: { select: { id: true, amount: true, entryLineId: true, vatTransferEntryId: true } },
    },
  })
  if (!invoice) throw new NotFoundError(INVOICE_NOT_FOUND)
  if (!invoice.entry) throw new ConflictError(`La facture n° ${invoice.number} n’est pas comptabilisée : comptabilisez-la avant d’enregistrer un règlement.`)
  const tiersLine = invoice.entry.lines.find(
    (l) => (l.account.code.startsWith('40') || l.account.code.startsWith('41')) && l.auxiliaryAccountNumber === invoice.tiers.auxiliaryAccountNumber,
  )
  if (!tiersLine) throw new ConflictError('L’écriture de cette facture n’a plus de ligne de tiers : vérifiez-la dans Écritures.')
  // VAT waiting for the payment: 44574 on a sale, 44588 on a purchase of services (vat-transfer.ts)
  const pendingRoot = pendingVatRoot(invoice.direction)
  const pendingVatCents = pendingVatOf(invoice.direction, invoice.entry.lines.filter((l) => l.account.code.startsWith(pendingRoot)))
  // The withholding at source booked on a purchase (4425, non-resident-withholding.ts): the supplier is owed the net
  const withheldCents =
    invoice.direction === 'PURCHASE'
      ? invoice.entry.lines.filter((l) => l.account.code.startsWith(NON_RESIDENT_WITHHOLDING_ACCOUNT.root)).reduce((sum, l) => sum + cents(l.credit) - cents(l.debit), 0)
      : 0
  const totalCents = cents(invoice.totalInclTax) - withheldCents
  const paidCents = invoice.payments.reduce((sum, p) => sum + cents(p.amount), 0)
  // The invoice line is a debit (sale, purchase credit note) or a credit; a payment sits on the other side.
  const invoiceOnDebit = cents(tiersLine.debit) > 0
  return { invoice, tiersLine, pendingVatCents, totalCents, paidCents, invoiceOnDebit }
}

/** Entries of the company reconciled with a bank transaction, among `entryIds`. */
async function reconciledEntries(db: Db, companyId: string, entryIds: string[]): Promise<Set<string>> {
  if (entryIds.length === 0) return new Set()
  const [linked, created] = await Promise.all([
    db.bankTransaction.findMany({ where: { reconciledWith: { in: entryIds }, bankAccount: { bankConnection: { companyId } } }, select: { reconciledWith: true } }),
    db.accountingEntry.findMany({ where: { id: { in: entryIds }, companyId, sourceBankTransactionId: { not: null } }, select: { id: true } }),
  ])
  return new Set([...linked.map((t) => t.reconciledWith as string), ...created.map((e) => e.id)])
}

export interface PaymentCandidate {
  entryLineId: string
  entryId: string
  entryNumber: string
  date: string
  description: string
  amountCents: number
  auxiliaryAccountNumber: string | null
  /** Same amount as what is left to pay. */
  exact: boolean
}

/** Bank payments that may settle the invoice, exact amounts first, then by date. */
export async function listPaymentCandidates(companyId: string, invoiceId: string): Promise<{ remainingCents: number; candidates: PaymentCandidate[] }> {
  const { invoice, tiersLine, totalCents, paidCents, invoiceOnDebit } = await loadSettlement(prisma, companyId, invoiceId)
  // Written off: nothing is left to collect (write-off-invoice.service.ts)
  const remaining = tiersLine.letteringCode || invoice.writeOffEntryId ? 0 : totalCents - paidCents
  if (remaining <= 0) return { remainingCents: 0, candidates: [] }
  const rows = await prisma.entryLine.findMany({
    where: {
      account: { companyId, code: tiersLine.account.code },
      letteringCode: null,
      invoicePayments: { none: {} },
      accountingEntry: { companyId, status: 'validated', id: { not: invoice.entry!.id } },
      OR: [{ auxiliaryAccountNumber: null }, { auxiliaryAccountNumber: '' }, { auxiliaryAccountNumber: invoice.tiers.auxiliaryAccountNumber }],
      ...(invoiceOnDebit ? { credit: { gt: 0 } } : { debit: { gt: 0 } }),
    },
    select: {
      id: true,
      debit: true,
      credit: true,
      description: true,
      auxiliaryAccountNumber: true,
      accountingEntry: { select: { id: true, entryNumber: true, date: true, description: true } },
    },
    orderBy: [{ accountingEntry: { date: 'asc' } }, { id: 'asc' }],
    take: 500,
  })
  const reconciled = await reconciledEntries(prisma, companyId, [...new Set(rows.map((r) => r.accountingEntry.id))])
  const candidates = rows
    .filter((r) => reconciled.has(r.accountingEntry.id))
    .map((r) => {
      const amountCents = invoiceOnDebit ? cents(r.credit) : cents(r.debit)
      return {
        entryLineId: r.id,
        entryId: r.accountingEntry.id,
        entryNumber: r.accountingEntry.entryNumber,
        date: calendarDayOf(r.accountingEntry.date) as string,
        description: r.description || r.accountingEntry.description || '',
        amountCents,
        auxiliaryAccountNumber: r.auxiliaryAccountNumber,
        exact: amountCents === remaining,
      }
    })
    .filter((c) => c.amountCents <= remaining)
    .sort((a, b) => Number(b.exact) - Number(a.exact) || a.date.localeCompare(b.date))
    .slice(0, 50)
  return { remainingCents: remaining, candidates }
}

/**
 * VAT made due by a payment of part of the price: the VAT of the operation in
 * proportion of the payment in the price including tax, rounded to the
 * nearest cent (@kledg/law Cibs_l216_7.taxeGrevantContrepartie, CIBS art.
 * L216-7; Cgi_269.taxeExigibleEncaissement, CGI art. 269, 2, before 2027).
 * Null on a day no text is held for.
 */
function partPaymentVatCents(day: string, vatCents: number, totalInclTaxCents: number, paymentCents: number): number | null {
  const dateAppreciationIn = date(day)
  const taxeIn = money(vatCents, 'vatCents')
  const prixIn = money(totalInclTaxCents, 'totalInclTaxCents')
  const paid = money(paymentCents, 'paymentCents')
  // LAW-IN-KLEDG: VAT due on a part payment, CIBS art. L216-7 from 2027, CGI art. 269, 2 until 2026
  if (CibsL2167.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') return centsOf(CibsL2167.taxeGrevantContrepartie({ dateAppreciationIn, taxeIn, prixIn, perceptionIn: paid }).taxeConstatee)
  if (Cgi269.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') return null
  return centsOf(Cgi269.taxeExigibleEncaissement({ dateAppreciationIn, taxeIn, prixIn, encaissementIn: paid }).taxeExigible)
}

/**
 * VAT of goods made due by a payment received before the invoice (an
 * advance payment): the VAT the invoice's entry books at once (44571), in
 * proportion of the payment in the price including tax (partPaymentVatCents,
 * "à concurrence du montant encaissé"). Null when the payment
 * is not before the invoice, when the law of the payment day does not make
 * advance payments on goods due (before 2023-01-01), or without such VAT.
 */
export function advancePaymentVat(input: {
  paymentDay: string
  invoiceDay: string
  /** VAT of the invoice due on delivery (not waiting for the payment), cents. */
  vatOnDeliveryCents: number
  totalInclTaxCents: number
  paymentCents: number
}): { dueCents: number; source: string } | null {
  if (input.paymentDay >= input.invoiceDay || input.vatOnDeliveryCents <= 0 || input.totalInclTaxCents <= 0) return null
  const dateAppreciationIn = date(input.paymentDay)
  // LAW-IN-KLEDG: VAT of goods due on advance payments, CIBS art. L214-2 from 2027, CGI art. 269, 2, a until 2026
  const advancePaymentsDue =
    CibsL2142.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
      ? CibsL2142.exigibiliteLivraison({ dateAppreciationIn }).exigibleALaPerceptionAnticipee
      : Cgi269.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte' && Cgi269.exigibilite({ dateAppreciationIn, operationIn: Cgi269.Operation.LivraisonDeBiens(UNIT), optionDebitsIn: false }).acompteExigible
  if (!advancePaymentsDue) return null
  const dueCents = partPaymentVatCents(input.paymentDay, input.vatOnDeliveryCents, input.totalInclTaxCents, input.paymentCents)
  if (dueCents === null || dueCents <= 0) return null
  return { dueCents, source: input.paymentDay >= '2027-01-01' ? 'CIBS art. L214-2, 1°' : 'CGI art. 269, 2, a' }
}

/** The warning of advancePaymentVat for a sale, when the payment and the invoice are in different months (French); null otherwise. */
export function advancePaymentWarning(input: Parameters<typeof advancePaymentVat>[0]): string | null {
  if (input.paymentDay.slice(0, 7) === input.invoiceDay.slice(0, 7)) return null
  const vat = advancePaymentVat(input)
  if (!vat) return null
  return `Ce règlement du ${formatIsoDateFr(input.paymentDay)} précède la facture du ${formatIsoDateFr(input.invoiceDay)} : c’est un acompte sur une livraison de biens, dont la TVA est exigible dès son encaissement, à concurrence du montant encaissé (${vat.source}). ${formatCentsFr(vat.dueCents)} de TVA sont à déclarer sur la période du ${formatIsoDateFr(input.paymentDay)}, alors que l’écriture de la facture les porte à sa date : corrigez la déclaration de cette période ou passez l’écriture de TVA à la date de l’acompte.`
}

/**
 * The share of the VAT waiting for the payment that a part payment makes
 * due (or deductible): the VAT in proportion of the payment in the price
 * including tax, rounded to the nearest cent (partPaymentVatCents: CGI art.
 * 269, 2, c; CIBS art. L216-7). The last payment takes
 * what is left, so the parts sum to the VAT.
 */
export function pendingVatShare(paymentDay: string, pendingVatCents: number, totalInclTaxCents: number, paymentCents: number): number {
  const due = partPaymentVatCents(paymentDay, pendingVatCents, totalInclTaxCents, paymentCents)
  if (due === null) throw new ValidationError(`Kledg ne connaît pas la règle d’exigibilité de la TVA au ${formatIsoDateFr(paymentDay)}.`)
  return due
}

export interface SettlementResult {
  paidCents: number
  remainingCents: number
  lettered: boolean
  letteringCode: string | null
  /** Why the invoice is paid but not lettered yet (French), when it is not. */
  letteringPending: string | null
}

/** Letters the invoice with its payments when they cover it; never throws for a lettering refusal. */
async function letterIfCovered(companyId: string, invoiceId: string, now?: Date): Promise<SettlementResult> {
  const { invoice, tiersLine, totalCents, paidCents } = await loadSettlement(prisma, companyId, invoiceId)
  const remainingCents = Math.max(0, totalCents - paidCents)
  if (tiersLine.letteringCode) return { paidCents, remainingCents: 0, lettered: true, letteringCode: tiersLine.letteringCode, letteringPending: null }
  if (paidCents < totalCents) return { paidCents, remainingCents, lettered: false, letteringCode: null, letteringPending: null }
  const paymentLines = await prisma.entryLine.findMany({
    where: { id: { in: invoice.payments.map((p) => p.entryLineId) } },
    select: { id: true, accountId: true },
  })
  if (invoice.entry!.status !== 'validated') {
    return { paidCents, remainingCents: 0, lettered: false, letteringCode: null, letteringPending: 'Validez l’écriture de la facture pour la lettrer avec ses règlements.' }
  }
  if (paymentLines.some((l) => l.accountId !== tiersLine.accountId)) {
    return {
      paidCents,
      remainingCents: 0,
      lettered: false,
      letteringCode: null,
      letteringPending: 'Un règlement est sur un autre exercice que la facture : lettrez-le avec les à-nouveaux dans Lettrage.',
    }
  }
  try {
    const group = await letterLines(
      companyId,
      { accountId: tiersLine.accountId, lineIds: [tiersLine.id, ...paymentLines.map((l) => l.id)] },
      // An approved MCP action letters the invoice as the user saw it (KLEDG-R3-MCP-01)
      { now, source: 'invoice', inTx: (tx) => checkApprovedState(tx, { kind: 'invoice', companyId, id: invoiceId }) },
    )
    return { paidCents, remainingCents: 0, lettered: true, letteringCode: group.code, letteringPending: null }
  } catch (error) {
    if (error instanceof AccountingError) return { paidCents, remainingCents: 0, lettered: false, letteringCode: null, letteringPending: error.message }
    throw error
  }
}

export async function recordInvoicePayment(
  companyId: string,
  invoiceId: string,
  entryLineId: string,
  options: { now?: Date; source?: string } = {},
): Promise<SettlementResult & { paymentId: string; vatTransferEntryId: string | null; advancePaymentWarning: string | null }> {
  const recorded = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, companyId, invoiceId)
    await lockPayments(tx, invoiceId)
    const { invoice, tiersLine, pendingVatCents, totalCents, paidCents, invoiceOnDebit } = await loadSettlement(tx, companyId, invoiceId)
    if (tiersLine.letteringCode) throw new ConflictError(`La facture n° ${invoice.number} est déjà lettrée (${tiersLine.letteringCode}) : elle est payée.`)
    if (invoice.writeOffEntryId) throw new ConflictError(WRITTEN_OFF(invoice.number))

    const line = await tx.entryLine.findFirst({
      where: { id: entryLineId, accountingEntry: { companyId } },
      select: {
        id: true,
        debit: true,
        credit: true,
        letteringCode: true,
        auxiliaryAccountNumber: true,
        account: { select: { code: true } },
        accountingEntry: { select: { id: true, status: true, date: true, fiscalYearId: true, entryNumber: true } },
        invoicePayments: { select: { invoiceId: true } },
      },
    })
    if (!line) throw new NotFoundError('Règlement introuvable')
    if (line.accountingEntry.id === invoice.entry!.id) throw new ValidationError('Cette ligne est celle de la facture elle-même.')
    if (line.accountingEntry.status !== 'validated') {
      throw new ConflictError(`L’écriture n° ${line.accountingEntry.entryNumber} du règlement est en brouillon : validez-la d’abord.`)
    }
    if (line.account.code !== tiersLine.account.code) {
      throw new ValidationError(`Ce règlement est sur le compte ${line.account.code}, la facture sur le compte ${tiersLine.account.code}.`)
    }
    const aux = line.auxiliaryAccountNumber?.trim()
    if (aux && aux !== invoice.tiers.auxiliaryAccountNumber) throw new ValidationError(`Ce règlement appartient à un autre tiers (${aux}).`)
    if (line.letteringCode) throw new ConflictError(`Ce règlement est déjà lettré (${line.letteringCode}).`)
    if (line.invoicePayments.length > 0) throw new ConflictError('Ce règlement est déjà enregistré sur une facture.')
    const amountCents = invoiceOnDebit ? cents(line.credit) : cents(line.debit)
    if (amountCents <= 0) throw new ValidationError('Ce mouvement est du même côté que la facture : ce n’est pas un règlement.')
    const remaining = totalCents - paidCents
    if (amountCents > remaining) {
      throw new ValidationError('Ce règlement dépasse le reste à payer de la facture : lettrez-le à la main dans Lettrage s’il règle plusieurs factures.')
    }
    const reconciled = await reconciledEntries(tx, companyId, [line.accountingEntry.id])
    if (!reconciled.has(line.accountingEntry.id)) {
      throw new ValidationError('Ce mouvement n’est pas rapproché avec une transaction bancaire : rapprochez d’abord la transaction du règlement.')
    }

    // VAT due or deductible on payment: move the VAT of this payment (44574 to 44571, or 44588 to 44566), in the payment's fiscal year.
    let vatTransferEntryId: string | null = null
    if (pendingVatCents !== 0) {
      const transferEntryIds = invoice.payments.map((p) => p.vatTransferEntryId).filter((id): id is string => !!id)
      const movedCents = await movedVatCents(tx, invoice.direction, transferEntryIds)
      const last = amountCents === remaining
      const share = last ? pendingVatCents - movedCents : pendingVatShare(calendarDayOf(line.accountingEntry.date) as string, pendingVatCents, totalCents, amountCents)
      if (share !== 0) {
        // The part of fixed assets that are services goes to 44562 (posting-plan.ts)
        const fixedAssetsCents = await fixedAssetsPartInTx(tx, invoice, { pendingCents: pendingVatCents, shareCents: share, transferEntryIds, last })
        vatTransferEntryId = await createVatTransfer(
          tx,
          companyId,
          line.accountingEntry,
          { number: invoice.number ?? '', direction: invoice.direction, entry: invoice.entry, fixedAssetsCents },
          share,
        )
      }
    }

    // A sale of goods paid before its invoice: the VAT of the advance payment was due on the payment day
    const collectedRoot = VAT_ACCOUNT_ROOTS.collected.root
    const warning =
      invoice.direction === 'SALE' && invoice.typeCode !== '381'
        ? advancePaymentWarning({
            paymentDay: calendarDayOf(line.accountingEntry.date) as string,
            invoiceDay: calendarDayOf(invoice.entry!.date) as string,
            vatOnDeliveryCents: invoice.entry!.lines.filter((l) => l.account.code.startsWith(collectedRoot)).reduce((sum, l) => sum + cents(l.credit) - cents(l.debit), 0),
            totalInclTaxCents: totalCents,
            paymentCents: amountCents,
          })
        : null

    const payment = await tx.invoicePayment.create({
      data: { invoiceId, entryLineId: line.id, amount: centsToDecimal(amountCents), vatTransferEntryId },
      select: { id: true },
    })
    return { paymentId: payment.id, vatTransferEntryId, number: invoice.number, amountCents, advancePaymentWarning: warning }
  }, TX_OPTIONS)

  await writeAuditLog('info', `Payment recorded on invoice ${recorded.number}`, {
    action: 'RECORD_INVOICE_PAYMENT',
    companyId,
    metadata: { invoiceId, entryLineId, paymentId: recorded.paymentId, vatTransferEntryId: recorded.vatTransferEntryId, source: options.source ?? 'web' },
  })
  const settlement = await letterIfCovered(companyId, invoiceId, options.now)
  return { ...settlement, paymentId: recorded.paymentId, vatTransferEntryId: recorded.vatTransferEntryId, advancePaymentWarning: recorded.advancePaymentWarning }
}

/** Removes a payment recorded on an invoice (and its draft VAT move); refused once the invoice is lettered. */
export async function removeInvoicePayment(companyId: string, invoiceId: string, paymentId: string): Promise<{ id: string }> {
  const removed = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, companyId, invoiceId)
    await lockPayments(tx, invoiceId)
    const { invoice, tiersLine } = await loadSettlement(tx, companyId, invoiceId)
    if (tiersLine.letteringCode) {
      throw new ConflictError(`La facture est lettrée (${tiersLine.letteringCode}) : délettrez-la dans Lettrage avant de retirer un règlement.`)
    }
    // The amount written off was what the payments left: it would no longer match
    if (invoice.writeOffEntryId) throw new ConflictError(WRITTEN_OFF(invoice.number))
    const payment = invoice.payments.find((p) => p.id === paymentId)
    if (!payment) throw new NotFoundError('Règlement introuvable sur cette facture')
    if (payment.vatTransferEntryId) {
      const transfer = await tx.accountingEntry.findFirst({ where: { id: payment.vatTransferEntryId, companyId }, select: { status: true, entryNumber: true } })
      if (transfer?.status === 'validated') {
        throw new ConflictError(
          `L’écriture n° ${transfer.entryNumber} de TVA exigible est validée : contre-passez-la avant de retirer ce règlement.`,
        )
      }
    }
    await tx.invoicePayment.delete({ where: { id: paymentId } })
    if (payment.vatTransferEntryId) await deleteDraftEntryInTx(tx, companyId, payment.vatTransferEntryId)
    return invoice.number
  }, TX_OPTIONS)
  await writeAuditLog('info', `Payment removed from invoice ${removed}`, { action: 'REMOVE_INVOICE_PAYMENT', companyId, metadata: { invoiceId, paymentId } })
  return { id: paymentId }
}

/** Letters an invoice whose payments cover it (after its entry was validated, for example). */
export async function settleInvoice(companyId: string, invoiceId: string, options: { now?: Date } = {}): Promise<SettlementResult> {
  return letterIfCovered(companyId, invoiceId, options.now)
}
