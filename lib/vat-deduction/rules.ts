/**
 * The coefficient de déduction of a company that makes taxable and exempt
 * operations (an organisme de formation whose training is exempt under CGI
 * art. 261, 4, 4° a and that sells other, taxed services). Pure: plain
 * values in cents and whole percents.
 *
 * - The VAT of a good or service is deductible "à proportion de son
 *   coefficient de déduction" (CGI ann. II art. 205), the product of the
 *   coefficients d'assujettissement, de taxation and d'admission
 *   (art. 206, I).
 * - Coefficient de taxation of a mixed use (art. 206, III, 3;
 *   BOI-TVA-DED-20-10-20 §50): turnover of the operations that open a right
 *   to deduct over the turnover of all the operations within the scope of
 *   VAT, of the calendar year, excluding tax. Exempt training sales are in
 *   the denominator only (§100); fixed asset disposals, débours,
 *   non-taxable subsidies and accessory financial operations are in neither
 *   (§150).
 * - Rounding: "Les quatre coefficients mentionnés au I sont arrondis par
 *   excès à la deuxième décimale" (art. 206, V, 2): each factor up to the
 *   next whole percent, then their product up again (BOI-TVA-DED-20-10-40
 *   §1: 0,5333 gives 0,54; 0,66 x 0,84 = 0,5544 gives 0,56).
 * - During year N the coefficient is provisional, from the turnover of the
 *   year before (BOI-TVA-DED-20-10-40, example 3); the definitive one,
 *   from the turnover of N, is set "avant le 25 avril de l'année suivante"
 *   (art. 206, V, 2) and the difference with the VAT actually deducted is
 *   regularised whatever its size (BOI-TVA-DED-20-10-20 §460): a complement of deduction on CA3 line 21
 *   (CA12 line 25), a reversement on CA3 line 15 (CA12 line 18) (notices of
 *   the 2026 forms).
 *
 * Kledg applies one coefficient to every expense of the company (the
 * coefficient d'admission stays per expense, lib/expense-reports/vat-recovery.ts):
 * an expense used only for taxed sales (coefficient de taxation 1) or only
 * for exempt ones (0) and the distinct sectors of art. 209 are adjusted by
 * hand (docs/organisme-de-formation.md). The yearly regularisations of
 * fixed assets over five or twenty years (art. 207, II; CIBS art. L223-25
 * from 2027) and the global one on an exit (art. 207, III) are computed in
 * fixed-asset-regularisation.ts and prepared as drafts of their own
 * (prepare-fixed-asset-regularisation.service.ts).
 */

import { ca12RegularisationLine, ca3RegularisationLine, type VatRegularisation } from '@kledg/law'
import * as Cgian2206 from '@kledg/law/Cgian2_206'
import * as Cgian2205 from '@kledg/law/Cgian2_205'
import { cents, date, decimal, isoDate, money, textInForce, Decimal, UNIT } from '@kledg/law/valeurs'
import { ValidationError } from '@/lib/accounting/errors'
import { CA12_LINES, CA3_LINES, VAT_FORMS_MILLESIME } from '@/lib/vat-returns/forms'

/** The facts of a mixed use the coefficients of ann. II art. 206 are computed from. */
interface CoefficientInput {
  /** Turnover of the year, excluding VAT, of the operations opening a right to deduct. */
  deductibleTurnoverCents?: number
  /** Turnover of the year, excluding VAT, of all the taxable operations. */
  taxableTurnoverCents?: number
  /** Coefficient d'assujettissement, 0 to 1; default 1. */
  liabilityShare?: number
  /** Coefficient d'admission, 0 to 1; default 1. */
  admissionShare?: number
  /** Became liable to VAT during the year. */
  liableDuringYear?: boolean
}

/** A coefficient in whole percents, rounded up to the second decimal by the rule (art. 206, V, 2). */
const wholePercent = (d: Decimal): number => Number((d.num * BigInt(100)) / d.den)

const share = (x: number, name: string) => {
  if (!Number.isFinite(x) || x < 0 || x > 1) throw new RangeError(`${name} must be between 0 and 1`)
  return decimal(x)
}

/** The coefficients of ann. II art. 206 (@kledg/law Cgian2_206.coefficientDeduction) of the calendar year of `asOf`, in whole percents, and the day they are set by. */
function coefficientOf(asOf: string, input: CoefficientInput): { taxationPercent: number; deductionPercent: number; settleBy: string } {
  const yearEnd = date(`${asOf.slice(0, 4)}-12-31`)
  if (!textInForce(Cgian2206, yearEnd)) throw new ValidationError(`Kledg ne connaît pas la règle du coefficient de déduction de TVA de ${asOf.slice(0, 4)} (CGI, ann. II, art. 206).`)
  const r = Cgian2206.coefficientDeduction({
    dateAppreciationIn: yearEnd,
    coefficientAssujettissementIn: share(input.liabilityShare ?? 1, 'liabilityShare'),
    usageIn: Cgian2206.UsageOperations.Mixte(UNIT),
    chiffreAffairesOuvrantDroitIn: money(input.deductibleTurnoverCents ?? 0, 'deductibleTurnoverCents'),
    chiffreAffairesImposableIn: money(input.taxableTurnoverCents ?? 0, 'taxableTurnoverCents'),
    coefficientAdmissionIn: share(input.admissionShare ?? 1, 'admissionShare'),
    redevableEnCoursDAnneeIn: input.liableDuringYear ?? false,
  })
  return { taxationPercent: wholePercent(r.taxation), deductionPercent: wholePercent(r.coefficient), settleBy: isoDate(r.dateLimiteArrete) }
}

/**
 * The coefficient de taxation of a mixed use in whole percent (ann. II
 * art. 206, III, 3, rounded up, V, 2), of the calendar year of `asOf`, from
 * @kledg/law; null when there is no denominator. A numerator outside 0 to
 * the denominator (credit notes) is brought back within it.
 */
export function taxationPercent(numeratorCents: number, denominatorCents: number, asOf: string): number | null {
  if (denominatorCents <= 0) return null
  const deductibleTurnoverCents = Math.max(0, Math.min(numeratorCents, denominatorCents))
  return coefficientOf(asOf, { deductibleTurnoverCents, taxableTurnoverCents: denominatorCents }).taxationPercent
}

/**
 * The coefficient de déduction from its factors in whole percents (each
 * already rounded up), their product rounded up to the whole percent
 * (art. 206, V, 2), from @kledg/law. Admission defaults to 100: Kledg
 * applies it per expense.
 */
export function deductionPercent(asOf: string, assujettissementPercent: number, taxation: number, admissionPercent = 100): number {
  return coefficientOf(asOf, {
    liabilityShare: assujettissementPercent / 100,
    deductibleTurnoverCents: taxation,
    taxableTurnoverCents: 100,
    admissionShare: admissionPercent / 100,
  }).deductionPercent
}

/** The VAT deductible on `vatCents` at a coefficient de déduction in whole percent (ann. II art. 205, @kledg/law `Cgian2_205.taxeDeductible`), signed. */
export function deductibleAtPercent(asOf: string, vatCents: number, percent: number): number {
  const d = date(asOf)
  if (!textInForce(Cgian2205, d)) throw new ValidationError(`Kledg ne connaît pas la règle de déduction de la TVA au ${asOf} (CGI, ann. II, art. 205).`)
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new RangeError('deductionPercent must be a whole percent')
  return cents(Cgian2205.taxeDeductible({ dateAppreciationIn: d, taxeIn: money(vatCents, 'vatCents'), coefficientDeductionIn: new Decimal(BigInt(percent), BigInt(100)) }).taxeDeductible)
}
/**
 * The VAT borne in the year (before the coefficient) derived from the VAT
 * deducted under the provisional coefficient: deducted x 100 / provisional,
 * rounded half up. Right only when that coefficient applied all year (the
 * caller checks it, load-vat-deduction.service.ts). Null when nothing could
 * be deducted (coefficient 0): the user enters the VAT borne.
 */
export function incurredFromDeducted(deductedCents: number, provisionalPercent: number): number | null {
  if (provisionalPercent <= 0) return null
  if (provisionalPercent === 100) return deductedCents
  const n = BigInt(Math.max(deductedCents, 0)) * BigInt(200) + BigInt(provisionalPercent)
  return Number(n / BigInt(provisionalPercent * 2))
}

/**
 * The regularisation of a year: the VAT the definitive coefficient allows
 * on the VAT borne, minus the VAT actually deducted during the year (with
 * whatever provisional coefficients were applied). Positive: a complement
 * of deduction; negative: VAT to pay back. Due whatever its size
 * (BOI-TVA-DED-20-10-20 §460). BOI-TVA-DED-20-10-40, example 3: 784 € of
 * VAT, 352,80 € deducted at 0,45, definitive 0,5: 784 x 0,5 - 352,80 =
 * 39,20 € to deduct in addition.
 */
export function regularisationCents(asOf: string, incurredCents: number, deductedCents: number, definitivePercent: number): number {
  return deductibleAtPercent(asOf, incurredCents, definitivePercent) - deductedCents
}

export type ProvisionalSource = 'previous-year' | 'estimate' | 'books-to-date'

/**
 * The provisional coefficient de taxation of a year: the definitive one of
 * the year before when that year had turnover (BOI-TVA-DED-20-10-40,
 * example 3), else the estimate the company entered. The texts give no rule
 * for a first year: without an estimate, Kledg shows the coefficient of the
 * year's books to date and asks for one (docs/organisme-de-formation.md).
 */
export function provisionalTaxation(input: {
  previousYearPercent: number | null
  estimatePercent: number | null
  yearToDatePercent: number | null
}): { percent: number; source: ProvisionalSource } {
  if (input.previousYearPercent !== null) return { percent: input.previousYearPercent, source: 'previous-year' }
  if (input.estimatePercent !== null) return { percent: input.estimatePercent, source: 'estimate' }
  return { percent: input.yearToDatePercent ?? 0, source: 'books-to-date' }
}

/**
 * Last day to set the definitive coefficients of `year` (CGI ann. II
 * art. 206, V, 2): "avant le 25 avril de l'année suivante", or before "le 31
 * décembre de l'année suivante" for a company that became liable to VAT
 * during the year (@kledg/law, Cgian2_206.coefficientDeduction).
 */
export function regularisationDeadline(year: number, liableDuringYear = false): string {
  return coefficientOf(`${year}-12-31`, { liableDuringYear }).settleBy
}

/**
 * True when the company became liable to VAT during `year`: it was founded
 * after 1 January of that year, or its history shows a VAT regime that
 * collects VAT starting in the year right after a franchise or an
 * exemption. Company-wide rows only (an exemption of one establishment
 * does not make the company newly liable).
 */
export function becameLiableDuring(
  company: { foundationDate: string | null; regimeHistory: Array<{ regimeType: string; regime: string; startDate: string; isVatExempt?: boolean; establishmentId?: string | null }> },
  year: number,
): boolean {
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  if (company.foundationDate && company.foundationDate > first && company.foundationDate <= last) return true
  const rows = company.regimeHistory.filter((r) => r.regimeType === 'vat' && !r.establishmentId).sort((a, b) => a.startDate.localeCompare(b.startDate))
  const outside = (r: { regime: string; isVatExempt?: boolean }) => r.regime === 'franchise' || r.isVatExempt === true
  return rows.some((r, i) => i > 0 && !outside(r) && outside(rows[i - 1]) && r.startDate > first && r.startDate <= last)
}

/** Reference of the regularisation draft of a year (not "TVA-": that prefix marks VAT settlements). */
export const regularisationReference = (year: number) => `COEF-TVA-${year}`
export const REGULARISATION_REFERENCE_PREFIX = 'COEF-TVA-'

/** Where a regularisation goes on the form of the millésime Kledg's lines follow (@kledg/law ca3RegularisationLine, ca12RegularisationLine). */
function lawRegularisationLine(form: 'CA3' | 'CA12', regularisation: VatRegularisation): { line: string | null; frame: string | null } {
  if (form === 'CA3') {
    const law = ca3RegularisationLine({ millesime: VAT_FORMS_MILLESIME, regularisation })
    if (!law.available) throw new Error(`Kledg ne connaît pas les lignes de régularisation de la CA3 (millésime ${law.millesime}).`)
    return { line: law.line, frame: law.frame22A ? '22A' : null }
  }
  const law = ca12RegularisationLine({ millesime: VAT_FORMS_MILLESIME, regularisation })
  if (!law.available) throw new Error(`Kledg ne connaît pas les lignes de régularisation de la CA12 (millésime ${law.millesime}).`)
  return law.line === '25A' ? { line: null, frame: '25A' } : { line: law.line, frame: null }
}

/**
 * The return line of a regularisation of the coefficient: a complement of
 * deduction (CA3 21, CA12 25) or VAT deducted to pay back (CA3 15, CA12
 * 18), with the box code and label of the line (forms.ts).
 */
export function regularisationLine(form: 'CA3' | 'CA12', cents: number): { code: string; box: string; label: string } {
  const { line } = lawRegularisationLine(form, cents >= 0 ? 'additionalDeduction' : 'deductedVatToRepay')
  const lines: Record<string, { code: string; box: string | null; label: string }> = form === 'CA3' ? CA3_LINES : CA12_LINES
  const def = Object.values(lines).find((l) => l.code === line)
  if (!def || def.box === null) throw new Error(`Ligne de régularisation ${line ?? '?'} absente du formulaire ${form}.`)
  return { code: def.code, box: def.box, label: def.label }
}

/** The frame where the coefficient itself is written: 22A on the CA3, 25A on the CA12 (the flat-rate coefficient of the notices). */
function coefficientFrame(form: 'CA3' | 'CA12'): string {
  const { frame } = lawRegularisationLine(form, 'flatRateCoefficient')
  if (frame === null) throw new Error(`Cadre du coefficient absent du formulaire ${form}.`)
  return frame
}
export const COEFFICIENT_LINE = { CA3: coefficientFrame('CA3'), CA12: coefficientFrame('CA12') } as const
