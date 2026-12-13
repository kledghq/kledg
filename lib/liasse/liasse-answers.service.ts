/**
 * Reads and saves what the user types for the liasse fiscale of a fiscal
 * year (answers.ts), stored on the row of the annexe answers of the year
 * (annexe_notes.liasseAnswers), apart from them: saving the annexe never
 * touches these, and the reverse.
 *
 * The fiscal year must be the company's (404 otherwise). Read with
 * reports:read, written with closing:execute like the annexe, audited. The
 * answers of a closed year stay editable: the liasse is prepared after the
 * closing. A save replaces the grids given and keeps the others, under a
 * lock on the row, so two forms open on different tables do not undo each
 * other.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ownedFiscalYear } from '@/lib/accounting/manage-fiscal-years.service'
import { writeAuditLog } from '@/lib/audit'
import { emptyAnnexeDetails } from '@/lib/annexe/schemas'
import { dropEmpty, LIASSE_GRID_IDS, parseStoredLiasseAnswers, type LiasseAnswers, type LiasseGridId } from './answers'

export interface LiasseAnswersView {
  fiscalYear: { id: string; year: number }
  answers: LiasseAnswers
  updatedAt: string | null
}

/** The answers of a fiscal year the caller already resolved as the company's. */
export async function loadLiasseAnswers(companyId: string, fiscalYearId: string): Promise<LiasseAnswers> {
  const row = await prisma.annexeNote.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId, companyId } }, select: { liasseAnswers: true } })
  return parseStoredLiasseAnswers(row?.liasseAnswers)
}

export async function getLiasseAnswers(companyId: string, fiscalYearId: string): Promise<LiasseAnswersView> {
  const fiscalYear = await ownedFiscalYear(companyId, fiscalYearId)
  const row = await prisma.annexeNote.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: fiscalYear.id, companyId } }, select: { liasseAnswers: true, updatedAt: true } })
  return { fiscalYear: { id: fiscalYear.id, year: fiscalYear.year }, answers: parseStoredLiasseAnswers(row?.liasseAnswers), updatedAt: row?.liasseAnswers ? row.updatedAt.toISOString() : null }
}

export async function saveLiasseAnswers(companyId: string, fiscalYearId: string, given: LiasseAnswers, userId: string): Promise<LiasseAnswersView> {
  const fiscalYear = await ownedFiscalYear(companyId, fiscalYearId)
  const grids = LIASSE_GRID_IDS.filter((id) => given[id] !== undefined)
  const cleaned = dropEmpty(given)
  const where = { fiscalYearId_companyId: { fiscalYearId: fiscalYear.id, companyId } }
  const saved = await prisma.$transaction(async (tx) => {
    // The row exists before it is locked, so two first saves do not both start from nothing
    await tx.annexeNote.upsert({ where, create: { companyId, fiscalYearId: fiscalYear.id, details: emptyAnnexeDetails() as unknown as Prisma.InputJsonObject }, update: {}, select: { id: true } })
    await tx.$queryRaw`SELECT 1 FROM "annexe_notes" WHERE "fiscalYearId" = ${fiscalYear.id} AND "companyId" = ${companyId} FOR UPDATE`
    const current = await tx.annexeNote.findUniqueOrThrow({ where, select: { liasseAnswers: true } })
    const next: LiasseAnswers = { ...parseStoredLiasseAnswers(current.liasseAnswers) }
    for (const id of grids) {
      if (cleaned[id]) next[id] = cleaned[id]
      else delete next[id as LiasseGridId]
    }
    return tx.annexeNote.update({ where, data: { liasseAnswers: next as unknown as Prisma.InputJsonObject, updatedById: userId }, select: { liasseAnswers: true, updatedAt: true } })
  })
  await writeAuditLog('info', `Saisies de la liasse fiscale de l'exercice ${fiscalYear.year} enregistrées`, {
    action: 'SAVE_LIASSE_ANSWERS',
    companyId,
    metadata: { fiscalYearId: fiscalYear.id, grids },
  })
  return { fiscalYear: { id: fiscalYear.id, year: fiscalYear.year }, answers: parseStoredLiasseAnswers(saved.liasseAnswers), updatedAt: saved.updatedAt.toISOString() }
}
