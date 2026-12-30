/**
 * The impôt sur les sociétés of a fiscal year, on plain values
 * (docs/impot-societes.md): from the accounting result to the tax result,
 * the deficits carried forward, the IS at 15 % and 25 %, the contribution
 * sociale and the credits. Pure: the loader gathers the figures, the tests
 * feed plain values.
 *
 * 1. Tax result (2033-B-SD lines 312 to 370, 2058-A-SD WA to XO): the
 *    accounting result of the income statement (closing entry excluded),
 *    plus the reintegrations, minus the deductions. Each line is rounded
 *    to the nearest euro (0,50 € counts for 1) before the totals, which add
 *    the rounded lines (notices n° 2032 and n° 2033, "Les arrondis
 *    fiscaux"), so the lines always add up to the totals. Régime normal:
 *    the sub-totals XE (WD, WE, WF, WG, RA), XW (WI, WJ, XX, XZ) and K7
 *    (WL, L7), total I (WR: WA and the reintegrations) and total II (XH:
 *    WS and the deductions) of the 2058-A-SD come from resultatFiscal of the 2058-A modules
 *    of @kledg/law.
 * 2. Deficits (CGI art. 209, I; BOI-IS-DEF-10-30): earlier deficits, and
 *    those transferred to the company (2058-B K4 bis, 2033-D 982 bis), are
 *    deducted from a profit within 1 000 000 €, raised by the debt waivers
 *    received in a conciliation or an insolvency procedure, plus 50 % of
 *    the profit above; the ceiling is rounded to the euro like the lines.
 *    A loss adds to them, less the part the company carries back on option
 *    to the profit of the exercice before (CGI art. 220 quinquies; 2058-A
 *    ZL, 2033-B 356): at most the deficit, that profit, 1 000 000 € and
 *    the part of that profit not distributed, less the undistributed share
 *    of the profit whose tax was paid with credits (typed by the user;
 *    BOI-IS-DEF-20-10 § 180).
 *    The créance is the IS that profit bore on the part carried back.
 * 3. IS (CGI art. 219, I; BOI-IS-LIQ-20-10): 15 % up to 42 500 € (prorated
 *    for a fiscal year that is not of twelve months) when the company is
 *    eligible, 25 % on the rest. Eligibility: chiffre d'affaires of the
 *    year, ramené à douze mois, of 10 000 000 € at most, capital entièrement
 *    libéré, 75 % held by natural persons. An unanswered question computes
 *    at the normal rate (the figure is never lower than the tax) and says
 *    what the reduced rate would give.
 * 4. Contribution sociale (CGI art. 235 ter ZC): 3,3 % of the IS above
 *    763 000 € (prorated), unless the company is exempt (chiffre d'affaires
 *    under 7 630 000 €, same capital conditions).
 * 5. Credits d'impôt: manual lines, deducted from what is paid with the
 *    relevé de solde (2572-SD), never from the IS that serves as reference
 *    for the acomptes. A reduction that is not refundable (mécénat) is set
 *    off within the IS. The research and innovation credit computed from
 *    the expenses typed is set off against the IS left after the mécénat
 *    reduction (CGI art. 199 ter B, `researchCreditImputation`): the excess
 *    is a claim, not a credit of the year, used over the three years after
 *    or refunded at once for a new company or an SME. The family credit
 *    comes off the IS left after them, its excess refunded (CGI art. 199
 *    ter E through art. 220 G, `Cgi_199_ter_e.imputationDuCredit`).
 * 6. Contribution exceptionnelle of large companies (loi n° 2025-127, art.
 *    48, `exceptionalContribution`): computed on the exercices the text
 *    concerns, added to the tax when the company is liable.
 */

import * as F2033_2033_b from '@kledg/law/F2033_2033_b'
import * as F2050_2058_a from '@kledg/law/F2050_2058_a'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { cents, money, date, integer, isoDate, percentOf, textInForce, UNIT } from '@kledg/law/valeurs'
import * as Cgi_199_ter_b from '@kledg/law/Cgi_199_ter_b'
import * as Cgi_199_ter_e from '@kledg/law/Cgi_199_ter_e'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_220_e from '@kledg/law/Cgi_220_e'
import * as Cgi_220_z_quater from '@kledg/law/Cgi_220_z_quater'
import * as Cgi_220_quinquies from '@kledg/law/Cgi_220_quinquies'
import * as Loi_2025_127_48 from '@kledg/law/Loi_2025_127_48'
import { formatBp, formatEuros } from '@/lib/utils/law-format'
import { carryBackCap, corporateTaxAsFiled, corporateTaxOf, deficitShareAboveBp, deficitWholeImputationCents, dureeOf, liasseMillesimeOf, reducedRateTurnover, roundToEuro, socialContributionOf, type FiscalYearDuration } from './rules'
import { heldScope, LawNotHeldError } from '@/lib/law/held'
import type { CorporateTaxSourceKey } from './sources'
import { nearestHeldMillesime, type MillesimeChoice } from '@/lib/forms/millesime'

export type CorporateTaxRegime = 'normal' | 'simplified'

/** Where a line of the worksheet comes from. */
type AdjustmentOrigin = 'books' | 'group' | 'manual'

/** A reintegration or a deduction of the tax result. Amounts positive. */
export interface Adjustment {
  id: string
  kind: 'reintegration' | 'deduction'
  origin: AdjustmentOrigin
  label: string
  amountCents: number
  /** Line of the 2033-B-SD (régime simplifié) and of the 2058-A-SD (régime normal), null when the form has no line of its own. */
  form: { simplified: string | null; normal: string | null }
  /** A box of the form that details the line without adding to any total (2A of line XA, M8 of WQ, ZI of XG, 346 of 350). */
  memo?: { simplified: string | null; normal: string | null; amountCents: number; label: string }
  source: CorporateTaxSourceKey | null
  hint: string
  /** Counts in the global amount of the expenses of CGI art. 39, 4 the associés approve with the accounts (art. 223 quater). */
  sumptuary?: boolean
}

export interface CreditLine {
  id: string
  label: string
  amountCents: number
  /** A reduction set off within the IS only (mécénat): the excess is not paid back. */
  nonRefundable?: boolean
  /** The family credit (CGI art. 244 quater F): set off against the IS left after the mécénat reduction and the research credit, the excess refunded (art. 199 ter E through art. 220 G). */
  family?: boolean
  /** The research and innovation credit (CGI art. 244 quater B): set off against the IS of the year, the excess a claim on the State (art. 199 ter B); `sme` when the company claims to be a small or medium one (innovation expenses typed). */
  research?: { sme: boolean }
  /** The credit for productive investments overseas (CGI art. 244 quater W) of an investment put into service in the exercice: set off against the IS left after the family credit, the excess refunded (art. 199 ter U through art. 220 Z quater). */
  overseas?: boolean
}

/** The option to carry the deficit of the year back to the profit of the exercice before (CGI art. 220 quinquies). */
export interface CarryBackInput {
  /** Amount the company asks to carry back. */
  requestedCents: number
  /**
   * The exercice before, as filed: its taxable profit, whether it had the
   * reduced rate and its length (the ceiling of the reduced rate). Null when
   * its return is not recorded: nothing is carried back and the worksheet
   * says why.
   */
  previous: { profitCents: number; reducedRate: boolean; duration: FiscalYearDuration; /** Closing day of that exercice: the rates it bore. */ closingDate: string } | null
  /** Part of that profit distributed: off the ceiling (art. 220 quinquies, I, first paragraph). */
  distributedCents?: number
  /** Part of that profit whose tax was paid with credits or reductions: its undistributed share comes off the ceiling (`carryBack` creditPaidProfitCents; form 2039-SD, lines 5 and 7). */
  excludedCents?: number
  /** The exercice is that of a sale or total cessation, or of a dissolution (CGI art. 220 quinquies, II): no carry-back. */
  optionExcluded?: boolean
}

export interface ComputeInput {
  regime: CorporateTaxRegime
  /** Closing day of the exercice: the day the rules of @kledg/law are read at. */
  closingDate: string
  duration: FiscalYearDuration
  /** Result of the income statement of the year (after the 69 accounts), closing entry excluded. */
  accountingResultCents: number
  adjustments: Adjustment[]
  credits: CreditLine[]
  /** Deficits carried forward available at the start of the year; null when not known (computed as none). */
  deficitsOpeningCents: number | null
  /** Chiffre d'affaires of the year (comptes 70, credit minus debit), not annualized. */
  turnoverCents: number
  capitalPaidUp: boolean | null
  naturalPersons75: boolean | null
  /** Debt waivers received in a conciliation or an insolvency procedure: they raise the 1 000 000 € limit (CGI art. 209, I). */
  debtWaiversCents?: number
  /** Deficits transferred to the company during the year (2058-B K4 bis, 2033-D 982 bis). */
  transferredDeficitsCents?: number
  carryBack?: CarryBackInput | null
  /**
   * What the contribution exceptionnelle of large companies needs beyond
   * this exercice (loi n° 2025-127, art. 48): the exercices closed before
   * this one that the contribution counts, and the turnover and IS of the
   * exercice before (null when Kledg does not hold them: counted as 0).
   * Absent: not computed.
   */
  exceptional?: { earlierClosings: number; previous: { turnoverCents: number; duration: FiscalYearDuration; closingDate: string } | null; previousTaxCents: number | null } | null
  /** Day the company was created: the immediate refund of a research credit claim of a new company (CGI art. 199 ter B, II). */
  foundationDate?: string | null
}

/** The research credit of the year set off against its IS, and its claim (CGI art. 199 ter B, I and II; art. 220 B). */
export interface ResearchCreditUse {
  creditCents: number
  imputedCents: number
  /** The excess: a claim on the State, used to pay the IS of the exercices closed from `firstClosing` to `lastClosing`, refunded at `term` if unused. */
  claimCents: number
  firstClosing: string | null
  lastClosing: string | null
  term: string | null
  /** The claim is refunded at once: new company (with `foundationDate`), or a small or medium company (innovation expenses typed). */
  refundableNow: boolean
  ground: ImmediateRefund['kind'] | null
}

/** Contribution exceptionnelle sur les bénéfices des grandes entreprises (loi n° 2025-127, art. 48, `exceptionalContribution`). */
export interface ExceptionalContributionResult {
  /** Turnover of the exercice and of the one before, brought to twelve months (`exceptionalContributionTurnover`). */
  turnoverCents: number
  previousTurnoverCents: number
  /** The turnover and the IS of the exercice before are known (the IS from its recorded return). */
  previousKnown: boolean
  secondExercice: boolean
  liable: boolean
  ratePercent: number
  baseCents: number
  contributionCents: number
}

export interface WorksheetLine {
  id: string
  kind: 'result' | 'reintegration' | 'deduction' | 'subtotal' | 'deficits' | 'total'
  origin: AdjustmentOrigin | 'total'
  label: string
  /** Form line on the 2033-B-SD or 2058-A-SD of the company's regime. */
  formLine: string | null
  /** Signed for result lines (a loss is negative), positive for adjustments. */
  amountCents: number
  /** Whole euros to type on the form. */
  euros: number
  /** A box that details the line without adding to any total (2A, M8, ZI, 346), in whole euros. */
  memo?: { formLine: string; euros: number; label: string }
  hint: string
  source: CorporateTaxSourceKey | null
}

export interface ReducedRateEligibility {
  /** True: every condition met; false: one is not; null: a question is not answered. */
  eligible: boolean | null
  turnoverAnnualCents: number
  turnoverOk: boolean
  capitalPaidUp: boolean | null
  naturalPersons75: boolean | null
}

export interface CorporateTaxComputation {
  regime: CorporateTaxRegime
  /** The millésime of the tax result table (2033-B-SD or 2058-A-SD) whose lines and arithmetic are used: the closing's, else the nearest one @kledg/law holds (lib/forms/millesime.ts). */
  tableMillesime: MillesimeChoice
  lines: WorksheetLine[]
  accountingResultCents: number
  /** Tax result before deficits, rounded to the euro (2033-B 352/354, 2058-A XI/XJ). */
  resultBeforeDeficitsCents: number
  deficits: {
    known: boolean
    openingCents: number
    /** Deficits transferred to the company during the year (K4 bis, 982 bis), added to the opening. */
    transferredCents: number
    /** Debt waivers raising the 1 000 000 € limit. */
    waiversCents: number
    /** Most that the profit could absorb (art. 209, I), rounded to the euro. */
    capCents: number
    imputedCents: number
    /** The loss of the year carried forward: the deficit less what is carried back. */
    createdCents: number
    /** Part of the loss of the year carried back (2058-A ZL, 2033-B 356). */
    carriedBackCents: number
    closingCents: number
  }
  /** The carry-back option, when the user typed one. */
  carryBack: {
    requestedCents: number
    /** The profit of the exercice before is known (its return recorded). */
    previousKnown: boolean
    /** Deficit of the exercice, before the option. */
    deficitCents: number
    /** Profit declared for the exercice before (0 when not known). */
    previousProfitCents: number
    /** Parts of that profit the user took off: distributed; exempt or paid with credits. */
    distributedCents: number
    excludedCents: number
    /** Least of that profit, of 1 000 000 € and of the profit neither distributed nor excluded. */
    ceilingCents: number
    carriedBackCents: number
    /** The créance: the IS the exercice before bore on the part carried back. */
    receivableCents: number
    /** The exercice before: its closing day and its profit by rate (the two columns of form 2039-SD); null when not known. */
    previous: { closingDate: string; normalProfitCents: number; reducedProfitCents: number } | null
    /** The option is excluded on this exercice (sale, cessation, dissolution: CGI art. 220 quinquies, II): nothing carried back. */
    optionExcluded: boolean
  } | null
  /** Taxable profit after deficits (2033-B 370, 2058-A XN), 0 for a loss. */
  taxableProfitCents: number
  eligibility: ReducedRateEligibility
  reducedRate: { applied: boolean; ceilingCents: number; baseCents: number; taxCents: number }
  normalRate: { baseCents: number; taxCents: number }
  /** IS at the rates of art. 219 (reference of the acomptes, before credits). */
  corporateTaxCents: number
  /** The IS if the reduced rate applied, when a question is unanswered: what answering yes would change. */
  ifEligibleCents: number | null
  socialContribution: { exempt: boolean; allowanceCents: number; baseCents: number; cents: number }
  creditsCents: number
  /** Part of the mécénat reduction that the IS could not absorb: not paid back, carried to the five exercices after (CGI art. 220 E). */
  creditsLostCents: number
  /** Research credit set off and its claim, when a research credit is computed. */
  research: ResearchCreditUse | null
  /** The contribution exceptionnelle, when the exercice is one it concerns (null otherwise, or when not computed). */
  exceptionalContribution: ExceptionalContributionResult | null
  /** IS + contribution sociale + contribution exceptionnelle - credits: the tax of the year before acomptes. */
  totalCents: number
}

/** Lines of the 2033-B-SD and the 2058-A-SD shown on the worksheet (`resultatFiscal` of their modules). */
type Line2033B = '312' | '314' | '352' | '354' | '356' | '360' | '370' | '372'
type Line2058A = 'WA' | 'XE' | 'XW' | 'K7' | 'WR' | 'WS' | 'XF' | 'XH' | 'XI' | 'XJ' | 'ZL' | 'XL' | 'XN' | 'XO'
const FORM_LINES = {
  result: { simplified: ['312', '314'], normal: ['WA', 'WS'] },
  beforeDeficits: { simplified: ['352', '354'], normal: ['XI', 'XJ'] },
  deficits: { simplified: '360', normal: 'XL' },
  carryBack: { simplified: '356', normal: 'ZL' },
  taxable: { simplified: ['370', '372'], normal: ['XN', 'XO'] },
} as const satisfies Record<string, { simplified: Line2033B | readonly [Line2033B, Line2033B]; normal: Line2058A | readonly [Line2058A, Line2058A] }>

/** A box as the modules name it: 'Case316' gives 316, 'WD' gives WD. */
const boxOf = (c: { tag: string }) => c.tag.replace(/^Case/, '')

/** The amount of each box in cents, zero when absent; a box the table does not take throws. */
function boxReader(table: string, boxes: Record<string, number>, taken: readonly (readonly string[])[]) {
  const all = new Set<string>(taken.flat())
  for (const code of Object.keys(boxes)) {
    if (!all.has(code)) throw new RangeError(`${table} takes no box ${code}`)
  }
  const one = (code: string) => money(boxes[code] ?? 0, `${table} ${code}`)
  return { one, list: (codes: readonly string[]) => codes.map(one) }
}

const wholeEuros = (m: Parameters<typeof cents>[0]) => cents(m) / 100

/** The 2033-B-SD, cadre B, of the closing's millésime (`liasseMillesimeOf`), else of the nearest one held (`resultatFiscal`). */
function form2033B(closingDate: string, resultCents: number, boxes: Record<string, number>): MillesimeChoice & { lines: Record<Line2033B, number> } {
  const heldMillesime = nearestHeldMillesime(liasseMillesimeOf(closingDate), (millesime) => holdsMillesime(F2033_2033_b, millesime))
  if (!heldMillesime) throw new LawNotHeldError('le tableau 2033-B-SD', closingDate)
  // The boxes of cadre B its `resultatFiscal` adds: `casesDesListes` of the 2033-B module
  const lists = F2033_2033_b.casesDesListes({ millesimeIn: millesimeIn(F2033_2033_b, heldMillesime.millesime, '2033-B-SD') })
  const reintegrations = lists.reintegrations.map(boxOf)
  const deductions = lists.deductions.map(boxOf)
  const b = boxReader('2033-B-SD (B)', boxes, [reintegrations, deductions])
  const r = F2033_2033_b.resultatFiscal({
    millesimeIn: millesimeIn(F2033_2033_b, heldMillesime.millesime, '2033-B-SD'),
    ligne310In: money(resultCents, 'accountingResultCents'),
    reintegrationsIn: b.list(reintegrations),
    deductionsIn: b.list(deductions),
    reportEnArriereDemandeIn: money(0),
    beneficeExercicePrecedentIn: money(0),
    deficitsAnterieursIn: money(0),
  })
  return {
    ...heldMillesime,
    lines: {
      '312': wholeEuros(r.ligne312), '314': wholeEuros(r.ligne314), '352': wholeEuros(r.ligne352), '354': wholeEuros(r.ligne354),
      '356': wholeEuros(r.ligne356), '360': wholeEuros(r.ligne360), '370': wholeEuros(r.ligne370), '372': wholeEuros(r.ligne372),
    },
  }
}

/** The 2058-A-SD of the closing's millésime (`liasseMillesimeOf`), else of the nearest one held (`resultatFiscal`). */
function form2058A(closingDate: string, resultCents: number, boxes: Record<string, number>): MillesimeChoice & { lines: Record<Line2058A, number> } {
  const heldMillesime = nearestHeldMillesime(liasseMillesimeOf(closingDate), (millesime) => holdsMillesime(F2050_2058_a, millesime))
  if (!heldMillesime) throw new LawNotHeldError('le tableau 2058-A-SD', closingDate)
  // The boxes each list of its `resultatFiscal` takes (sub-totals XE, XW, K7, XF, the other reintegrations and deductions): `casesDesListes` of the 2058-A module
  const l = F2050_2058_a.casesDesListes({ millesimeIn: millesimeIn(F2050_2058_a, heldMillesime.millesime, '2058-A-SD') })
  const lists = { xe: l.chargesNonAdmises.map(boxOf), xw: l.provisionsAmendesChargesFinancieres.map(boxOf), k7: l.quotesParts.map(boxOf), reintegrations: l.autresReintegrations.map(boxOf), xf: l.abattementsEtExonerations.map(boxOf), deductions: l.autresDeductions.map(boxOf) }
  const b = boxReader('2058-A-SD', boxes, [lists.xe, lists.xw, lists.k7, lists.reintegrations, lists.xf, lists.deductions, ['WB']])
  const r = F2050_2058_a.resultatFiscal({
    millesimeIn: millesimeIn(F2050_2058_a, heldMillesime.millesime, '2058-A-SD'),
    resultatComptableIn: money(resultCents, 'accountingResultCents'),
    ligneWbIn: b.one('WB'),
    chargesNonAdmisesIn: b.list(lists.xe),
    provisionsAmendesChargesFinancieresIn: b.list(lists.xw),
    quotesPartsIn: b.list(lists.k7),
    autresReintegrationsIn: b.list(lists.reintegrations),
    abattementsEtExonerationsIn: b.list(lists.xf),
    autresDeductionsIn: b.list(lists.deductions),
    reportEnArriereDemandeIn: money(0),
    beneficeExercicePrecedentIn: money(0),
    deficitsAnterieursIn: money(0),
  })
  return {
    ...heldMillesime,
    lines: {
      WA: wholeEuros(r.ligneWa), XE: wholeEuros(r.ligneXe), XW: wholeEuros(r.ligneXw), K7: wholeEuros(r.ligneK7), WR: wholeEuros(r.ligneWr), WS: wholeEuros(r.ligneWs), XF: wholeEuros(r.ligneXf),
      XH: wholeEuros(r.ligneXh), XI: wholeEuros(r.ligneXi), XJ: wholeEuros(r.ligneXj), ZL: wholeEuros(r.ligneZl), XL: wholeEuros(r.ligneXl), XN: wholeEuros(r.ligneXn), XO: wholeEuros(r.ligneXo),
    },
  }
}

/** Sub-totals of the 2058-A-SD (notice n° 2032), as `resultatFiscal` of the 2058-A modules computes them. */
const SUBTOTALS_2058A = [
  { id: 'subtotal-xe', formLine: 'XE', label: 'Charges non admises en déduction du résultat fiscal' },
  { id: 'subtotal-xw', formLine: 'XW', label: 'Provisions, charges à payer, amendes et charges financières non déductibles' },
  { id: 'subtotal-k7', formLine: 'K7', label: 'Quotes-parts de bénéfices et résultats de l’article 209 B' },
] as const satisfies ReadonlyArray<{ id: string; formLine: Line2058A; label: string }>
const pick = (pair: readonly [string, string], negative: boolean) => (negative ? pair[1] : pair[0])

export function eligibilityOf(input: Pick<ComputeInput, 'closingDate' | 'turnoverCents' | 'duration' | 'capitalPaidUp' | 'naturalPersons75'>): ReducedRateEligibility {
  // "inférieur ou égal à 10 000 000 €" for years opened from 1 January 2021 (BOI-IS-LIQ-20-10 § 1 and 10; "au plus", § 30): `corporateTax` of @kledg/law
  const { turnoverOk, turnoverAnnualCents } = reducedRateTurnover(input.closingDate, input.turnoverCents, input.duration)
  const answers = [input.capitalPaidUp, input.naturalPersons75]
  const eligible = !turnoverOk || answers.includes(false) ? false : answers.includes(null) ? null : true
  return { eligible, turnoverAnnualCents, turnoverOk, capitalPaidUp: input.capitalPaidUp, naturalPersons75: input.naturalPersons75 }
}

export function computeCorporateTax(input: ComputeInput): CorporateTaxComputation {
  const euros = (cents: number) => Math.round(roundToEuro(cents, input.closingDate) / 100)
  const regime = input.regime
  const reintegrations = input.adjustments.filter((a) => a.kind === 'reintegration' && a.amountCents !== 0)
  const deductions = input.adjustments.filter((a) => a.kind === 'deduction' && a.amountCents !== 0)
  // 1. Tax result: each line in whole euros, the totals add the rounded lines.
  const resultRounded = roundToEuro(input.accountingResultCents, input.closingDate)
  const sum = (list: Adjustment[]) => list.reduce((s, a) => s + roundToEuro(a.amountCents, input.closingDate), 0)
  // The table of the regime adds its boxes, each rounded to the euro (`resultatFiscal` of the 2033-B and 2058-A modules);
  // an adjustment without a box of the table (none today) is added beside it.
  const boxes: Record<string, number> = {}
  for (const a of [...reintegrations, ...deductions]) {
    const box = a.form[regime]
    if (box !== null) boxes[box] = (boxes[box] ?? 0) + a.amountCents
  }
  const unboxed = (list: Adjustment[]) => sum(list.filter((a) => a.form[regime] === null))
  const form2058 = regime === 'normal' ? form2058A(input.closingDate, resultRounded, boxes) : null
  const form2033 = form2058 ? null : form2033B(input.closingDate, resultRounded, boxes)
  const beforeDeficitsEuros = form2058 ? form2058.lines.XI - form2058.lines.XJ : form2033 ? form2033.lines['352'] - form2033.lines['354'] : 0
  const table = form2058 ?? form2033
  const tableMillesime: MillesimeChoice = table ? { millesime: table.millesime, requestedMillesime: table.requestedMillesime } : { millesime: liasseMillesimeOf(input.closingDate), requestedMillesime: liasseMillesimeOf(input.closingDate) }
  const resultBeforeDeficitsCents = beforeDeficitsEuros * 100 + unboxed(reintegrations) - unboxed(deductions)

  // 2. Deficits (art. 209, I) and the carry-back of the year's loss (art. 220 quinquies).
  const known = input.deficitsOpeningCents !== null
  const openingCents = roundToEuro(Math.max(input.deficitsOpeningCents ?? 0, 0), input.closingDate)
  const transferredCents = roundToEuro(Math.max(input.transferredDeficitsCents ?? 0, 0), input.closingDate)
  const waiversCents = Math.max(input.debtWaiversCents ?? 0, 0)
  const availableCents = openingCents + transferredCents
  // The deficits are offset against the profit in whole euros (`deficitCarryForward`), and the taxable profit is rounded to the
  // euro as the IS base is (CGI art. 219, I; 2033-B line 370, 2058-A XN): the imputation is what the rounding leaves.
  heldScope(Cgi_209, 'l’imputation des déficits (CGI, art. 209, I)', input.closingDate)
  const offset = Cgi_209.imputationDeficits({
    dateAppreciationIn: date(input.closingDate),
    resultatFiscalIn: money(resultBeforeDeficitsCents),
    deficitsAnterieursIn: money(availableCents),
    abandonsProcedureIn: money(waiversCents),
    abandonsArticle39In: money(0),
  })
  const profitBeforeDeficitsCents = Math.max(resultBeforeDeficitsCents, 0)
  const capCents = Math.min(roundToEuro(cents(offset.plafond), input.closingDate), profitBeforeDeficitsCents)
  const taxableAfterDeficitsCents = profitBeforeDeficitsCents === 0 ? 0 : roundToEuro(cents(offset.beneficeImposable), input.closingDate)
  const imputedCents = profitBeforeDeficitsCents - taxableAfterDeficitsCents
  const deficitCents = resultBeforeDeficitsCents < 0 ? -resultBeforeDeficitsCents : 0
  let carryBack: CorporateTaxComputation['carryBack'] = null
  if (input.carryBack) {
    const previous = input.carryBack.previous
    const requestedCents = roundToEuro(Math.max(input.carryBack.requestedCents, 0), input.closingDate)
    const previousProfit = roundToEuro(Math.max(previous?.profitCents ?? 0, 0), input.closingDate)
    const distributedCents = roundToEuro(Math.max(input.carryBack.distributedCents ?? 0, 0), input.closingDate)
    const excludedCents = roundToEuro(Math.max(input.carryBack.excludedCents ?? 0, 0), input.closingDate)
    // "dans la limite de la fraction non distribuée de ce bénéfice et à l'exclusion du bénéfice [...] dont l'impôt a été payé au moyen de crédits d'impôt" (I, first paragraph); "dans la limite du montant le plus faible entre le bénéfice déclaré [...] et un montant de 1 000 000 €" (third paragraph): `carryBack` of @kledg/law.
    // The excluded profit typed is the one whose tax was paid with credits or reductions, as on form 2039-SD (lines 5 and 7): only its undistributed share comes off (BOI-IS-DEF-20-10 § 180).
    heldScope(Cgi_220_quinquies, 'le report en arrière des déficits (CGI, art. 220 quinquies)', input.closingDate)
    const rule = Cgi_220_quinquies.reportEnArriere({
      dateAppreciationIn: date(input.closingDate),
      deficitIn: money(deficitCents),
      montantOptionIn: money(requestedCents),
      beneficePrecedentIn: money(previousProfit),
      beneficeDistribueIn: money(distributedCents),
      beneficeExcluIn: money(0),
      beneficeImpotPayeParCreditsIn: money(excludedCents),
      optionExclueIn: input.carryBack.optionExcluded === true,
    })
    const ceilingCents = cents(rule.limite)
    const carriedBackCents = Math.min(cents(rule.deficitReporteEnArriere), deficitCents)
    // The créance: the excess of IS of the exercice before, at the rates it bore (art. 220 quinquies, I, fourth paragraph, `carryBackClaim`).
    // The exercice before is read as filed: the reduced rate as it had it, the turnover and capital set to the values that open or close it (`corporateTaxAsFiled`).
    const previousBases = previous ? corporateTaxAsFiled(previous.closingDate, previousProfit, previous.reducedRate, previous.duration) : null
    const receivableCents = previous ? carryBackClaimOf(input.closingDate, previous, previousProfit, carriedBackCents) : 0
    carryBack = {
      requestedCents,
      previousKnown: previous !== null,
      deficitCents,
      previousProfitCents: previousProfit,
      distributedCents,
      excludedCents,
      ceilingCents,
      carriedBackCents,
      receivableCents,
      previous: previous && previousBases ? { closingDate: previous.closingDate, normalProfitCents: previousBases.normalBaseCents, reducedProfitCents: previousBases.reducedBaseCents } : null,
      optionExcluded: input.carryBack.optionExcluded === true,
    }
  }
  const carriedBackCents = carryBack?.carriedBackCents ?? 0
  const createdCents = deficitCents - carriedBackCents
  const closingCents = availableCents - imputedCents + createdCents
  const taxableProfitCents = taxableAfterDeficitsCents

  // 3. IS at 15 % and 25 % (art. 219, I).
  const eligibility = eligibilityOf(input)
  const company = { profitCents: taxableProfitCents, turnoverCents: input.turnoverCents, duration: input.duration }
  const tax = corporateTaxOf(input.closingDate, { ...company, capitalPaidUp: input.capitalPaidUp, naturalPersons75: input.naturalPersons75 })
  // The ceiling, in whole euros like the bases (CGI art. 1649 undecies)
  const ceilingCents = roundToEuro(tax.ceilingCents, input.closingDate)
  const applied = tax.reducedRateApplies
  const ifEligibleCents = eligibility.eligible === null ? corporateTaxOf(input.closingDate, { ...company, capitalPaidUp: true, naturalPersons75: true }).taxCents : null

  // 4. Contribution sociale (art. 235 ter ZC).
  const social = socialContributionOf(input.closingDate, { taxCents: tax.taxCents, turnoverCents: input.turnoverCents, duration: input.duration, capitalPaidUp: input.capitalPaidUp, naturalPersons75: input.naturalPersons75 })
  const { exempt, allowanceCents } = social
  const socialBaseCents = social.baseCents
  // In whole euros like the IS (CGI art. 1657, 1 bis)
  const socialCents = social.cents

  // 5. Credits, in the order of the relevé de solde (2572-SD, Solde2572_releve: II-B, the créances reportables, before II-C,
  // the restituables): the mécénat reduction within the IS (@kledg/law Cgi_220_e.imputation, CGI art. 220 E), its excess
  // carried to the five exercices after; the research credit; the family credit (below). Kledg keeps no excess of earlier
  // exercices: none is imputed.
  // PRODUCT: a credit line typed by the user (a credit Kledg does not compute) is a refundable credit counted in full on the IS of the year (2572-SD, II-C)
  const sumOf = (keep: (c: CreditLine) => boolean) => input.credits.filter(keep).reduce((s, c) => s + Math.max(c.amountCents, 0), 0)
  const nonRefundableCents = sumOf((c) => c.nonRefundable === true)
  const familyCents = sumOf((c) => c.family === true && !c.nonRefundable && !c.research)
  const overseasCents = sumOf((c) => c.overseas === true && !c.nonRefundable && !c.research && !c.family)
  const refundableCents = sumOf((c) => !c.nonRefundable && !c.research && !c.family && !c.overseas)
  const researchCents = sumOf((c) => c.research !== undefined)
  const patronageRule = heldScope(Cgi_220_e, 'l’imputation de la réduction d’impôt mécénat (CGI, art. 220 E)', input.closingDate, () =>
    Cgi_220_e.imputation({ dateAppreciationIn: date(input.closingDate), impotIn: money(Math.max(tax.taxCents, 0)), reductionDeLExerciceIn: money(nonRefundableCents), excedentsAnterieursIn: [] }),
  )
  const patronage = { totalImputedCents: cents(patronageRule.totalImpute) }
  const creditsLostCents = cents(patronageRule.reporte)
  // The research credit on the IS left after the mécénat reduction (2572-SD: II-B before II-C), the excess a claim on the State
  // (CGI art. 199 ter B, I, `researchCreditImputation`), used over the three years after or refunded (`researchCreditClaimUse`,
  // `researchCreditClaimRefund`). Kledg keeps no claim of earlier exercices: none is used here.
  const research = researchCents > 0 ? researchUse(input, researchCents, Math.max(tax.taxCents - patronage.totalImputedCents, 0)) : null
  // The family credit (CGI art. 244 quater F) on the IS left after them, the excess refunded (CGI art. 220 G, which applies
  // art. 199 ter E to the IS: Cgi_199_ter_e.imputationDuCredit, on the closing day of the exercice of the expenses)
  const family =
    familyCents > 0
      ? heldScope(Cgi_199_ter_e, 'l’imputation du crédit d’impôt famille (CGI, art. 199 ter E et 220 G)', input.closingDate, () =>
          Cgi_199_ter_e.imputationDuCredit({ dateAppreciationIn: date(input.closingDate), creditIn: money(familyCents), impotDuIn: money(Math.max(tax.taxCents - patronage.totalImputedCents - (research?.imputedCents ?? 0), 0)) }),
        )
      : null
  const familyCreditCents = family ? cents(family.creditImpute) + cents(family.excedentRestitue) : 0
  // The overseas investment credit (CGI art. 244 quater W) on the IS left after them, the excess refunded (CGI art. 220 Z quater,
  // which applies art. 199 ter U to the IS: Cgi_220_z_quater.imputationDuCredit, on the closing day of the exercice of the
  // putting into service, the only one whose credits reach here)
  const overseas =
    overseasCents > 0
      ? heldScope(Cgi_220_z_quater, 'l’imputation du crédit d’impôt pour investissement outre-mer (CGI, art. 199 ter U et 220 Z quater)', input.closingDate, () =>
          Cgi_220_z_quater.imputationDuCredit({ dateAppreciationIn: date(input.closingDate), creditIn: money(overseasCents), impotSurLesSocietesDuIn: money(Math.max(tax.taxCents - patronage.totalImputedCents - (research?.imputedCents ?? 0) - (family ? cents(family.creditImpute) : 0), 0)) }),
        )
      : null
  const overseasCreditCents = overseas ? cents(overseas.creditImpute) + cents(overseas.excedentRestitue) : 0
  const creditsCents = refundableCents + familyCreditCents + overseasCreditCents + patronage.totalImputedCents + (research?.imputedCents ?? 0)

  // 6. Contribution exceptionnelle of large companies (loi n° 2025-127, art. 48), on the turnover brought to twelve months.
  const exceptional = input.exceptional ? exceptionalOf(input, input.exceptional, tax.taxCents) : null

  const negative = resultBeforeDeficitsCents < 0
  const resultLoss = input.accountingResultCents < 0
  const adjustmentLine = (a: Adjustment): WorksheetLine => ({
    id: a.id,
    kind: a.kind,
    origin: a.origin,
    label: a.label,
    formLine: a.form[regime],
    amountCents: a.amountCents,
    euros: euros(a.amountCents),
    ...(a.memo && a.memo[regime] ? { memo: { formLine: a.memo[regime] as string, euros: euros(a.memo.amountCents), label: a.memo.label } } : {}),
    hint: a.hint,
    source: a.source,
  })
  const total = (id: string, label: string, formLine: string, cents: number, hint: string): WorksheetLine => ({ id, kind: 'subtotal', origin: 'total', label, formLine, amountCents: cents, euros: euros(cents), hint, source: 'notice2032' })
  // 2058-A-SD: sub-totals of the boxes each one adds, then total I and total II.
  const reintegrationTotals: WorksheetLine[] = []
  const deductionTotals: WorksheetLine[] = []
  if (form2058) {
    // The totals of the 2058-A-SD of the closing's millésime (`resultatFiscal`), on the lines rounded to the euro
    const form = form2058
    for (const sub of SUBTOTALS_2058A) {
      if (form.lines[sub.formLine] !== 0) reintegrationTotals.push(total(sub.id, sub.label, sub.formLine, form.lines[sub.formLine] * 100, `Sous-total ${sub.formLine} du tableau 2058-A-SD.`))
    }
    reintegrationTotals.push(total('total-1', 'Total I', 'WR', form.lines.WR * 100, 'Bénéfice comptable et réintégrations.'))
    deductionTotals.push(total('total-2', 'Total II', 'XH', form.lines.XH * 100, 'Perte comptable et déductions.'))
  }
  const lines: WorksheetLine[] = [
    {
      id: 'result',
      kind: 'result',
      origin: 'books',
      label: resultLoss ? 'Perte comptable de l’exercice' : 'Bénéfice comptable de l’exercice',
      formLine: pick(FORM_LINES.result[regime], resultLoss),
      amountCents: input.accountingResultCents,
      euros: euros(input.accountingResultCents),
      hint: 'Résultat du compte de résultat, écritures validées, hors écriture de clôture.',
      source: null,
    },
    ...reintegrations.map(adjustmentLine),
    ...reintegrationTotals,
    ...deductions.map(adjustmentLine),
    ...deductionTotals,
    {
      id: 'before-deficits',
      kind: 'subtotal',
      origin: 'total',
      label: negative ? 'Déficit avant imputation des déficits antérieurs' : 'Bénéfice avant imputation des déficits antérieurs',
      formLine: pick(FORM_LINES.beforeDeficits[regime], negative),
      amountCents: resultBeforeDeficitsCents,
      euros: euros(resultBeforeDeficitsCents),
      hint: 'Résultat comptable, plus les réintégrations, moins les déductions, chaque ligne arrondie à l’euro le plus proche.',
      source: null,
    },
    {
      id: 'deficits',
      kind: 'deficits',
      origin: known ? 'manual' : 'total',
      label: 'Déficits antérieurs imputés',
      formLine: FORM_LINES.deficits[regime],
      amountCents: imputedCents,
      euros: euros(imputedCents),
      hint: known
        ? `Déficits reportables au début de l’exercice : ${euros(openingCents)} €${transferredCents > 0 ? `, déficits transférés (2058-B K4 bis, 2033-D 982 bis) : ${euros(transferredCents)} €` : ''}. Imputation limitée à ${waiversCents > 0 ? `${formatEuros(deficitWholeImputationCents(input.closingDate))} relevés de ${euros(waiversCents)} € d’abandons de créances reçus en conciliation ou en procédure collective` : formatEuros(deficitWholeImputationCents(input.closingDate))}, majorés de ${formatBp(deficitShareAboveBp(input.closingDate))} du bénéfice au-delà.`
        : 'Déficits reportables au début de l’exercice non renseignés : comptés à zéro.',
      source: 'cgi209',
    },
    ...(carryBack
      ? [
          {
            id: 'carry-back',
            kind: 'deficits' as const,
            origin: 'manual' as const,
            label: 'Déficit de l’exercice reporté en arrière',
            formLine: FORM_LINES.carryBack[regime],
            amountCents: carriedBackCents,
            euros: euros(carriedBackCents),
            hint: !carryBack.previousKnown
              ? 'Le bénéfice de l’exercice précédent n’est pas connu : enregistrez le dépôt de sa déclaration pour calculer le report en arrière.'
              : `Option de l’article 220 quinquies du CGI, à exercer sur la déclaration de résultat et le formulaire 2039-SD : au plus le déficit de l’exercice, le bénéfice de l’exercice précédent et ${formatEuros(carryBackCap(input.closingDate))} (plafond ${euros(carryBack.ceilingCents)} €). Créance estimée : ${euros(carryBack.receivableCents)} €, l’impôt supporté par l’exercice précédent sur la part reportée. ${carryBack.distributedCents + carryBack.excludedCents > 0 ? `Le plafond tient compte de ${euros(carryBack.distributedCents + carryBack.excludedCents)} € de bénéfice précédent distribué ou dont l’impôt a été payé par des crédits ou réductions (de ce dernier, seule la part non distribuée est retirée).` : 'Saisissez à la main la part de ce bénéfice distribuée, et celle dont l’impôt a été payé par des crédits ou réductions : elles sont retirées du plafond.'} L’option est exclue pour l’exercice d’une cession ou cessation totale, d’une fusion ou d’un jugement de liquidation.`,
            source: 'cgi220quinquies' as const,
          },
        ]
      : []),
    {
      id: 'taxable',
      kind: 'total',
      origin: 'total',
      label: negative ? 'Déficit reportable en avant' : 'Résultat fiscal (bénéfice imposable)',
      formLine: pick(FORM_LINES.taxable[regime], negative),
      amountCents: negative ? -createdCents : taxableProfitCents,
      euros: euros(negative ? -createdCents : taxableProfitCents),
      hint: negative ? 'La perte s’ajoute aux déficits reportables des exercices suivants.' : 'Base de l’impôt sur les sociétés.',
      source: null,
    },
  ]

  return {
    regime,
    tableMillesime,
    lines,
    accountingResultCents: input.accountingResultCents,
    resultBeforeDeficitsCents,
    deficits: { known, openingCents, transferredCents, waiversCents, capCents, imputedCents, createdCents, carriedBackCents, closingCents },
    carryBack,
    taxableProfitCents,
    eligibility,
    reducedRate: { applied, ceilingCents, baseCents: tax.reducedBaseCents, taxCents: tax.reducedTaxCents },
    normalRate: { baseCents: tax.normalBaseCents, taxCents: tax.normalTaxCents },
    corporateTaxCents: tax.taxCents,
    ifEligibleCents,
    socialContribution: { exempt, allowanceCents, baseCents: socialBaseCents, cents: socialCents },
    creditsCents,
    creditsLostCents,
    research,
    exceptionalContribution: exceptional,
    totalCents: tax.taxCents + socialCents + (exceptional?.contributionCents ?? 0) - creditsCents,
  }
}

/**
 * The créance of the carry-back: the IS of the exercice before at the rates of art. 219, I in force at its closing, less the
 * same IS on the profit less the deficit carried back (art. 220 quinquies, I, fourth paragraph). None when art. 219 holds no
 * version at that closing (its versions start in 2023).
 */
function carryBackClaimOf(closing: string, previous: { closingDate: string; reducedRate: boolean; duration: FiscalYearDuration }, previousProfitCents: number, carriedBackCents: number): number {
  const what = 'la créance de report en arrière (CGI, art. 220 quinquies)'
  heldScope(Cgi_220_quinquies, what, closing)
  const rule = Cgi_220_quinquies.montantDeLaCreance({
    dateAppreciationIn: date(closing),
    dateCloturePrecedentIn: date(previous.closingDate),
    beneficeImposePrecedentIn: money(previousProfitCents),
    deficitReporteEnArriereIn: money(carriedBackCents),
    chiffreAffairesPrecedentIn: money(0),
    dureeExercicePrecedentIn: dureeOf(previous.duration),
    capitalEntierementLibereIn: previous.reducedRate,
    detentionPersonnesPhysiquesIn: previous.reducedRate,
  })
  if (!rule.applicable || textInForce(Cgi_219, previous.closingDate) === null) throw new LawNotHeldError(what, closing)
  return cents(rule.creance)
}

/** Ground for an immediate refund of the research credit claim (CGI art. 199 ter B, II) Kledg can tell. */
type ImmediateRefund = { kind: 'new-company'; createdOn: string } | { kind: 'sme' }

function researchUse(input: ComputeInput, creditCents: number, taxDueCents: number): ResearchCreditUse {
  const asOf = input.closingDate
  heldScope(Cgi_199_ter_b, 'l’imputation du crédit d’impôt recherche (CGI, art. 199 ter B)', asOf)
  const imputation = Cgi_199_ter_b.imputationDuCredit({ dateAppreciationIn: date(asOf), creditIn: money(creditCents), impotDuIn: money(taxDueCents) })
  const imputedCents = cents(imputation.creditImpute)
  const claimCents = cents(imputation.creance)
  if (claimCents === 0) return { creditCents, imputedCents, claimCents: 0, firstClosing: null, lastClosing: null, term: null, refundableNow: false, ground: null }
  // The exercices whose IS the claim pays: those closed in the three calendar years after the year of the claim
  const window = Cgi_199_ter_b.utilisationDeLaCreance({ dateAppreciationIn: date(asOf), creanceDisponibleIn: money(claimCents), dateClotureExerciceIn: date(asOf), impotDuIn: money(0) })
  // A new company (year of creation and the four after) or a small or medium company is refunded at once (II); Kledg knows the
  // creation day, and the size only when innovation expenses are typed (only those companies have them)
  const sme = input.credits.some((c) => c.research?.sme)
  const grounds: ImmediateRefund[] = [...(input.foundationDate ? [{ kind: 'new-company' as const, createdOn: input.foundationDate }] : []), ...(sme ? [{ kind: 'sme' as const }] : [])]
  const Motif = Cgi_199_ter_b.MotifDeRemboursementImmediat
  const refund = (immediate?: ImmediateRefund) =>
    Cgi_199_ter_b.remboursementDeLaCreance({
      dateAppreciationIn: date(asOf),
      creanceNonUtiliseeIn: money(claimCents),
      dateDemandeIn: date(asOf),
      motifIn: !immediate ? Motif.AucunMotif(UNIT) : immediate.kind === 'new-company' ? Motif.EntrepriseNouvelle(date(immediate.createdOn)) : Motif.PetiteOuMoyenneEntreprise(UNIT),
    })
  const atTerm = refund()
  const now = grounds.find((g) => refund(g).remboursableImmediatement) ?? null
  return {
    creditCents,
    imputedCents,
    claimCents,
    firstClosing: isoDate(window.premiereCloture),
    lastClosing: isoDate(window.derniereCloture),
    term: isoDate(atTerm.dateTerme),
    refundableNow: now !== null,
    ground: now?.kind ?? null,
  }
}

function exceptionalOf(input: ComputeInput, extra: NonNullable<ComputeInput['exceptional']>, taxCents: number): ExceptionalContributionResult | null {
  const asOf = input.closingDate
  const twelveMonths = (closing: string, turnoverCents: number, duration: FiscalYearDuration) => {
    if (textInForce(Loi_2025_127_48, closing) === null) return Math.max(turnoverCents, 0)
    const length = duration.months !== null ? Loi_2025_127_48.DureeExercice.MoisEntiers(integer(duration.months)) : Loi_2025_127_48.DureeExercice.Jours(integer(duration.days))
    return cents(Loi_2025_127_48.chiffreDAffaires({ dateAppreciationIn: date(closing), chiffreAffairesIn: money(Math.max(turnoverCents, 0)), dureeExerciceIn: length }).chiffreAffairesDouzeMois)
  }
  const turnoverCents = twelveMonths(asOf, input.turnoverCents, input.duration)
  const previousTurnoverCents = extra.previous ? twelveMonths(extra.previous.closingDate, extra.previous.turnoverCents, extra.previous.duration) : 0
  const rule = exceptionalContributionOf(asOf, extra.earlierClosings, turnoverCents, previousTurnoverCents, Math.max(taxCents, 0), Math.max(extra.previousTaxCents ?? 0, 0))
  if (!rule || !rule.exerciceConcerne) return null
  return {
    turnoverCents,
    previousTurnoverCents,
    previousKnown: extra.previous !== null && extra.previousTaxCents !== null,
    secondExercice: rule.secondExercice,
    liable: rule.redevable,
    ratePercent: percentOf(rule.taux),
    baseCents: cents(rule.assiette),
    contributionCents: rule.redevable ? cents(rule.contribution) : 0,
  }
}

/** Loi n° 2025-127, art. 48 on an exercice closed on `closing`, or null when the text holds no rule for it. */
function exceptionalContributionOf(closing: string, earlierClosings: number, turnoverCents: number, previousTurnoverCents: number, taxCents: number, previousTaxCents: number) {
  if (!Number.isSafeInteger(earlierClosings) || earlierClosings < 0) throw new RangeError(`earlierClosings must be a whole number, 0 or more, got ${earlierClosings}`)
  if (textInForce(Loi_2025_127_48, closing) === null) return null
  const rule = Loi_2025_127_48.contributionExceptionnelle({
    dateAppreciationIn: date(closing),
    exercicesClosAuparavantIn: integer(earlierClosings),
    chiffreAffairesIn: money(turnoverCents),
    chiffreAffairesPrecedentIn: money(previousTurnoverCents),
    impotIn: money(taxCents),
    impotPrecedentIn: money(previousTaxCents),
  })
  return rule.applicable ? rule : null
}

/**
 * The exercices closed before `closing` that the contribution exceptionnelle
 * counts (loi n° 2025-127, art. 48, I): those the law concerns as a first
 * exercice (`exceptionalContribution` with no earlier closing), read at each
 * closing day so that the first day of the text stays the law's.
 */
export function exceptionalEarlierClosings(closings: readonly string[], closing: string): number {
  return closings.filter((day) => day < closing).filter((day) => {
    return exceptionalContributionOf(day, 0, 0, 0, 0, 0)?.exerciceConcerne === true
  }).length
}
