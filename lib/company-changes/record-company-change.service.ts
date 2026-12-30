/**
 * Records a change of the company (docs/modifications-societe.md): the
 * decision is inscribed in the register of decisions (C. com. L227-9) and
 * the change is kept with the mentions it replaces, in one transaction.
 * The company data follows the change on its effective day (applyChange):
 * the address of the seat, the name, the capital and the share register
 * (subscriptions or cancellations linked to the decision). A président is
 * read from the register of decisions, as the registers page does.
 * The legal notice and the filing on the guichet unique are recorded as the
 * user does them: Kledg files and publishes nothing.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { createCompanyAddress } from '@/lib/addresses/manage-addresses.service'
import { writeAuditLog } from '@/lib/audit'
import { lockCapitalTable } from '@/lib/companies/manage-shareholders.service'
import { inscribeDecisionInTx, lockDecisions, prepareWrittenDecision } from '@/lib/registers/record-decision.service'
import { nominalCents, openShareRegisterInTx, recordShareMovementInTx } from '@/lib/registers/record-share-movement.service'
import { loadMovements } from '@/lib/registers/register-data'
import { holdingsAt } from '@/lib/registers/share-ledger'
import type { MovementBody } from '@/lib/registers/schemas'
import { corporateActOf } from '@/lib/registration-duties/rules'
import { formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal } from '@/lib/utils/money'
import { loadChangeContext, loadSubscriptionStates, storedChangeOf, CHANGE_SELECT } from './load-company-changes.service'
import { applyBlocker, changeError, decisionOf, type PreviousMentions } from './rules'
import { ChangeBodySchema, FormalitiesBodySchema, type ChangeBody, type FormalitiesBody } from './schemas'

type Tx = Prisma.TransactionClient
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

export interface RecordedChange {
  id: string
  decisionId: string
  decisionNumber: number
  applied: boolean
  warnings: string[]
}

/** The draft entries of a change or a call carry this reference (prepare-capital-entry.service.ts). */
export const changeEntryReference = (changeId: string) => `MODIF-${changeId}`

export async function recordCompanyChange(companyId: string, input: ChangeBody, options: { userId?: string | null; now?: Date } = {}): Promise<RecordedChange> {
  const body = ChangeBodySchema.parse(input)
  const today = todayParis(options.now)
  if (body.decidedOn > today) throw new ValidationError('Une décision est inscrite une fois prise : sa date ne peut pas être dans le futur.')
  const ctx = await loadChangeContext(prisma, companyId, body.decidedOn, today)
  const unpaid = (await loadSubscriptionStates(prisma, companyId)).reduce((s, x) => s + x.unpaidCents, 0)
  const error = changeError(body, { ...ctx, today, unpaidCapitalCents: unpaid, soleAssociate: ctx.soleAssociate })
  if (error) throw new ValidationError(error)
  if (body.kind === 'president' && !body.personId && !body.legalPerson && !body.firstName) throw new ValidationError('Indiquez le prénom du nouveau président.')
  if (body.kind === 'president' && body.personId && !(await prisma.person.findFirst({ where: { id: body.personId, companyId }, select: { id: true } }))) throw new NotFoundError('Personne introuvable')
  if (body.kind === 'capital-increase' || body.kind === 'capital-reduction') {
    const ids = (body.kind === 'capital-increase' ? body.subscribers : body.holders).map((a) => a.shareholderId)
    if (ids.length > 0 && (await prisma.shareholder.count({ where: { companyId, id: { in: [...new Set(ids)] } } })) !== new Set(ids).size) throw new NotFoundError('Associé introuvable : ajoutez-le d’abord à la fiche de la société (page Informations).')
  }
  const previous: PreviousMentions = { ...ctx.previous, nominalCents: ctx.nominalCents, ...(body.kind === 'purpose' ? { purpose: body.previousPurpose } : {}) }
  const prepared = await prepareWrittenDecision(companyId, decisionOf(body, ctx), options.now)
  const effectiveOn = body.effectiveOn ?? body.decidedOn
  const userId = options.userId ?? null

  const result = await prisma.$transaction(async (tx) => {
    await lockDecisions(tx, companyId)
    let details: ChangeBody = body
    if (body.kind === 'president' && !body.personId && !body.legalPerson) {
      const person = await tx.person.create({ data: { companyId, firstName: body.firstName as string, name: body.name }, select: { id: true } })
      details = { ...body, personId: person.id }
      prepared.details = { ...prepared.details, personId: person.id }
    }
    const decision = await inscribeDecisionInTx(tx, companyId, prepared, userId)
    const change = await tx.companyChange.create({
      data: {
        companyId,
        kind: body.kind,
        decidedOn: isoDateToUtc(body.decidedOn),
        effectiveOn: isoDateToUtc(effectiveOn),
        details: details as unknown as Prisma.InputJsonValue,
        previous: previous as Prisma.InputJsonValue,
        decisionId: decision.id,
        note: body.note,
        createdById: userId,
      },
      select: { id: true },
    })
    if (body.kind === 'capital-increase' && body.paidPerShareCents !== null && body.paidPerShareCents < (ctx.nominalCents as number)) {
      await tx.capitalSubscription.create({
        data: {
          companyId,
          origin: 'increase',
          changeId: change.id,
          startsOn: isoDateToUtc(effectiveOn),
          nominal: centsToDecimal(body.newShares * (ctx.nominalCents as number)),
          paidAtSubscription: centsToDecimal(body.newShares * body.paidPerShareCents),
          createdById: userId,
        },
      })
    }
    const warnings = [...decision.warnings]
    // Registration of the act and its duty (Cgi_635.enregistrement, Cgi_638_a.declarationDOperation, Cgi_810.apport of @kledg/law, CGI art. 635, 810, 814 C)
    const registration = corporateActOf({ kind: body.kind, decidedOn: body.decidedOn, details: body })
    if (registration) warnings.push(registration.message)
    let applied = false
    const stored = storedChangeOf(await tx.companyChange.findUniqueOrThrow({ where: { id: change.id }, select: CHANGE_SELECT }))
    if (!applyBlocker(stored, today)) {
      warnings.push(...(await applyChangeInTx(tx, companyId, change.id, today, userId)))
      applied = true
    }
    return { id: change.id, decisionId: decision.id, decisionNumber: decision.number, applied, warnings }
  }, TX_OPTIONS)

  await writeAuditLog('info', `Company change recorded (${body.kind}, decision ${result.decisionNumber})`, {
    action: 'RECORD_COMPANY_CHANGE',
    companyId,
    metadata: { changeId: result.id, kind: body.kind, decidedOn: body.decidedOn, effectiveOn, decisionId: result.decisionId, applied: result.applied },
  })
  return result
}

/** The holder of all the shares when the company has an associé unique, for an increase or a reduction without allocation. */
async function soleHolder(tx: Tx, companyId: string): Promise<string> {
  const movements = await loadMovements(tx, companyId)
  if (movements.length > 0) {
    const holdings = holdingsAt(movements)
    const holders = [...holdings].filter(([, h]) => h.shares > 0)
    if (holders.length === 1) return holders[0][0]
  }
  const rows = await tx.shareholder.findMany({ where: { companyId, numberOfShares: { gt: 0 } }, select: { id: true }, take: 2 })
  if (rows.length !== 1) throw new ValidationError('Indiquez combien d’actions chaque associé souscrit ou voit annuler.')
  return rows[0].id
}

/**
 * Brings the company data in line with a change, in the caller's
 * transaction. Returns warnings (a share register opened for the occasion).
 */
async function applyChangeInTx(tx: Tx, companyId: string, changeId: string, today: string, userId: string | null): Promise<string[]> {
  const change = storedChangeOf(await tx.companyChange.findFirstOrThrow({ where: { id: changeId, companyId }, select: CHANGE_SELECT }))
  const blocker = applyBlocker(change, today)
  if (blocker) throw new ConflictError(blocker)
  const decisionId = (await tx.companyChange.findUniqueOrThrow({ where: { id: changeId }, select: { decisionId: true } })).decisionId
  const warnings: string[] = []
  const d = change.details
  switch (d.kind) {
    case 'seat': {
      const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { headquartersAddressId: true, addressId: true } })
      const address = await createCompanyAddress(companyId, d.address, tx)
      const old = company.headquartersAddressId
      await tx.company.update({ where: { id: companyId }, data: { headquartersAddressId: address.id, ...(old && company.addressId === old ? { addressId: address.id } : {}) } })
      const main = await tx.establishment.findFirst({ where: { companyId, isMain: true, isActive: true }, select: { id: true, addressId: true } })
      if (main && (main.addressId === old || main.addressId === null)) await tx.establishment.update({ where: { id: main.id }, data: { addressId: address.id } })
      break
    }
    case 'name':
      await tx.company.update({ where: { id: companyId }, data: { name: d.newName } })
      break
    case 'capital-increase':
    case 'capital-reduction': {
      await lockCapitalTable(tx, companyId)
      if ((await tx.shareMovement.count({ where: { companyId } })) === 0) {
        await openShareRegisterInTx(tx, companyId, { date: change.decidedOn, note: 'Ouverture du registre avant la modification du capital (page Modifications de la société).' }, userId)
        warnings.push(`Le registre des mouvements de titres est ouvert au ${formatIsoDateFr(change.decidedOn)} à partir de la fiche de la société, puis la modification du capital y est inscrite.`)
      }
      const parts = d.kind === 'capital-increase' ? d.subscribers : d.holders
      const total = d.kind === 'capital-increase' ? d.newShares : d.cancelledShares
      const allocation = parts.length > 0 ? parts : [{ shareholderId: await soleHolder(tx, companyId), shares: total }]
      const nominalCentsValue = (await nominalCents(tx, companyId)) ?? 0
      for (const a of allocation) {
        const movement: MovementBody = {
          kind: d.kind === 'capital-increase' ? 'subscription' : 'cancellation',
          date: change.effectiveOn,
          fromShareholderId: d.kind === 'capital-reduction' ? a.shareholderId : null,
          toShareholderId: d.kind === 'capital-increase' ? a.shareholderId : null,
          shares: a.shares,
          shareCategory: 'ordinaires',
          firstShareNumber: null,
          lastShareNumber: null,
          amountCents: d.kind === 'capital-increase' ? a.shares * (nominalCentsValue + d.premiumCents) : a.shares * nominalCentsValue,
          orderDate: null,
          pledgee: null,
          releasesId: null,
          decisionId,
          registration: null,
          note: null,
        }
        const recorded = await recordShareMovementInTx(tx, companyId, movement, userId)
        warnings.push(...recorded.warnings)
      }
      break
    }
    case 'president':
    case 'purpose':
    case 'statutes':
      // The président is read from the register of decisions; the company record holds no purpose nor statuts
      break
  }
  await tx.companyChange.update({ where: { id: changeId }, data: { appliedOn: isoDateToUtc(today) } })
  return warnings
}

/** Brings the company data in line with a change once its effective day has come. */
export async function applyCompanyChange(companyId: string, changeId: string, options: { userId?: string | null; now?: Date } = {}): Promise<{ id: string; warnings: string[] }> {
  const today = todayParis(options.now)
  const warnings = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:company-change:${changeId}`}))`
    if (!(await tx.companyChange.findFirst({ where: { id: changeId, companyId }, select: { id: true } }))) throw new NotFoundError('Modification introuvable')
    return applyChangeInTx(tx, companyId, changeId, today, options.userId ?? null)
  }, TX_OPTIONS)
  await writeAuditLog('info', `Company change applied (${changeId})`, { action: 'APPLY_COMPANY_CHANGE', companyId, metadata: { changeId, appliedOn: today } })
  return { id: changeId, warnings }
}

/** Records the legal notice and the filing as the user did them (null removes a record). */
export async function recordChangeFormalities(companyId: string, changeId: string, input: FormalitiesBody, options: { now?: Date } = {}): Promise<{ id: string }> {
  const body = FormalitiesBodySchema.parse(input)
  const today = todayParis(options.now)
  const row = await prisma.companyChange.findFirst({ where: { id: changeId, companyId }, select: { id: true, decidedOn: true, noticePublishedOn: true } })
  if (!row) throw new NotFoundError('Modification introuvable')
  const decidedOn = row.decidedOn.toISOString().slice(0, 10)
  for (const [label, value] of [
    ['La parution de l’annonce', body.noticePublishedOn],
    ['Le dépôt', body.filedOn],
  ] as const) {
    if (value && value < decidedOn) throw new ValidationError(`${label} ne peut pas précéder la décision du ${formatIsoDateFr(decidedOn)}.`)
    if (value && value > today) throw new ValidationError(`${label} est noté une fois fait : sa date ne peut pas être dans le futur.`)
  }
  const published = body.noticePublishedOn === undefined ? (row.noticePublishedOn?.toISOString().slice(0, 10) ?? null) : body.noticePublishedOn
  if (body.filedOn && published && body.filedOn < published) throw new ValidationError('Le dépôt suit la parution de l’annonce légale (C. com., art. R123-105).')
  await prisma.companyChange.update({
    where: { id: changeId },
    data: {
      ...(body.noticePublishedOn !== undefined ? { noticePublishedOn: body.noticePublishedOn ? isoDateToUtc(body.noticePublishedOn) : null } : {}),
      ...(body.noticeMedium !== undefined ? { noticeMedium: body.noticeMedium } : {}),
      ...(body.filedOn !== undefined ? { filedOn: body.filedOn ? isoDateToUtc(body.filedOn) : null } : {}),
    },
  })
  await writeAuditLog('info', `Company change formalities recorded (${changeId})`, { action: 'RECORD_COMPANY_CHANGE_FORMALITIES', companyId, metadata: { changeId, ...body } })
  return { id: changeId }
}

/**
 * Cancels a change recorded by error, with its decision: only when its
 * decision is the last of the register and the company data does not follow
 * it yet (a président, a purpose or statuts change nothing in the record).
 */
export async function cancelCompanyChange(companyId: string, changeId: string): Promise<{ id: string; decisionNumber: number | null }> {
  const number = await prisma.$transaction(async (tx) => {
    await lockDecisions(tx, companyId)
    const row = await tx.companyChange.findFirst({ where: { id: changeId, companyId }, select: { id: true, kind: true, appliedOn: true, decisionId: true, subscription: { select: { id: true, _count: { select: { calls: true } } } } } })
    if (!row) throw new NotFoundError('Modification introuvable')
    if (row.appliedOn && !['president', 'purpose', 'statutes'].includes(row.kind)) {
      throw new ConflictError('Les données de la société suivent déjà cette modification : corrigez-la par une nouvelle décision.')
    }
    if (row.subscription && row.subscription._count.calls > 0) throw new ConflictError('Des appels du capital ont été décidés sur cette augmentation : annulez-les d’abord.')
    let decisionNumber: number | null = null
    if (row.decisionId) {
      const last = await tx.companyDecision.findFirst({ where: { companyId }, orderBy: { number: 'desc' }, select: { id: true, number: true } })
      if (last?.id !== row.decisionId) throw new ConflictError('Seule la dernière décision du registre peut être annulée : corrigez cette modification par une nouvelle décision.')
      decisionNumber = last.number
    }
    for (const entry of await tx.accountingEntry.findMany({ where: { companyId, reference: changeEntryReference(changeId), status: 'draft' }, select: { id: true }, take: 20 })) await deleteDraftEntryInTx(tx, companyId, entry.id)
    if (row.subscription) await tx.capitalSubscription.delete({ where: { id: row.subscription.id } })
    await tx.companyChange.delete({ where: { id: row.id } })
    if (row.decisionId) await tx.companyDecision.delete({ where: { id: row.decisionId } })
    return decisionNumber
  }, TX_OPTIONS)
  await writeAuditLog('info', `Company change cancelled (${changeId})`, { action: 'CANCEL_COMPANY_CHANGE', companyId, metadata: { changeId, decisionNumber: number } })
  return { id: changeId, decisionNumber: number }
}
