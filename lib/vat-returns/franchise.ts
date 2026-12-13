/**
 * Ceilings of the franchise en base de TVA and the check of a franchise
 * company's turnover against them. Pure (plain values, cents, calendar
 * days): the loader (franchise-check.service.ts) feeds it from the books.
 *
 * Dated parameters, verified on 2026-12-10 in the LEGI database:
 * - until 2026-12-31, CGI art. 293 B, I and I bis (LEGIARTI000052488142,
 *   version in force from 2025-03-01): 85 000 € (previous calendar year) and
 *   93 500 € (current year) for all operations, 37 500 € and 41 250 € for
 *   services other than sales to consume on the spot and lodging; avocats,
 *   auteurs and artistes-interprètes: 50 000 € and 55 000 € for their
 *   professional operations, 35 000 € and 38 500 € for the others. Prorata
 *   of the first year: art. 293 D, III (LEGIARTI000052488147). End of the
 *   franchise: on 1 January after a previous-year excess (the condition of
 *   293 B, I is no longer met), on the day of the excess for the current
 *   year (293 B, II);
 * - from 2027-01-01, the same amounts in CIBS art. L233-9
 *   (LEGIARTI000054524566) and L233-10 (LEGIARTI000054524564, "opérations
 *   métiers" of L233-11), the prorata in L233-13 (LEGIARTI000054524556), the
 *   end in L233-3, last alinéa (LEGIARTI000054524584).
 *
 * The base Kledg reads (class 70, by entry date) approximates the turnover
 * of 293 D, I (CIBS L233-14 and L233-15): operations located in France,
 * without the disposals of investment goods (775, not class 70). Two kinds
 * of operations the texts leave out are taken off it when a validated
 * sales invoice of Kledg tells them (franchiseTurnover below): the exempt
 * lines (an exemption that is not among those 293 D, I, B lists; from 2027
 * the "exonération dérogatoire" of L233-15, 1°) and the sales taxed in
 * another member state (not "réalisées en France", 293 D, I, A; from 2027
 * they count only for the European ceiling, L233-14). Exports and
 * intra-Community supplies stay in (293 D, I, B, 3° and 4°). The entry
 * lines carry no VAT code and the PCG accounts do not separate exempt sales
 * from taxed ones, so sales booked without a Kledg invoice are told apart
 * by one marker only: the treatment the company gives a class 70 account on
 * the deduction coefficient page (revenue_account_settings, longest root
 * first, lib/vat-deduction/revenue.ts). An account marked "excluded"
 * (débours, accessory financial or real estate income, non-taxable
 * subsidies: in neither term of the coefficient, CGI ann. II art. 206, III,
 * 3) is left out (withoutExcludedAccounts below): those amounts are no
 * consideration for a supply, or accessory operations 293 D, I, B, 5° does
 * not count. An account marked "exempt" stays in: that marker also covers
 * the real estate, financial and insurance operations that count when they
 * are the usual activity (293 D, I, B, 5°; from 2027 CIBS art. L233-16),
 * and leaving them out would under-count. Services
 * are 704, 705 and 706; sales to consume on the spot and lodging cannot be
 * told apart and count as services (the cautious side). For an avocat,
 * auteur or artiste-interprète, the whole turnover is compared with the
 * professional ceiling: Kledg cannot tell the other operations apart. A
 * warning, never a regime switch: the regime is the company's.
 */

import { formatCentsFr } from '@/lib/utils/money'
import { formatIsoDateFr } from '@/lib/utils/date'

export type FranchiseActivity = 'general' | 'lawyer_author_performer'

export interface CeilingPair {
  /** Previous calendar year, cents. */
  previousCents: number
  /** Current year, cents. */
  currentCents: number
}

export interface FranchiseCeilings {
  /** First day the values apply (yyyy-mm-dd). */
  from: string
  /** All operations (general activity) or professional operations (avocats, auteurs, artistes-interprètes). */
  total: CeilingPair
  /** Services (general activity) or other operations (avocats, auteurs, artistes-interprètes). */
  services: CeilingPair
  source: { label: string; url: string }
}

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

/** The ceilings by activity, most recent first. */
export const FRANCHISE_CEILINGS: Record<FranchiseActivity, FranchiseCeilings[]> = {
  general: [
    {
      from: '2027-01-01',
      total: { previousCents: 8_500_000, currentCents: 9_350_000 },
      services: { previousCents: 3_750_000, currentCents: 4_125_000 },
      source: { label: 'CIBS, art. L233-9', url: `${LEGIFRANCE}LEGIARTI000054524566` },
    },
    {
      from: '2025-03-01',
      total: { previousCents: 8_500_000, currentCents: 9_350_000 },
      services: { previousCents: 3_750_000, currentCents: 4_125_000 },
      source: { label: 'CGI, art. 293 B, I', url: `${LEGIFRANCE}LEGIARTI000052488142` },
    },
  ],
  lawyer_author_performer: [
    {
      from: '2027-01-01',
      total: { previousCents: 5_000_000, currentCents: 5_500_000 },
      services: { previousCents: 3_500_000, currentCents: 3_850_000 },
      source: { label: 'CIBS, art. L233-10 et L233-11', url: `${LEGIFRANCE}LEGIARTI000054524564` },
    },
    {
      from: '2025-03-01',
      total: { previousCents: 5_000_000, currentCents: 5_500_000 },
      services: { previousCents: 3_500_000, currentCents: 3_850_000 },
      source: { label: 'CGI, art. 293 B, I bis', url: `${LEGIFRANCE}LEGIARTI000052488142` },
    },
  ],
}

/** The ceilings in force on `day`; null before the first dated value Kledg holds. */
export function franchiseCeilingsOn(activity: FranchiseActivity, day: string): FranchiseCeilings | null {
  return FRANCHISE_CEILINGS[activity].find((c) => c.from <= day) ?? null
}

const daysInYear = (year: number) => (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366 : 365)

function dayIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/**
 * A ceiling of the year the activity started, in proportion of the part of
 * the year left from the start (CGI art. 293 D, III; CIBS art. L233-13),
 * rounded down to the cent.
 */
export function proratedCeiling(ceilingCents: number, year: number, activityStart: string | null): number {
  if (!activityStart || Number(activityStart.slice(0, 4)) !== year) return ceilingCents
  const remaining = dayIndex(`${year}-12-31`) - dayIndex(activityStart) + 1
  return Math.floor((ceilingCents * remaining) / daysInYear(year))
}

export interface TurnoverDay {
  day: string
  /** Turnover of the day, cents (class 70, net of credit notes). */
  totalCents: number
  /** Of which services (704, 705, 706). */
  servicesCents: number
}

/**
 * The turnover compared with the French ceilings: class 70 of the books
 * less the operations left out (exempt lines and sales located in another
 * member state, read from the invoices), day by day. A day of sales never
 * goes under zero because of them: the invoices only correct what the
 * books hold.
 */
export function franchiseTurnover(days: TurnoverDay[], leftOut: TurnoverDay[]): TurnoverDay[] {
  const out = new Map<string, { totalCents: number; servicesCents: number }>()
  for (const d of leftOut) {
    const sum = out.get(d.day) ?? { totalCents: 0, servicesCents: 0 }
    out.set(d.day, { totalCents: sum.totalCents + d.totalCents, servicesCents: sum.servicesCents + d.servicesCents })
  }
  return days.map((d) => {
    const less = out.get(d.day)
    if (!less) return d
    // A credit note of a left-out sale lowered class 70 too: its negative amount comes back in
    const cap = (cents: number, off: number) => (cents >= 0 ? Math.max(cents - off, 0) : cents - off)
    return { day: d.day, totalCents: cap(d.totalCents, less.totalCents), servicesCents: cap(d.servicesCents, less.servicesCents) }
  })
}

/** Turnover of one class 70 account on a day (books or invoice lines), cents. */
export interface AccountTurnoverDay {
  day: string
  accountCode: string
  totalCents: number
}

/** The treatment a company gives a revenue account or one of its roots (revenue_account_settings). */
export interface RevenueTreatment {
  accountCode: string
  vatTreatment: string | null
}

/** Services in the sense of the services ceiling: 704, 705 and 706. */
const isServicesAccount = (code: string) => code.startsWith('704') || code.startsWith('705') || code.startsWith('706')

/** The setting of an account: exact code, else its longest root (as lib/vat-deduction/revenue.ts settingFor). */
function treatmentOf(code: string, settings: readonly RevenueTreatment[]): string | null {
  let best: RevenueTreatment | null = null
  for (const s of settings) if (code.startsWith(s.accountCode) && (!best || s.accountCode.length > best.accountCode.length)) best = s
  return best?.vatTreatment ?? null
}

/**
 * Turnover by day without the class 70 accounts the company marked
 * "excluded" (see the header): the books and the invoice lines alike, so
 * an invoiced line on such an account is not taken off twice. Services are
 * the lines on 704, 705 and 706.
 */
export function withoutExcludedAccounts(rows: readonly AccountTurnoverDay[], settings: readonly RevenueTreatment[]): TurnoverDay[] {
  const days = new Map<string, TurnoverDay>()
  for (const row of rows) {
    if (treatmentOf(row.accountCode, settings) === 'excluded') continue
    const day = days.get(row.day) ?? { day: row.day, totalCents: 0, servicesCents: 0 }
    day.totalCents += row.totalCents
    if (isServicesAccount(row.accountCode)) day.servicesCents += row.totalCents
    days.set(row.day, day)
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day))
}

export interface FranchiseCheckInput {
  /** The day of the check (today); its calendar year is the current year. */
  asOf: string
  activity: FranchiseActivity
  /** Start of the activity (the company's foundation day), for the prorata of the first year. */
  activityStart: string | null
  previousYear: { totalCents: number; servicesCents: number }
  /** Turnover by day of the current year up to `asOf`, in any order. */
  currentYear: TurnoverDay[]
}

export interface CeilingStatus {
  kind: 'total' | 'services'
  ceilingCents: number
  turnoverCents: number
  exceeded: boolean
}

export interface FranchiseCheck {
  year: number
  activity: FranchiseActivity
  /** 'ok': no ceiling exceeded; 'previous': exceeded last year, the franchise ended on 1 January; 'current': exceeded this year, it ends on the day of the excess. */
  status: 'ok' | 'previous' | 'current'
  /** The first day VAT is due (yyyy-mm-dd), null when no ceiling is exceeded. */
  endsOn: string | null
  previous: CeilingStatus[]
  current: CeilingStatus[]
  sources: Array<{ label: string; url: string }>
  /** The French message to show, null when nothing is exceeded. */
  message: string | null
}

export function checkFranchiseCeilings(input: FranchiseCheckInput): FranchiseCheck | null {
  const year = Number(input.asOf.slice(0, 4))
  const ceilingsNow = franchiseCeilingsOn(input.activity, input.asOf)
  // The previous-year ceiling is the one in force on 1 January of the current year (it decides the franchise of that year)
  const ceilingsPrevious = franchiseCeilingsOn(input.activity, `${year}-01-01`) ?? ceilingsNow
  if (!ceilingsNow || !ceilingsPrevious) return null

  const previous: CeilingStatus[] = (['total', 'services'] as const).map((kind) => {
    const ceilingCents = proratedCeiling(ceilingsPrevious[kind].previousCents, year - 1, input.activityStart)
    const turnoverCents = kind === 'total' ? input.previousYear.totalCents : input.previousYear.servicesCents
    return { kind, ceilingCents, turnoverCents, exceeded: turnoverCents > ceilingCents }
  })

  // Current year: the first day the running total passes a ceiling ("à compter de la date du dépassement")
  const days = [...input.currentYear].filter((d) => d.day.startsWith(`${year}-`) && d.day <= input.asOf).sort((a, b) => a.day.localeCompare(b.day))
  const ceilingTotal = proratedCeiling(ceilingsNow.total.currentCents, year, input.activityStart)
  const ceilingServices = proratedCeiling(ceilingsNow.services.currentCents, year, input.activityStart)
  let total = 0
  let services = 0
  let crossedOn: string | null = null
  for (const d of days) {
    total += d.totalCents
    services += d.servicesCents
    if (crossedOn === null && (total > ceilingTotal || services > ceilingServices)) crossedOn = d.day
  }
  const current: CeilingStatus[] = [
    { kind: 'total', ceilingCents: ceilingTotal, turnoverCents: total, exceeded: total > ceilingTotal },
    { kind: 'services', ceilingCents: ceilingServices, turnoverCents: services, exceeded: services > ceilingServices },
  ]
  // Exceeded once, the franchise has ended even if credit notes bring the total back under the ceiling
  const currentExceeded = crossedOn !== null

  const lawyer = input.activity === 'lawyer_author_performer'
  const label = (kind: 'total' | 'services') => (kind === 'total' ? (lawyer ? 'opérations de la profession' : 'chiffre d’affaires total') : lawyer ? 'autres opérations' : 'prestations de services')
  const sources = [...new Set([ceilingsPrevious.source, ceilingsNow.source])]
  const legalEnd = year >= 2027 ? 'CIBS, art. L233-3' : 'CGI, art. 293 B'

  if (previous.some((c) => c.exceeded)) {
    const over = previous.find((c) => c.exceeded) as CeilingStatus
    return {
      year,
      activity: input.activity,
      status: 'previous',
      endsOn: `${year}-01-01`,
      previous,
      current,
      sources,
      message: `Plafond de la franchise en base dépassé en ${year - 1} (${label(over.kind)} : ${formatCentsFr(over.turnoverCents)} pour un plafond de ${formatCentsFr(over.ceilingCents)}) : la franchise ne s’applique plus depuis le 01/01/${year}, la TVA est due sur les opérations depuis cette date (${legalEnd}). Changez le régime de TVA de la société à cette date.`,
    }
  }
  if (currentExceeded) {
    const over = current.find((c) => c.exceeded) ?? current[0]
    return {
      year,
      activity: input.activity,
      status: 'current',
      endsOn: crossedOn,
      previous,
      current,
      sources,
      message: `Plafond de la franchise en base dépassé le ${formatIsoDateFr(crossedOn as string)} (${label(over.kind)} ${year} : ${formatCentsFr(over.turnoverCents)} pour un plafond de ${formatCentsFr(over.ceilingCents)}) : la TVA est due sur les opérations à compter de cette date (${legalEnd}). Changez le régime de TVA de la société à cette date.`,
    }
  }
  return { year, activity: input.activity, status: 'ok', endsOn: null, previous, current, sources, message: null }
}
