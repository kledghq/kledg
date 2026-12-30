/**
 * The standing checks of a company (rules.ts) from its records: bank
 * accounts and bank ledger accounts used, its legal form, the current
 * président (registers), and the balances of the associés' current
 * accounts (455) over the fiscal year containing today (else the latest),
 * à-nouveaux and drafts included: a debit shows as soon as it is entered;
 * the fines and surcharges of the real-estate taxes (lib/premises); the
 * commissaire aux comptes of the last exercice ended (lib/approval, its obligation alone, not the pack).
 * Read with reports:read; every query is scoped by the company.
 */

import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { fiscalYearContaining } from '@/lib/accounting/entry-guards'
import { isBankLedgerAccount } from '@/lib/banking/ledger-code'
import { loadRealEstatePenalties } from '@/lib/premises/load-premises.service'
import { loadRegisterData } from '@/lib/registers/register-data'
import { toCents } from '@/lib/utils/money'
import { companyChecks, type CompanyCheck, type CompanyCheckFacts } from './rules'
import { loadAuditorObligation } from '@/lib/approval/get-approval.service'
import { calendarDayOf } from '@/lib/utils/date'

/**
 * The commissaire aux comptes of the last exercice ended (lib/approval/auditor.ts): only what the obligation is read on,
 * not the whole approval pack, which the dashboard would otherwise build on every load (GAPS 231).
 */
async function auditorOf(companyId: string, fiscalYears: ReadonlyArray<{ id: string; endDate: Date }>, today: string): Promise<CompanyCheckFacts['auditor']> {
  const ended = fiscalYears.filter((y) => (calendarDayOf(y.endDate) as string) < today).sort((a, b) => b.endDate.getTime() - a.endDate.getTime())[0]
  if (!ended) return null
  const auditor = await loadAuditorObligation(companyId, ended.id)
  return auditor ? { fiscalYearId: ended.id, summary: auditor.summary, warning: auditor.warning, sources: auditor.sources } : null
}

/** Commercial companies by their form (C. com. L210-1: SNC, SCS, SARL, SA, SAS, SCA). */
const COMMERCIAL_FORMS = new Set(['SAS', 'SASU', 'SARL', 'EURL', 'SA', 'SNC', 'SCS', 'SCA'])

export async function loadCompanyChecks(companyId: string, options: { now?: Date } = {}): Promise<{ checks: CompanyCheck[] }> {
  const today = todayParis(options.now)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true } })
  if (!company) throw new NotFoundError('Société non trouvée')
  const partners = String(Pcg_1214_45.comptesCourants({}).compteDesAssocies)
  const [bankAccounts, fiscalYears, register, realEstatePenalties] = await Promise.all([
    prisma.bankAccount.count({ where: { bankConnection: { companyId } } }),
    prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, year: true, startDate: true, endDate: true }, orderBy: { year: 'desc' }, take: 50 }),
    loadRegisterData(prisma, companyId, today),
    loadRealEstatePenalties(companyId, today),
  ])
  const fiscalYear = fiscalYearContaining(fiscalYears, today) ?? fiscalYears[0] ?? null
  const sums = fiscalYear
    ? await prisma.entryLine.groupBy({
        by: ['accountId'],
        where: { accountingEntry: { companyId, fiscalYearId: fiscalYear.id }, OR: [{ account: { code: { startsWith: partners } } }, { account: { code: { startsWith: '512' } } }] },
        _sum: { debit: true, credit: true },
      })
    : []
  const accounts = sums.length > 0 ? await prisma.account.findMany({ where: { companyId, id: { in: sums.map((s) => s.accountId) } }, select: { id: true, code: true, label: true } }) : []
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const president = register.boInput.representatives.filter((r) => r.from <= today && (r.to === null || r.to >= today)).at(-1)
  const checks = companyChecks({
    asOf: today,
    bankAccounts,
    bankLedgerAccountsUsed: sums.filter((s) => isBankLedgerAccount(byId.get(s.accountId)?.code ?? '')).length,
    commercial: company.legalType === null || COMMERCIAL_FORMS.has(company.legalType),
    president: president ? { name: president.person.name, naturalPerson: !president.legalPerson } : null,
    currentAccounts: sums
      .map((s) => ({ account: byId.get(s.accountId), cents: (toCents(s._sum.debit) ?? 0) - (toCents(s._sum.credit) ?? 0) }))
      .filter((s): s is { account: { id: string; code: string; label: string }; cents: number } => !!s.account && s.account.code.startsWith(partners))
      .map((s) => ({ code: s.account.code, label: s.account.label, debitBalanceCents: s.cents }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    fiscalYear: fiscalYear ? { year: fiscalYear.year } : null,
    realEstatePenalties,
    auditor: await auditorOf(companyId, fiscalYears, today),
  })
  return { checks }
}
