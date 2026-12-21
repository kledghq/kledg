/**
 * The relevé détaillé des frais généraux (2067-SD) of an exercice
 * (docs/frais-generaux.md): the facts of the exercice and of the previous
 * one (CGI ann. II art. 36), read from the payslips of Kledg's payroll, the
 * validated entries (closing entries excluded) and what the user entered,
 * then the rules of rules.ts. Every query is scoped by the company the
 * route resolved, and bounded.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { profitTaxationOf } from '@/lib/companies/profit-taxation'
import { liasseLegalDate } from '@/lib/deadlines/engine'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import { addIsoDays, calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { taxResultOf } from '@/lib/corporate-tax/load-corporate-tax.service'
import { parseCorporateTaxFacts, toLawForeignExpense } from '@/lib/corporate-tax/facts'
import { durationOf, liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { millesimeWarning } from '@/lib/forms/millesime'
import { CGI_ANN2_36, generalExpensesAccounts, type CategoryAccounts } from './law-missing'
import { generalExpensesStatement, type GeneralExpensesFacts, type GeneralExpensesInputs, type GeneralExpensesStatement, type PaidPerson } from './rules'
import { parseInputs } from './schemas'

const day = (value: Date) => calendarDayOf(value) as string
/** Payslips of one exercice read at most: 12 months of a company of a few hundred employees. */
const MAX_PAYSLIPS = 5_000
const MAX_SHAREHOLDERS = 200

interface FiscalYearRow {
  id: string
  year: number
  startDate: Date
  endDate: Date
  isClosed: boolean
}

export interface ExerciceStatement extends GeneralExpensesStatement {
  fiscalYear: { id: string; year: number; startDate: string; endDate: string; isClosed: boolean }
  employees: number
  /** Persons paid in the exercice according to the payslips. */
  paidPersons: number
  inputs: GeneralExpensesInputs
  /** Balances of the accounts read, by category (cents, debit less credit). */
  books: { payCents: number; travelCents: number; giftsCents: number; receptionCents: number }
}

export interface GeneralExpensesView {
  /** The company is at the impôt sur les sociétés (the relevé goes with its 2065). */
  corporateTax: boolean
  current: ExerciceStatement
  /** The previous exercice in Kledg (its figures go on the relevé too); null for the first one. */
  previous: ExerciceStatement | null
  /** Filed with the return of results (2065): its due day, and the 15 more days given for filing online. */
  due: { date: string; extendedDate: string } | null
  accounts: CategoryAccounts[]
  warnings: string[]
  sources: Array<{ label: string; url: string }>
}

const sumUnder = (balances: Array<{ code: string; debitCents: number; creditCents: number }>, roots: string[]) =>
  balances.filter((b) => roots.some((r) => b.code.startsWith(r))).reduce((sum, b) => sum + b.debitCents - b.creditCents, 0)

async function factsOf(companyId: string, fy: FiscalYearRow, accounts: CategoryAccounts[], inputs: GeneralExpensesInputs): Promise<{ facts: GeneralExpensesFacts; paidPersons: number; books: ExerciceStatement['books'] }> {
  const [payslips, periods, balances] = await Promise.all([
    prisma.payslip.findMany({
      where: { companyId, payrollPeriod: { month: { gte: fy.startDate, lte: fy.endDate } } },
      take: MAX_PAYSLIPS,
      select: { gross: true, benefitsInKind: true, employee: { select: { id: true, firstName: true, lastName: true, usageName: true, jobTitle: true } } },
    }),
    prisma.payrollPeriod.findMany({ where: { companyId, month: { gte: fy.startDate, lte: fy.endDate } }, take: 24, select: { headcount: true } }),
    loadStatementAccounts(companyId, fy),
  ])
  const persons = new Map<string, PaidPerson>()
  for (const p of payslips) {
    const e = p.employee
    const person = persons.get(e.id) ?? { id: e.id, name: `${e.firstName} ${e.usageName ?? e.lastName}`.trim(), jobTitle: e.jobTitle, directPayCents: 0, benefitsInKindCents: 0 }
    const gross = parseCents(p.gross.toString()) ?? 0
    const benefits = parseCents(p.benefitsInKind.toString()) ?? 0
    person.directPayCents += gross - benefits
    person.benefitsInKindCents += benefits
    persons.set(e.id, person)
  }
  const roots = (category: string) => accounts.find((a) => a.category === category)?.roots.map((r) => r.number) ?? []
  const books = {
    payCents: sumUnder(balances, roots('pay')),
    travelCents: sumUnder(balances, roots('travel')),
    giftsCents: sumUnder(balances, roots('gifts')),
    receptionCents: sumUnder(balances, roots('reception')),
  }
  // Headcount of the exercice: the annual headcount entered on the payroll months, else the persons paid.
  const employees = Math.max(persons.size, ...periods.map((p) => p.headcount))
  return {
    facts: {
      closing: day(fy.endDate),
      employees,
      persons: [...persons.values()],
      booksPayCents: books.payCents,
      books: { travelCents: Math.max(0, books.travelCents), giftsCents: Math.max(0, books.giftsCents), receptionCents: Math.max(0, books.receptionCents) },
      inputs,
    },
    paidPersons: persons.size,
    books,
  }
}

/** Cadre C of an exercice, in cents, from its own 2067-SD, for the relevé of the next one; null when its form or its taxable result is not known. */
function cadreCOf(statement: ExerciceStatement | null): GeneralExpensesFacts['previous'] {
  if (!statement?.form || statement.form.taxableProfit === null) return null
  const duration = durationOf(statement.fiscalYear.startDate, statement.fiscalYear.endDate)
  return { expensesCents: statement.form.expenses * 100, profitCents: statement.form.taxableProfit * 100, months: duration.months }
}

async function statementOf(companyId: string, fy: FiscalYearRow, inputs: GeneralExpensesInputs, previous: ExerciceStatement | null = null): Promise<ExerciceStatement> {
  const accounts = generalExpensesAccounts(day(fy.endDate))
  const [{ facts, paidPersons, books }, taxResult, isFacts] = await Promise.all([
    factsOf(companyId, fy, accounts, inputs),
    taxResultOf(companyId, fy.id),
    prisma.corporateTaxReturn.findFirst({ where: { companyId, fiscalYearId: fy.id }, select: { facts: true } }),
  ])
  const foreignExpenses = (parseCorporateTaxFacts(isFacts?.facts).foreignExpenses ?? []).map(toLawForeignExpense)
  return {
    ...generalExpensesStatement({
      ...facts,
      millesime: liasseMillesimeOf(day(fy.endDate)),
      months: durationOf(day(fy.startDate), day(fy.endDate)).months,
      taxResult,
      previous: cadreCOf(previous),
      foreignExpenses,
    }),
    fiscalYear: { id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate), isClosed: fy.isClosed },
    employees: facts.employees,
    paidPersons,
    inputs,
    books,
  }
}

const FY_SELECT = { id: true, year: true, startDate: true, endDate: true, isClosed: true } as const

export async function loadGeneralExpenses(companyId: string, fiscalYearId: string): Promise<GeneralExpensesView> {
  const [company, fiscalYear] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, corporateTaxRegime: true, shareholders: { take: MAX_SHAREHOLDERS, select: { type: true } } } }),
    prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: FY_SELECT }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  if (!fiscalYear) throw new NotFoundError('Exercice fiscal introuvable')
  const previousYear = await prisma.fiscalYear.findFirst({ where: { companyId, endDate: { lt: fiscalYear.startDate } }, orderBy: { endDate: 'desc' }, select: FY_SELECT })
  const [rows, vehicles] = await Promise.all([
    prisma.generalExpensesStatement.findMany({ where: { companyId, fiscalYearId: { in: [fiscalYear.id, ...(previousYear ? [previousYear.id] : [])] } }, take: 2, select: { fiscalYearId: true, inputs: true } }),
    prisma.companyVehicle.count({
      where: { companyId, usedFrom: { lte: fiscalYear.endDate }, OR: [{ usedTo: null }, { usedTo: { gte: fiscalYear.startDate } }] },
    }),
  ])
  const inputsOf = (id: string) => parseInputs(rows.find((r) => r.fiscalYearId === id)?.inputs)
  // The previous exercice first: its cadre C goes on the relevé of this one
  const previous = previousYear ? await statementOf(companyId, previousYear, inputsOf(previousYear.id)) : null
  const current = await statementOf(companyId, fiscalYear, inputsOf(fiscalYear.id), previous)
  const corporateTax = profitTaxationOf({ asOf: day(fiscalYear.endDate), legalType: company.legalType, regime: company.corporateTaxRegime, shareholders: company.shareholders }).taxation === 'IS'

  let due: GeneralExpensesView['due'] = null
  try {
    const date = liasseLegalDate(day(fiscalYear.endDate))
    due = { date, extendedDate: addIsoDays(date, 15) }
  } catch {
    // No version of CGI art. 223, 1 held for this closing: the page says the day is unknown
  }

  const warnings: string[] = []
  if (current.status === 'not-held') warnings.push(`Kledg ne connaît pas les seuils de l’article 4 J de l’annexe IV au CGI en vigueur à la clôture du ${current.fiscalYear.endDate}.`)
  if (current.paidPersons === 0 && current.books.payCents > 0)
    warnings.push('Aucun bulletin de paie dans Kledg pour cet exercice : les rémunérations du compte 641 ne peuvent pas être réparties par personne. Préparez la paie dans Kledg pour que le relevé nomme les personnes et leurs rémunérations.')
  if (vehicles > 0 && current.inputs.vehiclesAndPropertyCents === null)
    warnings.push(`${vehicles === 1 ? 'Un véhicule est inscrit' : `${vehicles} véhicules sont inscrits`} au registre des véhicules pour cet exercice : si les personnes les mieux rémunérées en disposent en dehors des locaux, saisissez leurs dépenses (cadre III).`)
  // The 2067-SD of another millésime than the closing's: said on the page, the PDF and the MCP output
  const formWarning = current.form ? millesimeWarning('2067-SD', current.form) : null
  if (formWarning) warnings.push(formWarning)
  if (current.categories.some((c) => c.category === 'travel' && c.upperBound))
    warnings.push('Plus de personnes sont payées que les personnes les mieux rémunérées : Kledg compte tous les frais de voyage des comptes. Saisissez la part des personnes les mieux rémunérées.')

  return {
    corporateTax,
    current,
    previous,
    due,
    accounts: generalExpensesAccounts(day(fiscalYear.endDate)),
    warnings,
    sources: [...(current.thresholds?.sources ?? []), CGI_ANN2_36, ...(current.form?.sources ?? [])].map((s) => ({ label: s.label, url: s.url })),
  }
}
