/**
 * The one door of lib/late-obligations to @kledg/law: every rate, amount,
 * stage, day count and deadline of the risk of a late obligation comes from
 * a function of @kledg/law called here by its name (src/api/retards.ts,
 * societes-decisions.ts and the fines of the other modules). Kledg writes
 * none of these rules.
 *
 * Each function answers a LawResult: the value with the sources of the
 * version that gave it, or `available: false` with reason `no-rule` when
 * the library holds no rule for the case asked (a day before its first
 * version, a tax the article does not cover, such as the CVAE for LPF L66, or
 * a CFE payment whose roll or instalment is not given). The page and the MCP tool show that as "Kledg ne
 * calcule pas ce cas", with the article, never a figure.
 *
 * Amounts in cents, days as yyyy-mm-dd, rates as the library gives them
 * (basis points `Bp`, percents `Percent`). Pure and client-safe.
 */

import {
  accountsApprovalDeadline as lawAccountsApprovalDeadline,
  accountsFilingSanction as lawAccountsFilingSanction,
  claimDeadline as lawClaimDeadline,
  directorTaxLiability as lawDirectorTaxLiability,
  dsnLatePenalty as lawDsnLatePenalty,
  electronicFilingSurcharge as lawElectronicFilingSurcharge,
  inaccuracySurcharge as lawInaccuracySurcharge,
  lateDocumentFine as lawLateDocumentFine,
  lateFilingSurcharge as lawLateFilingSurcharge,
  lateInterest as lawLateInterest,
  latePaymentSurcharge as lawLatePaymentSurcharge,
  missingStatementFine as lawMissingStatementFine,
  officialAssessment as lawOfficialAssessment,
  penaltyRemission as lawPenaltyRemission,
  reassessmentLimit as lawReassessmentLimit,
  rightToError as lawRightToError,
  socialLateSurcharge as lawSocialLateSurcharge,
  socialSurchargeRemission as lawSocialSurchargeRemission,
  taxFraudOffence as lawTaxFraudOffence,
  undeclaredSumsFine as lawUndeclaredSumsFine,
} from '@kledg/law'
import type { Dated, LawSource } from '@kledg/law'
import * as Cgi1788A from '@kledg/law/Cgi_1788_a'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'

/** The rule exists in @kledg/law but gives nothing for the case asked (`applicable: false`). */
export interface NoRuleForCase {
  available: false
  reason: 'no-rule'
  /** The function of @kledg/law ("latePaymentSurcharge"). */
  rule: string
  /** The texts of the case, as the notice names them ("CGI, art. 1731 B"). */
  text: string
  asOf: string
}

export interface LawAnswer<T> {
  available: true
  rule: string
  sources: LawSource[]
  value: T
}

export type LawResult<T> = LawAnswer<T> | NoRuleForCase

/** What a Dated result of @kledg/law holds besides its version and sources. */
type Value<D> = Omit<Extract<D, { applicable: true }>, 'applicable' | 'asOf' | 'version' | 'sources'>

function fromDated<D extends Dated<object>>(rule: string, text: string, dated: D): LawResult<Value<D>> {
  if (!dated.applicable) return { available: false, reason: 'no-rule', rule, text, asOf: dated.asOf }
  const { applicable, asOf, version, sources, ...value } = dated as Extract<D, { applicable: true }>
  void applicable
  void asOf
  void version
  return { available: true, rule, sources, value: value as unknown as Value<D> }
}

type In<F extends (input: never) => unknown> = Parameters<F>[0]

// ---------------------------------------------------------------- tax (CGI, LPF): src/api/retards.ts

/** Intérêt de retard (CGI 1727; LPF L62 in an audit). No rule when the count would start before 2018. */
export const lateInterest = (input: In<typeof lawLateInterest>) => fromDated('lateInterest', 'CGI, art. 1727', lawLateInterest(input))

/** Majoration pour dépôt tardif (CGI 1728): its stage, rate, amount and the last day after a mise en demeure. */
export const lateFilingSurcharge = (input: In<typeof lawLateFilingSurcharge>) => fromDated('lateFilingSurcharge', 'CGI, art. 1728', lawLateFilingSurcharge(input))

/** Majoration pour insuffisance (CGI 1729), by the conduct the caller states. */
export const inaccuracySurcharge = (input: In<typeof lawInaccuracySurcharge>) => fromDated('inaccuracySurcharge', 'CGI, art. 1729', lawInaccuracySurcharge(input))

/**
 * Majoration pour paiement tardif (CGI 1731). For the CFE, CGI 1731 B: the
 * 5 % on the sums of a roll unpaid 45 days after `rollCollectionDate`, or on
 * an `instalment` unpaid on the 15th of the month after it became due, with
 * the last day without surcharge (`lastDayWithoutSurcharge`); without either
 * input the library has no rule to apply.
 */
export const latePaymentSurcharge = (input: In<typeof lawLatePaymentSurcharge>) =>
  fromDated('latePaymentSurcharge', input.tax === 'cfe' ? 'CGI, art. 1731 B (CFE)' : 'CGI, art. 1731', lawLatePaymentSurcharge(input))

/** Taxation d'office of a return not filed (LPF L66, L67, L68; the vehicle taxes by L66, 3°, through CIBS L180-1). No rule for the CVAE, the CFE and the withholding. */
export const officialAssessment = (input: In<typeof lawOfficialAssessment>) => fromDated('officialAssessment', 'LPF, art. L66, L67 et L68', lawOfficialAssessment(input))

/**
 * Last day of the droit de reprise (LPF L169, L169 A, L174, L176, L180, L186):
 * the taxe sur les salaires and the 2777 levies (L169 A), the withholding of
 * the 2494 (`withholding: 'non-resident-182'`, doctrine), the vehicle taxes
 * as VAT (CIBS L180-1, L176). No rule for the TVS of CGI 1010 (before 2022).
 */
export const reassessmentLimit = (input: In<typeof lawReassessmentLimit>) => fromDated('reassessmentLimit', 'LPF, art. L169 à L186', lawReassessmentLimit(input))

/** What the administration may grant on an item of the debt: remise gracieuse, transaction (LPF L247, L251). */
export const penaltyRemission = (input: In<typeof lawPenaltyRemission>) => fromDated('penaltyRemission', 'LPF, art. L247 et L251', lawPenaltyRemission(input))

/** Last day of a réclamation (LPF R*196-1; R*196-2 for the local direct taxes, the CFE among them, `localDirectTax`). `lastDay` null when the article gives none for the case. */
export const claimDeadline = (input: In<typeof lawClaimDeadline>) =>
  fromDated('claimDeadline', input.localDirectTax ? 'LPF, art. R*196-2' : 'LPF, art. R*196-1', lawClaimDeadline(input))

/** Droit à l'erreur (CRPA L123-1; CGI 1727 V for the interest). */
export const rightToError = (input: In<typeof lawRightToError>) => fromDated('rightToError', 'CRPA, art. L123-1', lawRightToError(input))

/** Director held jointly liable for the company's taxes (LPF L267): the conditions, for the court to judge. */
export const directorTaxLiability = (input: In<typeof lawDirectorTaxLiability>) => fromDated('directorTaxLiability', 'LPF, art. L267', lawDirectorTaxLiability(input))

/** Tax fraud offence (CGI 1741), as information only: threshold and penalties. */
export const taxFraudOffence = (input: In<typeof lawTaxFraudOffence>) => fromDated('taxFraudOffence', 'CGI, art. 1741', lawTaxFraudOffence(input))

// ---------------------------------------------------------------- social (CSS): src/api/retards.ts

/** Majorations de retard on URSSAF contributions (CSS R243-16, R243-18). */
export const socialLateSurcharge = (input: In<typeof lawSocialLateSurcharge>) => fromDated('socialLateSurcharge', 'CSS, art. R243-16', lawSocialLateSurcharge(input))

/** Whether the URSSAF can remit a surcharge (CSS R243-20). */
export const socialSurchargeRemission = (input: In<typeof lawSocialSurchargeRemission>) => fromDated('socialSurchargeRemission', 'CSS, art. R243-20', lawSocialSurchargeRemission(input))

/** Pénalité pour DSN tardive (CSS R243-12); monthsLate is the library's count. */
export const dsnLatePenalty = (input: In<typeof lawDsnLatePenalty>) => fromDated('dsnLatePenalty', 'CSS, art. R243-12', lawDsnLatePenalty(input))

// ---------------------------------------------------------------- company law (C. com.)

/** Last day to approve the accounts and whether a court may extend it (C. com. L223-26, L225-100, L227-9; L227-1). */
export const accountsApprovalDeadline = (input: In<typeof lawAccountsApprovalDeadline>) =>
  fromDated('accountsApprovalDeadline', 'C. com., art. L227-9 et L225-100', lawAccountsApprovalDeadline(input))

/** Failure to file the accounts at the greffe (C. com. R247-3, L123-5-1). */
export const accountsFilingSanction = (input: In<typeof lawAccountsFilingSanction>) =>
  fromDated('accountsFilingSanction', 'C. com., art. R247-3 et L123-5-1', lawAccountsFilingSanction(input))

// ---------------------------------------------------------------- fines of the other modules

/** A document due to the tax administration not filed in time (CGI 1729 B). */
export const lateDocumentFine = (input: In<typeof lawLateDocumentFine>) => fromDated('lateDocumentFine', 'CGI, art. 1729 B', lawLateDocumentFine(input))

/** A statement of CGI 1763, I (relevé des frais généraux...) not filed. */
export const missingStatementFine = (input: In<typeof lawMissingStatementFine>) => fromDated('missingStatementFine', 'CGI, art. 1763', lawMissingStatementFine(input))

/** A breach of the VAT formalities of intra-EU trade, or VAT due and deductible left off the return (CGI 1788 A). */
export interface VatFineInput {
  asOf: string
  breach: 'statementLate' | 'registersNotKept' | 'statementErrors' | 'registerErrors' | 'informationBreach' | 'shortagesOrSurpluses' | 'undeclaredVat'
  formalNoticeIgnored?: boolean
  count?: number
  computedVatCents?: number
  deductibleCents?: number
  selfSupply?: boolean
  untaxedCostsCents?: number
  baseCents?: number
}

const M = Cgi1788A.Manquement
const BREACHES = { statementLate: M.EtatNonProduit, registersNotKept: M.RegistresNonTenus, statementErrors: M.OmissionDansLesEtats, registerErrors: M.OmissionDansLesRegistres, informationBreach: M.ManquementALInformation, shortagesOrSurpluses: M.ManquantsOuExcedents, undeclaredVat: M.TaxeNonMentionnee }

/** A VAT statement of intra-EU trade filed late (CGI 1788 A): the fine, `provided: false` when the version of the day has none. */
export function vatFormalityFine(input: VatFineInput): LawResult<{ provided: boolean; fineCents: number }> {
  const rule = 'Cgi_1788_a.amende'
  const day = date(input.asOf)
  const text = textInForce(Cgi1788A, day)
  if (!text) return { available: false, reason: 'no-rule', rule, text: 'CGI, art. 1788 A', asOf: input.asOf }
  const count = input.count ?? 0
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError(`count must be a whole number, got ${count}`)
  const r = Cgi1788A.amende({
    dateAppreciationIn: day,
    manquementIn: BREACHES[input.breach](UNIT),
    miseEnDemeureSansEffetIn: input.formalNoticeIgnored ?? false,
    nombreDeManquementsIn: BigInt(count),
    taxeCalculeeIn: money(input.computedVatCents ?? 0, 'computedVatCents'),
    sommeDeductibleIn: money(input.deductibleCents ?? 0, 'deductibleCents'),
    livraisonASoiMemeIn: input.selfSupply ?? false,
    coutsNonGrevesIn: money(input.untaxedCostsCents ?? 0, 'untaxedCostsCents'),
    baseDImpositionIn: money(input.baseCents ?? 0, 'baseCents'),
  })
  return { available: true, rule, sources: [{ label: 'CGI, art. 1788 A', url: text.text?.url ?? '' }], value: { provided: r.prevue, fineCents: cents(r.amende) } }
}

/** Sums not declared on the DAS2 or the IFU (CGI 1736, I, 1): 50 %, waived for a first breach made good within the year; capped at 750 € per return for distributed income wrongly declared not eligible to the 40 % allowance (I, 2). */
export const undeclaredSumsFine = (input: In<typeof lawUndeclaredSumsFine>) => fromDated('undeclaredSumsFine', 'CGI, art. 1736, I', lawUndeclaredSumsFine(input))

/** A return filed or a tax paid otherwise than online when it is due online (CGI 1738, 1). */
export const electronicFilingSurcharge = (input: In<typeof lawElectronicFilingSurcharge>) => fromDated('electronicFilingSurcharge', 'CGI, art. 1738', lawElectronicFilingSurcharge(input))

/** The cases of this adapter answered without a rule, once each, as the page lists them. */
export function notComputedOf(results: ReadonlyArray<{ rule: string; text: string }>): Array<{ rule: string; text: string }> {
  const byKey = new Map<string, { rule: string; text: string }>()
  for (const r of results) byKey.set(`${r.rule}|${r.text}`, { rule: r.rule, text: r.text })
  return [...byKey.values()].sort((a, b) => a.rule.localeCompare(b.rule) || a.text.localeCompare(b.text))
}
