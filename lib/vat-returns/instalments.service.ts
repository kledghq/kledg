/**
 * The VAT instalments of the réel simplifié of a calendar year
 * (docs/declarations-tva.md, instalments.ts): what the user types once and
 * the books do not hold, one row per year (vat_instalment_bases):
 * - line 57 of the CA12 of the previous exercice, when that CA12 is not
 *   recorded as filed in Kledg (otherwise Kledg takes the line 57 it
 *   computed, vat_return_filings.instalmentBase);
 * - the credit of line 52 of that CA12 set against the instalments (form
 *   3516), line 02 of the first 3514;
 * - a reduced instalment of July or December (CGI art. 287, 3), with the
 *   surcharge warning;
 * - the VAT the company estimates for the year, which line 04 of each 3514
 *   (suspension, notice point D) compares with the instalments the books
 *   show paid on 44581 before the month of the notice.
 * Saved again it is replaced as a whole; removed when nothing is typed.
 * Kledg never files a 3514 nor sends a reduction declaration.
 *
 * Every query is scoped by the company.
 */

import { z } from 'zod'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import { absent, date, money } from '@kledg/law/valeurs'
import { VAT_RETURN_ACCOUNTS } from './classify'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { centsField } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { todayParis } from '@/lib/accounting/entry-date'
import { isoDateToUtc } from '@/lib/utils/date'
import { roundEuros } from './round'
import { vatInstalmentsOfYear, type VatInstalmentFacts, type VatInstalmentsOfYear } from './instalments'

const amount = () => centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' }).nullable().optional()

export const VatInstalmentsQuerySchema = z.object({
  year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide'),
})

export const VatInstalmentsBodySchema = VatInstalmentsQuerySchema.extend({
  /** Line 57 of the CA12 of the previous exercice, in cents; null: the one of the CA12 recorded in Kledg. */
  previousVatCents: amount(),
  /** Line 52 of that CA12: credit set against the instalments (form 3516), in cents. */
  creditCents: amount(),
  /** Instalment of July the company pays instead of the one due (reduction), in cents; null: the one due. */
  julyCents: amount(),
  /** Instalment of December, likewise. */
  decemberCents: amount(),
  /** VAT the company estimates for the year, in cents (3514-SD line 04, suspension); null: none. */
  estimatedYearVatCents: amount(),
})
export type VatInstalmentsBody = z.infer<typeof VatInstalmentsBodySchema>

export interface VatInstalmentsView extends VatInstalmentsOfYear {
  /** What the user typed, in cents (null: not typed). */
  entered: { previousVatCents: number | null; creditCents: number | null; julyCents: number | null; decemberCents: number | null; estimatedYearVatCents: number | null }
  /** Line 57 of the CA12 recorded as filed in Kledg, whole euros; null when none. */
  filedPreviousVatEuros: number | null
}

const cents = (value: { toString(): string } | null) => (value === null ? null : parseCents(value))
const FILED_CA12_KEY = /^\d{4}$/

/** Facts of the instalments by calendar year: the rows typed and the line 57 of the CA12 recorded as filed. */
export async function loadVatInstalmentFacts(companyId: string): Promise<Record<number, VatInstalmentFacts>> {
  const [rows, filings] = await Promise.all([
    prisma.vatInstalmentBasis.findMany({ where: { companyId }, select: { year: true, previousVat: true, creditOnInstalments: true, julyAmount: true, decemberAmount: true, estimatedYearVat: true } }),
    prisma.vatReturnFiling.findMany({ where: { companyId, form: 'CA12', instalmentBase: { not: null } }, select: { periodKey: true, instalmentBase: true } }),
  ])
  const out: Record<number, VatInstalmentFacts> = {}
  for (const filing of filings) {
    if (!FILED_CA12_KEY.test(filing.periodKey)) continue
    out[Number(filing.periodKey) + 1] = { previousVatCents: cents(filing.instalmentBase), source: 'filed', creditCents: null, reducedCents: {} }
  }
  for (const row of rows) {
    const typed = cents(row.previousVat)
    const filed = out[row.year]
    out[row.year] = {
      previousVatCents: typed ?? filed?.previousVatCents ?? null,
      source: typed !== null ? 'entered' : (filed?.source ?? null),
      creditCents: cents(row.creditOnInstalments),
      reducedCents: { 7: cents(row.julyAmount), 12: cents(row.decemberAmount) },
      estimatedYearVatCents: cents(row.estimatedYearVat),
    }
  }
  return out
}

/**
 * The months of the 3514 of the réel simplifié of `year` (CGI art. 287, 3: July and December), the moisAcompte of
 * Cgi_287.acomptesRegimeSimplifie on 1 January, asked for a tax of the previous exercice above the dispense; none
 * when the law holds no simplified regime that year.
 */
function noticeMonths(year: number): number[] {
  const asOf = date(`${year}-01-01`)
  if (Cgi_287.texteApplicableRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent }).texte.tag === 'AucunTexte') return []
  return Cgi_287.acomptesRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent, taxeDueExercicePrecedentIn: money(100_000_000) }).acomptes.map((a) => Number(a.moisAcompte))
}

/**
 * The instalments of `year` the books show paid before the month of each
 * notice: the net debits of 44581 « Acomptes - régime simplifié
 * d'imposition » (`vatAccountsFor`, PCG list of accounts) of the validated
 * entries dated from 1 January, opening and closing entries left out.
 */
export async function instalmentsPaidBefore(companyId: string, year: number): Promise<Partial<Record<number, number>>> {
  const months = noticeMonths(year)
  const sums = await Promise.all(
    months.map((month) =>
      prisma.entryLine.aggregate({
        where: {
          account: { companyId, code: { startsWith: VAT_RETURN_ACCOUNTS.acomptes } },
          accountingEntry: { companyId, status: 'validated', date: { gte: isoDateToUtc(`${year}-01-01`), lt: isoDateToUtc(`${year}-${String(month).padStart(2, '0')}-01`) }, journal: { code: { notIn: ['AN', 'CL'] } } },
        },
        _sum: { debit: true, credit: true },
      }),
    ),
  )
  return Object.fromEntries(months.map((month, i) => [month, Math.max((cents(sums[i]._sum.debit) ?? 0) - (cents(sums[i]._sum.credit) ?? 0), 0)]))
}

/** The instalments of `year` with what was typed for them. */
export async function loadVatInstalments(companyId: string, year: number): Promise<VatInstalmentsView> {
  const [row, filing, paidBeforeCents] = await Promise.all([
    prisma.vatInstalmentBasis.findUnique({ where: { companyId_year: { companyId, year } }, select: { previousVat: true, creditOnInstalments: true, julyAmount: true, decemberAmount: true, estimatedYearVat: true } }),
    prisma.vatReturnFiling.findUnique({ where: { companyId_periodKey: { companyId, periodKey: String(year - 1) } }, select: { form: true, instalmentBase: true } }),
    instalmentsPaidBefore(companyId, year),
  ])
  const filed = filing?.form === 'CA12' ? cents(filing.instalmentBase) : null
  const entered = {
    previousVatCents: cents(row?.previousVat ?? null),
    creditCents: cents(row?.creditOnInstalments ?? null),
    julyCents: cents(row?.julyAmount ?? null),
    decemberCents: cents(row?.decemberAmount ?? null),
    estimatedYearVatCents: cents(row?.estimatedYearVat ?? null),
  }
  const facts: VatInstalmentFacts = {
    previousVatCents: entered.previousVatCents ?? filed,
    source: entered.previousVatCents !== null ? 'entered' : filed !== null ? 'filed' : null,
    creditCents: entered.creditCents,
    reducedCents: { 7: entered.julyCents, 12: entered.decemberCents },
    estimatedYearVatCents: entered.estimatedYearVatCents,
    // The books are read only once an estimate asks for line 04
    ...(entered.estimatedYearVatCents === null ? {} : { paidBeforeCents }),
  }
  return { ...vatInstalmentsOfYear(year, facts), entered, filedPreviousVatEuros: filed === null ? null : roundEuros(filed) }
}

/** The credit of line 52 and the reductions typed for the instalments of `year`, as the CA12 of `year - 1` takes them. */
export async function instalmentAdjustmentsOf(companyId: string, year: number): Promise<{ creditCents: number | null; reducedCents: Partial<Record<number, number | null>>; estimatedYearVatCents: number | null } | null> {
  const row = await prisma.vatInstalmentBasis.findUnique({ where: { companyId_year: { companyId, year } }, select: { creditOnInstalments: true, julyAmount: true, decemberAmount: true, estimatedYearVat: true } })
  if (!row) return null
  return { creditCents: cents(row.creditOnInstalments), reducedCents: { 7: cents(row.julyAmount), 12: cents(row.decemberAmount) }, estimatedYearVatCents: cents(row.estimatedYearVat) }
}

export async function saveVatInstalments(companyId: string, body: VatInstalmentsBody, options: { userId?: string; source?: 'web' | 'mcp' } = {}): Promise<VatInstalmentsView> {
  // Only a year whose instalments the law provides (CGI art. 287, 3 until 2026; none from 2027)
  const asOf = date(`${body.year}-01-01`)
  const inForce = Cgi_287.texteApplicableRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent }).texte.tag !== 'AucunTexte'
  if (!inForce || !Cgi_287.acomptesRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent, taxeDueExercicePrecedentIn: money(0) }).acomptesPrevus) {
    throw new ValidationError(`Pas d’acompte de TVA du régime simplifié en ${body.year} : le régime simplifié de TVA est supprimé au 1er janvier 2027.`)
  }
  if (body.year > Number(todayParis().slice(0, 4)) + 1) throw new ValidationError('Les acomptes se saisissent pour l’année en cours ou une année passée.')
  const data = {
    previousVat: body.previousVatCents == null ? null : centsToDecimal(body.previousVatCents),
    creditOnInstalments: body.creditCents == null ? null : centsToDecimal(body.creditCents),
    julyAmount: body.julyCents == null ? null : centsToDecimal(body.julyCents),
    decemberAmount: body.decemberCents == null ? null : centsToDecimal(body.decemberCents),
    estimatedYearVat: body.estimatedYearVatCents == null ? null : centsToDecimal(body.estimatedYearVatCents),
    updatedById: options.userId ?? null,
  }
  const empty = data.previousVat === null && data.creditOnInstalments === null && data.julyAmount === null && data.decemberAmount === null && data.estimatedYearVat === null
  if (empty) await prisma.vatInstalmentBasis.deleteMany({ where: { companyId, year: body.year } })
  else await prisma.vatInstalmentBasis.upsert({ where: { companyId_year: { companyId, year: body.year } }, create: { companyId, year: body.year, ...data }, update: data })
  await writeAuditLog('info', `VAT instalments ${body.year} ${empty ? 'cleared' : 'saved'}`, {
    action: 'SAVE_VAT_INSTALMENTS',
    companyId,
    metadata: { year: body.year, previousVatCents: body.previousVatCents ?? null, creditCents: body.creditCents ?? null, julyCents: body.julyCents ?? null, decemberCents: body.decemberCents ?? null, estimatedYearVatCents: body.estimatedYearVatCents ?? null, source: options.source ?? 'web' },
  })
  return loadVatInstalments(companyId, body.year)
}
