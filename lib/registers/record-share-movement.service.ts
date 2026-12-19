/**
 * Inscribes the movements of the register of registered shares (lib/registers,
 * docs/registres.md): one movement, the opening of the register from the
 * capital table, the cancellation of the last inscription (an input error).
 *
 * Invariants owned here, under the capital table lock of the company (the
 * shareholders service takes the same one):
 * - the register is numbered without gaps and chronological (C. com. R228-8);
 * - a holder never gives more than its free shares (share-ledger.ts);
 * - after every write, the capital table is the register: each holder's
 *   number of shares, percentage (exactly 100 % in total) and capital held,
 *   and the company's number of shares and share capital (shares x nominal
 *   value), so the dividends, the approval and the group read the same figures.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { lockCapitalTable } from '@/lib/companies/manage-shareholders.service'
import { hundredthsToDecimal } from '@/lib/companies/shareholder-values'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { isoDateToUtc } from '@/lib/utils/date'
import { shareTransferRegistration } from '@/lib/registration-duties/rules'
import { loadMovements } from './register-data'
import { CAPITAL_KINDS, MOVEMENT_LABELS, holdingsAt, movementError, percentagesOf, totalShares } from './share-ledger'
import { MovementBodySchema, OpenRegisterBodySchema, type MovementBody, type OpenRegisterBody } from './schemas'

type Tx = Prisma.TransactionClient

export const NOMINAL_MISSING_MESSAGE =
  'Indiquez la valeur nominale des actions sur la page Informations de la société (ou le capital social et le nombre d’actions) : le registre en déduit le capital.'

/** Nominal value of a share in cents: the company's, else its capital divided by its shares when that is exact. */
export async function nominalCents(tx: Tx, companyId: string): Promise<number | null> {
  const company = await tx.company.findUnique({ where: { id: companyId }, select: { shareNominalValue: true, shareCapital: true, totalShares: true } })
  if (!company) throw new NotFoundError('Société non trouvée')
  const nominal = company.shareNominalValue === null ? null : parseCents(company.shareNominalValue.toString())
  if (nominal !== null && nominal > 0) return nominal
  const capital = company.shareCapital === null ? null : parseCents(company.shareCapital.toString())
  if (capital !== null && company.totalShares && company.totalShares > 0 && capital % company.totalShares === 0) return capital / company.totalShares
  return null
}

/**
 * Writes the register back to the capital table: every holder of the
 * company gets the shares of its account (0 for a holder without one) and
 * its percentage, and the company its number of shares and capital.
 */
export async function syncCapitalTable(tx: Tx, companyId: string): Promise<{ totalShares: number }> {
  const movements = await loadMovements(tx, companyId)
  if (movements.length === 0) return { totalShares: 0 }
  const holdings = holdingsAt(movements)
  const holders = await tx.shareholder.findMany({ where: { companyId }, select: { id: true }, take: 500 })
  const shares = new Map(holders.map((h) => [h.id, Math.max(0, holdings.get(h.id)?.shares ?? 0)]))
  const percents = percentagesOf(shares)
  const nominal = await nominalCents(tx, companyId)
  for (const h of holders) {
    const n = shares.get(h.id) ?? 0
    await tx.shareholder.update({
      where: { id: h.id },
      data: { numberOfShares: n, sharePercentage: hundredthsToDecimal(percents.get(h.id) ?? 0), capitalAmount: nominal !== null ? centsToDecimal(n * nominal) : null },
    })
  }
  const total = totalShares(holdings)
  await tx.company.update({
    where: { id: companyId },
    data: { totalShares: total, ...(nominal !== null ? { shareNominalValue: centsToDecimal(nominal), shareCapital: centsToDecimal(total * nominal) } : {}) },
  })
  return { totalShares: total }
}

async function assertHoldersOwned(tx: Tx, companyId: string, ids: string[]): Promise<void> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return
  const owned = await tx.shareholder.count({ where: { companyId, id: { in: unique } } })
  if (owned !== unique.length) throw new NotFoundError('Associé introuvable : ajoutez-le d’abord à la fiche de la société (page Informations).')
}

export interface RecordedMovement {
  id: string
  number: number
  totalShares: number
  warnings: string[]
}

export async function recordShareMovement(companyId: string, input: MovementBody, options: { userId?: string | null } = {}): Promise<RecordedMovement> {
  const body = MovementBodySchema.parse(input)
  const result = await prisma.$transaction(async (tx) => {
    await lockCapitalTable(tx, companyId)
    return recordShareMovementInTx(tx, companyId, body, options.userId ?? null)
  })
  await writeAuditLog('info', `Share movement ${result.number} inscribed (${MOVEMENT_LABELS[body.kind]}, ${body.shares} shares)`, {
    action: 'RECORD_SHARE_MOVEMENT',
    companyId,
    metadata: { movementId: result.id, number: result.number, kind: body.kind, shares: body.shares, date: body.date },
  })
  return result
}

/** Inscribes a movement and syncs the capital table; the caller holds the capital table lock (lockCapitalTable). */
export async function recordShareMovementInTx(tx: Tx, companyId: string, body: MovementBody, userId: string | null): Promise<RecordedMovement> {
  const existing = await loadMovements(tx, companyId)
  await assertHoldersOwned(tx, companyId, [body.fromShareholderId, body.toShareholderId].filter((v): v is string => v !== null))
  if (body.decisionId) {
    const decision = await tx.companyDecision.findFirst({ where: { id: body.decisionId, companyId }, select: { id: true } })
    if (!decision) throw new NotFoundError('Décision introuvable au registre des décisions')
  }
  const error = movementError(existing, { date: body.date, kind: body.kind, fromId: body.fromShareholderId, toId: body.toShareholderId, shares: body.shares, releasesId: body.releasesId })
  if (error) throw new ValidationError(error)
  if (CAPITAL_KINDS.has(body.kind) && (await nominalCents(tx, companyId)) === null) throw new ValidationError(NOMINAL_MISSING_MESSAGE)
  const warnings: string[] = []
  if (CAPITAL_KINDS.has(body.kind) && existing.length > 0 && !body.decisionId) {
    warnings.push('Une souscription ou une annulation d’actions suit une décision de modification du capital : inscrivez-la au registre des décisions et rattachez-la à ce mouvement.')
  }
  const number = (existing[existing.length - 1]?.number ?? 0) + 1
  const row = await tx.shareMovement.create({
    data: {
      companyId,
      number,
      date: isoDateToUtc(body.date),
      kind: body.kind,
      fromShareholderId: body.fromShareholderId,
      toShareholderId: body.toShareholderId,
      shares: body.shares,
      shareCategory: body.shareCategory,
      firstShareNumber: body.firstShareNumber,
      lastShareNumber: body.lastShareNumber,
      amount: body.amountCents === null ? null : centsToDecimal(body.amountCents),
      orderDate: body.orderDate ? isoDateToUtc(body.orderDate) : null,
      pledgee: body.kind === 'pledge' ? body.pledgee : null,
      releasesId: body.kind === 'pledge-release' ? body.releasesId : null,
      decisionId: body.decisionId,
      ...(body.kind === 'transfer' && body.registration ? { registrationFacts: body.registration } : {}),
      note: body.note,
      createdById: userId,
    },
    select: { id: true },
  })
  const { totalShares } = await syncCapitalTable(tx, companyId)
  if (body.kind === 'transfer') {
    // The registration duty of the transfer and the 2759 (CGI art. 726, 639): a duty of the transferee, Kledg files nothing
    const company = await tx.company.findUnique({ where: { id: companyId }, select: { legalType: true } })
    const registration = shareTransferRegistration({ date: body.orderDate ?? body.date, priceCents: body.amountCents, legalType: company?.legalType ?? null, shares: body.shares, totalShares, registration: body.registration })
    warnings.push(registration.message)
  }
  return { id: row.id, number, totalShares, warnings }
}

/**
 * Opens the register from the capital table: one opening movement per
 * holder with shares, on the day given (the day the register kept until
 * then is carried over, or the day of the incorporation). Every holder with
 * a percentage needs its number of shares, and the nominal value must be
 * known, so the capital follows.
 */
export async function openShareRegister(companyId: string, input: OpenRegisterBody, options: { userId?: string | null } = {}): Promise<{ created: number; totalShares: number }> {
  const body = OpenRegisterBodySchema.parse(input)
  const result = await prisma.$transaction(async (tx) => {
    await lockCapitalTable(tx, companyId)
    return openShareRegisterInTx(tx, companyId, body, options.userId ?? null)
  })
  await writeAuditLog('info', `Share register opened (${result.created} accounts, ${result.totalShares} shares)`, { action: 'OPEN_SHARE_REGISTER', companyId, metadata: { ...result, date: body.date } })
  return result
}

/** Opens the register from the capital table; the caller holds the capital table lock. */
export async function openShareRegisterInTx(tx: Tx, companyId: string, body: OpenRegisterBody, userId: string | null): Promise<{ created: number; totalShares: number }> {
  if ((await tx.shareMovement.count({ where: { companyId } })) > 0) throw new ConflictError('Le registre est déjà ouvert : inscrivez les mouvements suivants.')
  const holders = await tx.shareholder.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' }, take: 500, select: { id: true, name: true, numberOfShares: true, sharePercentage: true, person: { select: { firstName: true, name: true } } } })
  const missing = holders.filter((h) => (h.numberOfShares ?? 0) <= 0 && (parseCents(h.sharePercentage.toString()) ?? 0) > 0)
  if (missing.length > 0) {
    const names = missing.map((h) => (h.person ? `${h.person.firstName} ${h.person.name}` : (h.name ?? 'associé'))).join(', ')
    throw new ValidationError(`Indiquez le nombre d’actions de chaque associé avant d’ouvrir le registre (page Informations) : ${names}.`)
  }
  const withShares = holders.filter((h) => (h.numberOfShares ?? 0) > 0)
  if (withShares.length === 0) throw new ValidationError('Aucun associé n’a d’actions dans la fiche de la société : inscrivez plutôt les souscriptions à la constitution.')
  if ((await nominalCents(tx, companyId)) === null) throw new ValidationError(NOMINAL_MISSING_MESSAGE)
  let number = 0
  for (const h of withShares) {
    number += 1
    await tx.shareMovement.create({
      data: { companyId, number, date: isoDateToUtc(body.date), kind: 'opening', toShareholderId: h.id, shares: h.numberOfShares as number, note: body.note, createdById: userId },
    })
  }
  const { totalShares } = await syncCapitalTable(tx, companyId)
  return { created: number, totalShares }
}

/**
 * Cancels the last inscription of the register, an input error: the
 * register stays numbered without gaps. Any earlier movement is corrected
 * by a new one, as on a paper register.
 */
export async function cancelLastShareMovement(companyId: string, movementId: string): Promise<{ number: number }> {
  const number = await prisma.$transaction(async (tx) => {
    await lockCapitalTable(tx, companyId)
    const row = await tx.shareMovement.findFirst({ where: { id: movementId, companyId }, select: { id: true, number: true } })
    if (!row) throw new NotFoundError('Mouvement introuvable')
    const last = await tx.shareMovement.findFirst({ where: { companyId }, orderBy: { number: 'desc' }, select: { id: true } })
    if (last?.id !== row.id) throw new ConflictError('Seule la dernière inscription du registre peut être annulée : corrigez un mouvement plus ancien par un nouveau mouvement.')
    await tx.shareMovement.delete({ where: { id: row.id } })
    await syncCapitalTable(tx, companyId)
    return row.number
  })
  await writeAuditLog('info', `Share movement ${number} cancelled`, { action: 'CANCEL_SHARE_MOVEMENT', companyId, metadata: { movementId, number } })
  return { number }
}
