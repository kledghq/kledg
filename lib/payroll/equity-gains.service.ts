/**
 * Exercises of stock options and BSPCE and final acquisitions of free shares
 * recorded by the company (EquityGain), with the statement and the
 * withholding each one calls for (equity-gains.ts, from @kledg/law). Kledg
 * files, sends and pays nothing.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { equityGainObligations, equityGainSummary, type EquityGainFacts, type EquityGainObligations, type EquityPlan } from './equity-gains'
import { EquityGainBodySchema, UpdateEquityGainBodySchema, type EquityGainBody, type UpdateEquityGainBody } from './schemas'

/** Gains read at most (a company records a few a year). */
const MAX_GAINS = 1_000

const SELECT = {
  id: true,
  employeeId: true,
  beneficiaryName: true,
  plan: true,
  grantedOn: true,
  acquiredOn: true,
  soldOn: true,
  gain: true,
  nonResident: true,
  threeYearsInCompany: true,
  inDsn: true,
  accountKeptElsewhere: true,
  optionsBase: true,
  contributionValue: true,
  noDividendSinceCreation: true,
  companySize: true,
  deMinimisRespected: true,
  gainTaxedAsSalary: true,
} as const satisfies Prisma.EquityGainSelect

type Row = Prisma.EquityGainGetPayload<{ select: typeof SELECT }>

export interface EquityGainView extends EquityGainFacts {
  obligations: EquityGainObligations
  /** The obligations in French, one line each. */
  summary: string[]
}

export function factsOf(row: Row): EquityGainFacts {
  return {
    id: row.id,
    employeeId: row.employeeId,
    beneficiaryName: row.beneficiaryName,
    plan: row.plan as EquityPlan,
    grantedOn: calendarDayOf(row.grantedOn),
    acquiredOn: calendarDayOf(row.acquiredOn) as string,
    soldOn: calendarDayOf(row.soldOn),
    gainCents: row.gain === null ? null : (parseCents(row.gain.toString()) ?? null),
    nonResident: row.nonResident,
    threeYearsInCompany: row.threeYearsInCompany,
    inDsn: row.inDsn,
    accountKeptElsewhere: row.accountKeptElsewhere,
    optionsBase: row.optionsBase === 'fair_value' || row.optionsBase === 'quarter_of_shares' ? row.optionsBase : null,
    contributionValueCents: row.contributionValue === null ? null : (parseCents(row.contributionValue.toString()) ?? null),
    noDividendSinceCreation: row.noDividendSinceCreation,
    companySize: row.companySize === 'sme' || row.companySize === 'mid_cap' ? row.companySize : null,
    deMinimisRespected: row.deMinimisRespected,
    gainTaxedAsSalary: row.gainTaxedAsSalary,
  }
}

/** The gains of the company, as facts (for the deadlines). */
export async function loadEquityGainFacts(companyId: string): Promise<EquityGainFacts[]> {
  const rows = await prisma.equityGain.findMany({ where: { companyId }, orderBy: [{ acquiredOn: 'desc' }, { id: 'asc' }], take: MAX_GAINS, select: SELECT })
  return rows.map(factsOf)
}

export async function listEquityGains(companyId: string): Promise<{ gains: EquityGainView[] }> {
  const facts = await loadEquityGainFacts(companyId)
  return {
    gains: facts.map((g) => {
      const obligations = equityGainObligations(g, facts)
      return { ...g, obligations, summary: [...equityGainSummary(g, obligations), ...obligations.notices] }
    }),
  }
}

async function dataOf(companyId: string, body: ReturnType<typeof EquityGainBodySchema.parse>) {
  if (body.employeeId) {
    const employee = await prisma.employee.findFirst({ where: { id: body.employeeId, companyId }, select: { id: true } })
    if (!employee) throw new ValidationError('Salarié introuvable dans cette société.')
  }
  return {
    employeeId: body.employeeId ?? null,
    beneficiaryName: body.beneficiaryName,
    plan: body.plan,
    grantedOn: body.plan === 'bspce' || !body.grantedOn ? null : isoDateToUtc(body.grantedOn),
    acquiredOn: isoDateToUtc(body.acquiredOn),
    soldOn: body.soldOn ? isoDateToUtc(body.soldOn) : null,
    gain: body.gainCents === null || body.gainCents === undefined ? null : centsToDecimal(body.gainCents),
    nonResident: body.nonResident,
    threeYearsInCompany: body.threeYearsInCompany,
    inDsn: body.inDsn,
    accountKeptElsewhere: body.accountKeptElsewhere,
    optionsBase: body.plan === 'stock_options' ? (body.optionsBase ?? null) : null,
    contributionValue: body.plan === 'bspce' || body.contributionValueCents === null || body.contributionValueCents === undefined ? null : centsToDecimal(body.contributionValueCents),
    noDividendSinceCreation: body.noDividendSinceCreation,
    companySize: body.companySize ?? null,
    deMinimisRespected: body.deMinimisRespected,
    gainTaxedAsSalary: body.gainTaxedAsSalary,
  }
}

export async function createEquityGain(companyId: string, input: EquityGainBody): Promise<{ id: string }> {
  const body = EquityGainBodySchema.parse(input)
  const row = await prisma.equityGain.create({ data: { companyId, ...(await dataOf(companyId, body)) }, select: { id: true } })
  await writeAuditLog('info', 'Equity gain recorded', { action: 'CREATE_EQUITY_GAIN', companyId, metadata: { equityGainId: row.id } })
  return row
}

export async function updateEquityGain(companyId: string, input: UpdateEquityGainBody): Promise<{ id: string }> {
  const { equityGainId, ...rest } = UpdateEquityGainBodySchema.parse(input)
  const data = await dataOf(companyId, rest)
  const { count } = await prisma.equityGain.updateMany({ where: { id: equityGainId, companyId }, data })
  if (count === 0) throw new NotFoundError('Gain introuvable')
  await writeAuditLog('info', 'Equity gain updated', { action: 'UPDATE_EQUITY_GAIN', companyId, metadata: { equityGainId } })
  return { id: equityGainId }
}

export async function deleteEquityGain(companyId: string, equityGainId: string): Promise<{ id: string }> {
  const { count } = await prisma.equityGain.deleteMany({ where: { id: equityGainId, companyId } })
  if (count === 0) throw new NotFoundError('Gain introuvable')
  await writeAuditLog('info', 'Equity gain deleted', { action: 'DELETE_EQUITY_GAIN', companyId, metadata: { equityGainId } })
  return { id: equityGainId }
}
