/**
 * The TGAP and the taxes on waste of a company (lib/other-taxes/tgap.ts):
 * reads the facts recorded with the company (companies.tgapFacts), its VAT
 * regime and its exercices, dates the VAT return the TGAP goes with, records
 * the facts of a year (PUT /api/companies/[id]/other-taxes/tgap, MCP
 * save_tgap_facts) and gives the deadlines of the calendar. Every query is
 * scoped by the company the caller resolved.
 */

import type { Prisma } from '@prisma/client'
import * as Cibs_a161_28 from '@kledg/law/Cibs_a161_28'
import { date, integer, isoDate, optional, textInForce, UNIT } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { writeAuditLog } from '@/lib/audit'
import { vehicleVatRegime } from '@/lib/corporate-tax/vehicle-register.service'
import { ca12MayDueDate, shiftedCa12DueDate } from '@/lib/deadlines/engine'
import { parseDeadlineSettings, defaultVatFilingDay } from '@/lib/deadlines/settings'
import { legalVatFilingDay } from '@/lib/deadlines/vat-filing-day'
import { calendarDayOf } from '@/lib/utils/date'
import { tgapDeadlines, tgapFactsOf, tgapYear, type TgapBody, type TgapDeadline, type TgapInstalmentDue, type TgapReturnDue, type TgapYear, type WasteTaxRegime } from './tgap'

export interface TgapView extends TgapYear {
  today: string
  /** The years with facts recorded. */
  recordedYears: number[]
}

const day = (d: Date) => calendarDayOf(d) as string

type CompanyFacts = { legalType: string | null; siren: string; vatRegime: string | null; isVatExempt: boolean; deadlineSettings: unknown; tgapFacts: unknown; address: { postalCode: string } | null }

async function loadCompany(companyId: string): Promise<{ company: CompanyFacts; exerciceEnds: string[] }> {
  const [company, fiscalYears] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, siren: true, vatRegime: true, isVatExempt: true, deadlineSettings: true, tgapFacts: true, address: { select: { postalCode: true } } } }),
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: 100, select: { startDate: true, endDate: true } }),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  return { company, exerciceEnds: fiscalYears.map((fy) => `${day(fy.startDate)}|${day(fy.endDate)}`) }
}

/** The company's CA3 day for the period ending on `periodEnd` (the deadline settings, else the grid of CIBS art. A161-29, else the earliest day of its legal form) and whether it is indicative. */
function ca3FilingDayOf(company: CompanyFacts, asOf: string): { filingDay: number; estimated: boolean } {
  const set = parseDeadlineSettings(company.deadlineSettings).vatFilingDay
  const legal = set ?? legalVatFilingDay({ legalType: company.legalType, siren: company.siren, postalCode: company.address?.postalCode }, asOf)
  return { filingDay: legal ?? defaultVatFilingDay(company.legalType, asOf), estimated: legal === null }
}

const INDICATIVE_CA3 = 'Jour de dépôt de la CA3 indicatif : indiquez le vôtre dans les paramètres des échéances.'

/** The CA3 of the month ending on `periodEnd`, filed the month after. */
function ca3DueOf(company: CompanyFacts, periodEnd: string, asOf: string): { legalDate: string; estimated: boolean; note?: string } | null {
  const { filingDay, estimated } = ca3FilingDayOf(company, asOf)
  if (!textInForce(Cibs_a161_28, periodEnd)) return null
  const end = date(periodEnd)
  const due = optional(
    Cibs_a161_28.echeanceDeclarative({ dateAppreciationIn: end, regimeIn: Cibs_a161_28.Regime.MensuelOuTrimestriel(UNIT), periodeIn: Cibs_a161_28.Periode.MoisCivil(UNIT), finPeriodeIn: end, clotureExerciceIn: end, jourA161_29In: integer(filingDay) }).echeance,
  )
  if (due === null) return null
  return { legalDate: isoDate(due), estimated, note: estimated ? INDICATIVE_CA3 : undefined }
}

/** The VAT return filed in October of `year` (CA3 of September or of the third quarter), with which the instalment is paid at the normal regime. */
function instalmentDueOf(company: CompanyFacts): TgapInstalmentDue {
  return (year) => ca3DueOf(company, `${year}-09-30`, `${year}-10-15`)
}

/**
 * The regime of the common return of the taxes on goods and services the
 * taxes on waste go with (CIBS art. D161-27): the CA3 monthly or quarterly
 * at the normal regime (the frequency of the deadline settings), the CA12 of
 * the exercice at the simplified one, annual without VAT.
 */
function wasteRegimeOf(company: CompanyFacts, exercices: string[], year: number): WasteTaxRegime {
  const vat = vehicleVatRegime(company.vatRegime, company.isVatExempt)
  if (vat === 'simplified') {
    const exerciceEndOf = (d: string) => exercices.map((e) => e.split('|')).find(([start, end]) => start <= d && d <= end)?.[1] ?? null
    return { regime: 'simplified', exerciceEndOf, estimated: !exercices.length }
  }
  if (vat === 'none') return { regime: 'annual' }
  const frequency = parseDeadlineSettings(company.deadlineSettings).vatCa3Frequency
  const { filingDay, estimated } = ca3FilingDayOf(company, `${year}-06-15`)
  return { regime: frequency === 'quarterly' ? 'quarterly' : 'monthly', filingDay, estimated }
}

/**
 * The day of the VAT return the TGAP of `year` goes with, for the returns
 * tgapCalendar does not date: the CA3 filed in April of the next year (the
 * company's CA3 day: the one set in the deadline settings, else the grid of
 * CIBS art. A161-29, else the earliest day of its legal form, indicative),
 * or the CA12 of the exercice that holds 31 December of the year.
 */
function returnDueOf(company: CompanyFacts, exercices: string[]): TgapReturnDue {
  return (ret, year) => {
    if (ret === 'vat-return-april' || ret === 'vat-return-q1-or-april') return ca3DueOf(company, `${year + 1}-03-31`, `${year + 1}-04-15`)
    if (ret === 'vat-annual-return') {
      const yearEnd = `${year}-12-31`
      const holding = exercices.map((e) => e.split('|')).find(([start, end]) => start <= yearEnd && yearEnd <= end)
      const end = holding?.[1] ?? yearEnd
      if (end.endsWith('-12-31')) return { legalDate: ca12MayDueDate(Number(end.slice(0, 4))), estimated: !holding, note: holding ? undefined : 'Exercice supposé clos le 31 décembre.' }
      const shifted = shiftedCa12DueDate(end)
      return { legalDate: shifted.legalDate, estimated: shifted.estimated, note: [`CA12 de l’exercice clos le ${end.split('-').reverse().join('/')}.`, shifted.note].filter(Boolean).join(' ') }
    }
    return null
  }
}

function yearView(company: CompanyFacts, exercices: string[], year: number): TgapYear {
  const all = tgapFactsOf(company.tgapFacts)
  const vatRegime = vehicleVatRegime(company.vatRegime, company.isVatExempt)
  const returnDue = returnDueOf(company, exercices)
  const previousFacts = all.find((f) => f.year === year - 1) ?? null
  // The year before, for the amounts the instalment takes (décret n° 2020-442, art. 6)
  const previous = previousFacts ? tgapYear({ year: year - 1, facts: previousFacts, vatRegime, returnDue }) : null
  const facts = all.find((f) => f.year === year) ?? null
  return tgapYear({ year, facts, vatRegime, returnDue, previous, instalmentDue: instalmentDueOf(company), wasteRegime: wasteRegimeOf(company, exercices, year) })
}

/** GET /api/companies/[id]/other-taxes/tgap?year=: the TGAP of a calendar year (the current one by default). */
export async function loadTgap(companyId: string, options: { year?: number; now?: Date } = {}): Promise<TgapView> {
  const today = todayParis(options.now)
  const year = options.year ?? Number(today.slice(0, 4))
  const { company, exerciceEnds } = await loadCompany(companyId)
  return { ...yearView(company, exerciceEnds, year), today, recordedYears: tgapFactsOf(company.tgapFacts).map((f) => f.year).sort((a, b) => b - a) }
}

/**
 * PUT /api/companies/[id]/other-taxes/tgap: the facts of one year replace
 * those stored for it; empty lists remove the year. Writes an audit row
 * (SAVE_TGAP_FACTS).
 */
export async function saveTgapFacts(companyId: string, body: TgapBody, options: { now?: Date } = {}): Promise<TgapView> {
  if (new Set(body.components.map((c) => c.component)).size !== body.components.length) throw new ValidationError('Une composante est indiquée deux fois.')
  const ids = [...body.lines.map((l) => l.id), ...body.waste.map((w) => w.id)]
  if (new Set(ids).size !== ids.length) throw new ValidationError('Deux lignes ont le même identifiant.')
  const outside = [...body.lines, ...body.waste].find((l) => l.on !== undefined && !l.on.startsWith(`${body.year}-`))
  if (outside) throw new ValidationError(`La date ${outside.on!.split('-').reverse().join('/')} n’est pas dans l’année ${body.year}.`)
  if (body.cessationOn && !body.cessationOn.startsWith(`${body.year}-`)) throw new ValidationError(`La date de cessation ${body.cessationOn.split('-').reverse().join('/')} n’est pas dans l’année ${body.year}.`)
  const reductions = body.instalmentReductions ?? []
  if (new Set(reductions.map((r) => r.component)).size !== reductions.length) throw new ValidationError('Une composante est minorée deux fois.')
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:tgap-facts:${companyId}`}))`
    const company = await tx.company.findUnique({ where: { id: companyId }, select: { tgapFacts: true } })
    if (!company) throw new NotFoundError('Société introuvable')
    const others = tgapFactsOf(company.tgapFacts).filter((f) => f.year !== body.year)
    // A year without activity is kept for what it says of the instalment: its indexation rate, a reduction, a cessation
    const keep = body.components.length > 0 || body.lines.length > 0 || body.waste.length > 0 || (body.instalmentIndexationPercent ?? null) !== null || reductions.length > 0 || !!body.cessationOn
    const years = [...others, ...(keep ? [body] : [])].sort((a, b) => a.year - b.year)
    await tx.company.update({ where: { id: companyId }, data: { tgapFacts: { years } as unknown as Prisma.InputJsonValue }, select: { id: true } })
  })
  await writeAuditLog('info', `TGAP facts of ${body.year} saved`, { action: 'SAVE_TGAP_FACTS', companyId, metadata: { year: body.year, components: body.components.length, lines: body.lines.length, waste: body.waste.length, reductions: reductions.length, cessationOn: body.cessationOn ?? null } })
  return loadTgap(companyId, { year: body.year, now: options.now })
}

/** The deadlines of the TGAP of the years recorded (lib/deadlines, rules tgap and tgap-acompte). */
export async function loadTgapDeadlines(companyId: string): Promise<TgapDeadline[]> {
  const { company, exerciceEnds } = await loadCompany(companyId)
  // The years recorded, and the year after each: its instalment takes the amounts of the year before
  const years = [...new Set(tgapFactsOf(company.tgapFacts).flatMap((f) => [f.year, f.year + 1]))].sort((a, b) => a - b)
  return years.flatMap((year) => tgapDeadlines(yearView(company, exerciceEnds, year)))
}
