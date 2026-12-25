/**
 * Ceilings of the franchise en base de TVA and the check of a franchise
 * company's turnover against them. Pure (plain values, cents, calendar
 * days): the loader (franchise-check.service.ts) feeds it from the books.
 *
 * The ceilings and the prorata are the Catala rules of @kledg/law
 * (`Cibs_l233_3.entrepriseFranchisee` and `Cgi_293_b.entrepriseFranchisee`,
 * `Cibs_l233_13.plafondAjuste` and `Cgi_293_d.plafondAjuste`); the texts:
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
import * as Cgi293B from '@kledg/law/Cgi_293_b'
import * as Cgi293D from '@kledg/law/Cgi_293_d'
import * as CibsL2333 from '@kledg/law/Cibs_l233_3'
import * as CibsL2339 from '@kledg/law/Cibs_l233_9'
import * as CibsL23310 from '@kledg/law/Cibs_l233_10'
import * as CibsL23313 from '@kledg/law/Cibs_l233_13'
import * as CibsL23314 from '@kledg/law/Cibs_l233_14'
import * as CibsL23321 from '@kledg/law/Cibs_l233_21'
import { UNIT, absent, cents, date, integer, money, present, textInForce, type Version } from '@kledg/law/valeurs'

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

type Source = { label: string; url: string }

/** A source shown to the user: the article's name, its Légifrance link from the module's versions. */
const linked = (label: string, text: Version | null | undefined): Source => ({ label, url: text?.url ?? '' })

/** Turnover of a period, cents: all operations and services (general), or professional and other operations. */
interface PeriodTurnover {
  totalCents: number
  servicesCents: number
}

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
  sources: Source[]
}

/** Turnover in the shape of the franchise rules: for avocats, auteurs and artistes-interprètes `totalCents` is the professional operations, `servicesCents` the others. */
function turnoverOf(activity: FranchiseActivity, t: PeriodTurnover) {
  if (activity === 'general') return { toutesOperations: money(t.totalCents), prestationsDeServices: money(t.servicesCents), operationsMetiers: money(0), autresOperations: money(0) }
  return { toutesOperations: money(t.totalCents + t.servicesCents), prestationsDeServices: money(0), operationsMetiers: money(t.totalCents), autresOperations: money(t.servicesCents) }
}

/**
 * Whether the franchise en base holds on `day` for the turnover given; null
 * before the first version held (1 March 2025).
 */
export function franchiseLawOn(day: string, activity: FranchiseActivity, previousYear: PeriodTurnover, currentYear: PeriodTurnover, activityStart?: string): FranchiseLaw | null {
  const facts = {
    dateAppreciationIn: date(day),
    territoireIn: true,
    renonciationIn: false,
    chiffreAffairesAnneePrecedenteIn: turnoverOf(activity, previousYear),
    chiffreAffairesAnneeEnCoursIn: turnoverOf(activity, currentYear),
    debutActiviteIn: activityStart === undefined ? absent : present(date(activityStart)),
  }
  const pair = (p: { anneeCivilePrecedente: bigint; anneeEnCours: bigint }): CeilingPair => ({ previousCents: cents(p.anneeCivilePrecedente), currentCents: cents(p.anneeEnCours) })
  // LAW-IN-KLEDG: the franchise en base, CGI art. 293 B until 2026-12-31, CIBS art. L233-3 (ceilings of L233-9 and L233-10, exonération dérogatoire of L233-21) from 2027-01-01
  const cibs = textInForce(CibsL2333, day)
  if (cibs) {
    const r = CibsL2333.entrepriseFranchisee({ ...facts, activiteIn: activity === 'general' ? CibsL2333.Activite.Generale(UNIT) : CibsL2333.Activite.AvocatAuteurArtisteInterprete(UNIT) })
    const waived = CibsL23321.operationFranchisee({ dateAppreciationIn: date(day), soumiseALaFranchiseFrancaiseIn: r.franchisee }).exonerationDerogatoire
    const sources = [
      linked('CIBS, art. L233-3', cibs.text),
      linked('CIBS, art. L233-9', textInForce(CibsL2339, day)?.text),
      linked('CIBS, art. L233-10', textInForce(CibsL23310, day)?.text),
      linked('CIBS, art. L233-21', textInForce(CibsL23321, day)?.text),
    ]
    return { exceededPreviousYear: r.depassementAnneePrecedente, exceededCurrentYear: r.depassementAnneeEnCours, main: pair(r.plafondPrincipal), secondary: pair(r.plafondSecondaire), vatPaymentWaived: waived, sources }
  }
  const cgi = textInForce(Cgi293B, day)
  if (!cgi) return null
  const r = Cgi293B.entrepriseFranchisee({ ...facts, activiteIn: activity === 'general' ? Cgi293B.Activite.Generale(UNIT) : Cgi293B.Activite.AvocatAuteurArtisteInterprete(UNIT) })
  return { exceededPreviousYear: r.depassementAnneePrecedente, exceededCurrentYear: r.depassementAnneeEnCours, main: pair(r.plafondPrincipal), secondary: pair(r.plafondSecondaire), vatPaymentWaived: r.dispenseDuPaiement, sources: [linked('CGI, art. 293 B, I, I bis et II', cgi.text)] }
}

const ZERO_TURNOVER: PeriodTurnover = { totalCents: 0, servicesCents: 0 }

/**
 * The ceilings in force on `day` (CGI art. 293 B until 2026, CIBS art.
 * L233-9 and L233-10 from 2027); null before the first version held (1
 * March 2025).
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
  const facts = { dateAppreciationIn: date(asOf), anneeIn: integer(year), debutActiviteIn: date(activityStart), plafondIn: money(ceilingCents) }
  // LAW-IN-KLEDG: the ceiling of the first year, CGI art. 293 D, III until 2026-12-31, CIBS art. L233-13 from 2027-01-01
  if (textInForce(CibsL23313, asOf)) return cents(CibsL23313.plafondAjuste(facts).plafondAjuste)
  if (!textInForce(Cgi293D, asOf)) throw new Error(`No prorata of the franchise ceilings held for ${year}`)
  return cents(Cgi293D.plafondAjuste(facts).plafondAjuste)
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
 * ceiling is that of CIBS art. L233-14 (`Cibs_l233_14.montantsDeReference`),
 * from the national operations and those of the other member states of the
 * day; in 2025 and 2026 the turnover realised in France of CGI art. 293 D,
 * I (`Cgi_293_d.chiffreAffairesDeReference`). Before 2025 (a wording the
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
    const on = date(d.day)
    // LAW-IN-KLEDG: the turnover compared with the French ceiling, CGI art. 293 D, I (versions of 2025) until 2026-12-31, CIBS art. L233-14 from 2027-01-01
    if (textInForce(CibsL23314, d.day)) {
      const law = CibsL23314.montantsDeReference({ dateAppreciationIn: on, operationsTerritoiresNationauxIn: money(nationalCents), operationsAutresEtatsMembresIn: money(otherMemberStatesCents) })
      return { day: d.day, totalCents: cents(law.montantPlafondFrancais), servicesCents }
    }
    // 2025 and 2026: the turnover realised in France of CGI art. 293 D, I. The books do not split the five categories
    // of I, B, which all count alike, so the national operations go in as one amount (taxables); the disposals of
    // capital goods (775) are not in class 70. The 2008 wording has no such rule
    const cgi = textInForce(Cgi293D, d.day)?.version
    if (cgi !== 'Cgi293d2025_01_01' && cgi !== 'Cgi293d2025_03_01') return { day: d.day, totalCents: nationalCents, servicesCents }
    const zero = money(0)
    const law = Cgi293D.chiffreAffairesDeReference({
      dateAppreciationIn: on,
      operationsIn: { taxables: money(nationalCents), exonereesAvecDeduction: zero, exonerees262_263: zero, exonerees262Ter: zero, immobilieresFinancieres: zero, cessionsBiensInvestissement: zero },
      chiffreAffairesAutresEtatsMembresIn: money(otherMemberStatesCents),
    })
    return { day: d.day, totalCents: cents(law.chiffreAffairesFrance), servicesCents }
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
  // Whether a ceiling is passed: the franchise rule of the day decides (CGI 293 B, I and II; CIBS L233-3), with the
  // ceilings adjusted in the year the activity started and the year after (CGI art. 293 D, III; CIBS art. L233-13)
  const activityStart = input.activityStart && Number(input.activityStart.slice(0, 4)) >= year - 1 ? input.activityStart : undefined
  const lawOn = (day: string, previousYear: PeriodTurnover, currentYear: PeriodTurnover) => franchiseLawOn(day, input.activity, previousYear, currentYear, activityStart)

  const previous: CeilingStatus[] = (['total', 'services'] as const).map((kind) => {
    const ceilingCents = proratedCeiling(ceilingsPrevious[kind].previousCents, year - 1, input.activityStart)
    const turnoverCents = kind === 'total' ? input.previousYear.totalCents : input.previousYear.servicesCents
    return { kind, ceilingCents, turnoverCents, exceeded: turnoverCents > ceilingCents }
  })
  const previousLaw = lawOn(`${year}-01-01`, input.previousYear, ZERO_TURNOVER)
  const previousExceeded = previousLaw ? previousLaw.exceededPreviousYear : previous.some((c) => c.exceeded)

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
    if (crossedOn !== null) continue
    const law = lawOn(d.day, ZERO_TURNOVER, { totalCents: total, servicesCents: services })
    if (law ? law.exceededCurrentYear : total > ceilingTotal || services > ceilingServices) crossedOn = d.day
  }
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
      endsOn: crossedOn,
      previous,
      current,
      sources,
      message: `Plafond de la franchise en base dépassé le ${formatIsoDateFr(crossedOn as string)} (${label(over.kind)} ${year} : ${formatCentsFr(over.turnoverCents)} pour un plafond de ${formatCentsFr(over.ceilingCents)}) : la TVA est due sur les opérations à compter de cette date (${legalEnd}). Changez le régime de TVA de la société à cette date.`,
    }
  }
  return { year, activity: input.activity, status: 'ok', endsOn: null, previous, current, sources, message: null }
}
