/**
 * The loans register (docs/emprunts-2062.md): records a loan the company
 * received, changes it, removes it. Every row is scoped by the company; a
 * loan of another company is "introuvable". The register is not the books:
 * nothing here posts an entry.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { centsToDecimal } from '@/lib/utils/money'
import { isoDateToUtc } from '@/lib/utils/date'
import { LOAN_SELECT, loanOf } from './load-loans.service'
import { LoanBodySchema, type LoanBody } from './schemas'

const NOT_FOUND = 'Prêt introuvable'

function dataOf(body: LoanBody) {
  return {
    kind: body.kind,
    lenderName: body.lenderName,
    lenderAddress: body.lenderAddress ?? null,
    intermediaryName: body.intermediaryName ?? null,
    accountCode: body.accountCode,
    concludedOn: isoDateToUtc(body.concludedOn),
    principal: centsToDecimal(body.principalCents),
    rateBp: body.rateBp ?? null,
    durationMonths: body.durationMonths,
    repayment: body.repayment,
    firstRepaymentOn: body.firstRepaymentOn ? isoDateToUtc(body.firstRepaymentOn) : null,
    conditions: body.conditions ?? null,
    lenderLink: body.lenderLink ?? null,
    marketRateBp: body.marketRateBp ?? null,
    note: body.note ?? null,
  }
}

export async function createLoan(companyId: string, input: LoanBody, options: { userId?: string } = {}) {
  const body = LoanBodySchema.parse(input)
  const row = await prisma.loan.create({ data: { companyId, ...dataOf(body), createdById: options.userId ?? null }, select: LOAN_SELECT })
  await writeAuditLog('info', 'Loan recorded', { action: 'CREATE_LOAN', companyId, metadata: { loanId: row.id, kind: row.kind } })
  return loanOf(row)
}

export async function updateLoan(companyId: string, loanId: string, input: LoanBody) {
  const body = LoanBodySchema.parse(input)
  const existing = await prisma.loan.findFirst({ where: { id: loanId, companyId }, select: { id: true } })
  if (!existing) throw new NotFoundError(NOT_FOUND)
  const row = await prisma.loan.update({ where: { id: existing.id }, data: dataOf(body), select: LOAN_SELECT })
  await writeAuditLog('info', 'Loan updated', { action: 'UPDATE_LOAN', companyId, metadata: { loanId: row.id, kind: row.kind } })
  return loanOf(row)
}

export async function deleteLoan(companyId: string, loanId: string): Promise<void> {
  const { count } = await prisma.loan.deleteMany({ where: { id: loanId, companyId } })
  if (count === 0) throw new NotFoundError(NOT_FOUND)
  await writeAuditLog('info', 'Loan deleted', { action: 'DELETE_LOAN', companyId, metadata: { loanId } })
}
