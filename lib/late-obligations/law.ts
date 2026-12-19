/**
 * The one door of lib/late-obligations to @kledg/law: every rate, amount,
 * stage, day count and deadline of the risk of a late obligation comes
 * through a function of this module, named as the law library names it
 * (src/api/retards.ts of kledghq/law, planned API), so the day the rules are
 * published the bodies below become named imports and nothing else changes.
 *
 * Kledg never writes these rules itself. A rule the pinned @kledg/law does
 * not hold yet is marked `LAW-MISSING` and answers `available: false` with
 * the rule and the text it will apply: the page and the MCP tool show it as
 * a notice, never a figure. A rule the library holds but not for the day
 * asked (`applicable: false`) answers the same way, with reason `no-rule`.
 *
 * Amounts in cents, days as yyyy-mm-dd, rates as the library gives them
 * (basis points `Bp`, percents `Percent`). Pure and client-safe.
 */

import { accountsFilingSanction as lawAccountsFilingSanction, electronicFilingSurcharge as lawElectronicFilingSurcharge, lateDocumentFine as lawLateDocumentFine, missingStatementFine as lawMissingStatementFine, vatFormalityFine as lawVatFormalityFine } from '@kledg/law'
import type { Dated, FinedDocument, LawSource, StatementFineDocument, VatFineBreach } from '@kledg/law'

/** A rule the pinned @kledg/law does not publish yet (being written in Catala). */
export interface LawMissing {
  available: false
  reason: 'law-missing'
  /** The function of @kledg/law that will give it ("lateInterest"). */
  rule: string
  /** The texts it applies ("CGI, art. 1727"). */
  text: string
}

/** The rule exists in @kledg/law but holds no version for that day. */
export interface NoRuleForDate {
  available: false
  reason: 'no-rule'
  rule: string
  text: string
  asOf: string
}

export interface LawAnswer<T> {
  available: true
  rule: string
  sources: LawSource[]
  value: T
}

export type LawResult<T> = LawAnswer<T> | LawMissing | NoRuleForDate
export type LawUnavailable = LawMissing | NoRuleForDate

const missing = (rule: string, text: string): LawMissing => ({ available: false, reason: 'law-missing', rule, text })

/** A Dated result of @kledg/law as a LawResult, the value picked from it. */
function fromDated<D, T>(rule: string, text: string, dated: Dated<D>, pick: (result: D) => T): LawResult<T> {
  if (!dated.applicable) return { available: false, reason: 'no-rule', rule, text, asOf: dated.asOf }
  return { available: true, rule, sources: dated.sources, value: pick(dated as unknown as D) }
}

// ---------------------------------------------------------------- tax (CGI, LPF), planned in src/api/retards.ts

/** How an amount left unpaid or undeclared comes to light. */
export type Correction = 'none' | 'spontaneous-return' | 'audit-regularisation'

/** Taxes recovered by the comptable public (CGI 1731), as Kledg's calendar names them. */
export type RecoveredTax = 'is' | 'vat' | 'cvae' | 'cfe' | 'tvs' | 'payroll-tax' | 'withholding' | 'vehicle-taxes'

/** Returns the official assessment procedure knows (LPF L66 to L68), as Kledg's calendar names them. */
export type ReturnKind = 'vat' | 'is' | 'cvae' | 'cfe' | 'payroll-tax' | 'withholding' | 'vehicle-taxes'

export interface LateInterest {
  monthlyRateBp: number
  months: number
  reductionPercent: number
  interestCents: number
}

// LAW-MISSING: lateInterest, CGI art. 1727 (intérêt de retard, months counted as in its IV, reductions of its II) and LPF art. L62
export function lateInterest(input: { asOf: string; dueDate: string; paidOn?: string | null; baseCents: number; correction?: Correction }): LawResult<LateInterest> {
  void input
  return missing('lateInterest', 'CGI, art. 1727 ; LPF, art. L62')
}

export type SurchargeStage = 'on-time' | 'late' | 'late-after-notice' | 'hidden-activity'

export interface LateFilingSurcharge {
  stage: SurchargeStage
  ratePercent: number
  surchargeCents: number
  /** Last day to file after the mise en demeure before the next stage; null without one. */
  noticeDeadline: string | null
}

// LAW-MISSING: lateFilingSurcharge, CGI art. 1728 (majoration pour dépôt tardif, its stages after a mise en demeure)
export function lateFilingSurcharge(input: { asOf: string; dueDate: string; filedOn?: string | null; formalNoticeReceivedOn?: string | null; dutiesCents: number; hiddenActivity?: boolean }): LawResult<LateFilingSurcharge> {
  void input
  return missing('lateFilingSurcharge', 'CGI, art. 1728')
}

export interface LatePaymentSurcharge {
  ratePercent: number
  surchargeCents: number
}

// LAW-MISSING: latePaymentSurcharge, CGI art. 1731 (majoration pour paiement tardif des impositions versées au comptable public)
export function latePaymentSurcharge(input: { asOf: string; tax: RecoveredTax; dueDate: string; paidOn?: string | null; unpaidCents: number }): LawResult<LatePaymentSurcharge> {
  void input
  return missing('latePaymentSurcharge', 'CGI, art. 1731')
}

export interface OfficialAssessment {
  formalNoticeRequired: boolean
  taxationOfficeOpen: boolean
  regularisationDeadline: string | null
}

// LAW-MISSING: officialAssessment, LPF art. L66, L67 and L68 (taxation d'office, mise en demeure préalable, délai de régularisation)
export function officialAssessment(input: { asOf: string; returnKind: ReturnKind; dueDate: string; filedOn?: string | null; formalNoticeReceivedOn?: string | null }): LawResult<OfficialAssessment> {
  void input
  return missing('officialAssessment', 'LPF, art. L66, L67 et L68')
}

// LAW-MISSING: reassessmentLimit, LPF art. L169, L174, L176 and L180 (droit de reprise de l'administration)
export function reassessmentLimit(input: { asOf: string; tax: RecoveredTax; periodEnd: string; unfiledAfterNotice?: boolean; hiddenActivity?: boolean }): LawResult<{ lastDay: string }> {
  void input
  return missing('reassessmentLimit', 'LPF, art. L169, L174, L176 et L180')
}

export type RemissionItem = 'interest' | 'surcharge' | 'fine' | 'duty'

// LAW-MISSING: penaltyRemission, LPF art. L247 and L251 (remise gracieuse, transaction)
export function penaltyRemission(input: { asOf: string; item: RemissionItem }): LawResult<{ graciousRemissionPossible: boolean; transactionPossible: boolean }> {
  void input
  return missing('penaltyRemission', 'LPF, art. L247 et L251')
}

// LAW-MISSING: claimDeadline, LPF art. R*196-1 (délai de réclamation)
export function claimDeadline(input: { asOf: string; kind: string; eventDate: string }): LawResult<{ lastDay: string }> {
  void input
  return missing('claimDeadline', 'LPF, art. R*196-1')
}

// LAW-MISSING: rightToError, CRPA art. L123-1, LPF art. L62 and CGI art. 1727 (droit à l'erreur)
export function rightToError(input: { asOf: string; firstOffence: boolean; goodFaith: boolean; regularisedSpontaneously: boolean }): LawResult<{ surchargeWaived: boolean; interestReductionPercent: number }> {
  void input
  return missing('rightToError', 'CRPA, art. L123-1 ; LPF, art. L62 ; CGI, art. 1727')
}

// LAW-MISSING: directorTaxLiability, LPF art. L267 (responsabilité solidaire du dirigeant)
export function directorTaxLiability(input: { asOf: string }): LawResult<{ conditions: string[] }> {
  void input
  return missing('directorTaxLiability', 'LPF, art. L267')
}

// ---------------------------------------------------------------- social (CSS), planned in src/api/retards.ts

export interface SocialLateSurcharge {
  initialRateBp: number
  monthlyRateBp: number
  months: number
  surchargeCents: number
}

// LAW-MISSING: socialLateSurcharge, CSS art. R243-16 (majorations de retard des cotisations)
export function socialLateSurcharge(input: { asOf: string; dueDate: string; paidOn?: string | null; contributionsCents: number }): LawResult<SocialLateSurcharge> {
  void input
  return missing('socialLateSurcharge', 'CSS, art. R243-16')
}

// LAW-MISSING: socialSurchargeRemission, CSS art. R243-20 (remise des majorations)
export function socialSurchargeRemission(input: { asOf: string; paidWithinDays: number; dsnFiledOnTime: boolean }): LawResult<{ remissionPossible: boolean; fullRemission: boolean }> {
  void input
  return missing('socialSurchargeRemission', 'CSS, art. R243-20')
}

// LAW-MISSING: dsnLatePenalty, CSS art. R133-14 (pénalité pour DSN tardive; src/api/paie-dsn.ts of @kledg/law 0.30.0 has no such function).
// The planned input counts employees and months late: Kledg passes the due and filing days and leaves the count of months to the law.
export function dsnLatePenalty(input: { asOf: string; dueDate: string; filedOn?: string | null; employees?: number }): LawResult<{ penaltyCents: number }> {
  void input
  return missing('dsnLatePenalty', 'CSS, art. R133-14')
}

// ---------------------------------------------------------------- company law (C. com.)

// LAW-MISSING: accountsApprovalDeadline, C. com. art. L225-100 by L227-1 and the statutes (approbation dans les six mois, prorogation par le tribunal)
export function accountsApprovalDeadline(input: { asOf: string; fiscalYearEnd: string; extensionGranted?: boolean }): LawResult<{ approvalBy: string; extensionPossible: boolean }> {
  void input
  return missing('accountsApprovalDeadline', 'C. com., art. L225-100 et L227-1')
}

/** Failure to file the accounts at the greffe (C. com. R247-3, L123-5-1): accountsFilingSanction of @kledg/law. */
export function accountsFilingSanction(input: { asOf: string; filingMissing: boolean; recidivism?: boolean }) {
  return fromDated('accountsFilingSanction', 'C. com., art. R247-3 et L123-5-1', lawAccountsFilingSanction(input), (r) => ({
    fifthClassContravention: r.fifthClassContravention,
    maximumFineCents: r.maximumFineCents,
    injunctionPossible: r.injunctionPossible,
  }))
}

// ---------------------------------------------------------------- fines already in @kledg/law 0.30.0

/** A document due to the tax administration not filed in time (CGI 1729 B): lateDocumentFine of @kledg/law. */
export function lateDocumentFine(input: { asOf: string; document: FinedDocument; notFiled: boolean; omissions: number; firstOffenceRepaired: boolean }) {
  return fromDated('lateDocumentFine', 'CGI, art. 1729 B', lawLateDocumentFine(input), (r) => ({ fineCents: r.fineCents }))
}

/** A statement of CGI 1763, I (relevé des frais généraux...) not filed: missingStatementFine of @kledg/law. */
export function missingStatementFine(input: { asOf: string; document: StatementFineDocument; omittedCents: number; firstOffence?: boolean; repairedOn?: string }) {
  return fromDated('missingStatementFine', 'CGI, art. 1763', lawMissingStatementFine(input), (r) => ({ covered: r.covered, ratePercent: r.ratePercent, repairedInTime: r.repairedInTime, fineCents: r.fineCents }))
}

/** A VAT statement of intra-EU trade filed late (CGI 1788 A): vatFormalityFine of @kledg/law. */
export function vatFormalityFine(input: { asOf: string; breach: VatFineBreach; formalNoticeIgnored?: boolean }) {
  return fromDated('vatFormalityFine', 'CGI, art. 1788 A', lawVatFormalityFine(input), (r) => ({ provided: r.provided, fineCents: r.fineCents }))
}

/** A return filed or a tax paid otherwise than online when it is due online (CGI 1738, 1): electronicFilingSurcharge of @kledg/law. */
export function electronicFilingSurcharge(input: { asOf: string; dutiesCents: number; documents: number }) {
  return fromDated('electronicFilingSurcharge', 'CGI, art. 1738', lawElectronicFilingSurcharge(input), (r) => ({ surchargeCents: r.surchargeCents }))
}

/** The rules of this adapter still waiting for @kledg/law, as the page lists them. */
export function missingRulesOf(results: ReadonlyArray<LawResult<unknown>>): LawMissing[] {
  const byRule = new Map<string, LawMissing>()
  for (const r of results) if (!r.available && r.reason === 'law-missing') byRule.set(r.rule, r)
  return [...byRule.values()]
}
