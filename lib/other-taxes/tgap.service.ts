/**
 * The TGAP and the taxes on waste of a company (lib/other-taxes/tgap.ts):
 * reads the facts recorded with the company (companies.tgapFacts), its VAT
 * regime and its exercices, dates the VAT return the TGAP goes with, records
 * the facts of a year (PUT /api/companies/[id]/other-taxes/tgap, MCP
 * save_tgap_facts) and gives the deadlines of the calendar. Every query is
 * scoped by the company the caller resolved.
 */

import type { Prisma } from '@prisma/client'
import { vatReturnDueDate } from '@kledg/law'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { writeAuditLog } from '@/lib/audit'
import { vehicleVatRegime } from '@/lib/corporate-tax/vehicle-register.service'
import { ca12MayDueDate, shiftedCa12DueDate } from '@/lib/deadlines/engine'
import { parseDeadlineSettings, defaultVatFilingDay } from '@/lib/deadlines/settings'
import { legalVatFilingDay } from '@/lib/deadlines/vat-filing-day'
import { calendarDayOf } from '@/lib/utils/date'
import { tgapDeadlines, tgapFactsOf, tgapYear, type TgapBody, type TgapDeadline, type TgapReturnDue, type TgapYear } from './tgap'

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

/**
 * The day of the VAT return the TGAP of `year` goes with, for the returns
 * tgapCalendar does not date: the CA3 filed in April of the next year (the
 * company's CA3 day: the one set in the deadline settings, else the grid of
 * CIBS art. A161-29, else the earliest day of its legal form, indicative),
 * or the CA12 of the exercice that holds 31 December of the year.
 */
function returnDueOf(company: CompanyFacts, exercices: string[]): TgapReturnDue {
  return (ret, year) => {
    if (ret === 'vat-return-april' || ret === 'vat-return-q1-or-april') {
      const periodEnd = `${year + 1}-03-31`
      const asOf = `${year + 1}-04-15`
      const set = parseDeadlineSettings(company.deadlineSettings).vatFilingDay
      const legal = set ?? legalVatFilingDay({ legalType: company.legalType, siren: company.siren, postalCode: company.address?.postalCode }, asOf)
      const filingDay = legal ?? defaultVatFilingDay(company.legalType, asOf)
      const law = vatReturnDueDate({ asOf: periodEnd, regime: 'monthly_or_quarterly', period: 'calendar_month', periodEnd, filingDay })
      if (!law.applicable || law.dueDate === null) return null
      return { legalDate: law.dueDate, estimated: legal === null, note: legal === null ? 'Jour de dépôt de la CA3 indicatif : indiquez le vôtre dans les paramètres des échéances.' : undefined }
    }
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
  const facts = tgapFactsOf(company.tgapFacts).find((f) => f.year === year) ?? null
  return tgapYear({ year, facts, vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt), returnDue: returnDueOf(company, exercices) })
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
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:tgap-facts:${companyId}`}))`
    const company = await tx.company.findUnique({ where: { id: companyId }, select: { tgapFacts: true } })
    if (!company) throw new NotFoundError('Société introuvable')
    const others = tgapFactsOf(company.tgapFacts).filter((f) => f.year !== body.year)
    const keep = body.components.length > 0 || body.lines.length > 0 || body.waste.length > 0
    const years = [...others, ...(keep ? [body] : [])].sort((a, b) => a.year - b.year)
    await tx.company.update({ where: { id: companyId }, data: { tgapFacts: { years } as unknown as Prisma.InputJsonValue }, select: { id: true } })
  })
  await writeAuditLog('info', `TGAP facts of ${body.year} saved`, { action: 'SAVE_TGAP_FACTS', companyId, metadata: { year: body.year, components: body.components.length, lines: body.lines.length, waste: body.waste.length } })
  return loadTgap(companyId, { year: body.year, now: options.now })
}

/** The deadlines of the TGAP of the years recorded (lib/deadlines, rules tgap and tgap-acompte). */
export async function loadTgapDeadlines(companyId: string): Promise<TgapDeadline[]> {
  const { company, exerciceEnds } = await loadCompany(companyId)
  return tgapFactsOf(company.tgapFacts).flatMap((f) => tgapDeadlines(yearView(company, exerciceEnds, f.year)))
}
