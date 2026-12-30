/**
 * À-nouveaux already validated in the next fiscal year before the closing:
 * a FEC of that year imported on migration (its opening entries come first,
 * LPF art. A47 A-1, VII 3°), or opening balances entered by hand. They are
 * definitive (PCG art. 1031-3) and cannot be deleted, so the closing does
 * not book a second opening entry: it checks that they bring forward the
 * closing balances of the year (Code de commerce art. L123-19, the opening
 * balance sheet is the closing balance sheet of the previous year) and
 * refuses with the differing accounts otherwise.
 *
 * The comparison is the one of @kledg/law (`Ccom_l123_19.bilanDOuverture`), account
 * by account and before the allocation of the result (PCG art. 112-2, GAPS
 * 118): à-nouveaux that bring the result forward to report à nouveau
 * (110 / 119) rather than to 120 / 129 allocate it inside the opening entry,
 * and are refused.
 */

import type { Prisma } from '@prisma/client'
import * as Ccom_l123_19 from '@kledg/law/Ccom_l123_19'
import { date, money, textInForce } from '@kledg/law/valeurs'
import { parseCents } from '@/lib/utils/money'
import { OPENING_JOURNAL } from './constants'
import type { ClosingLine } from './closing-entries'

type Client = Pick<Prisma.TransactionClient, '$queryRaw'>

/** Balances (cents, debit positive) of the validated AN entries of a fiscal year by account code; null without any. */
export async function loadRecordedOpening(client: Client, companyId: string, fiscalYearId: string): Promise<Map<string, number> | null> {
  const rows = await client.$queryRaw<Array<{ code: string; balance: Prisma.Decimal }>>`
    SELECT a."code", SUM(l."debit") - SUM(l."credit") AS balance
    FROM "accounting_entries" e
    JOIN "journals" j ON j."id" = e."journalId"
    JOIN "entry_lines" l ON l."accountingEntryId" = e."id"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."fiscalYearId" = ${fiscalYearId}
      AND e."status" = 'validated' AND j."code" = ${OPENING_JOURNAL.code}
    GROUP BY a."code"
  `
  if (rows.length === 0) return null
  return new Map(rows.map((r) => [r.code, parseCents(r.balance) ?? 0]))
}

export interface OpeningDifference {
  code: string
  expectedCents: number
  recordedCents: number
}

/**
 * Accounts whose recorded opening balance differs from the closing balance
 * (expected lines of computeOpeningEntry), for the next fiscal year starting
 * on `nextStartDay` (Code de commerce art. L123-19, PCG art. 112-2). Null
 * when @kledg/law holds no version of L123-19 at that date.
 */
export function openingDifferences(nextStartDay: string, expected: ClosingLine[], recorded: Map<string, number>): OpeningDifference[] | null {
  const closing: Record<string, number> = {}
  for (const line of expected) closing[line.code] = (closing[line.code] ?? 0) + line.debitCents - line.creditCents
  if (!textInForce(Ccom_l123_19, nextStartDay)) return null
  // Account by account, a missing side read as zero (L123-19, al. 3, Ccom_l123_19.bilanDOuverture)
  const accounts = [...new Set([...Object.keys(closing), ...recorded.keys()])].sort()
  const pairs = accounts.map((code) => ({ code, closingCents: closing[code] ?? 0, openingCents: recorded.get(code) ?? 0 }))
  const check = Ccom_l123_19.bilanDOuverture({
    dateAppreciationIn: date(nextStartDay),
    comptesIn: pairs.map((p) => ({ soldeDeCloture: money(p.closingCents, `closing[${p.code}]`), soldeDOuverture: money(p.openingCents, `opening[${p.code}]`) })),
  })
  return check.ecarts.map((rank) => pairs[Number(rank) - 1]).map((p) => ({ code: p.code, expectedCents: p.closingCents, recordedCents: p.openingCents }))
}

/** The French refusal when the law holds no version of L123-19 for that year. */
export function openingUncheckedMessage(nextYear: number, nextStartDay: string): string {
  return `Les à-nouveaux déjà validés de l'exercice ${nextYear} ne peuvent pas être comparés aux soldes de clôture\u00a0: Kledg ne connaît pas la version de l'article L123-19 du Code de commerce en vigueur le ${nextStartDay.split('-').reverse().join('/')}.`
}

const euros = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const signed = (cents: number) => (cents === 0 ? '0,00 €' : `${euros(Math.abs(cents))} € ${cents > 0 ? 'débiteur' : 'créditeur'}`)

/** The French refusal listing the differing accounts. */
export function openingDifferencesMessage(year: number, nextYear: number, differences: OpeningDifference[]): string {
  const shown = differences.slice(0, 10).map((d) => `compte ${d.code}\u00a0: ${signed(d.expectedCents)} attendu, ${signed(d.recordedCents)} enregistré`)
  const more = differences.length > shown.length ? ` et ${differences.length - shown.length} autre(s)` : ''
  return `L'exercice ${nextYear} a déjà des à-nouveaux validés (journal ${OPENING_JOURNAL.code}) qui ne reprennent pas les soldes de clôture de ${year} (Code de commerce art. L123-19, avant affectation du résultat, PCG art. 112-2)\u00a0: ${shown.join('\u00a0; ')}${more}. Corrigez les écritures de ${year}, ou passez une écriture complémentaire au journal ${OPENING_JOURNAL.code} de ${nextYear}.`
}
