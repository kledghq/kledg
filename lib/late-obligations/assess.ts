/**
 * Late obligations of a company (docs/obligations-en-retard.md): which
 * deadlines of the calendar were missed or met late, what each one costs
 * today and later (interest, surcharges, fines), what the administration
 * does next, and what the président can do about it.
 *
 * Invariants:
 * - a deadline is late when its filing or its payment is missing after the
 *   day it was due (the online extension included), or was made after it;
 * - every figure, stage, rate and day comes from ./law.ts (@kledg/law); a
 *   rule not published yet is a notice, never a figure, and the totals say
 *   they are incomplete;
 * - Kledg never files, pays or sends: actions say where the user does it,
 *   letters are drafts the user downloads.
 *
 * Pure and client-safe: the loader (load-late-obligations.service.ts) and
 * the MCP tool call it with what the tracker holds.
 */

import type { LawSource } from '@kledg/law'
import type { DeclarationKind, TrackedDeadline } from '@/lib/declarations/status'
import { electronicMeansOf } from '@/lib/declarations/electronic-means'
import { existenceStartOf } from '@/lib/deadlines/engine'
import { addIsoDays, isoDateToUtc } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import {
  accountsApprovalDeadline,
  accountsFilingSanction,
  claimDeadline,
  directorTaxLiability,
  dsnLatePenalty,
  lateDocumentFine,
  lateFilingSurcharge,
  lateInterest,
  latePaymentSurcharge,
  missingRulesOf,
  missingStatementFine,
  officialAssessment,
  penaltyRemission,
  reassessmentLimit,
  rightToError,
  socialLateSurcharge,
  socialSurchargeRemission,
  vatFormalityFine,
  type LawMissing,
  type LawResult,
} from './law'
import { IMPOTS_PRO, regimeOf, URSSAF_COUNTER, type Counter, type PenaltyRegime, type RegimeOf } from './regimes'
import { lettersFor, type CompanyLetterhead, type Letter } from './letters'

export type LateState = 'not-filed' | 'filed-late' | 'not-paid' | 'paid-late'

const STATE_LABELS: Record<LateState, string> = {
  'not-filed': 'Non déposée',
  'filed-late': 'Déposée en retard',
  'not-paid': 'Non payée',
  'paid-late': 'Payée en retard',
}

/** What a line, step or action owes to @kledg/law: the rule and its sources, or why it is not available. */
export interface LawStatus {
  available: boolean
  /** The function of @kledg/law, null for a sanction it does not plan yet. */
  rule: string | null
  text: string
  sources: LawSource[]
  /** law-missing: not published yet; no-rule: no version for the day; unmapped: no rule planned. */
  reason: 'law-missing' | 'no-rule' | 'unmapped' | null
}

export type RiskKind = 'interest' | 'filing-surcharge' | 'payment-surcharge' | 'fine' | 'electronic-surcharge' | 'social-surcharge' | 'dsn-penalty' | 'sanction'

export interface RiskLine {
  kind: RiskKind
  label: string
  /** The amount at the day of the assessment; null when the law or the amount due is missing. */
  amountCents: number | null
  /** The amount is a ceiling ("jusqu'à"), not what is due. */
  ceiling?: boolean
  /** The amount due is not recorded, so the line cannot be computed. */
  needsAmount?: boolean
  detail?: string
  law: LawStatus
}

export interface RiskAt {
  date: string
  lines: RiskLine[]
  /** Sum of the lines that have an amount (ceilings left out). */
  knownCents: number
  /** Every line has an amount: the total is the whole risk. */
  complete: boolean
}

export interface ProcedureStep {
  code: 'formal-notice' | 'official-assessment' | 'recovery' | 'reassessment' | 'director-liability' | 'injunction' | 'extension'
  title: string
  detail: string
  date: string | null
  done: boolean
  law: LawStatus | null
}

export interface LateAction {
  code: 'file' | 'pay' | 'regularise' | 'record-notice' | 'payment-plan' | 'remission' | 'contest'
  title: string
  detail: string
  /** The day to act by, when the law gives one. */
  deadline: string | null
  counter: Counter | null
  letter: Letter['kind'] | null
  law: LawStatus | null
}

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
  letters: Letter[]
}

export interface LateObligationsSummary {
  count: number
  open: number
  knownCents: number
  complete: boolean
  /** Rules of @kledg/law the figures wait for. */
  missingRules: LawMissing[]
}

/** Days after today the projection looks at. */
export const PROJECTION_DAYS = [30, 90, 180] as const

const daysBetween = (from: string, to: string) => Math.round((isoDateToUtc(to).getTime() - isoDateToUtc(from).getTime()) / 86_400_000)

function statusOf(result: LawResult<unknown>): LawStatus {
  if (result.available) return { available: true, rule: result.rule, text: result.sources.map((s) => s.label).join(', '), sources: result.sources, reason: null }
  return { available: false, rule: result.rule, text: result.text, sources: [], reason: result.reason }
}

const unmapped = (text: string): LawStatus => ({ available: false, rule: null, text, sources: [], reason: 'unmapped' })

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

/**
 * The deadlines of the tracker that are late on `today`: past due with the
 * filing or payment it asks missing, or made after the day. Deadlines not
 * due, and rules that are not obligations (regimeOf null), are left out.
 */
export function lateFactsOf(tracked: readonly TrackedDeadline[], today: string): LateFacts[] {
  const out: LateFacts[] = []
  for (const d of tracked) {
    const s = d.status
    if (s.notDue || !regimeOf(d.ruleId)) continue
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
    out.push({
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
    })
  }
  return out
}

const isOpen = (f: LateFacts) => f.states.includes('not-filed') || f.states.includes('not-paid')
const filingLate = (f: LateFacts) => f.states.includes('not-filed') || f.states.includes('filed-late')
const paymentLate = (f: LateFacts) => f.states.includes('not-paid') || f.states.includes('paid-late')

/** The period a deadline is for: its own period, else the day the text sets. */
const periodEndOf = (f: LateFacts) => f.deadline.period?.end ?? f.deadline.legalDate

/** The lines of the risk of one late deadline on `asOf`, nothing being done before then for what is still open. */
export function riskLinesAt(f: LateFacts, regime: RegimeOf, asOf: string): RiskLine[] {
  const lines: RiskLine[] = []
  const base = f.amountCents
  const needsAmount = base === null
  const amountOr = <T>(law: LawResult<T>, pick: (v: T) => number): number | null => (law.available && !needsAmount ? pick(law.value) : null)
  const paidOn = f.paidOn && f.paidOn <= asOf ? f.paidOn : null
  const filedOn = f.filedOn && f.filedOn <= asOf ? f.filedOn : null

  const interest = () => {
    const law = lateInterest({ asOf, dueDate: f.dueDate, paidOn, baseCents: base ?? 0, correction: 'none' })
    lines.push({ kind: 'interest', label: 'Intérêt de retard', amountCents: amountOr(law, (v) => v.interestCents), needsAmount, law: statusOf(law) })
  }

  switch (regime.regime) {
    case 'tax-return': {
      if (filingLate(f)) {
        const law = lateFilingSurcharge({ asOf, dueDate: f.dueDate, filedOn, formalNoticeReceivedOn: f.formalNoticeReceivedOn, dutiesCents: base ?? 0 })
        lines.push({ kind: 'filing-surcharge', label: 'Majoration pour dépôt tardif', amountCents: amountOr(law, (v) => v.surchargeCents), needsAmount, law: statusOf(law) })
      } else if (paymentLate(f)) {
        // CGI 1731, 2: the payment surcharge is for a return filed in time and paid late (a late return carries the filing surcharge).
        const law = latePaymentSurcharge({ asOf, tax: regime.tax ?? 'is', dueDate: f.dueDate, paidOn, unpaidCents: base ?? 0 })
        lines.push({ kind: 'payment-surcharge', label: 'Majoration pour paiement tardif', amountCents: amountOr(law, (v) => v.surchargeCents), needsAmount, law: statusOf(law) })
      }
      // Interest runs on the duties of a return that carries its payment; a return without payment (liasse) has its own payment deadline.
      if (f.kind !== 'file') interest()
      break
    }
    case 'tax-payment': {
      const law = latePaymentSurcharge({ asOf, tax: regime.tax ?? 'is', dueDate: f.dueDate, paidOn, unpaidCents: base ?? 0 })
      lines.push({ kind: 'payment-surcharge', label: 'Majoration pour paiement tardif', amountCents: amountOr(law, (v) => v.surchargeCents), needsAmount, law: statusOf(law) })
      interest()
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
      const law = accountsApprovalDeadline({ asOf, fiscalYearEnd: periodEndOf(f) })
      lines.push({ kind: 'sanction', label: 'Approbation hors délai', amountCents: null, law: statusOf(law) })
      break
    }
    case 'social': {
      if (paymentLate(f) || f.kind !== 'file') {
        const law = socialLateSurcharge({ asOf, dueDate: f.dueDate, paidOn, contributionsCents: base ?? 0 })
        lines.push({ kind: 'social-surcharge', label: 'Majorations de retard des cotisations', amountCents: amountOr(law, (v) => v.surchargeCents), needsAmount, law: statusOf(law) })
      }
      if (filingLate(f)) {
        const law = dsnLatePenalty({ asOf, dueDate: f.dueDate, filedOn })
        lines.push({ kind: 'dsn-penalty', label: 'Pénalité pour DSN tardive', amountCents: law.available ? law.value.penaltyCents : null, law: statusOf(law) })
      }
      break
    }
    case 'third-party-return':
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

function riskAt(f: LateFacts, regime: RegimeOf, date: string): RiskAt {
  const lines = riskLinesAt(f, regime, date)
  const counted = lines.filter((l) => !l.ceiling)
  return {
    date,
    lines,
    knownCents: counted.reduce((sum, l) => sum + (l.amountCents ?? 0), 0),
    complete: counted.every((l) => l.amountCents !== null),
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
        ? 'Vous avez reçu une mise en demeure : déposez la déclaration dans le délai qu’elle fixe. Passé ce délai, la majoration augmente et l’impôt peut être fixé d’office.'
        : 'Le service des impôts vous adresse d’abord une relance, puis une mise en demeure de déposer dans un délai. Passé ce délai, la majoration augmente.',
      date: f.formalNoticeReceivedOn ?? (filing.available ? filing.value.noticeDeadline : null),
      done: f.formalNoticeReceivedOn !== null,
      law: statusOf(filing.available || !assessment.available ? filing : assessment),
    })
    steps.push({
      code: 'official-assessment',
      title: 'Taxation d’office',
      detail: 'Sans déclaration après la mise en demeure, l’administration fixe elle-même l’impôt dû, d’après ce qu’elle sait, et la société doit prouver que ce montant est exagéré.',
      date: assessment.available ? assessment.value.regularisationDeadline : null,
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
    const limit = reassessmentLimit({ asOf: today, tax: regime.tax, periodEnd: periodEndOf(f), unfiledAfterNotice: notFiled && f.formalNoticeReceivedOn !== null })
    steps.push({
      code: 'reassessment',
      title: 'Délai de reprise de l’administration',
      detail: 'Jusqu’à cette date, l’administration peut contrôler la période et rectifier l’impôt, avec intérêts et majorations.',
      date: limit.available ? limit.value.lastDay : null,
      done: false,
      law: statusOf(limit),
    })
  }
  if ((regime.regime === 'tax-return' || regime.regime === 'tax-payment') && (notPaid || notFiled)) {
    const liability = directorTaxLiability({ asOf: today })
    steps.push({
      code: 'director-liability',
      title: 'Responsabilité personnelle du président',
      detail:
        'En cas de manœuvres frauduleuses ou d’inobservation grave et répétée des obligations fiscales rendant impossible le recouvrement, le juge peut rendre le président solidairement responsable des impôts et pénalités de la société.',
      date: null,
      done: false,
      law: statusOf(liability),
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
    const law = accountsApprovalDeadline({ asOf: today, fiscalYearEnd: periodEndOf(f) })
    steps.push({
      code: 'extension',
      title: 'Prolongation du délai par le tribunal',
      detail: 'Le délai d’approbation peut être prolongé par une ordonnance du président du tribunal de commerce, demandée avant son expiration.',
      date: law.available ? law.value.approvalBy : null,
      done: false,
      law: statusOf(law),
    })
  }
  return steps
}

/** What the président can do now, with the day to act by when the law gives one. */
export function actionsOf(f: LateFacts, regime: RegimeOf, today: string): LateAction[] {
  const actions: LateAction[] = []
  const notFiled = f.states.includes('not-filed')
  const notPaid = f.states.includes('not-paid')
  const tax = TAX_REGIMES.has(regime.regime)
  const counter = regime.regime === 'social' && notPaid && !notFiled ? URSSAF_COUNTER : regime.counter
  const where = counter.url ? `sur ${counter.label}` : 'dans Kledg'

  if (notFiled) {
    const filing = regime.regime === 'tax-return' ? lateFilingSurcharge({ asOf: today, dueDate: f.dueDate, filedOn: null, formalNoticeReceivedOn: f.formalNoticeReceivedOn, dutiesCents: f.amountCents ?? 0 }) : null
    actions.push({
      code: 'file',
      title: `Déposer ${f.deadline.form || 'la déclaration'} maintenant`,
      detail: `Kledg ne dépose rien : déposez ${where}, puis indiquez la date de dépôt dans le suivi des échéances. Chaque mois de retard compte.`,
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
      detail: `Kledg ne paie rien : payez ${where}${f.amountCents === null ? ' et indiquez le montant dans le suivi des échéances pour chiffrer le risque' : ''}. L’intérêt de retard court jusqu’au paiement.`,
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
      detail: 'La date de réception d’une mise en demeure change la majoration et ouvre la taxation d’office : indiquez-la pour suivre le délai.',
      deadline: null,
      counter: null,
      letter: null,
      law: null,
    })
  }
  if (tax && (notFiled || notPaid)) {
    const correction = lateInterest({ asOf: today, dueDate: f.dueDate, paidOn: null, baseCents: f.amountCents ?? 0, correction: 'spontaneous-return' })
    const error = rightToError({ asOf: today, firstOffence: true, goodFaith: true, regularisedSpontaneously: true })
    let detail = 'Déposer et payer avant toute demande de l’administration limite les pénalités ; une première erreur de bonne foi régularisée spontanément peut ne pas être sanctionnée (droit à l’erreur).'
    let law = statusOf(error.available ? correction : error)
    if (regime.regime === 'tax-document') {
      const repaired = lateDocumentFine({ asOf: f.dueDate, document: regime.document ?? 'ordinary', notFiled: true, omissions: 0, firstOffenceRepaired: true })
      if (repaired.available) {
        law = statusOf(repaired)
        detail =
          repaired.value.fineCents === 0
            ? 'Pour une première infraction de l’année et des trois années précédentes, réparée spontanément ou dans les trente jours d’une demande, l’amende n’est pas due.'
            : `Même réparée, l’amende reste de ${formatCentsFr(repaired.value.fineCents)}.`
      }
    }
    actions.push({ code: 'regularise', title: 'Régulariser spontanément', detail, deadline: null, counter: null, letter: null, law })
  }
  if ((tax || regime.regime === 'social') && (notPaid || f.amountCents)) {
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
    const law = regime.regime === 'social' ? socialSurchargeRemission({ asOf: today, paidWithinDays: 0, dsnFiledOnTime: !filingLate(f) }) : penaltyRemission({ asOf: today, item: 'surcharge' })
    actions.push({
      code: 'remission',
      title: 'Demander une remise des pénalités',
      detail: 'Une fois les sommes payées, vous pouvez demander une remise gracieuse des majorations et amendes en expliquant les circonstances du retard. Kledg prépare le courrier, vous l’envoyez.',
      deadline: null,
      counter: null,
      letter: 'remission',
      law: statusOf(law),
    })
  }
  if (tax) {
    const law = claimDeadline({ asOf: today, kind: 'penalty', eventDate: f.dueDate })
    actions.push({
      code: 'contest',
      title: 'Contester une pénalité',
      detail: 'Si une pénalité vous paraît injustifiée, adressez une réclamation au service des impôts avant la date limite.',
      deadline: law.available ? law.value.lastDay : null,
      counter: IMPOTS_PRO,
      letter: null,
      law: statusOf(law),
    })
  }
  return actions
}

/** One late deadline, assessed on `today`. */
export function assessLateObligation(f: LateFacts, today: string, company: CompanyLetterhead): LateObligation {
  const regime = regimeOf(f.deadline.ruleId) as RegimeOf
  const open = isOpen(f)
  const end = open ? today : [f.filedOn, f.paidOn].filter((d): d is string => d !== null).sort().pop() ?? today
  const steps = procedureOf(f, regime, today)
  const risk = riskAt(f, regime, today)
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
    actions: actionsOf(f, regime, today),
  }
  return { ...item, letters: lettersFor(item, regime, company, today) }
}

/** Every late deadline of the tracker, the open ones first, then the longest late. */
export function assessLateObligations(tracked: readonly TrackedDeadline[], today: string, company: CompanyLetterhead): { items: LateObligation[]; summary: LateObligationsSummary } {
  const items = lateFactsOf(tracked, today)
    .map((f) => assessLateObligation(f, today, company))
    .sort((a, b) => Number(b.open) - Number(a.open) || b.daysLate - a.daysLate || a.deadlineId.localeCompare(b.deadlineId))
  const laws: LawResult<unknown>[] = []
  for (const item of items) {
    for (const line of [...item.risk.lines, ...item.projection.flatMap((p) => p.lines)]) if (line.law.reason === 'law-missing' && line.law.rule) laws.push({ available: false, reason: 'law-missing', rule: line.law.rule, text: line.law.text })
    for (const x of [...item.steps, ...item.actions]) if (x.law?.reason === 'law-missing' && x.law.rule) laws.push({ available: false, reason: 'law-missing', rule: x.law.rule, text: x.law.text })
  }
  return {
    items,
    summary: {
      count: items.length,
      open: items.filter((i) => i.open).length,
      knownCents: items.reduce((sum, i) => sum + i.risk.knownCents, 0),
      complete: items.every((i) => i.risk.complete),
      missingRules: missingRulesOf(laws).sort((a, b) => a.rule.localeCompare(b.rule)),
    },
  }
}
