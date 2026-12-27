/**
 * The loans register and the declaration of loan contracts (2062) of a
 * calendar year (docs/emprunts-2062.md): the loans the user recorded with
 * their terms and yearly schedule, which contracts of the year the company
 * declares (rules.ts), the movements of the loan accounts of the books
 * (164, 168, 455) and whether the register covers them, the due day (with
 * the return of results that covers the year). Kledg prepares; it never
 * files. Every query is scoped by the company the route resolved, and
 * bounded.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { profitTaxationOf } from '@/lib/companies/profit-taxation'
import { resultsReturnCovering } from '@/lib/deadlines/results-return'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { formatCentsFr, parseCents } from '@/lib/utils/money'
import { BOI_LOANS, CGI_242_TER, CURRENT_ACCOUNT_RULE, LENDER_LINK_LABELS, LENDER_LINKS, LOAN_KIND_LABELS, REPAYMENT_LABELS, loanAccounts, loanReturnFields, type LenderLink, type LoanKind, type Repayment } from './law-missing'
import { coveredBy, exemptKind, loanContractThreshold, loanReturnStatus, loanSchedule, type BookLoanMovement, type LoanDeclaration, type LoanReturnStatus, type RegisteredLoan, type ScheduleYear } from './rules'
import type { TextSource } from '@/lib/law/text-source'

const day = (value: Date) => calendarDayOf(value) as string
/** Loans of the register read at most (a small company has a handful). */
export const MAX_LOANS = 500
const MAX_FISCAL_YEARS = 100
const MAX_SHAREHOLDERS = 200
const MAX_MOVEMENTS = 2_000

export interface LoanRow {
  id: string
  kind: LoanKind
  kindLabel: string
  lenderName: string
  lenderAddress: string | null
  intermediaryName: string | null
  accountCode: string | null
  concludedOn: string
  principalCents: number
  rateBp: number | null
  durationMonths: number | null
  repayment: Repayment
  repaymentLabel: string
  firstRepaymentOn: string | null
  conditions: string | null
  /** CGI art. 212, I: who the lender is to the company; null: not answered. */
  lenderLink: LenderLink | null
  lenderLinkLabel: string | null
  /** Market rate the company justifies, basis points; null: none. */
  marketRateBp: number | null
  note: string | null
  /** What to do of it on the 2062 of the year; null when concluded another year. */
  declaration: LoanDeclaration | null
  /** Why it is exempt, when it is. */
  exemptReason: string | null
  schedule: ScheduleYear[]
  /** What the 2062 needs of it and the register lacks, in French. */
  missing: string[]
}

export interface LoanMovementRow extends BookLoanMovement {
  accountLabel: string
  coveredByLoanId: string | null
}

export interface LoansView {
  year: number
  years: number[]
  corporateTax: boolean
  status: LoanReturnStatus
  /** The threshold of ann. IV art. 23 L, 1° on 31 December of the year; null before the arrêté. */
  thresholdCents: number | null
  /** Principal of the contracts of the year counted together (ann. III art. 49 B, 2, b): all but those dispensed by their nature. */
  totalCents: number
  /** Due day: with the return of results of the exercice that covers the year (CGI ann. III art. 49 B, 3). */
  due: { date: string; exerciceEnd: string } | null
  company: { name: string; siren: string | null; address: string | null }
  loans: LoanRow[]
  movements: LoanMovementRow[]
  fields: string[]
  kinds: Array<{ kind: LoanKind; label: string }>
  repayments: Array<{ repayment: Repayment; label: string }>
  lenderLinks: Array<{ link: LenderLink; label: string }>
  truncated: boolean
  warnings: string[]
  sources: TextSource[]
}

type AddressRow = { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
const addressText = (a: AddressRow) => (a ? [a.street, a.street2, `${a.postalCode} ${a.city}`, a.country === 'FR' ? null : a.country].filter(Boolean).join(', ') : null)

export const LOAN_SELECT = {
  id: true,
  kind: true,
  lenderName: true,
  lenderAddress: true,
  intermediaryName: true,
  accountCode: true,
  concludedOn: true,
  principal: true,
  rateBp: true,
  durationMonths: true,
  repayment: true,
  firstRepaymentOn: true,
  conditions: true,
  lenderLink: true,
  marketRateBp: true,
  note: true,
} satisfies Prisma.LoanSelect

type LoanRecord = Prisma.LoanGetPayload<{ select: typeof LOAN_SELECT }>

export function loanOf(row: LoanRecord): Omit<LoanRow, 'declaration' | 'exemptReason' | 'schedule' | 'missing'> {
  const kind = row.kind as LoanKind
  const repayment = row.repayment as Repayment
  return {
    id: row.id,
    kind,
    kindLabel: LOAN_KIND_LABELS[kind],
    lenderName: row.lenderName,
    lenderAddress: row.lenderAddress,
    intermediaryName: row.intermediaryName,
    accountCode: row.accountCode,
    concludedOn: day(row.concludedOn),
    principalCents: parseCents(row.principal.toString()) ?? 0,
    rateBp: row.rateBp,
    durationMonths: row.durationMonths,
    repayment,
    repaymentLabel: REPAYMENT_LABELS[repayment],
    firstRepaymentOn: row.firstRepaymentOn ? day(row.firstRepaymentOn) : null,
    conditions: row.conditions,
    lenderLink: (row.lenderLink as LenderLink | null) ?? null,
    lenderLinkLabel: row.lenderLink ? LENDER_LINK_LABELS[row.lenderLink as LenderLink] : null,
    marketRateBp: row.marketRateBp,
    note: row.note,
  }
}

/** Credits and debits of the loan accounts in the calendar year, by account and auxiliary, opening and closing entries left out. */
export async function loadLoanMovements(companyId: string, from: string, to: string, asOf: string): Promise<{ movements: BookLoanMovement[]; labels: Map<string, string>; truncated: boolean }> {
  const roots = loanAccounts(asOf)
  const rows = await prisma.$queryRaw<Array<{ code: string; label: string; aux: string | null; credit: Prisma.Decimal; debit: Prisma.Decimal; first: Date | null }>>`
    SELECT a."code", min(a."label") AS label, l."auxiliaryAccountNumber" AS aux, sum(l."credit") AS credit, sum(l."debit") AS debit,
      min(CASE WHEN l."credit" > 0 THEN e."date" END) AS first
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(from)} AND e."date" <= ${isoDateToUtc(to)}
      AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
      AND a."code" LIKE ANY (${roots.map((r) => `${r.number}%`)})
    GROUP BY a."code", l."auxiliaryAccountNumber"
    ORDER BY a."code"
    LIMIT ${MAX_MOVEMENTS}
  `
  const labels = new Map<string, string>()
  const movements = rows.map((r) => {
    labels.set(r.code, r.label)
    const root = roots.find((x) => r.code.startsWith(x.number))
    return {
      accountCode: r.code,
      auxiliary: r.aux,
      creditCents: parseCents(r.credit.toString()) ?? 0,
      debitCents: parseCents(r.debit.toString()) ?? 0,
      firstCreditOn: r.first ? day(r.first) : null,
      kind: root?.kind ?? 'other-loan',
    } satisfies BookLoanMovement
  })
  return { movements, labels, truncated: rows.length >= MAX_MOVEMENTS }
}

/** What the 2062 needs of a contract to declare and the register lacks. */
function missingOf(loan: Omit<LoanRow, 'declaration' | 'exemptReason' | 'schedule' | 'missing'>): string[] {
  const missing: string[] = []
  if (!loan.lenderAddress) missing.push('Adresse du prêteur')
  if (loan.repayment !== 'on-demand' && !loan.durationMonths) missing.push('Durée du prêt')
  if (loan.rateBp === null) missing.push('Taux des intérêts (0 s’il n’y en a pas)')
  return missing
}

export async function loadLoans(companyId: string, options: { year?: number; now?: Date } = {}): Promise<LoansView> {
  const today = todayParis(options.now)
  const year = options.year ?? Number(today.slice(0, 4)) - 1
  const [company, fyRows, rows] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true, siren: true, legalType: true, corporateTaxRegime: true, shareholders: { take: MAX_SHAREHOLDERS, select: { type: true } }, address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } },
    }),
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: MAX_FISCAL_YEARS, select: { startDate: true, endDate: true } }),
    prisma.loan.findMany({ where: { companyId }, orderBy: [{ concludedOn: 'desc' }, { createdAt: 'desc' }], take: MAX_LOANS, select: LOAN_SELECT }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const fiscalYears = fyRows.map((fy) => ({ startDate: day(fy.startDate), endDate: day(fy.endDate) }))
  const corporateTax = profitTaxationOf({ asOf: `${year}-12-31`, legalType: company.legalType, regime: company.corporateTaxRegime, shareholders: company.shareholders }).taxation === 'IS'

  const base = rows.map(loanOf)
  const registered: RegisteredLoan[] = base.map((l) => ({ id: l.id, kind: l.kind, intermediaryName: l.intermediaryName, principalCents: l.principalCents, concludedOn: l.concludedOn, accountCode: l.accountCode }))
  const { movements, labels, truncated } = await loadLoanMovements(companyId, `${year}-01-01`, `${year}-12-31`, `${year}-12-31`)
  const result = loanReturnStatus(year, registered, movements)

  const loans: LoanRow[] = base.map((l) => {
    const declaration = result.declarations.get(l.id) ?? null
    return {
      ...l,
      declaration,
      exemptReason: exemptKind(l.kind, l.concludedOn).reason,
      schedule: loanSchedule({ principalCents: l.principalCents, rateBp: l.rateBp, durationMonths: l.durationMonths, repayment: l.repayment, concludedOn: l.concludedOn, firstRepaymentOn: l.firstRepaymentOn }),
      missing: declaration === 'to-declare' ? missingOf(l) : [],
    }
  })
  const covering = corporateTax ? resultsReturnCovering(year, fiscalYears) : null
  const due = covering ? { date: covering.dueDate, exerciceEnd: covering.endDate } : null

  const warnings: string[] = []
  const uncovered = new Set(result.uncovered)
  for (const m of result.uncovered) {
    if (exemptKind(m.kind, `${year}-12-31`).exempt) continue
    warnings.push(`Le compte ${m.accountCode}${m.auxiliary ? ` (${m.auxiliary})` : ''} a reçu ${formatCentsFr(m.creditCents)} en ${year} sans prêt correspondant dans le registre : enregistrez le contrat (prêteur, date, montant, taux, durée).`)
  }
  if (loans.some((l) => l.missing.length > 0)) warnings.push('Des prêts à déclarer n’ont pas toutes les informations de la 2062 (adresse du prêteur, durée, taux).')
  if (!corporateTax) warnings.push('La société n’est pas à l’impôt sur les sociétés cette année : la 2062 se dépose avec sa déclaration de résultats ou de revenus, Kledg ne la date pas.')
  else if (!due && result.status !== 'not-required') warnings.push(`Kledg ne trouve pas l’exercice dont la déclaration de résultat couvre ${year} : créez-le pour dater la 2062.`)
  if (truncated) warnings.push(`Plus de ${MAX_MOVEMENTS} comptes de prêts mouvementés : la liste est incomplète.`)

  const firstYear = fiscalYears[0] ? Number(fiscalYears[0].startDate.slice(0, 4)) : year
  const lastYear = Number(today.slice(0, 4))
  const years: number[] = []
  for (let y = lastYear; y >= Math.min(firstYear, year) && years.length < 30; y--) years.push(y)
  if (!years.includes(year)) years.push(year)

  return {
    year,
    years,
    corporateTax,
    status: result.status,
    thresholdCents: result.thresholdCents,
    totalCents: result.totalCents,
    due,
    company: { name: company.name, siren: company.siren, address: addressText(company.address) },
    loans,
    movements: movements.map((m) => ({ ...m, accountLabel: labels.get(m.accountCode) ?? m.accountCode, coveredByLoanId: uncovered.has(m) ? null : (coveredBy(m, registered)?.id ?? null) })),
    fields: loanReturnFields(),
    kinds: Object.entries(LOAN_KIND_LABELS).map(([kind, label]) => ({ kind: kind as LoanKind, label })),
    repayments: Object.entries(REPAYMENT_LABELS).map(([repayment, label]) => ({ repayment: repayment as Repayment, label })),
    lenderLinks: LENDER_LINKS.map((link) => ({ link, label: LENDER_LINK_LABELS[link] })),
    truncated,
    warnings,
    sources: [CGI_242_TER, ...loanContractThreshold(`${year}-12-31`).sources, BOI_LOANS('§ 180 et § 190'), ...CURRENT_ACCOUNT_RULE.sources, BOI_LOANS('§ 210')],
  }
}

/**
 * The status of the 2062 of every calendar year with loans recorded or
 * moved, for the deadline calendar (lib/deadlines/load-deadlines.service.ts):
 * one query of the register, one of the books.
 */
export async function loadLoanReturnYears(companyId: string, asOf: string): Promise<Record<number, 'required' | 'to-check'>> {
  const [rows, first] = await Promise.all([
    prisma.loan.findMany({ where: { companyId }, take: MAX_LOANS, select: LOAN_SELECT }),
    prisma.fiscalYear.findFirst({ where: { companyId }, orderBy: { startDate: 'asc' }, select: { startDate: true } }),
  ])
  const lastYear = Number(asOf.slice(0, 4))
  const firstYear = Math.max(lastYear - 10, first ? first.startDate.getUTCFullYear() : lastYear)
  const registered: RegisteredLoan[] = rows.map(loanOf).map((l) => ({ id: l.id, kind: l.kind, intermediaryName: l.intermediaryName, principalCents: l.principalCents, concludedOn: l.concludedOn, accountCode: l.accountCode }))
  const { movements } = await loadLoanMovementsByYear(companyId, firstYear, lastYear, asOf)
  const out: Record<number, 'required' | 'to-check'> = {}
  for (let y = firstYear; y <= lastYear; y++) {
    const status = loanReturnStatus(y, registered, movements.get(y) ?? []).status
    if (status !== 'not-required') out[y] = status
  }
  return out
}

async function loadLoanMovementsByYear(companyId: string, firstYear: number, lastYear: number, asOf: string): Promise<{ movements: Map<number, BookLoanMovement[]> }> {
  const roots = loanAccounts(asOf)
  const rows = await prisma.$queryRaw<Array<{ year: number; code: string; aux: string | null; credit: Prisma.Decimal; debit: Prisma.Decimal }>>`
    SELECT extract(year FROM e."date")::int AS year, a."code", l."auxiliaryAccountNumber" AS aux, sum(l."credit") AS credit, sum(l."debit") AS debit
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(`${firstYear}-01-01`)} AND e."date" <= ${isoDateToUtc(`${lastYear}-12-31`)}
      AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
      AND a."code" LIKE ANY (${roots.map((r) => `${r.number}%`)})
    GROUP BY 1, 2, 3
    LIMIT ${MAX_MOVEMENTS}
  `
  const movements = new Map<number, BookLoanMovement[]>()
  for (const r of rows) {
    const list = movements.get(r.year) ?? []
    list.push({ accountCode: r.code, auxiliary: r.aux, creditCents: parseCents(r.credit.toString()) ?? 0, debitCents: parseCents(r.debit.toString()) ?? 0, firstCreditOn: null, kind: roots.find((x) => r.code.startsWith(x.number))?.kind ?? 'other-loan' })
    movements.set(r.year, list)
  }
  return { movements }
}
