/**
 * The cash capital subscribed and not fully paid up
 * (docs/modifications-societe.md): the part left unpaid at the
 * incorporation (half at least paid, C. com. L225-3) or at a capital
 * increase (a quarter and the whole premium, L225-144; recorded with the
 * change), the calls the président decides within five years (inscribed in
 * the register of decisions) and their payment. The draft entries of each
 * step are prepared on request (prepare-capital-entry.service.ts).
 */

import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { writeAuditLog } from '@/lib/audit'
import { eur } from '@/lib/approval/documents/model'
import { inscribeDecisionInTx, lockDecisions, prepareWrittenDecision } from '@/lib/registers/record-decision.service'
import { loadRegisterData } from '@/lib/registers/register-data'
import { formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal } from '@/lib/utils/money'
import { loadSubscriptionStates, presidentOn } from './load-company-changes.service'
import { incorporationPaidUpError } from './rules'
import { CallBodySchema, CallPaymentBodySchema, SubscriptionBodySchema, type CallBody, type CallPaymentBody, type SubscriptionBody } from './schemas'

const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

/** References of the draft entries of a call and of its payment. */
export const callEntryReference = (callId: string) => `APPEL-${callId}`
export const callPaymentEntryReference = (callId: string) => `LIBER-${callId}`

/** Records the cash capital the incorporation left unpaid (one per company). */
export async function declareIncorporationSubscription(companyId: string, input: SubscriptionBody, options: { userId?: string | null; now?: Date } = {}): Promise<{ id: string }> {
  const body = SubscriptionBodySchema.parse(input)
  const today = todayParis(options.now)
  if (body.startsOn > today) throw new ValidationError('La date d’immatriculation ne peut pas être dans le futur.')
  const error = incorporationPaidUpError(body.nominalCents, body.paidAtSubscriptionCents, body.startsOn)
  if (error) throw new ValidationError(error)
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:capital-payup:${companyId}`}))`
    if (await tx.capitalSubscription.findFirst({ where: { companyId, origin: 'incorporation' }, select: { id: true } })) throw new ConflictError('Le capital non libéré de la constitution est déjà suivi : modifiez-le ou supprimez-le.')
    return tx.capitalSubscription.create({
      data: { companyId, origin: 'incorporation', startsOn: isoDateToUtc(body.startsOn), nominal: centsToDecimal(body.nominalCents), paidAtSubscription: centsToDecimal(body.paidAtSubscriptionCents), note: body.note, createdById: options.userId ?? null },
      select: { id: true },
    })
  })
  await writeAuditLog('info', 'Unpaid incorporation capital recorded', { action: 'DECLARE_CAPITAL_SUBSCRIPTION', companyId, metadata: { subscriptionId: row.id, nominalCents: body.nominalCents, paidCents: body.paidAtSubscriptionCents, startsOn: body.startsOn } })
  return row
}

/** Removes the incorporation subscription entered by error, when no call was decided on it (an increase's goes with its change). */
export async function deleteIncorporationSubscription(companyId: string, subscriptionId: string): Promise<{ id: string }> {
  await prisma.$transaction(async (tx) => {
    const row = await tx.capitalSubscription.findFirst({ where: { id: subscriptionId, companyId }, select: { id: true, origin: true, _count: { select: { calls: true } } } })
    if (!row) throw new NotFoundError('Capital non libéré introuvable')
    if (row.origin !== 'incorporation') throw new ConflictError('Ce capital vient d’une augmentation : annulez la modification correspondante.')
    if (row._count.calls > 0) throw new ConflictError('Des appels ont été décidés sur ce capital : annulez-les d’abord.')
    await tx.capitalSubscription.delete({ where: { id: row.id } })
  })
  await writeAuditLog('info', 'Unpaid incorporation capital removed', { action: 'DELETE_CAPITAL_SUBSCRIPTION', companyId, metadata: { subscriptionId } })
  return { id: subscriptionId }
}

export interface RecordedCall {
  id: string
  decisionId: string
  decisionNumber: number
  warnings: string[]
}

/** The président calls all or part of the capital not called yet; the decision is inscribed in the register. */
export async function recordCapitalCall(companyId: string, input: CallBody, options: { userId?: string | null; now?: Date } = {}): Promise<RecordedCall> {
  const body = CallBodySchema.parse(input)
  const today = todayParis(options.now)
  if (body.decidedOn > today) throw new ValidationError('Une décision est inscrite une fois prise : sa date ne peut pas être dans le futur.')
  if (body.payBy < body.decidedOn) throw new ValidationError('La date limite de versement suit la décision d’appel.')
  const sub = (await loadSubscriptionStates(prisma, companyId)).find((s) => s.id === body.subscriptionId)
  if (!sub) throw new NotFoundError('Capital non libéré introuvable')
  if (body.decidedOn < sub.startsOn) throw new ValidationError(`L’appel suit la souscription du ${formatIsoDateFr(sub.startsOn)}.`)
  if (body.amountCents > sub.uncalledCents) throw new ValidationError(`Il reste ${eur(sub.uncalledCents)} à appeler sur ce capital.`)
  const presidentName = body.presidentName ?? presidentOn(await loadRegisterData(prisma, companyId, today), body.decidedOn)
  if (!presidentName) throw new ValidationError('Le registre des décisions ne connaît pas le président : indiquez son nom.')
  const warnings: string[] = []
  if (body.payBy > sub.deadline) warnings.push(`Le versement est attendu après la fin du délai de cinq ans (${formatIsoDateFr(sub.deadline)}) pour libérer ce capital (C. com., art. L225-3 et L225-144).`)
  const prepared = await prepareWrittenDecision(companyId, { kind: 'capital-call', decidedOn: body.decidedOn, presidentName, amountCents: body.amountCents, payBy: body.payBy, text: body.text }, options.now)
  const result = await prisma.$transaction(async (tx) => {
    await lockDecisions(tx, companyId)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:capital-payup:${companyId}`}))`
    const fresh = (await loadSubscriptionStates(tx, companyId)).find((s) => s.id === body.subscriptionId)
    if (!fresh || body.amountCents > fresh.uncalledCents) throw new ConflictError('Le capital à appeler a changé : rechargez la page.')
    const decision = await inscribeDecisionInTx(tx, companyId, prepared, options.userId ?? null)
    const call = await tx.capitalCall.create({
      data: { companyId, subscriptionId: body.subscriptionId, decidedOn: isoDateToUtc(body.decidedOn), amount: centsToDecimal(body.amountCents), payBy: isoDateToUtc(body.payBy), decisionId: decision.id, createdById: options.userId ?? null },
      select: { id: true },
    })
    return { id: call.id, decisionId: decision.id, decisionNumber: decision.number, warnings: [...decision.warnings, ...warnings] }
  }, TX_OPTIONS)
  await writeAuditLog('info', `Capital call recorded (decision ${result.decisionNumber})`, { action: 'RECORD_CAPITAL_CALL', companyId, metadata: { callId: result.id, amountCents: body.amountCents, payBy: body.payBy, decisionId: result.decisionId } })
  return result
}

/** Records (or removes, with its draft entry) the payment of a call. */
export async function recordCallPayment(companyId: string, callId: string, input: CallPaymentBody, options: { now?: Date } = {}): Promise<{ id: string }> {
  const body = CallPaymentBodySchema.parse(input)
  const today = todayParis(options.now)
  await prisma.$transaction(async (tx) => {
    const call = await tx.capitalCall.findFirst({ where: { id: callId, companyId }, select: { id: true, decidedOn: true } })
    if (!call) throw new NotFoundError('Appel introuvable')
    if (body.paidOn) {
      const decidedOn = call.decidedOn.toISOString().slice(0, 10)
      if (body.paidOn < decidedOn) throw new ValidationError('Le versement suit la décision d’appel.')
      if (body.paidOn > today) throw new ValidationError('Le versement est noté une fois reçu : sa date ne peut pas être dans le futur.')
    } else {
      for (const entry of await tx.accountingEntry.findMany({ where: { companyId, reference: callPaymentEntryReference(callId), status: 'draft' }, select: { id: true }, take: 20 })) await deleteDraftEntryInTx(tx, companyId, entry.id)
    }
    await tx.capitalCall.update({ where: { id: callId }, data: { paidOn: body.paidOn ? isoDateToUtc(body.paidOn) : null } })
  }, TX_OPTIONS)
  await writeAuditLog('info', `Capital call payment ${body.paidOn ? 'recorded' : 'removed'} (${callId})`, { action: 'RECORD_CAPITAL_CALL_PAYMENT', companyId, metadata: { callId, paidOn: body.paidOn } })
  return { id: callId }
}

/** Cancels a call recorded by error, with its decision: not paid, its decision the last of the register. */
export async function cancelCapitalCall(companyId: string, callId: string): Promise<{ id: string; decisionNumber: number | null }> {
  const number = await prisma.$transaction(async (tx) => {
    await lockDecisions(tx, companyId)
    const call = await tx.capitalCall.findFirst({ where: { id: callId, companyId }, select: { id: true, paidOn: true, decisionId: true } })
    if (!call) throw new NotFoundError('Appel introuvable')
    if (call.paidOn) throw new ConflictError('Le versement de cet appel est noté : retirez-le d’abord.')
    let decisionNumber: number | null = null
    if (call.decisionId) {
      const last = await tx.companyDecision.findFirst({ where: { companyId }, orderBy: { number: 'desc' }, select: { id: true, number: true } })
      if (last?.id !== call.decisionId) throw new ConflictError('Seule la dernière décision du registre peut être annulée.')
      decisionNumber = last.number
    }
    for (const entry of await tx.accountingEntry.findMany({ where: { companyId, reference: callEntryReference(callId), status: 'draft' }, select: { id: true }, take: 20 })) await deleteDraftEntryInTx(tx, companyId, entry.id)
    await tx.capitalCall.delete({ where: { id: call.id } })
    if (call.decisionId) await tx.companyDecision.delete({ where: { id: call.decisionId } })
    return decisionNumber
  }, TX_OPTIONS)
  await writeAuditLog('info', `Capital call cancelled (${callId})`, { action: 'CANCEL_CAPITAL_CALL', companyId, metadata: { callId, decisionNumber: number } })
  return { id: callId, decisionNumber: number }
}
