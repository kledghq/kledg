/**
 * Resolution of what assistants name (account numbers, journal codes, days)
 * into the ids the services take, always within the granted company.
 * Accounts are per fiscal year: a code is looked up in the fiscal year that
 * contains the day of the operation.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { journalByCode } from '@/lib/accounting/journal-by-code'
import { ValidationError } from '@/lib/accounting/errors'
import { getFiscalYearForDate } from '@/lib/accounting/fiscal-year-utils'
import { isoDateToUtc } from '@/lib/utils/date'
import { tiersKindOfAccount } from '@/lib/tiers/entry-line-tiers'
import { normalizeAuxiliaryNumber, TIERS_KIND_LABELS } from '@/lib/tiers/rules'

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu : AAAA-MM-JJ')

/** Amount in euros: a number or a decimal string, two decimals at most. */
export const euros = z.union([z.number().min(0), z.string().regex(/^\d+(\.\d{1,2})?$/, 'Montant invalide')])

/** Analytic tags of an entry line, given with the entry (create_draft_entry, update_draft_entry, #197). */
export const entryLineAnalytics = z
  .array(
    z.object({
      axisId: z.string().min(1).max(64).describe('Analytic axis id, from list_analytic_axes.'),
      tagId: z.string().min(1).max(64).optional().describe('A tag of the axis: all of the line goes to it (or keyId).'),
      keyId: z.string().min(1).max(64).optional().describe('An allocation key of the axis: the line is split by it (or tagId).'),
    }),
  )
  .max(20)
  .optional()
  .describe(
    'Class 6 and 7 lines only: per axis, a tag or an allocation key (needs entries:update). An axis without tagId nor keyId removes the line\'s tags on it. To split a line between several tags by hand, use set_entry_analytics after.',
  )

/** The customer or supplier of an entry line, by its auxiliary account number (#268). */
export const entryLineTiers = z
  .string()
  .min(1)
  .max(17)
  .optional()
  .describe(
    'Customer or supplier of the line, by its auxiliary account number (auxiliaryAccountNumber from list_tiers): a customer on a 41 account (411), a supplier on a 40 account (401). The line then counts for that tiers in the auxiliary and aged balances. Omit for a line without tiers.',
  )

/**
 * The auxiliary account of the lines that name a tiers: the tiers must be a
 * customer or supplier of the company of the kind of the line's account.
 */
export async function auxiliaryOfLines<L extends { accountCode: string; tiers?: string }>(
  companyId: string,
  lines: L[],
): Promise<Array<{ auxiliaryAccountNumber: string; auxiliaryAccountLabel: string } | null>> {
  const numbers = [...new Set(lines.flatMap((l) => (l.tiers ? [normalizeAuxiliaryNumber(l.tiers)] : [])))]
  if (numbers.length === 0) return lines.map(() => null)
  const rows = await prisma.tiers.findMany({
    where: { companyId, auxiliaryAccountNumber: { in: numbers } },
    select: { auxiliaryAccountNumber: true, name: true, kind: true },
  })
  const byNumber = new Map(rows.map((t) => [t.auxiliaryAccountNumber, t]))
  return lines.map((line, index) => {
    if (!line.tiers) return null
    const number = normalizeAuxiliaryNumber(line.tiers)
    const tiers = byNumber.get(number)
    if (!tiers) throw new ValidationError(`Ligne ${index + 1} : aucun tiers n'a le compte auxiliaire ${number}. Utilisez list_tiers.`)
    const kind = tiersKindOfAccount(line.accountCode)
    if (kind !== tiers.kind) {
      const expected = tiers.kind === 'CUSTOMER' ? 'de clients (41, ex. 411)' : 'de fournisseurs (40, ex. 401)'
      throw new ValidationError(`Ligne ${index + 1} : ${tiers.name} est un ${TIERS_KIND_LABELS[tiers.kind].toLowerCase()}, il se rattache à un compte ${expected}, pas au compte ${line.accountCode}.`)
    }
    return { auxiliaryAccountNumber: tiers.auxiliaryAccountNumber, auxiliaryAccountLabel: tiers.name }
  })
}

/** A fiscal year of the company (404 for an id of another company), shared with the API routes. */
export { FISCAL_YEAR_NOT_FOUND, ownedFiscalYear } from '@/lib/accounting/manage-fiscal-years.service'

/** The fiscal year containing a day (yyyy-mm-dd), or a French ValidationError. */
export async function fiscalYearOfDay(companyId: string, day: string): Promise<{ id: string; year: number }> {
  const fiscalYear = await getFiscalYearForDate(companyId, isoDateToUtc(day))
  if (!fiscalYear) throw new ValidationError(`Aucun exercice ne couvre le ${day}.`)
  return fiscalYear
}

/** Account ids by code in a fiscal year; every code must exist. */
export async function accountIdsByCode(companyId: string, fiscalYearId: string, codes: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(codes)]
  const accounts = await prisma.account.findMany({
    where: { companyId, fiscalYearId, code: { in: unique } },
    select: { id: true, code: true },
  })
  const byCode = new Map(accounts.map((a) => [a.code, a.id]))
  const missing = unique.filter((c) => !byCode.has(c))
  if (missing.length) {
    throw new ValidationError(`Comptes introuvables dans l'exercice : ${missing.join(', ')}. Utilisez search_accounts ou create_account.`)
  }
  return byCode
}

/** Journal id by code (BQ, AC, OD...). */
export async function journalIdByCode(companyId: string, code: string): Promise<string> {
  const journal = await journalByCode(prisma, companyId, code)
  if (!journal) throw new ValidationError(`Journal ${code} introuvable. Utilisez list_journals ou create_journal.`)
  return journal.id
}
