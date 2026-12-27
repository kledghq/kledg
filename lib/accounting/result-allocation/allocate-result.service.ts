/**
 * "Affecter le résultat": books the allocation of the previous year's
 * result, voted by the shareholders, in the open year that received it
 * (journal OD, on the date of the meeting). One validated entry through the
 * shared entry life cycle, in one transaction that locks the fiscal year:
 * running it twice, or twice at the same time, allocates once (the second
 * finds 120 / 129 at zero). Rules and sources: compute.ts.
 */

import type { Prisma } from '@prisma/client'
import * as Pcg_1211_10 from '@kledg/law/Pcg_1211_10'
import * as Pcg_1211_12 from '@kledg/law/Pcg_1211_12'
import { UNIT } from '@kledg/law/valeurs'
import { equityOfBalances } from '@/lib/accounting/equity-accounts'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { parseCents } from '@/lib/utils/money'
import { calendarDayOf, isoDateToUtc, parisIsoDay } from '@/lib/utils/date'
import { assertEntryWritableInFiscalYear } from '@/lib/accounting/entry-guards'
import { createValidatedEntry, ensureAccounts, ensureJournal } from '../fiscal-year-closure/ledger'
import { lockFiscalYearRow } from '../fiscal-year-closure/lock'
import {
  allocationAccountLabels,
  legalReserveApplies,
  planAllocation,
  type AllocationBalances,
  type AllocationChoice,
  type AllocationPlan,
} from './compute'

type Db = Prisma.TransactionClient | typeof prisma

/** Labels of the accounts of the allocation entry (PCG list, @kledg/law). */
const ACCOUNT_LABELS = allocationAccountLabels()

/** The accounts of the allocation of a company (Pcg_1211_12.soldeDuResultat and Pcg_1211_10.reserve of @kledg/law, PCG art. 1211-10 to 1211-12), as numbers. */
const PROFIT = Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: true, comptes120Et129In: true, comptes110Et119In: true })
const LOSS = Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: false, comptes120Et129In: true, comptes110Et119In: true })
const reserveNumber = (nature: Pcg_1211_10.NatureDeReserve) => String(Pcg_1211_10.reserve({ reserveIn: nature }).subdivision)
const LEGAL_RESERVE = reserveNumber(Pcg_1211_10.NatureDeReserve.ReserveLegale(UNIT))
/**
 * Balances of the accounts the allocation uses, in the fiscal year
 * (validated entries). The allocation accounts come from
 * Pcg_1211_12.soldeDuResultat and Pcg_1211_10.reserve; the capital, the écart de réévaluation and the
 * capitaux propres (L. 232-11 al. 3) from the balance sheet the accounts go
 * to on the closing day (equityOfBalances, PCG art. 821-1).
 */
export async function allocationBalances(db: Db, companyId: string, fiscalYearId: string): Promise<AllocationBalances> {
  const year = await db.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { startDate: true, endDate: true } })
  if (!year) throw new NotFoundError('Exercice comptable introuvable')
  const rows = await db.$queryRaw<Array<{ code: string; debit: Prisma.Decimal; credit: Prisma.Decimal }>>`
    SELECT a."code", COALESCE(SUM(l."debit"), 0) AS debit, COALESCE(SUM(l."credit"), 0) AS credit
    FROM "entry_lines" l
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    WHERE e."companyId" = ${companyId} AND e."fiscalYearId" = ${fiscalYearId} AND e."status" = 'validated'
    GROUP BY a."code"
  `
  const balances = rows.map((r) => ({ code: r.code, debitCents: parseCents(r.debit) ?? 0, creditCents: parseCents(r.credit) ?? 0 }))
  const equity = equityOfBalances(balances, calendarDayOf(year.endDate)!)
  const credit = (prefix: string) =>
    balances
      .filter((r) => r.code.startsWith(prefix))
      .reduce((s, r) => s + r.creditCents - r.debitCents, 0)
  // 120 and its subaccounts, but never 1209 (acomptes sur dividendes): an interim dividend is not a loss of result
  const interimBalance = credit(String(PROFIT.compteDesAcomptesSurDividendes))
  const result = credit(String(PROFIT.compteDuResultat)) - interimBalance + credit(String(LOSS.compteDuResultat))
  const interimDividends = -interimBalance
  return {
    ...(interimDividends > 0 ? { interimCertifiedBalanceSheet: await auditedAllocatedYear(db, companyId, year.startDate) } : {}),
    resultCents: result,
    legalReserveCents: Math.max(0, credit(LEGAL_RESERVE)),
    capitalCents: equity.capitalCents,
    retainedEarningsCents: Math.max(0, credit(String(PROFIT.compteDuSoldeNonAffecte))),
    priorLossesCents: Math.max(0, -credit(String(LOSS.compteDuSoldeNonAffecte))),
    interimDividendsCents: Math.max(0, interimDividends),
    // Capitaux propres before the distribution, the result carried in 120 / 129 included: L. 232-11 al. 3
    equityCents: equity.equityCents,
    // Legal reserve, réserves indisponibles, réserves statutaires and écart de réévaluation are not distributable
    nonDistributableReservesCents:
      [LEGAL_RESERVE, reserveNumber(Pcg_1211_10.NatureDeReserve.ReservesIndisponibles(UNIT)), reserveNumber(Pcg_1211_10.NatureDeReserve.ReservesStatutairesOuContractuelles(UNIT))].reduce((s, prefix) => s + Math.max(0, credit(prefix)), 0) +
      Math.max(0, equity.revaluationCents),
    freeReservesCents: Math.max(0, credit(reserveNumber(Pcg_1211_10.NatureDeReserve.AutresReserves(UNIT)))),
  }
}

/**
 * Whether the exercice whose result is allocated (the one ending before
 * `openStart`) has a commissaire aux comptes on its approval (hasAuditor):
 * the interim dividends of L. 232-12, al. 2 need a balance sheet he
 * certified.
 */
async function auditedAllocatedYear(db: Db, companyId: string, openStart: Date): Promise<boolean> {
  const allocated = await db.fiscalYear.findFirst({ where: { companyId, endDate: { lt: openStart } }, orderBy: { endDate: 'desc' }, select: { id: true } })
  if (!allocated) return false
  const approval = await db.accountsApproval.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: allocated.id, companyId } }, select: { details: true } })
  return (approval?.details as Record<string, unknown> | null)?.hasAuditor === true
}

export interface AllocationPreview {
  fiscalYear: { id: string; year: number; startDate: Date; endDate: Date }
  balances: AllocationBalances
  plan: AllocationPlan
}

/**
 * What the allocation would book with these choices (dividends and other
 * reserves in cents). `choice.date`, the day of the decision (yyyy-mm-dd),
 * picks the version of L. 232-10 and L. 232-11; today when not given.
 */
export async function previewResultAllocation(
  companyId: string,
  fiscalYearId: string,
  choice: AllocationChoice & { date?: string } = { dividendsCents: 0, otherReservesCents: 0 },
  db: Db = prisma
): Promise<AllocationPreview> {
  const fiscalYear = await db.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId } })
  if (!fiscalYear) throw new NotFoundError('Exercice comptable introuvable')
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { legalType: true } })
  const balances = await allocationBalances(db, companyId, fiscalYearId)
  const asOf = calendarDayOf(choice.date) ?? parisIsoDay(new Date())
  const plan = planAllocation(balances, choice, { legalReserveRequired: legalReserveApplies(company.legalType, asOf), asOf })
  return {
    fiscalYear: { id: fiscalYear.id, year: fiscalYear.year, startDate: fiscalYear.startDate, endDate: fiscalYear.endDate },
    balances,
    plan,
  }
}

export async function allocateResult(
  companyId: string,
  fiscalYearId: string,
  input: AllocationChoice & { date: string; userId?: string | null }
): Promise<{ entryId: string; entryNumber: string; plan: AllocationPlan }> {
  const day = calendarDayOf(input.date)
  if (!day) throw new ValidationError("Date de l'assemblée invalide : utilisez le format AAAA-MM-JJ")
  return prisma.$transaction(
    async (tx) => {
      const fiscalYear = await lockFiscalYearRow(tx, fiscalYearId, companyId)
      if (!fiscalYear) throw new NotFoundError('Exercice comptable introuvable')
      assertEntryWritableInFiscalYear(fiscalYear, day, 'create')

      const { plan } = await previewResultAllocation(companyId, fiscalYearId, input, tx)
      if (plan.errors.length > 0) {
        const nothing = plan.resultCents === 0
        throw nothing ? new ConflictError(plan.errors[0]) : new ValidationError(plan.errors.join(' '))
      }

      const journal = await ensureJournal(tx, companyId, { code: 'OD', label: 'Opérations diverses' })
      const accountIds = await ensureAccounts(
        tx,
        companyId,
        fiscalYearId,
        plan.lines.map((l) => ({ code: l.code, label: ACCOUNT_LABELS[l.code] ?? l.code }))
      )
      const previousYear = fiscalYear.year - 1
      const entry = await createValidatedEntry(tx, {
        companyId,
        fiscalYearId,
        journalId: journal.id,
        date: isoDateToUtc(day),
        description: `Affectation du résultat de l'exercice ${previousYear}`,
        reference: `AFF-${previousYear}`,
        lines: plan.lines,
        lineDescription: (line) => `Affectation du résultat ${previousYear} - ${ACCOUNT_LABELS[line.code] ?? line.code}`,
        accountIds,
      })
      await tx.auditLog.create({
        data: {
          userId: input.userId ?? null,
          companyId,
          action: 'ALLOCATE_RESULT',
          level: 'INFO',
          message: `Résultat ${previousYear} affecté`,
          metadata: {
            fiscalYearId,
            entryId: entry.id,
            resultCents: plan.resultCents,
            legalReserveCents: plan.legalReserveCents,
            dividendsCents: plan.dividendsCents,
            otherReservesCents: plan.otherReservesCents,
            statutoryReservesCents: plan.statutoryReservesCents,
            fromReservesCents: plan.fromReservesCents,
            retainedEarningsCents: plan.retainedEarningsCents,
          },
        },
      })
      return { entryId: entry.id, entryNumber: entry.entryNumber, plan }
    },
    { maxWait: 10_000, timeout: 60_000 }
  )
}
