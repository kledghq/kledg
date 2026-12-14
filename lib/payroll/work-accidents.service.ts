/**
 * Work accidents (docs/paie.md): the accidents at work or on the way to
 * work of a person paid, employee or président (covered under the general
 * scheme, CSS art. L311-3, 23°), that the employer declares to the CPAM
 * within 48 hours, Sundays and public holidays excluded, from when it
 * learned of them (CSS art. L441-2, R441-3). Kledg records the accident, its
 * declaration and the feuille d'accident handed to the victim (L441-5), and
 * keeps them (copies kept five years, C. trav. art. D4711-3). An accident
 * without stoppage nor care may go to the register of minor accidents
 * instead (L441-4, D441-2). The declaration itself is made on net-entreprises
 * or ameli: Kledg does not send it.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { UpdateWorkAccidentBodySchema, WorkAccidentBodySchema, type UpdateWorkAccidentBody, type WorkAccidentBody } from './schemas'
import { accidentDeclarationDeadline } from './accident-deadline'

export interface WorkAccidentView {
  id: string
  contractId: string
  employeeName: string
  occurredOn: string
  occurredTime: string | null
  knownOn: string
  knownTime: string | null
  commute: boolean
  place: string | null
  circumstances: string | null
  declaredOn: string | null
  declarationRef: string | null
  victimSheetGivenOn: string | null
  minorRegister: boolean
  /** Last day to declare it (CSS art. R441-3), null when entered in the register of minor accidents. */
  declarationDeadline: { deadline: string; sources: string[] } | null
}

const MAX_ROWS = 500

const SELECT = {
  id: true,
  contractId: true,
  occurredOn: true,
  occurredTime: true,
  knownOn: true,
  knownTime: true,
  commute: true,
  place: true,
  circumstances: true,
  declaredOn: true,
  declarationRef: true,
  victimSheetGivenOn: true,
  minorRegister: true,
  contract: { select: { employee: { select: { firstName: true, lastName: true } } } },
} as const

type Row = Prisma.WorkAccidentGetPayload<{ select: typeof SELECT }>

const day = (value: Date | null) => calendarDayOf(value)
const dateOrNull = (value: string | null | undefined) => (value ? isoDateToUtc(value) : null)

function toView(row: Row): WorkAccidentView {
  const knownOn = day(row.knownOn) as string
  return {
    id: row.id,
    contractId: row.contractId,
    employeeName: `${row.contract.employee.firstName} ${row.contract.employee.lastName}`,
    occurredOn: day(row.occurredOn) as string,
    occurredTime: row.occurredTime,
    knownOn,
    knownTime: row.knownTime,
    commute: row.commute,
    place: row.place,
    circumstances: row.circumstances,
    declaredOn: day(row.declaredOn),
    declarationRef: row.declarationRef,
    victimSheetGivenOn: day(row.victimSheetGivenOn),
    minorRegister: row.minorRegister,
    declarationDeadline: row.minorRegister ? null : accidentDeclarationDeadline({ knownOn, knownTime: row.knownTime, commute: row.commute }),
  }
}

interface Facts {
  occurredOn: string
  knownOn: string
  declaredOn: string | null
  victimSheetGivenOn: string | null
  minorRegister: boolean
}

function check(facts: Facts, contract: { startDate: Date; endDate: Date | null }) {
  const start = day(contract.startDate) as string
  const end = day(contract.endDate)
  if (facts.occurredOn < start || (end && facts.occurredOn > end)) throw new ValidationError('L’accident doit survenir pendant le contrat.')
  if (facts.knownOn < facts.occurredOn) throw new ValidationError('L’employeur ne peut pas avoir connaissance de l’accident avant qu’il survienne.')
  if (facts.declaredOn && facts.declaredOn < facts.occurredOn) throw new ValidationError('La déclaration ne peut pas précéder l’accident.')
  if (facts.victimSheetGivenOn && facts.victimSheetGivenOn < facts.occurredOn) throw new ValidationError('La feuille d’accident ne peut pas être remise avant l’accident.')
  if (facts.minorRegister && facts.declaredOn) throw new ValidationError('Un accident déclaré à la CPAM ne s’inscrit pas au registre des accidents bénins.')
}

export async function listWorkAccidents(companyId: string): Promise<{ accidents: WorkAccidentView[] }> {
  const rows = await prisma.workAccident.findMany({ where: { companyId }, select: SELECT, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }], take: MAX_ROWS })
  return { accidents: rows.map((r) => toView(r)) }
}

export async function createWorkAccident(companyId: string, input: WorkAccidentBody): Promise<WorkAccidentView> {
  const body = WorkAccidentBodySchema.parse(input)
  const contract = await prisma.employmentContract.findFirst({ where: { id: body.contractId, companyId }, select: { startDate: true, endDate: true } })
  if (!contract) throw new NotFoundError('Contrat introuvable')
  const facts = { occurredOn: body.occurredOn, knownOn: body.knownOn, declaredOn: body.declaredOn ?? null, victimSheetGivenOn: body.victimSheetGivenOn ?? null, minorRegister: body.minorRegister ?? false }
  check(facts, contract)
  const row = await prisma.workAccident.create({
    data: {
      companyId,
      contractId: body.contractId,
      occurredOn: isoDateToUtc(body.occurredOn),
      occurredTime: body.occurredTime ?? null,
      knownOn: isoDateToUtc(body.knownOn),
      knownTime: body.knownTime ?? null,
      commute: body.commute ?? false,
      place: body.place ?? null,
      circumstances: body.circumstances ?? null,
      declaredOn: dateOrNull(facts.declaredOn),
      declarationRef: body.declarationRef ?? null,
      victimSheetGivenOn: dateOrNull(facts.victimSheetGivenOn),
      minorRegister: facts.minorRegister,
    },
    select: SELECT,
  })
  await writeAuditLog('info', 'Work accident recorded', { action: 'CREATE_WORK_ACCIDENT', companyId, metadata: { accidentId: row.id, contractId: body.contractId } })
  return toView(row)
}

export async function updateWorkAccident(companyId: string, input: UpdateWorkAccidentBody): Promise<WorkAccidentView> {
  const { accidentId, ...body } = UpdateWorkAccidentBodySchema.parse(input)
  const current = await prisma.workAccident.findFirst({ where: { id: accidentId, companyId }, select: { ...SELECT, contract: { select: { startDate: true, endDate: true } } } })
  if (!current) throw new NotFoundError('Accident introuvable')
  const pick = <T>(value: T | undefined, fallback: T) => (value === undefined ? fallback : value)
  const facts = {
    occurredOn: pick(body.occurredOn, day(current.occurredOn) as string),
    knownOn: pick(body.knownOn, day(current.knownOn) as string),
    declaredOn: pick(body.declaredOn, day(current.declaredOn)),
    victimSheetGivenOn: pick(body.victimSheetGivenOn, day(current.victimSheetGivenOn)),
    minorRegister: pick(body.minorRegister, current.minorRegister),
  }
  check(facts, current.contract)
  const row = await prisma.workAccident.update({
    where: { id: accidentId },
    data: {
      occurredOn: isoDateToUtc(facts.occurredOn),
      occurredTime: body.occurredTime,
      knownOn: isoDateToUtc(facts.knownOn),
      knownTime: body.knownTime,
      commute: body.commute,
      place: body.place,
      circumstances: body.circumstances,
      declaredOn: dateOrNull(facts.declaredOn),
      declarationRef: body.declarationRef,
      victimSheetGivenOn: dateOrNull(facts.victimSheetGivenOn),
      minorRegister: facts.minorRegister,
    },
    select: SELECT,
  })
  await writeAuditLog('info', 'Work accident changed', { action: 'UPDATE_WORK_ACCIDENT', companyId, metadata: { accidentId } })
  return toView(row)
}

/** Deletes a work accident entered by mistake. One already declared stays: its copy is kept five years (C. trav. art. D4711-3). */
export async function deleteWorkAccident(companyId: string, accidentId: string): Promise<{ deleted: true }> {
  const current = await prisma.workAccident.findFirst({ where: { id: accidentId, companyId }, select: { declaredOn: true } })
  if (!current) throw new NotFoundError('Accident introuvable')
  if (current.declaredOn) throw new ValidationError('Cet accident est déclaré : sa déclaration se conserve cinq ans (C. trav., art. D4711-3).')
  await prisma.workAccident.delete({ where: { id: accidentId } })
  await writeAuditLog('info', 'Work accident deleted', { action: 'DELETE_WORK_ACCIDENT', companyId, metadata: { accidentId } })
  return { deleted: true }
}
