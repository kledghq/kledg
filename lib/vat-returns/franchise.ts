/**
 * Ceilings of the franchise en base de TVA and the check of a franchise
 * company's turnover against them. Pure (plain values, cents, calendar
 * days): the loader (franchise-check.service.ts) feeds it from the books.
 *
 * The ceilings and the prorata are the Catala rules of @kledg/law
 * (`Cibs_l233_3.entrepriseFranchisee` and `Cgi_293_b.entrepriseFranchisee`,
 * `Ordonnance_2025_1247_49.plafondAjusteFranchise`); the texts:
 * - from 2002-03-31 to 2025-02-28, the earlier versions of CGI art. 293 B
 *   (`Cgi_293_b` holds them): a lower and a higher ceiling, the higher one
 *   holding for the previous year when the year before last did not pass
 *   the lower one (I), the end of the franchise on the first day of the
 *   month of the current-year excess (II);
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
import * as Cgi_293_b from '@kledg/law/Cgi_293_b'
import * as Cibs_l233_3 from '@kledg/law/Cibs_l233_3'
import * as Cibs_l233_9 from '@kledg/law/Cibs_l233_9'
import * as Cibs_l233_10 from '@kledg/law/Cibs_l233_10'
import * as Cibs_l233_21 from '@kledg/law/Cibs_l233_21'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { UNIT, absent, cents, date, integer, money, present, textInForce, type Version } from '@kledg/law/valeurs'
import type { TextSource } from '@/lib/law/text-source'

export type FranchiseActivity = 'general' | 'lawyer_author_performer'

export interface CeilingPair {
  /** Previous calendar year, cents. */
  previousCents: number
  /** Current year, cents. */
  currentCents: number
}

export interface FranchiseCeilings {
  /** All operations (general activity) or professional operations (avocats, auteurs, artistes-interprètes). */
  total: CeilingPair
  /** Services (general activity) or other operations (avocats, auteurs, artistes-interprètes). */
  services: CeilingPair
  sources: Array<{ label: string; url: string }>
}

type Source = TextSource

/** A source shown to the user: the article's name, its Légifrance link from the module's versions. */
const linked = (label: string, text: Version | null | undefined): Source => ({ label, url: text?.url ?? '' })

/** Turnover of a period, cents: all operations and services (general), or professional and other operations. */
interface PeriodTurnover {
  totalCents: number
  servicesCents: number
}

const ZERO_TURNOVER: PeriodTurnover = { totalCents: 0, servicesCents: 0 }

/** The franchise on a day, as the text in force decides it. */
interface FranchiseLaw {
  exceededPreviousYear: boolean
  exceededCurrentYear: boolean
  /** All operations, or professional operations. */
  main: CeilingPair
  /** Services, or other operations. */
  secondary: CeilingPair
  /** The company collects no VAT (CGI 293 B dispense du paiement; CIBS L233-21 exonération dérogatoire). */
  vatPaymentWaived: boolean
  /** A current-year excess ends the franchise on the first day of its month (CGI 293 B, II before 2025), not on its day. */
  endsOnFirstDayOfMonth: boolean
  sources: Source[]
}

/** Turnover in the shape of the franchise rules: for avocats, auteurs and artistes-interprètes `totalCents` is the professional operations, `servicesCents` the others. */
function turnoverOf(activity: FranchiseActivity, t: PeriodTurnover) {
  if (activity === 'general') return { toutesOperations: money(t.totalCents), prestationsDeServices: money(t.servicesCents), operationsMetiers: money(0), autresOperations: money(0) }
  return { toutesOperations: money(t.totalCents + t.servicesCents), prestationsDeServices: money(0), operationsMetiers: money(t.totalCents), autresOperations: money(t.servicesCents) }
}

/**
 * Whether the franchise en base holds on `day` for the turnover given
 * (`Ordonnance_2025_1247_49.franchise`); null before the first version held
 * (2002-03-31). `yearBeforeLast`: the turnover of the year before the
 * previous one, which decides before 2025 whether the higher ceilings of
 * CGI art. 293 B, I hold for the previous year (none given: zero).
 */
export function franchiseLawOn(day: string, activity: FranchiseActivity, previousYear: PeriodTurnover, currentYear: PeriodTurnover, activityStart?: string, yearBeforeLast: PeriodTurnover = ZERO_TURNOVER): FranchiseLaw | null {
  const facts = {
    dateAppreciationIn: date(day),
    territoireIn: true,
    renonciationIn: false,
    chiffreAffairesAnneePrecedenteIn: turnoverOf(activity, previousYear),
    chiffreAffairesAnneeEnCoursIn: turnoverOf(activity, currentYear),
    chiffreAffairesPenultiemeAnneeIn: turnoverOf(activity, yearBeforeLast),
    activiteOcculteIn: false,
    outreMerIn: false,
    debutActiviteIn: activityStart === undefined ? absent : present(date(activityStart)),
  }
  const pair = (p: { anneeCivilePrecedente: bigint; anneeEnCours: bigint }): CeilingPair => ({ previousCents: cents(p.anneeCivilePrecedente), currentCents: cents(p.anneeEnCours) })
  const r = Ordonnance_2025_1247_49.franchise({ ...facts, activiteIn: activity === 'general' ? Cibs_l233_3.Activite.Generale(UNIT) : Cibs_l233_3.Activite.AvocatAuteurArtisteInterprete(UNIT) })
  if (r.code.tag === 'AucunCode') return null
  const sources =
    r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices'
      ? [
          linked('CIBS, art. L233-3', textInForce(Cibs_l233_3, day)?.text),
          linked('CIBS, art. L233-9', textInForce(Cibs_l233_9, day)?.text),
          linked('CIBS, art. L233-10', textInForce(Cibs_l233_10, day)?.text),
          linked('CIBS, art. L233-21', textInForce(Cibs_l233_21, day)?.text),
        ]
      : [linked(day >= '2025-03-01' ? 'CGI, art. 293 B, I, I bis et II' : 'CGI, art. 293 B', textInForce(Cgi_293_b, day)?.text)]
  return { exceededPreviousYear: r.depassementAnneePrecedente, exceededCurrentYear: r.depassementAnneeEnCours, main: pair(r.plafondPrincipal), secondary: pair(r.plafondSecondaire), vatPaymentWaived: r.dispenseDuPaiement, endsOnFirstDayOfMonth: r.effetAuPremierJourDuMois, sources }
}

/**
 * The ceilings in force on `day` (CGI art. 293 B until 2026, CIBS art.
 * L233-9 and L233-10 from 2027); null before the first version held
 * (2002-03-31). Before 2025 the ceiling of the previous year is the higher one of
 * 293 B, I (the turnover of the year before last taken as zero).
 */
export function franchiseCeilingsOn(activity: FranchiseActivity, day: string): FranchiseCeilings | null {
  const law = franchiseLawOn(day, activity, ZERO_TURNOVER, ZERO_TURNOVER)
  if (!law) return null
  return { total: law.main, services: law.secondary, sources: law.sources }
}

/**
 * A ceiling of the year the activity started, in proportion of the part of
 * the year left from the start (CGI art. 293 D, III; CIBS art. L233-13),
 * rounded to the nearest cent.
 */
export function proratedCeiling(ceilingCents: number, year: number, activityStart: string | null): number {
  if (!activityStart || Number(activityStart.slice(0, 4)) !== year) return ceilingCents
  const asOf = `${year}-12-31`
  const r = Ordonnance_2025_1247_49.plafondAjusteFranchise({ dateAppreciationIn: date(asOf), anneeIn: integer(year), debutActiviteIn: date(activityStart), plafondIn: money(ceilingCents) })
  if (r.code.tag === 'AucunCode') throw new Error(`No prorata of the franchise ceilings held for ${year}`)
  return cents(r.plafondAjuste)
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
 * books hold. `otherMemberStates`: the part of `leftOut` located in
 * another member state. From 2027 the amount compared with the French
 * ceiling is that of CIBS art. L233-14 (`Ordonnance_2025_1247_49.montantCompareAuPlafondFrancais`),
 * from the national operations and those of the other member states of the
 * day; in 2025 and 2026 the turnover realised in France of CGI art. 293 D,
 * I. Before 2025 (a wording the
 * law does not hold) the national operations count as they are.
 */
export function franchiseTurnover(days: TurnoverDay[], leftOut: TurnoverDay[], otherMemberStates: readonly TurnoverDay[] = []): TurnoverDay[] {
  const byDay = (rows: readonly TurnoverDay[]) => {
    const out = new Map<string, { totalCents: number; servicesCents: number }>()
    for (const d of rows) {
      const sum = out.get(d.day) ?? { totalCents: 0, servicesCents: 0 }
      out.set(d.day, { totalCents: sum.totalCents + d.totalCents, servicesCents: sum.servicesCents + d.servicesCents })
    }
    return out
  }
  const out = byDay(leftOut)
  const elsewhere = byDay(otherMemberStates)
  return days.map((d) => {
    // Every day goes through the rule of its year, a day without an operation left out too
    const less = out.get(d.day) ?? { totalCents: 0, servicesCents: 0 }
    // A credit note of a left-out sale lowered class 70 too: its negative amount comes back in
    const cap = (cents: number, off: number) => (cents >= 0 ? Math.max(cents - off, 0) : cents - off)
    const nationalCents = cap(d.totalCents, less.totalCents)
    const otherMemberStatesCents = elsewhere.get(d.day)?.totalCents ?? 0
    const servicesCents = cap(d.servicesCents, less.servicesCents)
    // The books do not split the five categories of CGI art. 293 D, I, B, which all count alike: the national
    // operations go in as one amount; the disposals of capital goods (775) are not in class 70
    const law = Ordonnance_2025_1247_49.montantCompareAuPlafondFrancais({ dateAppreciationIn: date(d.day), operationsNationalesIn: money(nationalCents), operationsAutresEtatsMembresIn: money(otherMemberStatesCents) })
    return { day: d.day, totalCents: law.defini ? cents(law.montant) : nationalCents, servicesCents }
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

// Not in the texts: which class 70 accounts are services for the services ceiling. CGI art. 293 B, I, 2° (CIBS L233-9
// from 2027) names "prestations de services" and no account; PCG art. 821-2 (Pcg_821_2.posteDuCompte) puts 701 to 706 on
// one poste "Production vendue"; Cgi_293_d.chiffreAffairesDeReference and Cibs_l233_14.montantsDeReference (CIBS L233-14) compose the turnover
// without a services amount. 704 to 706 by their titles in the list of PCG art. 1121-1 (travaux, études, prestations de
// services) is Kledg's reading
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
  /** Turnover of the year before the previous one: before 2025 it decides whether the higher ceilings hold for the previous year (CGI art. 293 B, I). */
  yearBeforeLast?: { totalCents: number; servicesCents: number }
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
  /** 'ok': no ceiling exceeded; 'previous': exceeded last year, the franchise ended on 1 January; 'current': exceeded this year, it ends on the day of the excess (before 2025, on the first day of its month). */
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
  // Whether a ceiling is passed: the franchise rule of the day decides (CGI 293 B, I and II; CIBS L233-3), with the
  // ceilings adjusted in the year the activity started and the year after (CGI art. 293 D, III; CIBS art. L233-13)
  const activityStart = input.activityStart && Number(input.activityStart.slice(0, 4)) >= year - 1 ? input.activityStart : undefined
  const lawOn = (day: string, previousYear: PeriodTurnover, currentYear: PeriodTurnover) => franchiseLawOn(day, input.activity, previousYear, currentYear, activityStart)

  // The ceiling of the previous year, from the turnover of the year before it too (the higher ceilings of CGI 293 B, I before 2025)
  const previousLaw = franchiseLawOn(`${year}-01-01`, input.activity, input.previousYear, ZERO_TURNOVER, activityStart, input.yearBeforeLast ?? ZERO_TURNOVER)
  const previousCeilings = previousLaw ? { total: previousLaw.main, services: previousLaw.secondary } : ceilingsPrevious
  const previous: CeilingStatus[] = (['total', 'services'] as const).map((kind) => {
    const ceilingCents = proratedCeiling(previousCeilings[kind].previousCents, year - 1, input.activityStart)
    const turnoverCents = kind === 'total' ? input.previousYear.totalCents : input.previousYear.servicesCents
    return { kind, ceilingCents, turnoverCents, exceeded: turnoverCents > ceilingCents }
  })
  const previousExceeded = previousLaw ? previousLaw.exceededPreviousYear : previous.some((c) => c.exceeded)

  // Current year: the first day the running total passes a ceiling ("à compter de la date du dépassement")
  const days = [...input.currentYear].filter((d) => d.day.startsWith(`${year}-`) && d.day <= input.asOf).sort((a, b) => a.day.localeCompare(b.day))
  const ceilingTotal = proratedCeiling(ceilingsNow.total.currentCents, year, input.activityStart)
  const ceilingServices = proratedCeiling(ceilingsNow.services.currentCents, year, input.activityStart)
  let total = 0
  let services = 0
  let crossedOn: string | null = null
  let fromFirstDayOfMonth = false
  for (const d of days) {
    total += d.totalCents
    services += d.servicesCents
    if (crossedOn !== null) continue
    const law = lawOn(d.day, ZERO_TURNOVER, { totalCents: total, servicesCents: services })
    if (law ? law.exceededCurrentYear : total > ceilingTotal || services > ceilingServices) {
      crossedOn = d.day
      fromFirstDayOfMonth = law?.endsOnFirstDayOfMonth ?? false
    }
  }
  // CGI 293 B, II before 2025: the VAT is due from the first day of the month of the excess
  const endsOn = crossedOn !== null && fromFirstDayOfMonth ? `${crossedOn.slice(0, 7)}-01` : crossedOn
  const current: CeilingStatus[] = [
    { kind: 'total', ceilingCents: ceilingTotal, turnoverCents: total, exceeded: total > ceilingTotal },
    { kind: 'services', ceilingCents: ceilingServices, turnoverCents: services, exceeded: services > ceilingServices },
  ]
  // Exceeded once, the franchise has ended even if credit notes bring the total back under the ceiling
  const currentExceeded = crossedOn !== null
  // The article that ends the franchise, from the version the law reads on the day (CGI 293 B until 2026, CIBS L233-3 from 2027)
  const endLaw = franchiseLawOn(input.asOf, input.activity, ZERO_TURNOVER, ZERO_TURNOVER)

  const lawyer = input.activity === 'lawyer_author_performer'
  const label = (kind: 'total' | 'services') => (kind === 'total' ? (lawyer ? 'opérations de la profession' : 'chiffre d’affaires total') : lawyer ? 'autres opérations' : 'prestations de services')
  const sources = [...new Map([...ceilingsPrevious.sources, ...ceilingsNow.sources].map((source) => [source.url + source.label, source])).values()]
  const legalEnd = (endLaw?.sources[0] ?? sources[0])?.label ?? ''

  if (previousExceeded) {
    const over = previous.find((c) => c.exceeded) ?? previous[0]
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
      endsOn,
      previous,
      current,
      sources,
      message: `Plafond de la franchise en base dépassé le ${formatIsoDateFr(crossedOn as string)} (${label(over.kind)} ${year} : ${formatCentsFr(over.turnoverCents)} pour un plafond de ${formatCentsFr(over.ceilingCents)}) : la TVA est due sur les opérations à compter ${endsOn === crossedOn ? 'de cette date' : `du premier jour du mois du dépassement, le ${formatIsoDateFr(endsOn as string)}`} (${legalEnd}). Changez le régime de TVA de la société à cette date.`,
    }
  }
  return { year, activity: input.activity, status: 'ok', endsOn: null, previous, current, sources, message: null }
}
