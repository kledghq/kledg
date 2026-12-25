/**
 * Suggested counterpart lines for the reconciliation dialog, in order:
 * 1. the best matching transaction rule (its computed entry),
 * 2. else the last reconciled transaction with the same counterparty (its
 *    accounts and VAT rate, scaled to this amount).
 * Suggestions use account codes: the dialog maps them to the accounts of the
 * fiscal year of the entry date. They are never written without the user.
 */

import type { BankTransaction } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { findMatchingRules } from '@/lib/transactions/rule-service'
import { prepareRuleEntry } from '@/lib/transactions/rule-executor'
import type { EnrichedTransaction } from '@/lib/transactions/types'
import { toCents } from '@/lib/utils/money'
import * as Cgi298Septies from '@kledg/law/Cgi_298_septies'
import * as CibsL213212 from '@kledg/law/Cibs_l213_212'
import { date, textInForce, UNIT } from '@kledg/law/valeurs'
import { vatRatesOfTerritory } from '@/lib/invoices/vat-rates'
import { formatIsoDateFr, toIsoDateUtc } from '@/lib/utils/date'
import { transactionOfCompany } from '@/lib/api/resources'
import { normalizeBankSide } from '@/lib/banking/side'
import {
  bankLineOf,
  checkVat,
  isBankAccountCode,
  isCollectedVatAccount,
  isDeductibleVatAccount,
  type BankSide,
} from './validation'
import type { Suggestion } from './types'

export type { Suggestion, SuggestedLine } from './types'

type Transaction = BankTransaction & { bankAccount: { name: string; iban: string | null } }

/** Counterparty name: the provider's cleaned name, kept on the row since the Qonto sync. */
export function counterpartyOf(transaction: Pick<BankTransaction, 'counterpartyName' | 'providerData'>): string | null {
  const provider = transaction.providerData as { clean_counterparty_name?: string } | null
  return transaction.counterpartyName?.trim() || provider?.clean_counterparty_name?.trim() || null
}

/** The transaction as the rule matcher reads it: counterparty, bank categories and operation type from the provider data. */
export function enrichTransaction(transaction: Transaction): EnrichedTransaction {
  const provider = (transaction.providerData ?? {}) as Record<string, unknown>
  const name = (key: string) => ((provider[key] as { name?: string } | null | undefined)?.name ?? null)
  return {
    ...transaction,
    logoUrl: transaction.logoUrl,
    counterpartyName: counterpartyOf(transaction),
    category: transaction.category ?? ((provider.category as string | undefined) || null),
    cashflowCategory: transaction.cashflowCategory ?? name('cashflow_category'),
    cashflowSubcategory: transaction.cashflowSubcategory ?? name('cashflow_subcategory'),
    operationType: transaction.operationType ?? ((provider.operation_type as string | undefined) || null),
  }
}

/** The VAT rate of press publications registered with the CPPAP on `asOf`, basis points; null when no rule covers them that day. */
function pressRateBp(asOf: string, territory: 'mainland' | 'overseas'): number | null {
  const d = date(asOf)
  const mainland = territory === 'mainland'
  // LAW-IN-KLEDG: the rate of the press, CIBS art. L213-212 from 2027, CGI art. 298 septies until 2026.
  const r = textInForce(CibsL213212, d)
    ? CibsL213212.tauxPresse({ dateAppreciationIn: d, operationIn: CibsL213212.Operation.PublicationDePresse(UNIT), territoireIn: (mainland ? CibsL213212.Territoire.Metropole : CibsL213212.Territoire.GuadeloupeMartiniqueReunion)(UNIT), conditionsRempliesIn: true })
    : textInForce(Cgi298Septies, d)
      ? Cgi298Septies.tauxPresse({ dateAppreciationIn: d, supportIn: Cgi298Septies.Support.PublicationImprimee(UNIT), territoireIn: (mainland ? Cgi298Septies.Territoire.FranceMetropolitaine : Cgi298Septies.Territoire.GuadeloupeMartiniqueReunion)(UNIT), conditionsRempliesIn: true })
      : null
  return r?.eligible ? Number((r.taux.num * BigInt(10000)) / r.taux.den) : null
}

/**
 * French VAT rates in percent on `asOf`, Corsica and the overseas
 * departments included, the 2,1 % and 1,05 % of the press too, without the
 * zero rate, highest first: from @kledg/law (vatRatesOfTerritory, and the
 * press rate of CGI art. 298 septies, CIBS art. L213-212 from 2027).
 * Empty on a day the law holds no rates for.
 */
function knownVatRates(asOf: string): number[] {
  const bps = new Set<number>()
  for (const territory of ['mainland', 'corsica', 'overseas'] as const) {
    for (const bp of vatRatesOfTerritory(territory, asOf) ?? []) bps.add(bp)
  }
  for (const territory of ['mainland', 'overseas'] as const) {
    const press = pressRateBp(asOf, territory)
    if (press !== null) bps.add(press)
  }
  return [...bps].filter((bp) => bp > 0).sort((a, b) => b - a).map((bp) => bp / 100)
}

/** VAT rate implied by lines (deductible or collected VAT over the tax-free base), snapped to a legal rate of `asOf`. */
function vatRateOf(lines: Array<{ accountCode: string; debitCents: number; creditCents: number }>, asOf: string): number | null {
  const { vatCents, baseCents } = checkVat(lines.map((l) => ({ ...l, accountId: l.accountCode })), asOf)
  if (vatCents === 0 || baseCents === 0) return null
  const rate = (vatCents * 100) / baseCents
  const known = knownVatRates(asOf).find((r) => Math.abs(r - rate) <= 0.2)
  return known ?? Math.round(rate * 10) / 10
}

/**
 * Scales signed amounts (debit positive) so they sum exactly to `target`,
 * keeping their proportions; rounding goes to the largest line. BigInt keeps
 * the products exact for any Decimal(15, 2) amount.
 */
function scaleNets(nets: number[], target: number): number[] {
  const total = nets.reduce((s, n) => s + n, 0)
  if (total === 0) return nets.map(() => 0)
  const ZERO = BigInt(0)
  const TWO = BigInt(2)
  const abs = (v: bigint) => (v < ZERO ? -v : v)
  /** num / den rounded half away from zero. */
  const divide = (num: bigint, den: bigint) => {
    const q = (abs(num) * TWO + abs(den)) / (TWO * abs(den))
    return (num < ZERO) !== (den < ZERO) ? -q : q
  }
  const scaled = nets.map((n) => Number(divide(BigInt(n) * BigInt(target), BigInt(total))))
  const residue = target - scaled.reduce((s, n) => s + n, 0)
  if (residue !== 0) {
    let largest = 0
    scaled.forEach((n, i) => {
      if (Math.abs(n) > Math.abs(scaled[largest])) largest = i
    })
    scaled[largest] += residue
  }
  return scaled
}

/** What a rule would book for a transaction: its counterpart lines and the entry around them. */
export interface RuleSuggestion {
  suggestion: Suggestion & { source: 'rule'; ruleId: string }
  ruleName: string
  /** Journal code of the entry the rule creates (BQ by default). */
  journalCode: string
  description: string
  reference: string | null
}

/**
 * The entry rule `ruleId` computes for `transaction`, as a suggestion
 * (counterpart lines by account code, without the bank line); null when the
 * rule cannot apply (no open fiscal year, missing journal or account, no
 * counterpart line).
 */
export async function ruleSuggestion(companyId: string, transaction: Pick<BankTransaction, 'id'>, ruleId: string): Promise<RuleSuggestion | null> {
  const prepared = await prepareRuleEntry(ruleId, transaction.id, companyId)
  if (!prepared.ok) return null
  const [accounts, journal] = await Promise.all([
    prisma.account.findMany({
      where: { id: { in: prepared.lines.map((l) => l.accountId) }, companyId },
      select: { id: true, code: true, label: true },
    }),
    prisma.journal.findFirst({ where: { id: prepared.journalId, companyId }, select: { code: true } }),
  ])
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const lines = prepared.lines
    .filter((l) => l.accountId !== prepared.bankAccountId && !isBankAccountCode(byId.get(l.accountId)?.code ?? '51'))
    .map((l) => ({
      accountCode: byId.get(l.accountId)!.code,
      accountLabel: byId.get(l.accountId)!.label,
      debitCents: l.debitCents,
      creditCents: l.creditCents,
      description: l.description ?? null,
    }))
  if (lines.length === 0 || !journal) return null
  return {
    suggestion: {
      source: 'rule',
      title: `Suggestion de la règle « ${prepared.ruleName} »`,
      ruleId,
      vatRatePercent: vatRateOf(lines, toIsoDateUtc(prepared.date)),
      lines,
    },
    ruleName: prepared.ruleName,
    journalCode: journal.code,
    description: prepared.description,
    reference: prepared.reference,
  }
}

async function fromRule(companyId: string, transaction: Transaction): Promise<Suggestion | null> {
  const matches = (await findMatchingRules(companyId, enrichTransaction(transaction))).filter((m) => m.matched)
  // Highest confidence first; the matcher already orders by rule priority
  matches.sort((a, b) => b.confidence - a.confidence)
  for (const match of matches) {
    const found = await ruleSuggestion(companyId, transaction, match.ruleId)
    if (found) return found.suggestion
  }
  return null
}

async function fromHistory(companyId: string, transaction: Transaction): Promise<Suggestion | null> {
  const counterparty = counterpartyOf(transaction)
  if (!counterparty) return null

  const previous = await prisma.bankTransaction.findMany({
    where: {
      ...transactionOfCompany(companyId),
      id: { not: transaction.id },
      reconciled: true,
      reconciledWith: { not: null },
      counterpartyName: { equals: counterparty, mode: 'insensitive' },
    },
    orderBy: [{ date: 'desc' }, { reconciledAt: 'desc' }],
    take: 5,
    select: { id: true, date: true, reconciledWith: true },
  })

  const side: BankSide = normalizeBankSide(transaction.side)
  const bank = bankLineOf({ amountCents: toCents(transaction.amount) ?? 0, side })
  // Counterparts carry the opposite of the bank line
  const target = bank.creditCents - bank.debitCents

  for (const candidate of previous) {
    const entry = await prisma.accountingEntry.findFirst({
      where: { id: candidate.reconciledWith!, companyId },
      select: { lines: { select: { debit: true, credit: true, description: true, account: { select: { code: true, label: true } } } } },
    })
    if (!entry) continue
    const counterparts = entry.lines
      .filter((l) => !isBankAccountCode(l.account.code))
      .map((l) => ({ ...l, net: (toCents(l.debit) ?? 0) - (toCents(l.credit) ?? 0) }))
      .filter((l) => l.net !== 0)
    if (counterparts.length === 0 || counterparts.reduce((s, l) => s + l.net, 0) === 0) continue

    const scaled = scaleNets(counterparts.map((l) => l.net), target)
    const lines = counterparts
      .map((l, i) => ({
        accountCode: l.account.code,
        accountLabel: l.account.label,
        debitCents: Math.max(scaled[i], 0),
        creditCents: Math.max(-scaled[i], 0),
        description: null,
      }))
      .filter((l) => l.debitCents > 0 || l.creditCents > 0)
    const hasVat = lines.some((l) => isDeductibleVatAccount(l.accountCode) || isCollectedVatAccount(l.accountCode))
    return {
      source: 'history',
      title: `Suggestion d'après le dernier rapprochement avec ${counterparty} (${formatIsoDateFr(toIsoDateUtc(candidate.date))})`,
      fromTransactionId: candidate.id,
      vatRatePercent: hasVat ? vatRateOf(lines, toIsoDateUtc(candidate.date)) : null,
      lines,
    }
  }
  return null
}

/** The suggestion for a transaction, or null when nothing applies. */
export async function suggestEntry(companyId: string, transaction: Transaction): Promise<Suggestion | null> {
  return (await fromRule(companyId, transaction)) ?? (await fromHistory(companyId, transaction))
}
