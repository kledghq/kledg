/**
 * Records the dividends voted at the approval of the accounts of an
 * exercice: the day of the decision and the gross share of each associé
 * (docs/dividendes.md). The decision itself is booked to 457 by the
 * allocation of the result ("Affecter le résultat", PCG art. 1214-45,
 * lib/accounting/result-allocation): this record never books it twice.
 *
 * A distribution is replaced as a whole, under an advisory lock per
 * distribution (the payment service takes the same one): a beneficiary
 * already paid stays, with at least what was paid to it; a distribution
 * with payments is not deleted.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import { UNIT } from '@kledg/law/valeurs'
import { centsToDecimal, formatCentsFr, parseCents } from '@/lib/utils/money'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { assertDistributionNotInscribed } from '@/lib/registers/record-decision.service'
import { remainingByBeneficiary } from './rules'
import { PAYMENT_SELECT, paymentOf } from './rows'
import { DistributionBodySchema, type DistributionBody } from './schemas'

type Tx = Prisma.TransactionClient

/** The advisory lock of a distribution: its payments and its beneficiaries change one at a time. */
export async function lockDistribution(tx: Tx, distributionId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:dividend-distribution:${distributionId}`}))`
}

async function checkFiscalYear(tx: Tx, companyId: string, body: DistributionBody) {
  const fy = await tx.fiscalYear.findFirst({ where: { id: body.fiscalYearId, companyId }, select: { year: true, endDate: true } })
  if (!fy) throw new NotFoundError('Exercice comptable introuvable')
  const closing = calendarDayOf(fy.endDate) as string
  // The associés vote the dividend when they approve the accounts of the exercice, after its closing (C. com. L232-12)
  if (body.decidedOn <= closing) throw new ValidationError(`La décision de distribution suit la clôture de l’exercice ${fy.year} (${closing.split('-').reverse().join('/')}) : vérifiez la date.`)
  return fy
}

const totalOf = (body: DistributionBody) => body.beneficiaries.reduce((s, b) => s + b.grossCents, 0)

/**
 * The dividends voted cannot exceed what the allocation of the result of the
 * exercice (entry AFF-<year>, lib/accounting/result-allocation) credited to
 * the dividends payable (Pcg_1214_45.dividendesAPayer of @kledg/law, 457): that
 * allocation is the one checked against the distributable profit
 * (Ccom_l232_11.beneficeDistribuable, Ccom_l232_11.limiteDeDistribution, C. com. L232-11). Before the
 * allocation is booked, the page asks for it; nothing is refused.
 */
async function checkAllocated(tx: Tx, companyId: string, year: number, totalCents: number): Promise<void> {
  const payable = String(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)
  const lines = await tx.entryLine.findMany({
    where: { accountingEntry: { companyId, reference: `AFF-${year}` }, account: { code: { startsWith: payable } } },
    select: { credit: true, debit: true },
    take: 1_000,
  })
  if (lines.length === 0) return
  const allocated = lines.reduce((s, l) => s + (parseCents(l.credit.toString()) ?? 0) - (parseCents(l.debit.toString()) ?? 0), 0)
  if (totalCents > allocated) {
    throw new ValidationError(
      `Les dividendes votés (${formatCentsFr(totalCents)}) dépassent le montant affecté aux dividendes par l’affectation du résultat de l’exercice ${year} (${formatCentsFr(allocated)} au compte ${payable}), seul montant distribuable vérifié (Code de commerce, art. L232-11) : corrigez l’affectation ou la distribution.`,
    )
  }
}

export async function createDistribution(companyId: string, input: DistributionBody, options: { userId?: string | null } = {}): Promise<{ id: string }> {
  const body = DistributionBodySchema.parse(input)
  const created = await prisma.$transaction(async (tx) => {
    const fy = await checkFiscalYear(tx, companyId, body)
    await checkAllocated(tx, companyId, fy.year, totalOf(body))
    const row = await tx.dividendDistribution.create({
      data: {
        companyId,
        fiscalYearId: body.fiscalYearId,
        decidedOn: isoDateToUtc(body.decidedOn),
        beneficiaries: body.beneficiaries,
        totalAmount: centsToDecimal(totalOf(body)),
        note: body.note ?? null,
        createdById: options.userId ?? null,
      },
      select: { id: true },
    })
    return { id: row.id, year: fy.year }
  })
  await writeAuditLog('info', `Dividend distribution recorded (${formatCentsFr(totalOf(body))})`, {
    action: 'RECORD_DIVIDEND_DISTRIBUTION',
    companyId,
    metadata: { distributionId: created.id, fiscalYear: created.year, totalCents: totalOf(body), beneficiaries: body.beneficiaries.length },
  })
  return { id: created.id }
}

export async function updateDistribution(companyId: string, distributionId: string, input: DistributionBody): Promise<{ id: string }> {
  const body = DistributionBodySchema.parse(input)
  await prisma.$transaction(async (tx) => {
    await lockDistribution(tx, distributionId)
    const existing = await tx.dividendDistribution.findFirst({ where: { id: distributionId, companyId }, select: { id: true } })
    if (!existing) throw new NotFoundError('Distribution introuvable')
    await assertDistributionNotInscribed(tx, companyId, distributionId)
    const fy = await checkFiscalYear(tx, companyId, body)
    await checkAllocated(tx, companyId, fy.year, totalOf(body))
    const payments = (await tx.dividendPayment.findMany({ where: { companyId, distributionId }, select: PAYMENT_SELECT, take: 5_000 })).map(paymentOf)
    const firstPayment = payments.map((p) => p.paidOn).sort()[0]
    if (firstPayment && body.decidedOn > firstPayment) throw new ValidationError('Des dividendes ont été payés avant cette date de décision : vérifiez la date.')
    const remaining = remainingByBeneficiary(body.beneficiaries, payments)
    for (const p of payments) {
      if (!remaining.has(p.beneficiaryId)) throw new ConflictError('Un bénéficiaire déjà payé ne peut pas être retiré : supprimez d’abord ses paiements.')
    }
    for (const b of body.beneficiaries) {
      if ((remaining.get(b.id) ?? 0) < 0) throw new ValidationError(`Le dividende de ${b.name} ne peut pas être inférieur à ce qui lui a déjà été payé.`)
    }
    await tx.dividendDistribution.update({
      where: { id: distributionId },
      data: { fiscalYearId: body.fiscalYearId, decidedOn: isoDateToUtc(body.decidedOn), beneficiaries: body.beneficiaries, totalAmount: centsToDecimal(totalOf(body)), note: body.note ?? null },
    })
  })
  await writeAuditLog('info', 'Dividend distribution updated', {
    action: 'UPDATE_DIVIDEND_DISTRIBUTION',
    companyId,
    metadata: { distributionId, totalCents: totalOf(body), beneficiaries: body.beneficiaries.length },
  })
  return { id: distributionId }
}

export async function deleteDistribution(companyId: string, distributionId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockDistribution(tx, distributionId)
    const existing = await tx.dividendDistribution.findFirst({ where: { id: distributionId, companyId }, select: { id: true, _count: { select: { payments: true } } } })
    if (!existing) throw new NotFoundError('Distribution introuvable')
    if (existing._count.payments > 0) throw new ConflictError('Cette distribution a des paiements : supprimez-les d’abord.')
    await assertDistributionNotInscribed(tx, companyId, distributionId)
    await tx.dividendDistribution.delete({ where: { id: distributionId } })
  })
  await writeAuditLog('info', 'Dividend distribution deleted', { action: 'DELETE_DIVIDEND_DISTRIBUTION', companyId, metadata: { distributionId } })
}
