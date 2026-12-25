/**
 * Late obligations of a company (docs/obligations-en-retard.md): which
 * deadlines of the calendar were missed or met late, what each one costs
 * today and later (interest, surcharges, fines, with their stage and the
 * day the next one starts), what the administration does next, the
 * reassessment limit, what the président can ask (remission, transaction,
 * droit à l'erreur, réclamation and its deadline) and what the président
 * risks personally.
 *
 * Invariants:
 * - a deadline is late when its filing or its payment is missing after the
 *   day it was due (the online extension included), or was made after it;
 * - every figure, stage, rate and day comes from ./law.ts (@kledg/law); a
 *   case the library holds no rule for is a notice naming the article,
 *   never a figure, and the totals say they are incomplete;
 * - what Kledg does not know (the URSSAF contributions of a month not
 *   computed, the headcount of the DSN) is said, never guessed: the line
 *   asks for the amount, or gives a minimum and says so;
 * - Kledg never files, pays or sends: actions say where the user does it,
 *   letters are drafts the user downloads.
 *
 * Pure and client-safe: the loader (load-late-obligations.service.ts) and
 * the MCP tool call it with what the tracker and the payroll hold.
 */

import type { ApprovalDeadlineForm } from '@/lib/approval/approval-deadline'
import type { DeclarationKind, TrackedDeadline } from '@/lib/declarations/status'
import { electronicMeansOf } from '@/lib/declarations/electronic-means'
import { existenceStartOf } from '@/lib/deadlines/engine'
import { addIsoDays, formatIsoDateFr, isoDateToUtc, lastDayOfMonth } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { cfeAcompteDueSince } from '@/lib/local-taxes/cfe'
import { provisionalCfeRollDate } from '@/lib/local-taxes/law-missing'
import {
  accountsApprovalDeadline,
  accountsFilingSanction,
  claimDeadline,
  directorTaxLiability,
  dsnLatePenalty,
  inaccuracySurcharge,
  lateDocumentFine,
  lateFilingSurcharge,
  lateInterest,
  latePaymentSurcharge,
  missingStatementFine,
  notComputedOf,
  officialAssessment,
  penaltyRemission,
  reassessmentLimit,
  rightToError,
  socialLateSurcharge,
  socialSurchargeRemission,
  taxFraudOffence,
  undeclaredSumsFine,
  vatFormalityFine,
  type LawResult,
} from './law'
import { IMPOTS_PRO, regimeOf, URSSAF_COUNTER, type Counter, type PenaltyRegime, type RegimeOf } from './regimes'
import { lettersFor, type CompanyLetterhead, type Letter } from './letters'
import type { TextSource } from '@/lib/law/text-source'

export type LateState = 'not-filed' | 'filed-late' | 'not-paid' | 'paid-late'

const STATE_LABELS: Record<LateState, string> = {
  'not-filed': 'Non déposée',
  'filed-late': 'Déposée en retard',
  'not-paid': 'Non payée',
  'paid-late': 'Payée en retard',
}

/** What a line, step or action owes to @kledg/law: the rule and its sources, or why it gives nothing. */
export interface LawStatus {
  available: boolean
  /** The function of @kledg/law, null for a sanction it does not hold. */
  rule: string | null
  text: string
  sources: TextSource[]
  /** no-rule: the library holds no rule for this case; unmapped: no function of the library for this sanction. */
  reason: 'no-rule' | 'unmapped' | null
}

export type RiskKind = 'interest' | 'filing-surcharge' | 'payment-surcharge' | 'fine' | 'electronic-surcharge' | 'social-surcharge' | 'dsn-penalty' | 'sanction'

export interface RiskLine {
  kind: RiskKind
  label: string
  /** The amount at the day of the assessment; null when the law or the amount due is missing. */
  amountCents: number | null
  /** The amount is a ceiling ("jusqu'à"), not what is due. */
  ceiling?: boolean
  /** The amount is a floor: a fact Kledg does not know may raise it (the headcount of the DSN). */
  minimum?: boolean
  /** The text sets no sum for this line: it informs, it does not count as missing. */
  noAmount?: boolean
  /** The amount due is not recorded, so the line cannot be computed. */
  needsAmount?: boolean
  /** The stage the law gives today ("10 %, déposée sans mise en demeure", "0,20 % par mois, 2 mois"). */
  stage?: string
  detail?: string
  /** The next day the amount grows if nothing is done, with the amount from then (open obligations). */
  nextIncrease?: { date: string; amountCents: number } | null
  law: LawStatus
}

export interface RiskAt {
  date: string
  lines: RiskLine[]
  /** Sum of the lines that have an amount (ceilings left out). */
  knownCents: number
  /** Every line has an exact amount: the total is the whole risk. */
  complete: boolean
}

export interface ProcedureStep {
  code: 'formal-notice' | 'official-assessment' | 'recovery' | 'reassessment' | 'injunction' | 'extension'
  title: string
  detail: string
  date: string | null
  done: boolean
  law: LawStatus | null
}

export interface LateAction {
  code: 'file' | 'pay' | 'regularise' | 'correct' | 'record-notice' | 'payment-plan' | 'remission' | 'contest'
  title: string
  detail: string
  /** The day to act by, when the law gives one. */
  deadline: string | null
  counter: Counter | null
  letter: Letter['kind'] | null
  law: LawStatus | null
}

/** What the président risks personally: the director's liability (LPF L267) and, as information, the tax fraud offence (CGI 1741). */
export interface Exposure {
  code: 'director-liability' | 'tax-fraud'
  title: string
  detail: string
  /** The conditions the court checks (director-liability). */
  conditions: string[]
  /** The highest fine the text sets (tax-fraud). */
  maxFineCents: number | null
  law: LawStatus
}

/** What a remission request can obtain, as the law says (the letters word it). */
export interface RemissionBasis {
  social: boolean
  /** Tax: remise gracieuse once the penalties are final; social: remission admissible (contributions paid). */
  graciousRemissionPossible: boolean
  /** Tax: transaction while the penalties are not final. */
  transactionPossible: boolean
  /** Social: the complementary surcharge can be remitted too (paid within 30 days). */
  complementaryRemissionPossible: boolean
  /** Social: the text allows a total remission. */
  fullRemission: boolean
  sources: TextSource[]
}

/** What Kledg knows of the contributions and headcount of a DSN month (lib/payroll), for the social lines. */
export interface SocialFacts {
  /** Employees declared that month (payslips computed in Kledg); null: not known. */
  employees: number | null
  /** URSSAF contributions of the month (employer and employee parts of the payslips); null: not computed. */
  contributionsCents: number | null
}

/** What the loader adds to the tracker: the company's form for the approval, its fiscal years, the payroll of the DSN months. */
export interface LateContext {
  approvalForm?: ApprovalDeadlineForm | null
  fiscalYears?: ReadonlyArray<{ startDate: string; endDate: string }>
  /** By deadline id of a DSN ("dsn:2026-11"). */
  social?: Readonly<Record<string, SocialFacts>>
  /**
   * The CFE avis entered on the Impôts locaux page, by year: the day its roll
   * was put into collection, and the balance and acompte it asks (lib/local-taxes
   * cfeSchedule), the amounts due when the tracker holds none; null: not known.
   */
  cfe?: Readonly<Record<number, { rollCollectionDate: string | null; balanceCents?: number | null; acompteCents?: number | null }>>
  /**
   * The sums a DAS2 or an IFU declares, read in Kledg, by deadline id
   * ("das2:2026", "dividendes-ifu:2026"): the fees of the beneficiaries to
   * declare (lib/fees-return), the dividends paid in the year (lib/dividends).
   * The amount the fine of CGI 1736, I is reckoned on when the tracker holds none.
   */
  thirdParty?: Readonly<Record<string, { declaredCents: number; from: ThirdPartySums }>>
}

/** Where the sums of a DAS2 or an IFU come from: the fees paid, the dividends paid. */
export type ThirdPartySums = 'fees' | 'dividends'

/** What CGI 1731 B counts the late payment of a CFE from: the roll of the balance, or the instalment of June. */
export type CfePaymentFacts = { rollCollectionDate: string; estimated: boolean } | { instalmentDueSince: string }

export interface LateObligation {
  deadlineId: string
  label: string
  form: string
  ruleId: string
  category: string
  /** The day after which the deadline is late (the online extension included). */
  dueDate: string
  legalDate: string
  kind: DeclarationKind
  states: LateState[]
  stateLabel: string
  filedOn: string | null
  paidOn: string | null
  amountCents: number | null
  formalNoticeReceivedOn: string | null
  /** Days late: up to the filing or payment, or to today while something is missing. */
  daysLate: number
  /** Something is still to file or to pay. */
  open: boolean
  regime: PenaltyRegime
  counter: Counter
  /** A mise en demeure to file changes the stage: the page offers to record one. */
  canRecordNotice: boolean
  risk: RiskAt
  /** The risk at later days if nothing is done (open obligations only). */
  projection: RiskAt[]
  steps: ProcedureStep[]
  nextStep: ProcedureStep | null
  actions: LateAction[]
  exposure: Exposure[]
  remission: RemissionBasis | null
  letters: Letter[]
}

export interface LateObligationsSummary {
  count: number
  open: number
  knownCents: number
  complete: boolean
  /** The cases @kledg/law gives no rule for, with their article: shown as not computed by Kledg. */
  notComputed: Array<{ rule: string; text: string }>
}

/** Days after today the projection looks at. */
export const PROJECTION_DAYS = [30, 90, 180] as const

/** How far the next increase of a line is looked for. */
const NEXT_INCREASE_HORIZON = 400

const daysBetween = (from: string, to: string) => Math.round((isoDateToUtc(to).getTime() - isoDateToUtc(from).getTime()) / 86_400_000)
const percent = (n: number) => `${String(n).replace('.', ',')}\u00a0%`
const bpPercent = (bp: number) => percent(Math.round(bp) / 100)

export function statusOf(result: LawResult<unknown>): LawStatus {
  if (result.available) return { available: true, rule: result.rule, text: result.sources.map((s) => s.label).join(', '), sources: result.sources, reason: null }
  return { available: false, rule: result.rule, text: result.text, sources: [], reason: result.reason }
}

/** The statuses of several results as one: available when all are, the sources of all. */
export function statusOfAll(results: ReadonlyArray<LawResult<unknown>>): LawStatus {
  const missing = results.find((r) => !r.available)
  if (missing) return statusOf(missing)
  const sources = results.flatMap((r) => (r.available ? r.sources : [])).filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  return { available: true, rule: [...new Set(results.map((r) => r.rule))].join(', '), text: sources.map((s) => s.label).join(', '), sources, reason: null }
}

export const unmapped = (text: string): LawStatus => ({ available: false, rule: null, text, sources: [], reason: 'unmapped' })

/**
 * The first day after `from` the amount `at` gives grows, and the amount
 * from then; null when it does not grow within the horizon. The amounts of
 * these rules never decrease with time, so a search by halves finds it.
 */
export function nextIncreaseOf(from: string, at: (day: string) => number | null, horizon = NEXT_INCREASE_HORIZON): { date: string; amountCents: number } | null {
  const now = at(from)
  if (now === null) return null
  const far = at(addIsoDays(from, horizon))
  if (far === null || far <= now) return null
  let lo = 0
  let hi = horizon
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    const value = at(addIsoDays(from, mid))
    if (value !== null && value > now) hi = mid
    else lo = mid
  }
  const date = addIsoDays(from, hi)
  return { date, amountCents: at(date) as number }
}

/** The facts of a late deadline, before any law. */
export interface LateFacts {
  deadline: Pick<TrackedDeadline, 'id' | 'label' | 'form' | 'ruleId' | 'category' | 'date' | 'legalDate' | 'period'>
  kind: DeclarationKind
  dueDate: string
  states: LateState[]
  filedOn: string | null
  paidOn: string | null
  amountCents: number | null
  formalNoticeReceivedOn: string | null
  filingMethod: 'online' | 'edi' | 'other' | null
  paymentMethod: 'online' | 'debit' | 'other' | null
  /** The DSN month as the payroll knows it (social regime). */
  social?: SocialFacts & { contributionsFrom: 'tracker' | 'payroll' | null }
  approvalForm?: ApprovalDeadlineForm | null
  /** The closing of the fiscal year the period falls in, when it is not 31 December (VAT reassessment, LPF L176). */
  fiscalYearEnd?: string | null
  /** A payment of CFE (rules cfe and cfe-acompte): the roll or the instalment of CGI 1731 B; null when the year gives none. */
  cfe?: CfePaymentFacts | null
  /** A DAS2 or an IFU whose sums were read in Kledg, not entered in the tracker. */
  amountFrom?: ThirdPartySums
}

/**
 * The first day a late obligation is looked for: the first fiscal year in
 * Kledg (deadlines before it are of periods Kledg does not hold), or the
 * day the company started to exist when later, by the rule of the deadline
 * calendar (existenceStartOf, lib/deadlines/engine.ts), which also drops
 * the periods ended before that day.
 */
export function lateObligationsFrom(context: { company: { foundationDate?: string | null }; fiscalYears: ReadonlyArray<{ startDate: string }> }, today: string): string {
  const days = [context.fiscalYears[0]?.startDate ?? today, existenceStartOf(context) ?? ''].filter(Boolean).sort()
  return days[days.length - 1]
}

/** The period a deadline is for: its own period, else the period its key names ("2026-10", "2026", "2025-12-31"), else the day the text sets. */
export function periodEndOf(f: Pick<LateFacts, 'deadline'>): string {
  if (f.deadline.period?.end) return f.deadline.period.end
  const key = f.deadline.id.slice(f.deadline.id.indexOf(':') + 1)
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return key
  const month = /^(\d{4})-(\d{2})$/.exec(key)
  if (month) return `${key}-${String(lastDayOfMonth(Number(month[1]), Number(month[2]))).padStart(2, '0')}`
  if (/^\d{4}$/.test(key)) return `${key}-12-31`
  return f.deadline.legalDate
}

/** The day reassessmentLimit counts from: for a withholding the day its sums were due to the Trésor (BOI-CF-PGR-10-20, § 270: the year of their exigibility), else the period of the deadline. */
function reassessedPeriodOf(f: Pick<LateFacts, 'deadline'>, regime: RegimeOf): string {
  return regime.tax === 'withholding' ? f.deadline.legalDate : periodEndOf(f)
}

/**
 * The deadlines of the tracker that are late on `today`: past due with the
 * filing or payment it asks missing, or made after the day. Deadlines not
 * due, and rules that are not obligations (regimeOf null), are left out.
 */
export function lateFactsOf(tracked: readonly TrackedDeadline[], today: string, context: LateContext = {}): LateFacts[] {
  const out: LateFacts[] = []
  for (const d of tracked) {
    const s = d.status
    const regime = regimeOf(d.ruleId)
    if (s.notDue || !regime) continue
    const due = s.lateAfter
    const files = s.kind !== 'pay'
    const pays = s.kind !== 'file'
    // A return of a nil amount asks no payment (status.ts reads it the same way).
    const nothingToPay = s.kind === 'file-and-pay' && s.amountCents === 0
    const states: LateState[] = []
    if (files && !s.filedOn && today > due) states.push('not-filed')
    if (files && s.filedOn && s.filedOn > due) states.push('filed-late')
    if (pays && !nothingToPay && !s.paidOn && today > due) states.push('not-paid')
    if (pays && s.paidOn && s.paidOn > due) states.push('paid-late')
    if (states.length === 0) continue
    const facts: LateFacts = {
      deadline: d,
      kind: s.kind,
      dueDate: due,
      states,
      filedOn: s.filedOn,
      paidOn: s.paidOn,
      amountCents: s.amountCents,
      formalNoticeReceivedOn: s.record?.formalNoticeReceivedOn ?? null,
      filingMethod: s.record?.filingMethod ?? null,
      paymentMethod: s.record?.paymentMethod ?? null,
    }
    if (regime.regime === 'social') {
      const payroll = context.social?.[d.id]
      const contributionsFrom = s.amountCents !== null ? 'tracker' : payroll?.contributionsCents != null ? 'payroll' : null
      facts.social = { employees: payroll?.employees ?? null, contributionsCents: s.amountCents ?? payroll?.contributionsCents ?? null, contributionsFrom }
    }
    if (regime.regime === 'accounts-approval') facts.approvalForm = context.approvalForm ?? null
    if (regime.regime === 'tax-payment' && regime.tax === 'cfe') {
      const year = Number(periodEndOf(facts).slice(0, 4))
      facts.cfe = cfePaymentFactsOf(d.ruleId, year, context)
      const avis = context.cfe?.[year]
      if (facts.amountCents === null && avis) facts.amountCents = (d.ruleId === 'cfe-acompte' ? avis.acompteCents : avis.balanceCents) ?? null
    }
    if (regime.regime === 'third-party-return' && facts.amountCents === null) {
      const read = context.thirdParty?.[d.id]
      if (read) {
        facts.amountCents = read.declaredCents
        facts.amountFrom = read.from
      }
    }
    if (regime.tax === 'vat' && context.fiscalYears) {
      const end = periodEndOf(facts)
      const fy = context.fiscalYears.find((y) => y.startDate <= end && end <= y.endDate)
      facts.fiscalYearEnd = fy && !fy.endDate.endsWith('-12-31') ? fy.endDate : null
    }
    out.push(facts)
  }
  return out
}

/**
 * The facts of CGI 1731 B for a CFE payment of `year`: the acompte of June
 * from the day it became due (cfeAcompteDueSince); the balance from the day
 * its roll was put into collection, read on the avis entered, else the
 * usual roll of 31 October, said to be an estimate.
 */
export function cfePaymentFactsOf(ruleId: string, year: number, context: LateContext): CfePaymentFacts | null {
  if (ruleId === 'cfe-acompte') {
    const dueSince = cfeAcompteDueSince(year)
    return dueSince ? { instalmentDueSince: dueSince } : null
  }
  const entered = context.cfe?.[year]?.rollCollectionDate ?? null
  return { rollCollectionDate: entered ?? provisionalCfeRollDate(year), estimated: entered === null }
}

const isOpen = (f: LateFacts) => f.states.includes('not-filed') || f.states.includes('not-paid')
const filingLate = (f: LateFacts) => f.states.includes('not-filed') || f.states.includes('filed-late')
const paymentLate = (f: LateFacts) => f.states.includes('not-paid') || f.states.includes('paid-late')

/** The day the contributions of a DSN month were paid: the one recorded, else the filing of the DSN (they are paid with it). */
const socialPaidOn = (f: LateFacts) => f.paidOn ?? f.filedOn

/** The day of the closing of the exercice an approval is for. */
const closingOf = (f: LateFacts) => periodEndOf(f)

const FILING_STAGES: Record<string, string> = {
  'on-time': 'déposée à temps',
  late: 'dépôt tardif',
  'late-after-notice': 'dépôt après le délai de la mise en demeure',
  'hidden-activity': 'activité occulte',
}

/** The lines of the risk of one late deadline on `asOf`, nothing being done before then for what is still open. */
export function riskLinesAt(f: LateFacts, regime: RegimeOf, asOf: string, options: { withNext?: boolean } = {}): RiskLine[] {
  const lines: RiskLine[] = []
  const base = f.amountCents
  const needsAmount = base === null
  const open = isOpen(f)
  const next = (at: (day: string) => number | null) => (options.withNext && open ? nextIncreaseOf(asOf, at) : undefined)
  const amountOr = <T>(law: LawResult<T>, pick: (v: T) => number): number | null => (law.available && !needsAmount ? pick(law.value) : null)
  const upTo = (day: string | null, at: string) => (day && day <= at ? day : null)
  const paidOn = upTo(f.paidOn, asOf)
  const filedOn = upTo(f.filedOn, asOf)

  const interest = () => {
    const at = (day: string) => lateInterest({ asOf: day, dueDate: f.dueDate, paidOn: upTo(f.paidOn, day), baseCents: base ?? 0, correction: 'none' })
    const law = at(asOf)
    lines.push({
      kind: 'interest',
      label: 'Intérêt de retard',
      amountCents: amountOr(law, (v) => v.interestCents),
      needsAmount,
      stage: law.available ? `${bpPercent(law.value.monthlyRateBp)} par mois, ${law.value.months} mois` : undefined,
      detail: law.available ? (law.value.months > 0 ? `Compté du ${formatIsoDateFr(law.value.countFrom)} au ${formatIsoDateFr(law.value.countTo)}.` : `L’intérêt court à partir du ${formatIsoDateFr(law.value.countFrom)}.`) : undefined,
      nextIncrease: needsAmount ? undefined : next((day) => {
        const r = at(day)
        return r.available ? r.value.interestCents : null
      }),
      law: statusOf(law),
    })
  }

  const paymentSurcharge = () => {
    const cfe = f.cfe ?? null
    const cfeInput = cfe === null ? {} : 'instalmentDueSince' in cfe ? { instalment: { dueSince: cfe.instalmentDueSince } } : { rollCollectionDate: cfe.rollCollectionDate, currentYearTax: true }
    const law = latePaymentSurcharge({ asOf, tax: regime.tax ?? 'is', dueDate: f.dueDate, paidOn, unpaidCents: base ?? 0, ...cfeInput })
    let detail: string | undefined
    const lastDay = law.available ? law.value.lastDayWithoutSurcharge : null
    if (lastDay && cfe) {
      detail =
        'instalmentDueSince' in cfe
          ? `Sans majoration jusqu’au ${formatIsoDateFr(lastDay)}, le 15 du mois qui suit celui où l’acompte est devenu exigible (${formatIsoDateFr(cfe.instalmentDueSince)}).`
          : `Sans majoration jusqu’au ${formatIsoDateFr(lastDay)}, d’après la mise en recouvrement du rôle le ${formatIsoDateFr(cfe.rollCollectionDate)}${cfe.estimated ? '\u00a0: date estimée, saisissez la date de l’avis sur la page Impôts locaux' : ''}.`
    }
    lines.push({ kind: 'payment-surcharge', label: 'Majoration pour paiement tardif', amountCents: amountOr(law, (v) => v.surchargeCents), needsAmount, stage: law.available ? percent(law.value.ratePercent) : undefined, detail, law: statusOf(law) })
  }

  switch (regime.regime) {
    case 'tax-return': {
      if (filingLate(f)) {
        const at = (day: string) => lateFilingSurcharge({ asOf: day, dueDate: f.dueDate, filedOn: upTo(f.filedOn, day), formalNoticeReceivedOn: f.formalNoticeReceivedOn, dutiesCents: base ?? 0 })
        const law = at(asOf)
        let detail: string | undefined
        if (law.available && law.value.stage === 'late') {
          detail = law.value.noticeDeadline
            ? `Déposez au plus tard le ${formatIsoDateFr(law.value.noticeDeadline)}, dernier jour du délai de la mise en demeure\u00a0: passé ce jour, la majoration augmente.`
            : 'Sans dépôt dans le délai d’une mise en demeure, la majoration augmente.'
        }
        lines.push({
          kind: 'filing-surcharge',
          label: 'Majoration pour dépôt tardif',
          amountCents: amountOr(law, (v) => v.surchargeCents),
          needsAmount,
          stage: law.available ? `${percent(law.value.ratePercent)}, ${FILING_STAGES[law.value.stage] ?? law.value.stage}` : undefined,
          detail,
          nextIncrease: needsAmount || !filingLate(f) || f.filedOn ? undefined : next((day) => {
            const r = at(day)
            return r.available ? r.value.surchargeCents : null
          }),
          law: statusOf(law),
        })
      } else if (paymentLate(f)) {
        // CGI 1731, 2: the payment surcharge is for a return filed in time and paid late (a late return carries the filing surcharge).
        paymentSurcharge()
      }
      // Interest runs on the duties of a return that carries its payment; a return without payment (liasse) has its own payment deadline.
      if (f.kind !== 'file') interest()
      break
    }
    case 'tax-payment': {
      paymentSurcharge()
      // A CFE is a tax of a roll: its late payment carries the surcharge of CGI 1731 B, which the article sets for the
      // sums of the roll; the intérêt de retard of CGI 1727 (sums the company declares and pays itself) is not added (GAPS 229).
      if (regime.tax !== 'cfe') interest()
      break
    }
    case 'tax-document': {
      const law = lateDocumentFine({ asOf: f.dueDate, document: regime.document ?? 'ordinary', notFiled: true, omissions: 0, firstOffenceRepaired: false })
      lines.push({ kind: 'fine', label: 'Amende pour document non déposé à temps', amountCents: law.available ? law.value.fineCents : null, law: statusOf(law) })
      break
    }
    case 'statement-1763': {
      const law = missingStatementFine({ asOf: f.deadline.legalDate, document: regime.statement ?? 'expenses-statement', omittedCents: base ?? 0, firstOffence: false, ...(filedOn ? { repairedOn: filedOn } : {}) })
      lines.push({ kind: 'fine', label: 'Amende sur les sommes non déclarées', amountCents: amountOr(law, (v) => v.fineCents), needsAmount, law: statusOf(law) })
      break
    }
    case 'vat-statement': {
      const law = vatFormalityFine({ asOf: f.deadline.legalDate, breach: 'statementLate' })
      if (!law.available || law.value.provided) lines.push({ kind: 'fine', label: 'Amende pour état récapitulatif tardif', amountCents: law.available ? law.value.fineCents : null, law: statusOf(law) })
      if (f.formalNoticeReceivedOn && !filedOn) {
        const after = vatFormalityFine({ asOf: f.deadline.legalDate, breach: 'statementLate', formalNoticeIgnored: true })
        lines.push({
          kind: 'fine',
          label: 'Amende si l’état n’est pas déposé dans le délai de la mise en demeure',
          amountCents: after.available ? after.value.fineCents : null,
          ceiling: true,
          law: statusOf(after),
        })
      }
      break
    }
    case 'accounts-filing': {
      const law = accountsFilingSanction({ asOf, filingMissing: !filedOn })
      if (!law.available || law.value.fifthClassContravention) {
        lines.push({ kind: 'sanction', label: 'Amende pénale (contravention de 5e classe)', amountCents: law.available ? law.value.maximumFineCents : null, ceiling: true, law: statusOf(law) })
      }
      break
    }
    case 'accounts-approval': {
      const law = accountsApprovalDeadline({ form: f.approvalForm ?? 'SASU', closing: closingOf(f) })
      const filing = accountsFilingSanction({ asOf, filingMissing: true })
      let detail = 'Kledg ne connaît pas la date limite fixée par les statuts.'
      if (law.available && law.value.approvalBy) {
        detail = `Les comptes devaient être approuvés au plus tard le ${formatIsoDateFr(law.value.approvalBy)}. ${law.value.extensionPossible ? 'Le président du tribunal peut prolonger ce délai, sur demande faite avant son expiration.' : 'Ce délai ne peut pas être prolongé par le tribunal pour cette forme de société.'}`
      }
      if (filing.available && filing.value.fifthClassContravention) detail += ` Tant que les comptes ne sont pas approuvés, ils ne peuvent pas être déposés au greffe\u00a0: ce défaut de dépôt est puni d’une amende jusqu’à ${formatCentsFr(filing.value.maximumFineCents)}.`
      lines.push({ kind: 'sanction', label: 'Approbation des comptes hors délai', amountCents: null, noAmount: law.available, detail, law: statusOfAll([law, filing]) })
      break
    }
    case 'social': {
      if (f.deadline.ruleId !== 'dsn') {
        lines.push({ kind: 'sanction', label: 'Pénalité pour signalement tardif', amountCents: null, law: unmapped('CSS, art. R243-12 (signalement d’évènement, non chiffré par Kledg)') })
        break
      }
      const social = f.social ?? { employees: null, contributionsCents: null, contributionsFrom: null }
      const contributions = social.contributionsCents
      const paid = (day: string) => upTo(socialPaidOn(f), day)
      const at = (day: string) => socialLateSurcharge({ asOf: day, dueDate: f.dueDate, paidOn: paid(day), contributionsCents: contributions ?? 0 })
      const law = at(asOf)
      const from =
        social.contributionsFrom === 'payroll'
          ? 'Cotisations Urssaf des bulletins du mois calculés dans Kledg.'
          : social.contributionsFrom === 'tracker'
            ? 'Cotisations indiquées dans le suivi des échéances.'
            : 'Kledg ne connaît pas les cotisations de ce mois\u00a0: calculez la paie, ou indiquez le montant dans le suivi des échéances.'
      const when = f.paidOn ? '' : f.filedOn ? ' Kledg les considère payées avec la DSN, le jour de son dépôt.' : ' Kledg les considère impayées tant que la DSN n’est pas déposée.'
      lines.push({
        kind: 'social-surcharge',
        label: 'Majorations de retard des cotisations',
        amountCents: law.available && contributions !== null ? law.value.surchargeCents : null,
        needsAmount: contributions === null,
        stage: law.available ? `${bpPercent(law.value.initialRateBp)} puis ${bpPercent(law.value.monthlyRateBp)} par mois, ${law.value.months} mois` : undefined,
        detail: `${from}${when}`,
        nextIncrease:
          contributions === null || socialPaidOn(f)
            ? undefined
            : next((day) => {
                const r = at(day)
                return r.available ? r.value.surchargeCents : null
              }),
        law: statusOf(law),
      })
      if (filingLate(f)) {
        const employees = social.employees
        const dsnAt = (day: string) => dsnLatePenalty({ asOf: day, dueDate: f.dueDate, filedOn: upTo(f.filedOn, day), employees: employees ?? 1 })
        const dsn = dsnAt(asOf)
        lines.push({
          kind: 'dsn-penalty',
          label: 'Pénalité pour DSN tardive',
          amountCents: dsn.available ? dsn.value.penaltyCents : null,
          minimum: employees === null,
          stage: dsn.available ? `${dsn.value.monthsLate} mois de retard${dsn.value.capped ? ', plafonnée pour un retard court' : ''}` : undefined,
          detail:
            employees === null
              ? 'Kledg ne connaît pas l’effectif de cette DSN\u00a0: le montant est celui d’un salarié, la pénalité étant due par salarié.'
              : `${employees} salarié${employees > 1 ? 's' : ''} déclaré${employees > 1 ? 's' : ''} dans les bulletins du mois.${dsn.available && dsn.value.capped ? ' Le plafonnement ne vaut qu’une fois par année civile.' : ''}`,
          nextIncrease: f.filedOn
            ? undefined
            : next((day) => {
                const r = dsnAt(day)
                return r.available ? r.value.penaltyCents : null
              }),
          law: statusOf(dsn),
        })
      }
      break
    }
    case 'third-party-return': {
      // CGI 1736, I, 1: 50 % of the sums not declared, none for a first breach (of the year and the three before) made good before the end of the year the return was due
      const yearEnd = `${f.dueDate.slice(0, 4)}-12-31`
      const madeGood = filedOn !== null && filedOn <= yearEnd
      const stillPossible = madeGood || (filedOn === null && asOf <= yearEnd)
      const fine = (firstBreach: boolean, more: { madeGoodWithinYear?: boolean; wronglyDeclaredIneligible?: boolean } = {}) =>
        undeclaredSumsFine({ asOf: f.deadline.legalDate, undeclaredCents: base ?? 0, firstBreach, madeGoodWithinYear: madeGood, ...more })
      const law = fine(false)
      const waiver = fine(true, { madeGoodWithinYear: true })
      const parts: string[] = []
      if (needsAmount) parts.push('Indiquez dans le suivi des échéances le total des sommes à déclarer pour chiffrer l’amende.')
      else if (f.amountFrom) parts.push(f.amountFrom === 'fees' ? 'Sommes lues dans Kledg\u00a0: honoraires à déclarer, page Honoraires versés (DAS2).' : 'Sommes lues dans Kledg\u00a0: dividendes versés dans l’année, page Dividendes versés.')
      if (stillPossible && waiver.available && waiver.value.waived) {
        parts.push(
          madeGood
            ? `Pas d’amende s’il s’agit de la première infraction de l’année et des trois précédentes : la déclaration a été déposée avant le ${formatIsoDateFr(yearEnd)}.`
            : `Pas d’amende s’il s’agit de la première infraction de l’année et des trois précédentes et que la déclaration est déposée au plus tard le ${formatIsoDateFr(yearEnd)}.`,
        )
      }
      if (regime.distributions) {
        const ineligible = fine(false, { wronglyDeclaredIneligible: true })
        if (ineligible.available && ineligible.value.capCents !== null) parts.push(`Pour des revenus distribués déclarés à tort comme non éligibles à l’abattement de 40 %, l’amende est plafonnée à ${formatCentsFr(ineligible.value.capCents)} par déclaration.`)
      }
      lines.push({
        kind: 'fine',
        label: 'Amende pour sommes non déclarées',
        amountCents: amountOr(law, (v) => v.fineCents),
        needsAmount,
        ...(stillPossible && waiver.available && waiver.value.waived ? { ceiling: true } : {}),
        stage: law.available ? bpPercent(law.value.rateBp) : undefined,
        detail: parts.length > 0 ? parts.join(' ') : undefined,
        law: statusOf(law),
      })
      break
    }
    case 'other':
      lines.push({ kind: 'sanction', label: 'Sanction prévue par les textes', amountCents: null, law: unmapped(regime.unmapped ?? '') })
      break
  }

  // A return due online filed otherwise, or a tax due by télérèglement paid otherwise (CGI 1738, 1).
  const means = electronicMeansOf(f.deadline, { amountCents: f.amountCents, filingMethod: f.filingMethod, paymentMethod: f.paymentMethod })
  if (means.surcharge) {
    const sources = means.sources.filter((s) => s.label.includes('1738'))
    lines.push({
      kind: 'electronic-surcharge',
      label: means.surcharge.reason === 'filing' ? 'Majoration pour dépôt hors voie électronique' : 'Majoration pour paiement hors voie électronique',
      amountCents: means.surcharge.surchargeCents,
      law: { available: true, rule: 'electronicFilingSurcharge', text: sources.map((s) => s.label).join(', '), sources, reason: null },
    })
  }
  return lines
}

function riskAt(f: LateFacts, regime: RegimeOf, date: string, withNext = false): RiskAt {
  const lines = riskLinesAt(f, regime, date, { withNext })
  const counted = lines.filter((l) => !l.ceiling && !l.noAmount)
  return {
    date,
    lines,
    knownCents: counted.reduce((sum, l) => sum + (l.amountCents ?? 0), 0),
    complete: counted.every((l) => l.amountCents !== null && !l.minimum),
  }
}

/** Regimes where a mise en demeure to file changes the stage or opens the next step (CGI 1728, 1788 A; LPF L66 to L68; the DSN). */
const NOTICE_REGIMES: ReadonlySet<PenaltyRegime> = new Set(['tax-return', 'vat-statement', 'social'])

const TAX_REGIMES: ReadonlySet<PenaltyRegime> = new Set(['tax-return', 'tax-payment', 'tax-document', 'statement-1763', 'vat-statement', 'third-party-return'])

/** What the administration does next, in order; the first step not done is the next one. */
export function procedureOf(f: LateFacts, regime: RegimeOf, today: string): ProcedureStep[] {
  const steps: ProcedureStep[] = []
  const notFiled = f.states.includes('not-filed')
  const notPaid = f.states.includes('not-paid')
  if (regime.regime === 'tax-return' && notFiled) {
    const assessment = officialAssessment({ asOf: today, returnKind: regime.returnKind ?? 'is', dueDate: f.dueDate, filedOn: f.filedOn, formalNoticeReceivedOn: f.formalNoticeReceivedOn })
    const filing = lateFilingSurcharge({ asOf: today, dueDate: f.dueDate, filedOn: null, formalNoticeReceivedOn: f.formalNoticeReceivedOn, dutiesCents: f.amountCents ?? 0 })
    steps.push({
      code: 'formal-notice',
      title: 'Mise en demeure de déposer',
      detail: f.formalNoticeReceivedOn
        ? `Vous avez reçu une mise en demeure\u00a0: déposez la déclaration${filing.available && filing.value.noticeDeadline ? ` au plus tard le ${formatIsoDateFr(filing.value.noticeDeadline)}` : ' dans le délai qu’elle fixe'}. Passé ce délai, la majoration augmente.`
        : 'Le service des impôts vous adresse d’abord une relance, puis une mise en demeure de déposer dans un délai. Passé ce délai, la majoration augmente.',
      date: f.formalNoticeReceivedOn,
      done: f.formalNoticeReceivedOn !== null,
      law: statusOf(filing),
    })
    if (!assessment.available) {
      // LPF L66 does not name this return (CVAE, CFE, withholding as @kledg/law reads it): no taxation d'office.
      // The administration reassesses by the procédure de rectification contradictoire (LPF L55) within its reassessment limit.
      const limit = regime.tax ? reassessmentLimit({ asOf: today, tax: regime.tax, periodEnd: reassessedPeriodOf(f, regime), ...(f.fiscalYearEnd ? { fiscalYearEnd: f.fiscalYearEnd } : {}), ...(regime.withholding ? { withholding: regime.withholding } : {}) }) : null
      steps.push({
        code: 'official-assessment',
        title: 'Pas de taxation d’office',
        detail: [
          'La taxation d’office (LPF, art. L66) ne vise pas cette déclaration\u00a0: sans elle, l’administration ne peut pas fixer l’impôt d’office.',
          `Elle le rectifie par la procédure de rectification contradictoire (LPF, art. L55), où la société peut répondre avant toute imposition${limit?.available ? `, jusqu’à la fin de son délai de reprise le ${formatIsoDateFr(limit.value.lastDay)}` : ''}.`,
          'L’évaluation d’office (LPF, art. L73) ne vise que les bénéfices déclarés à l’impôt sur le revenu, et celle de l’art. L74 l’opposition à un contrôle\u00a0: aucune ne s’applique à ce retard.',
          filing.available ? `Seule la majoration pour dépôt tardif s’applique (${percent(filing.value.ratePercent)} aujourd’hui), avec l’intérêt de retard.` : 'La majoration pour dépôt tardif et l’intérêt de retard s’appliquent.',
        ].join(' '),
        date: limit?.available ? limit.value.lastDay : null,
        done: false,
        law: limit?.available ? statusOf(limit) : statusOf(assessment),
      })
    }
    let detail = 'Sans déclaration, l’administration peut fixer elle-même l’impôt dû, d’après ce qu’elle sait, et la société doit prouver que ce montant est exagéré.'
    if (assessment.available) {
      const a = assessment.value
      if (!a.formalNoticeRequired) detail += ' Pour cette déclaration, aucune mise en demeure préalable n’est exigée\u00a0: la taxation d’office est déjà possible.'
      else if (a.taxationOfficeOpen) detail += ' Le délai de la mise en demeure est passé\u00a0: la taxation d’office est possible.'
      else if (a.regularisationDeadline) detail += ` Elle n’est possible qu’après une mise en demeure restée sans réponse\u00a0: déposez au plus tard le ${formatIsoDateFr(a.regularisationDeadline)} pour l’éviter.`
      else detail += ' Elle n’est possible qu’après une mise en demeure restée sans réponse.'
    }
    if (assessment.available) steps.push({
      code: 'official-assessment',
      title: assessment.value.taxationOfficeOpen ? 'Taxation d’office possible' : 'Taxation d’office',
      detail,
      date: assessment.value.regularisationDeadline,
      done: false,
      law: statusOf(assessment),
    })
  }
  if (TAX_REGIMES.has(regime.regime) && notPaid) {
    steps.push({
      code: 'recovery',
      title: 'Recouvrement forcé',
      detail: 'Le comptable public adresse une mise en demeure de payer, puis peut saisir les sommes dues sur le compte bancaire de la société (saisie administrative à tiers détenteur).',
      date: null,
      done: false,
      law: null,
    })
  }
  if (TAX_REGIMES.has(regime.regime) && regime.tax) {
    const limit = reassessmentLimit({ asOf: today, tax: regime.tax, periodEnd: reassessedPeriodOf(f, regime), ...(f.fiscalYearEnd ? { fiscalYearEnd: f.fiscalYearEnd } : {}), ...(regime.withholding ? { withholding: regime.withholding } : {}) })
    steps.push({
      code: 'reassessment',
      title: 'Délai de reprise de l’administration',
      detail: 'Jusqu’à cette date, l’administration peut contrôler la période et rectifier l’impôt, avec intérêts et majorations. Une activité occulte allonge ce délai.',
      date: limit.available ? limit.value.lastDay : null,
      done: false,
      law: statusOf(limit),
    })
  }
  if (regime.regime === 'social' && (notPaid || notFiled)) {
    steps.push({
      code: 'recovery',
      title: 'Mise en demeure de l’URSSAF',
      detail: 'L’URSSAF adresse une mise en demeure de régulariser, puis peut délivrer une contrainte qui permet de saisir les sommes dues.',
      date: null,
      done: false,
      law: null,
    })
  }
  if (regime.regime === 'accounts-filing' && notFiled) {
    const law = accountsFilingSanction({ asOf: today, filingMissing: true })
    if (!law.available || law.value.injunctionPossible) {
      steps.push({
        code: 'injunction',
        title: 'Injonction de déposer',
        detail: 'Le président du tribunal de commerce peut enjoindre au président de la société, sous astreinte, de déposer les comptes, ou désigner un mandataire pour le faire.',
        date: null,
        done: false,
        law: statusOf(law),
      })
    }
  }
  if (regime.regime === 'accounts-approval' && notFiled) {
    const law = accountsApprovalDeadline({ form: f.approvalForm ?? 'SASU', closing: closingOf(f) })
    const possible = law.available && law.value.extensionPossible
    steps.push({
      code: 'extension',
      title: possible ? 'Prolongation du délai par le tribunal' : 'Pas de prolongation par le tribunal',
      detail: possible
        ? 'Le délai d’approbation peut être prolongé par une ordonnance du président du tribunal de commerce, demandée avant son expiration.'
        : law.available && law.value.approvalBy === null
          ? 'Le délai d’approbation est celui des statuts\u00a0: approuvez les comptes au plus tôt, puis déposez-les au greffe.'
          : `Pour cette forme de société, le délai${law.available && law.value.monthsAfterClosing ? ` de ${law.value.monthsAfterClosing} mois` : ''} ne peut pas être prolongé par le tribunal\u00a0: approuvez les comptes au plus tôt, puis déposez-les au greffe.`,
      date: law.available ? law.value.approvalBy : null,
      done: false,
      law: statusOf(law),
    })
  }
  return steps
}

/** The kind of penalty a remission would be asked for, as LPF L247 names it. */
const remissionItemOf = (regime: RegimeOf) => (regime.regime === 'tax-document' || regime.regime === 'statement-1763' || regime.regime === 'vat-statement' ? 'fine' : 'surcharge')

/**
 * The last day, from today on, a payment of the contributions still lets the
 * URSSAF remit the complementary surcharge (CSS R243-20), read from the law
 * by the payment day; null when no such day is left.
 */
function complementaryRemissionUntil(f: LateFacts, today: string): string | null {
  const possible = (paidOn: string) => {
    const r = socialSurchargeRemission({ asOf: paidOn, item: 'complementary', dueDate: f.dueDate, paidOn, contributionsPaid: true })
    return r.available && r.value.remissionPossible
  }
  if (!possible(today)) return null
  let lo = 0
  let hi = NEXT_INCREASE_HORIZON
  if (possible(addIsoDays(today, hi))) return null
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (possible(addIsoDays(today, mid))) lo = mid
    else hi = mid
  }
  return addIsoDays(today, lo)
}

/** What a remission request can obtain, from penaltyRemission or socialSurchargeRemission. */
export function remissionOf(f: LateFacts, regime: RegimeOf, today: string): { basis: RemissionBasis | null; law: LawStatus | null; detail: string } {
  if (regime.regime === 'social') {
    const paidOn = socialPaidOn(f)
    const initial = socialSurchargeRemission({ asOf: today, item: 'initial', ...(paidOn ? { dueDate: f.dueDate, paidOn } : {}), contributionsPaid: paidOn !== null })
    const complementary = socialSurchargeRemission({ asOf: today, item: 'complementary', ...(paidOn ? { dueDate: f.dueDate, paidOn } : {}), contributionsPaid: paidOn !== null })
    const law = statusOfAll([initial, complementary])
    if (!initial.available || !complementary.available) return { basis: null, law, detail: 'Vous pouvez demander à l’URSSAF une remise des majorations en expliquant les circonstances du retard.' }
    const basis: RemissionBasis = {
      social: true,
      graciousRemissionPossible: initial.value.remissionPossible,
      transactionPossible: false,
      complementaryRemissionPossible: complementary.value.remissionPossible,
      fullRemission: initial.value.fullRemission,
      sources: law.sources,
    }
    const parts = [
      initial.value.requestAdmissible
        ? `La demande de remise des majorations est recevable${initial.value.fullRemission ? ', et la remise peut être totale' : ''}.`
        : 'La demande de remise n’est recevable qu’une fois les cotisations payées, ou un échéancier signé avec l’URSSAF.',
      paidOn
        ? complementary.value.remissionPossible
          ? 'La majoration complémentaire peut aussi être remise.'
          : 'La majoration complémentaire ne peut plus être remise, les cotisations ayant été payées trop tard, sauf force majeure.'
        : complementaryRemissionUntil(f, today)
          ? `La majoration complémentaire pourra aussi être remise si les cotisations sont payées au plus tard le ${formatIsoDateFr(complementaryRemissionUntil(f, today) as string)}.`
          : 'La majoration complémentaire ne pourra plus être remise, sauf force majeure.',
      'Kledg prépare le courrier, vous l’envoyez.',
    ]
    return { basis, law, detail: parts.join(' ') }
  }
  const item = remissionItemOf(regime)
  const notFinal = penaltyRemission({ asOf: today, item, final: false })
  const final = penaltyRemission({ asOf: today, item, final: true })
  const law = statusOfAll([notFinal, final])
  if (!notFinal.available || !final.available) return { basis: null, law, detail: 'Vous pouvez demander une remise des pénalités en expliquant les circonstances du retard.' }
  const basis: RemissionBasis = {
    social: false,
    graciousRemissionPossible: final.value.graciousRemissionPossible,
    transactionPossible: notFinal.value.transactionPossible,
    complementaryRemissionPossible: false,
    fullRemission: false,
    sources: law.sources,
  }
  const parts: string[] = []
  if (basis.transactionPossible) parts.push(`Tant que les pénalités ne sont pas définitives, vous pouvez demander une transaction qui les atténue${notFinal.value.transactionClosesLitigation ? '\u00a0; une fois conclue, elle met fin à toute contestation de ces pénalités et des droits' : ''}.`)
  if (basis.graciousRemissionPossible) parts.push('Une fois les pénalités définitives et les sommes payées, vous pouvez demander leur remise gracieuse en expliquant les circonstances du retard.')
  parts.push('L’administration décide. Kledg prépare le courrier, vous l’envoyez.')
  return { basis, law, detail: parts.join(' ') }
}

/** What the président can do now, with the day to act by when the law gives one. */
export function actionsOf(f: LateFacts, regime: RegimeOf, today: string, remission = remissionOf(f, regime, today)): LateAction[] {
  const actions: LateAction[] = []
  const notFiled = f.states.includes('not-filed')
  const notPaid = f.states.includes('not-paid')
  const tax = TAX_REGIMES.has(regime.regime)
  const counter = regime.regime === 'social' && notPaid && !notFiled ? URSSAF_COUNTER : regime.counter
  const where = counter.url ? `sur ${counter.label}` : 'dans Kledg'
  const filing = regime.regime === 'tax-return' && notFiled ? lateFilingSurcharge({ asOf: today, dueDate: f.dueDate, filedOn: null, formalNoticeReceivedOn: f.formalNoticeReceivedOn, dutiesCents: f.amountCents ?? 0 }) : null

  if (notFiled) {
    actions.push({
      code: 'file',
      title: `Déposer ${f.deadline.form || 'la déclaration'} maintenant`,
      detail: `Kledg ne dépose rien\u00a0: déposez ${where}, puis indiquez la date de dépôt dans le suivi des échéances. Chaque mois de retard compte.`,
      deadline: filing?.available ? filing.value.noticeDeadline : null,
      counter: counter.url ? counter : null,
      letter: null,
      law: filing ? statusOf(filing) : null,
    })
  }
  if (notPaid) {
    actions.push({
      code: 'pay',
      title: f.amountCents !== null ? `Payer ${formatCentsFr(f.amountCents)}` : 'Payer les sommes dues',
      detail: `Kledg ne paie rien\u00a0: payez ${where}${f.amountCents === null ? ' et indiquez le montant dans le suivi des échéances pour chiffrer le risque' : ''}. L’intérêt de retard court jusqu’au paiement.`,
      deadline: null,
      counter: counter.url ? counter : null,
      letter: null,
      law: null,
    })
  }
  if (notFiled && NOTICE_REGIMES.has(regime.regime)) {
    actions.push({
      code: 'record-notice',
      title: f.formalNoticeReceivedOn ? 'Modifier la date de la mise en demeure' : 'Indiquer une mise en demeure reçue',
      detail: 'La date de réception d’une mise en demeure change la majoration et ouvre la taxation d’office\u00a0: indiquez-la pour suivre le délai.',
      deadline: null,
      counter: null,
      letter: null,
      law: null,
    })
  }
  if (tax && (notFiled || notPaid)) {
    let detail = 'Déposer et payer avant toute demande de l’administration limite les pénalités\u00a0: l’intérêt de retard s’arrête au paiement.'
    let law: LawStatus | null = null
    if (filing?.available) {
      // The stage after a mise en demeure, read from the law with a notice received today (or the one recorded).
      const noticeOn = f.formalNoticeReceivedOn ?? today
      const withNotice = lateFilingSurcharge({ asOf: today, dueDate: f.dueDate, filedOn: null, formalNoticeReceivedOn: noticeOn, dutiesCents: f.amountCents ?? 0 })
      const noticeDeadline = withNotice.available ? withNotice.value.noticeDeadline : null
      const after = noticeDeadline ? lateFilingSurcharge({ asOf: addIsoDays(noticeDeadline, 1), dueDate: f.dueDate, filedOn: null, formalNoticeReceivedOn: noticeOn, dutiesCents: f.amountCents ?? 0 }) : null
      detail = `Déposée aujourd’hui, la déclaration porte une majoration de ${percent(filing.value.ratePercent)}.`
      if (noticeDeadline && after?.available && after.value.ratePercent > filing.value.ratePercent) {
        detail += f.formalNoticeReceivedOn
          ? ` Déposée après le ${formatIsoDateFr(noticeDeadline)}, elle portera ${percent(after.value.ratePercent)}.`
          : ` Sans dépôt dans le délai d’une mise en demeure, elle passe à ${percent(after.value.ratePercent)}.`
      }
      law = statusOfAll(after ? [filing, after] : [filing])
    }
    if (regime.regime === 'tax-document') {
      const repaired = lateDocumentFine({ asOf: f.dueDate, document: regime.document ?? 'ordinary', notFiled: true, omissions: 0, firstOffenceRepaired: true })
      law = statusOf(repaired)
      if (repaired.available) {
        detail =
          repaired.value.fineCents === 0
            ? 'Pour une première infraction de l’année et des trois années précédentes, réparée spontanément ou dans les trente jours d’une demande, l’amende n’est pas due.'
            : `Même réparée, l’amende reste de ${formatCentsFr(repaired.value.fineCents)}.`
      }
    }
    actions.push({ code: 'regularise', title: 'Régulariser spontanément', detail, deadline: null, counter: null, letter: null, law })
  }
  if (regime.regime === 'tax-return' && f.filedOn) {
    // A return filed (late or in time) that proves short: corrective return, droit à l'erreur, inaccuracy surcharge (CGI 1729).
    const error = rightToError({ asOf: today, firstOffence: true, goodFaith: true, regularisedSpontaneously: true })
    const goodFaith = inaccuracySurcharge({ asOf: today, conduct: 'good-faith', dutiesCents: 0 })
    const deliberate = inaccuracySurcharge({ asOf: today, conduct: 'deliberate', dutiesCents: 0 })
    const parts = ['Si la déclaration déposée comporte une erreur, déposez une déclaration rectificative avant toute demande de l’administration.']
    if (goodFaith.available && deliberate.available) {
      parts.push(
        `De bonne foi, l’insuffisance porte une majoration de ${percent(goodFaith.value.ratePercent)} et l’intérêt de retard${error.available && error.value.interestReductionPercent > 0 ? `, réduit de ${percent(error.value.interestReductionPercent)} si vous payez les droits avec la rectification` : ''}\u00a0; un manquement délibéré porte une majoration de ${percent(deliberate.value.ratePercent)}.`,
      )
    }
    if (error.available && error.value.surchargeWaived) parts.push('Une première erreur de bonne foi régularisée spontanément n’est pas sanctionnée (droit à l’erreur).')
    actions.push({ code: 'correct', title: 'Corriger une déclaration déposée', detail: parts.join(' '), deadline: null, counter: IMPOTS_PRO, letter: null, law: statusOfAll([error, goodFaith, deliberate]) })
  }
  if ((tax || regime.regime === 'social') && (notPaid || f.amountCents || f.social?.contributionsCents)) {
    actions.push({
      code: 'payment-plan',
      title: 'Demander un délai de paiement',
      detail: `Si la trésorerie ne permet pas de payer tout de suite, demandez un échéancier ${regime.regime === 'social' ? 'à l’URSSAF' : 'au service des impôts des entreprises'} avant les poursuites. Kledg prépare le courrier, vous l’envoyez.`,
      deadline: null,
      counter: null,
      letter: 'payment-plan',
      law: null,
    })
  }
  if (tax || regime.regime === 'social') {
    actions.push({ code: 'remission', title: 'Demander une remise des pénalités', detail: remission.detail, deadline: null, counter: null, letter: 'remission', law: remission.law })
  }
  if (tax) {
    // Contesting the tax paid runs from the payment (R*196-1, b); a penalty, from the avis that puts it in recovery (a), read here for an avis received today.
    const localDirectTax = regime.tax === 'cfe'
    const paid = f.paidOn ? claimDeadline({ asOf: today, kind: 'payment', eventDate: f.paidOn, localDirectTax }) : null
    const notice = claimDeadline({ asOf: today, kind: 'assessment', eventDate: today, localDirectTax })
    const parts = ['Si une pénalité vous paraît injustifiée, adressez une réclamation au service des impôts.']
    if (notice.available && notice.value.lastDay) parts.push(`Pour une pénalité mise en recouvrement par un avis reçu aujourd’hui, le délai court jusqu’au ${formatIsoDateFr(notice.value.lastDay)}.`)
    if (paid?.available && paid.value.lastDay) parts.push(`Pour contester l’impôt payé le ${formatIsoDateFr(f.paidOn as string)}, jusqu’au ${formatIsoDateFr(paid.value.lastDay)}.`)
    const law = statusOfAll(paid ? [notice, paid] : [notice])
    actions.push({
      code: 'contest',
      title: 'Contester une pénalité',
      detail: parts.join(' '),
      deadline: (paid?.available ? paid.value.lastDay : null) ?? (notice.available ? notice.value.lastDay : null),
      counter: IMPOTS_PRO,
      letter: null,
      law,
    })
  }
  return actions
}

const DIRECTOR_CONDITIONS: Record<string, string> = {
  'fraudulent-manoeuvres-or-serious-repeated-breach': 'des manœuvres frauduleuses ou une inobservation grave et répétée des obligations fiscales',
  'recovery-made-impossible': 'qui ont rendu impossible le recouvrement des impôts et pénalités de la société',
  'not-already-liable-under-another-text': 'le président n’en est pas déjà tenu par un autre texte',
}

const COURTS: Record<string, string> = { 'tribunal-judiciaire': 'le président du tribunal judiciaire', 'tribunal-de-grande-instance': 'le président du tribunal de grande instance' }

/** What the président risks personally for a tax left unfiled or unpaid: LPF L267, and CGI 1741 as information. */
export function exposureOf(f: LateFacts, regime: RegimeOf, today: string): Exposure[] {
  const out: Exposure[] = []
  const notFiled = f.states.includes('not-filed')
  const notPaid = f.states.includes('not-paid')
  if ((regime.regime === 'tax-return' || regime.regime === 'tax-payment') && (notPaid || notFiled)) {
    const law = directorTaxLiability({ asOf: today })
    const conditions = law.available ? law.value.conditions.map((c) => DIRECTOR_CONDITIONS[c] ?? c) : []
    out.push({
      code: 'director-liability',
      title: 'Responsabilité personnelle du président',
      detail: law.available
        ? `Sur demande du comptable public, ${COURTS[law.value.court] ?? 'le juge'} peut rendre le président solidairement responsable des impôts et pénalités de la société si ces conditions sont réunies\u00a0: ${conditions.join('\u00a0; ')}. Le juge les apprécie\u00a0; un retard isolé ne suffit pas.`
        : 'Le juge peut rendre le président solidairement responsable des impôts et pénalités de la société en cas d’inobservation grave et répétée des obligations fiscales.',
      conditions,
      maxFineCents: null,
      law: statusOf(law),
    })
  }
  if (regime.regime === 'tax-return' && notFiled && f.amountCents) {
    // The whole duty of a return not filed is left out: its share of the sum due is the whole.
    const law = taxFraudOffence({ asOf: today, dutiesCents: f.amountCents, dutiesShareBp: 10_000 })
    out.push({
      code: 'tax-fraud',
      title: 'Fraude fiscale (pour information)',
      detail: law.available
        ? `Pour information seulement\u00a0: une omission volontaire de déclarer visant à dissimuler l’impôt est un délit au-delà d’un seuil fixé par le texte\u00a0; ici, les droits non déclarés ${law.value.thresholdExceeded ? 'le dépassent' : 'ne l’atteignent pas'}. Le texte prévoit jusqu’à ${law.value.maxPrisonYears} ans d’emprisonnement et ${formatCentsFr(law.value.maxFineCents)} d’amende${law.value.fineUpToTwiceProceeds ? ', ou le double du produit tiré de l’infraction' : ''}. Seul le juge apprécie l’intention frauduleuse\u00a0; un retard de bonne foi n’en est pas une.`
        : 'Pour information seulement\u00a0: une omission volontaire de déclarer visant à dissimuler l’impôt peut constituer le délit de fraude fiscale.',
      conditions: [],
      maxFineCents: law.available ? law.value.maxFineCents : null,
      law: statusOf(law),
    })
  }
  return out
}

/** One late deadline, assessed on `today`. */
export function assessLateObligation(f: LateFacts, today: string, company: CompanyLetterhead): LateObligation {
  const regime = regimeOf(f.deadline.ruleId) as RegimeOf
  const open = isOpen(f)
  const end = open ? today : [f.filedOn, f.paidOn].filter((d): d is string => d !== null).sort().pop() ?? today
  const steps = procedureOf(f, regime, today)
  const risk = riskAt(f, regime, today, true)
  const remission = TAX_REGIMES.has(regime.regime) || regime.regime === 'social' ? remissionOf(f, regime, today) : null
  const item: Omit<LateObligation, 'letters'> = {
    deadlineId: f.deadline.id,
    label: f.deadline.label,
    form: f.deadline.form,
    ruleId: f.deadline.ruleId,
    category: f.deadline.category,
    dueDate: f.dueDate,
    legalDate: f.deadline.legalDate,
    kind: f.kind,
    states: f.states,
    stateLabel: f.states.map((s) => STATE_LABELS[s]).join(', '),
    filedOn: f.filedOn,
    paidOn: f.paidOn,
    amountCents: f.amountCents,
    formalNoticeReceivedOn: f.formalNoticeReceivedOn,
    daysLate: Math.max(daysBetween(f.dueDate, end), 0),
    open,
    regime: regime.regime,
    counter: regime.counter,
    canRecordNotice: f.states.includes('not-filed') && NOTICE_REGIMES.has(regime.regime),
    risk,
    projection: open ? PROJECTION_DAYS.map((days) => riskAt(f, regime, addIsoDays(today, days))) : [],
    steps,
    nextStep: steps.find((s) => !s.done) ?? null,
    actions: remission ? actionsOf(f, regime, today, remission) : actionsOf(f, regime, today),
    exposure: exposureOf(f, regime, today),
    remission: remission?.basis ?? null,
  }
  return { ...item, letters: lettersFor(item, regime, company, today) }
}

/** Every late deadline of the tracker, the open ones first, then the longest late. */
export function assessLateObligations(tracked: readonly TrackedDeadline[], today: string, company: CompanyLetterhead, context: LateContext = {}): { items: LateObligation[]; summary: LateObligationsSummary } {
  const items = lateFactsOf(tracked, today, context)
    .map((f) => assessLateObligation(f, today, company))
    .sort((a, b) => Number(b.open) - Number(a.open) || b.daysLate - a.daysLate || a.deadlineId.localeCompare(b.deadlineId))
  const notComputed: Array<{ rule: string; text: string }> = []
  for (const item of items) {
    const laws = [...item.risk.lines.map((l) => l.law), ...item.steps.map((s) => s.law), ...item.actions.map((a) => a.law), ...item.exposure.map((e) => e.law)]
    for (const law of laws) if (law?.reason === 'no-rule' && law.rule) notComputed.push({ rule: law.rule, text: law.text })
  }
  return {
    items,
    summary: {
      count: items.length,
      open: items.filter((i) => i.open).length,
      knownCents: items.reduce((sum, i) => sum + i.risk.knownCents, 0),
      complete: items.every((i) => i.risk.complete),
      notComputed: notComputedOf(notComputed),
    },
  }
}
