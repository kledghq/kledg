/**
 * Records the payment of a dividend to one associé (docs/dividendes.md):
 * what is withheld on its day (lib/dividends/rules.ts, frozen with the
 * payment) and its entry, a DRAFT the user validates (PCG art. 1031-3):
 *
 *   debit  457  Associés - Dividendes à payer            gross
 *   credit 4422 Prélèvements forfaitaires non libératoires  prélèvement of CGI art. 117 quater
 *   credit 4423 Retenues et prélèvements sur les distributions  prélèvements sociaux, retenue à la source
 *   credit 512  Banques                                  net paid
 *
 * (457 and 512 from @kledg/law, Pcg_1214_45.dividendesAPayer and Pcg_1215_51.soldesBancaires;
 * the 442 subdivisions from law-missing.ts), journal BQ, on the day of the
 * payment, in the fiscal year that contains it. The 2777 then declares the
 * amounts on 4422 and 4423 (prepare-2777-entry.service.ts).
 *
 * Under the advisory lock of the distribution: two payments recorded at
 * once never pay a beneficiary more than voted. The payment row and its
 * draft are written in one transaction.
 */

import { prisma } from '@/lib/prisma'
import { ClosedFiscalYearError, ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { createEntryInTx, deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { ensureAccounts, ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { lockFiscalYearRow } from '@/lib/accounting/fiscal-year-closure/lock'
import { bookingDayInTx } from '@/lib/accounting/period-lock/booking-day'
import { writeAuditLog } from '@/lib/audit'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { resolveCodes } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { calendarDayOf, formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, formatCentsFr } from '@/lib/utils/money'
import { paymentEntryLines } from './entry-lines'
import { remainingByBeneficiary, withholdingOn, type PaymentWithholding } from './rules'
import { PAYMENT_SELECT, paymentOf } from './rows'
import { lockDistribution } from './save-distribution.service'
import { parseBeneficiaries, PaymentBodySchema, type PaymentBody } from './schemas'

const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const
const BANK_JOURNAL = { code: 'BQ', label: 'Banque' }

export interface RecordedPaymentResult {
  id: string
  reference: string
  entryId: string
  entryNumber: string
  withholding: PaymentWithholding
  lines: SettlementLine[]
  message: string
}

const referenceOf = (paidOn: string) => `DIV-${paidOn.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`

export async function recordDividendPayment(companyId: string, input: PaymentBody, options: { userId?: string | null } = {}): Promise<RecordedPaymentResult> {
  const body = PaymentBodySchema.parse(input)
  const distribution = await prisma.dividendDistribution.findFirst({ where: { id: body.distributionId, companyId }, select: { id: true, decidedOn: true, beneficiaries: true } })
  if (!distribution) throw new NotFoundError('Distribution introuvable')
  const beneficiary = parseBeneficiaries(distribution.beneficiaries).find((b) => b.id === body.beneficiaryId)
  if (!beneficiary) throw new NotFoundError('Bénéficiaire introuvable dans cette distribution')
  const decidedOn = calendarDayOf(distribution.decidedOn) as string
  if (body.paidOn < decidedOn) throw new ValidationError(`Le paiement suit la décision de distribution du ${formatIsoDateFr(decidedOn)} : vérifiez la date.`)

  let withholding: PaymentWithholding
  try {
    withholding = withholdingOn({ paidOn: body.paidOn, grossCents: body.grossCents, beneficiary })
  } catch (error) {
    if (error instanceof LawNotHeldError) throw new ConflictError(error.message)
    throw error
  }

  const at = isoDateToUtc(body.paidOn)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${formatIsoDateFr(body.paidOn)} : créez-le pour enregistrer le paiement.`)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { defaultBankAccountCode: true } })
  const lines = await resolveCodes(companyId, fiscalYear.id, paymentEntryLines(body.paidOn, withholding, body.grossCents, withholding.netCents), company?.defaultBankAccountCode ?? null)
  const reference = referenceOf(body.paidOn)
  const description = `Dividende ${beneficiary.name} (décision du ${formatIsoDateFr(decidedOn)})`

  const written = await prisma.$transaction(async (tx) => {
    await lockDistribution(tx, distribution.id)
    const paid = (await tx.dividendPayment.findMany({ where: { companyId, distributionId: distribution.id }, select: PAYMENT_SELECT, take: 5_000 })).map(paymentOf)
    // Read again under the lock: the beneficiaries may have changed since
    const current = await tx.dividendDistribution.findFirst({ where: { id: distribution.id, companyId }, select: { beneficiaries: true } })
    const remaining = remainingByBeneficiary(parseBeneficiaries(current?.beneficiaries), paid).get(beneficiary.id) ?? 0
    if (body.grossCents > remaining) {
      throw new ValidationError(remaining <= 0 ? `Le dividende de ${beneficiary.name} est déjà entièrement payé.` : `Il reste ${formatCentsFr(remaining)} à payer à ${beneficiary.name} : le paiement ne peut pas dépasser ce montant.`)
    }
    const locked = await lockFiscalYearRow(tx, fiscalYear.id, companyId)
    if (!locked) throw new NotFoundError('Exercice introuvable')
    if (locked.closed) throw new ClosedFiscalYearError(locked.year)
    const payment = await tx.dividendPayment.create({
      data: {
        companyId,
        distributionId: distribution.id,
        beneficiaryId: beneficiary.id,
        paidOn: at,
        regime: withholding.regime,
        incomeTaxRateBp: withholding.incomeTaxRateBp,
        gross: centsToDecimal(body.grossCents),
        incomeTax: centsToDecimal(withholding.incomeTaxCents),
        csg: centsToDecimal(withholding.csgCents),
        crds: centsToDecimal(withholding.crdsCents),
        solidarity: centsToDecimal(withholding.solidarityCents),
        net: centsToDecimal(withholding.netCents),
        reference,
        createdById: options.userId ?? null,
      },
      select: { id: true },
    })
    // A day in a closed period moves to the first open day, its real date kept as the document's (booking-day.ts)
    const booking = await bookingDayInTx(tx, fiscalYear.id, body.paidOn)
    const journal = await ensureJournal(tx, companyId, BANK_JOURNAL)
    const accountIds = await ensureAccounts(tx, companyId, fiscalYear.id, lines.map(({ code, label }) => ({ code, label })))
    const entry = await createEntryInTx(tx, {
      companyId,
      fiscalYearId: fiscalYear.id,
      journalId: journal.id,
      date: isoDateToUtc(booking.date),
      ...(booking.pieceDate ? { pieceDate: booking.pieceDate } : {}),
      description,
      reference,
      status: 'draft',
      lines: lines.map((line) => ({
        accountId: accountIds.get(line.code) as string,
        debit: centsToDecimal(line.debitCents),
        credit: centsToDecimal(line.creditCents),
        description,
      })),
    })
    const created = await tx.accountingEntry.findUniqueOrThrow({ where: { id: entry.id }, select: { entryNumber: true } })
    return { id: payment.id, entryId: entry.id, entryNumber: created.entryNumber }
  }, TX_OPTIONS)

  await writeAuditLog('info', `Dividend payment recorded (${reference})`, {
    action: 'RECORD_DIVIDEND_PAYMENT',
    companyId,
    metadata: { paymentId: written.id, distributionId: distribution.id, reference, grossCents: body.grossCents, withheldCents: body.grossCents - withholding.netCents, entryId: written.entryId },
  })
  return {
    ...written,
    reference,
    withholding,
    lines,
    message: `Paiement enregistré : ${formatCentsFr(withholding.netCents)} versés à ${beneficiary.name}, ${formatCentsFr(body.grossCents - withholding.netCents)} retenus.${withholding.exemptionRefused ? ` Le prélèvement forfaitaire est retenu malgré la dispense : ${withholding.exemptionRefused}.` : ''} L’écriture ${written.entryNumber} est en brouillon : vérifiez-la, puis validez-la.`,
  }
}

/** Deletes a payment and its draft entry; a validated entry is corrected by contre-passation first. */
export async function deleteDividendPayment(companyId: string, paymentId: string): Promise<void> {
  const reference = await prisma.$transaction(async (tx) => {
    const payment = await tx.dividendPayment.findFirst({ where: { id: paymentId, companyId }, select: { id: true, distributionId: true, reference: true } })
    if (!payment) throw new NotFoundError('Paiement introuvable')
    await lockDistribution(tx, payment.distributionId)
    const entries = await tx.accountingEntry.findMany({ where: { companyId, reference: payment.reference }, select: { id: true, status: true, entryNumber: true }, take: 20 })
    const validated = entries.find((e) => e.status !== 'draft')
    if (validated) throw new ConflictError(`L’écriture ${validated.entryNumber} du paiement est validée : contre-passez-la avant de supprimer le paiement.`)
    for (const entry of entries) await deleteDraftEntryInTx(tx, companyId, entry.id)
    await tx.dividendPayment.delete({ where: { id: payment.id } })
    return payment.reference
  }, TX_OPTIONS)
  await writeAuditLog('info', `Dividend payment deleted (${reference})`, { action: 'DELETE_DIVIDEND_PAYMENT', companyId, metadata: { paymentId, reference } })
}
