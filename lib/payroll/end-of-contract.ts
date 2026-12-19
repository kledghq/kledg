/**
 * The indemnities the law owes at the end of a contract, put on its last payslip (compute-payslip.ts), from the
 * rules of @kledg/law:
 * - the legal dismissal indemnity (C. trav. art. L1234-9, R1234-1 to R1234-4: dismissalIndemnityEntitlement,
 *   dismissalReferenceSalary, dismissalIndemnity), also the floor of the indemnity of a rupture conventionnelle
 *   (L1237-13: conventionalTerminationFloor);
 * - the indemnité compensatrice de congés payés of the days earned and not taken (L3141-28, L3141-24:
 *   paidLeaveAccrual, paidLeaveIndemnity).
 * The reason of the end is the DSN code of the contract (S21.G00.62.002). Pure, client-safe.
 */

import {
  conventionalTerminationFloor,
  dismissalIndemnity,
  dismissalIndemnityEntitlement,
  dismissalReferenceSalary,
  paidLeaveAccrual,
  paidLeaveIndemnity,
  type Applicable,
  type Dated,
  type LawSource,
} from '@kledg/law'
import { formatEuros } from '@/lib/utils/law-format'
import { addIsoMonths } from '@/lib/utils/date'

/** S21.G00.62.002 codes of a dismissal (licenciement), faute grave and faute lourde included. */
export const DISMISSAL_REASONS = new Set(['011', '012', '014', '015', '020', '065', '086', '087', '088', '089', '091', '092', '093', '113', '115', '117'])
/** Faute grave (087) and faute lourde (088): no legal dismissal indemnity (L1234-9). */
export const SERIOUS_MISCONDUCT_REASONS = new Set(['087', '088'])
/** The reasons of the end of a contract a SASU meets most, as the DSN names them (S21.G00.62.002). */
export const END_REASON_LABELS: Record<string, string> = {
  '014': 'licenciement pour motif économique',
  '020': 'licenciement pour autre motif',
  '031': 'fin de contrat à durée déterminée',
  '034': 'fin de période d’essai à l’initiative de l’employeur',
  '035': 'fin de période d’essai à l’initiative du salarié',
  '036': 'rupture anticipée d’un CDD à l’initiative de l’employeur',
  '037': 'rupture anticipée d’un CDD à l’initiative du salarié',
  '038': 'mise à la retraite par l’employeur',
  '039': 'départ à la retraite à l’initiative du salarié',
  '043': 'rupture conventionnelle',
  '058': 'prise d’acte de la rupture du contrat de travail',
  '059': 'démission',
  '066': 'décès du salarié',
  '084': 'rupture d’un commun accord du CDD',
  '087': 'licenciement pour faute grave',
  '088': 'licenciement pour faute lourde',
  '091': 'licenciement pour inaptitude physique d’origine non professionnelle',
  '092': 'licenciement pour inaptitude physique d’origine professionnelle',
}
/** Rupture conventionnelle (043). */
export const AGREED_TERMINATION_REASON = '043'

export interface EndIndemnityRule {
  version: string
  sources: LawSource[]
}

export interface LegalDismissalIndemnity extends EndIndemnityRule {
  kind: 'dismissal' | 'agreed_termination'
  entitled: boolean
  minimumSeniorityMonths: number
  seniorityMonths: number
  /** Entitled, but no payslip of the contract before the month of the end in Kledg: the indemnity is not computed. */
  missingPay: boolean
  referenceSalaryCents: number
  indemnityCents: number
}

/** Complete months from `from` to `to` included (yyyy-mm-dd): 1 September to 31 March is seven months. */
export function completeMonthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const next = new Date(`${to}T00:00:00.000Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const months = (next.getUTCFullYear() - fy) * 12 + (next.getUTCMonth() + 1 - fm) - (next.getUTCDate() < fd ? 1 : 0)
  return Math.max(months, 0)
}

function need<T>(result: Dated<T>, what: string): Applicable & T {
  if (!result.applicable) throw new Error(`Kledg ne connaît pas la règle ${what} au ${result.asOf}.`)
  return result
}

/**
 * The legal dismissal indemnity of a permanent contract ending on `endDate` for the reason `endReason`, from the
 * pay of the last twelve months (`last12MonthsCents` over `months` months) and of the last three; null when the
 * end is neither a dismissal nor a rupture conventionnelle.
 */
export function legalDismissalIndemnity(input: {
  endReason: string | null | undefined
  permanentContract: boolean
  startDate: string
  endDate: string
  last12MonthsCents: number
  months: number
  last3MonthsCents: number
}): LegalDismissalIndemnity | null {
  const reason = input.endReason ?? ''
  const kind = DISMISSAL_REASONS.has(reason) ? 'dismissal' : reason === AGREED_TERMINATION_REASON ? 'agreed_termination' : null
  if (!kind) return null
  const asOf = input.endDate
  const seniorityMonths = completeMonthsBetween(input.startDate, input.endDate)
  const entitlement = need(dismissalIndemnityEntitlement({ asOf, permanentContract: input.permanentContract, seniorityMonths, seriousMisconduct: SERIOUS_MISCONDUCT_REASONS.has(reason) }), 'du droit à l’indemnité de licenciement (C. trav., art. L1234-9)')
  if (!entitlement.entitled || input.months === 0) {
    return { kind, entitled: entitlement.entitled && input.months > 0, minimumSeniorityMonths: entitlement.minimumSeniorityMonths, seniorityMonths, missingPay: entitlement.entitled, referenceSalaryCents: 0, indemnityCents: 0, version: entitlement.version, sources: entitlement.sources }
  }
  const reference = need(dismissalReferenceSalary({ asOf, last12MonthsCents: input.last12MonthsCents, months: Math.min(input.months, 12), last3MonthsCents: input.last3MonthsCents }), 'du salaire de référence (C. trav., art. R1234-4)')
  const indemnity = need(dismissalIndemnity({ asOf, referenceSalaryCents: reference.referenceCents, fullYears: Math.floor(seniorityMonths / 12), extraMonths: seniorityMonths % 12 }), 'de l’indemnité légale de licenciement (C. trav., art. R1234-2)')
  return {
    kind,
    entitled: true,
    minimumSeniorityMonths: entitlement.minimumSeniorityMonths,
    seniorityMonths,
    missingPay: false,
    referenceSalaryCents: reference.referenceCents,
    indemnityCents: indemnity.indemnityCents,
    version: indemnity.version,
    sources: [...entitlement.sources, ...reference.sources, ...indemnity.sources],
  }
}

/** The shortfall of the indemnity agreed in a rupture conventionnelle under the legal dismissal indemnity (L1237-13). */
export function agreedTerminationShortfall(asOf: string, agreedIndemnityCents: number, legalCents: number): { compliant: boolean; shortfallCents: number; sources: LawSource[] } {
  const floor = need(conventionalTerminationFloor({ asOf, agreedIndemnityCents, legalDismissalIndemnityCents: legalCents }), 'du plancher de l’indemnité de rupture conventionnelle (C. trav., art. L1237-13)')
  return { compliant: floor.compliant, shortfallCents: floor.shortfallCents, sources: floor.sources }
}

/** The first day of the reference period of paid leave holding `day`: 1 June (C. trav. art. R3141-4). */
export function leaveReferenceStart(day: string): string {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  return `${month >= 6 ? year : year - 1}-06-01`
}

export interface CompensatoryLeave extends EndIndemnityRule {
  daysEarned: number
  daysPaid: number
  referencePayCents: number
  tenthCents: number
  maintainedPayCents: number
  indemnityCents: number
  maintainedPayApplies: boolean
}

/**
 * The indemnité compensatrice of `daysPaid` days of leave earned and not taken (L3141-28): the higher of the tenth
 * of the pay of the reference period in progress, in proportion of the days, and of the pay maintained for these
 * days (L3141-24). The days earned in the period are paidLeaveAccrual's (2,5 working days a month, rounded up,
 * L3141-7).
 */
// LAW-MISSING: the daily pay maintained for a day of leave (C. trav. art. L3141-24, II, the employee's own working schedule); Kledg divides the monthly pay by 26 working days (jours ouvrables)
export function compensatoryLeave(input: { startDate: string; endDate: string; daysPaid: number; referencePayCents: number; monthlyPayCents: number }): CompensatoryLeave {
  const asOf = input.endDate
  const start = input.startDate > leaveReferenceStart(input.endDate) ? input.startDate : leaveReferenceStart(input.endDate)
  const accrual = need(paidLeaveAccrual({ asOf, monthsWorked: completeMonthsBetween(start, input.endDate) }), 'de l’acquisition des congés payés (C. trav., art. L3141-3)')
  const daysEarned = Math.ceil(accrual.days)
  const maintainedPayCents = Math.round((input.monthlyPayCents * input.daysPaid) / 26)
  const indemnity = need(
    paidLeaveIndemnity({ asOf, referencePayCents: input.referencePayCents, daysOwed: Math.max(daysEarned, input.daysPaid), daysTaken: input.daysPaid, maintainedPayCents }),
    'de l’indemnité de congés payés (C. trav., art. L3141-24)',
  )
  return {
    daysEarned,
    daysPaid: input.daysPaid,
    referencePayCents: input.referencePayCents,
    tenthCents: indemnity.tenthCents,
    maintainedPayCents,
    indemnityCents: indemnity.indemnityCents,
    maintainedPayApplies: indemnity.maintainedPayApplies,
    version: indemnity.version,
    sources: [...accrual.sources, ...indemnity.sources],
  }
}

/** The note of the payslip for the legal dismissal indemnity. */
export function dismissalNote(legal: LegalDismissalIndemnity, typedCents: number): string {
  const name = legal.kind === 'agreed_termination' ? 'rupture conventionnelle' : 'licenciement'
  if (legal.missingPay)
    return `Fin du contrat par ${name}\u00a0: une indemnité légale de licenciement est due (${legal.seniorityMonths} mois d’ancienneté, C. trav., art. L1234-9), mais Kledg n’a aucun bulletin de ce contrat avant ce mois pour calculer le salaire de référence (R1234-4)\u00a0: saisissez l’indemnité.`
  if (!legal.entitled)
    return `Fin du contrat par ${name}\u00a0: pas d’indemnité légale de licenciement (ancienneté de ${legal.seniorityMonths} mois pour ${legal.minimumSeniorityMonths} requis, CDI et pas de faute grave, C. trav., art. L1234-9).`
  const base = `Indemnité légale de licenciement de ${formatEuros(legal.indemnityCents)}\u00a0: salaire de référence de ${formatEuros(legal.referenceSalaryCents)} (meilleure de la moyenne des 12 derniers mois et du tiers des 3 derniers, d’après les bulletins de Kledg, C. trav., art. R1234-4), ${legal.seniorityMonths} mois d’ancienneté (R1234-2).`
  if (typedCents === 0) return `${base} Kledg la porte sur le bulletin, non imposable (CGI, art. 80 duodecies)\u00a0; saisissez l’indemnité conventionnelle ou contractuelle si elle est plus élevée.`
  if (typedCents < legal.indemnityCents)
    return `${base} L’indemnité saisie de ${formatEuros(typedCents)} est inférieure de ${formatEuros(legal.indemnityCents - typedCents)}${legal.kind === 'agreed_termination' ? ' au plancher de la rupture conventionnelle (C. trav., art. L1237-13)' : ' au minimum légal'}.`
  return `${base} L’indemnité saisie de ${formatEuros(typedCents)} l’atteint.`
}

/**
 * The gross of the months of a contract before `month` (yyyy-mm): the last twelve within the twelve months before
 * and how many, the last three within the three months before (C. trav. art. R1234-4), and since the 1 June that
 * starts the reference period of paid leave of the end of the contract (R3141-4), and in the calendar year before
 * (CGI art. 80 duodecies, 1).
 */
export function previousPayOf(
  months: ReadonlyArray<{ month: string; cents: number }>,
  month: string,
  endDate: string | null,
): { last12MonthsCents: number; months: number; last3MonthsCents: number; leavePeriodCents: number; previousYearCents: number } {
  const back = (n: number) => addIsoMonths(`${month}-01`, -n).slice(0, 7)
  const last12 = months.filter((m) => m.month >= back(12) && m.month < month)
  const last3 = months.filter((m) => m.month >= back(3) && m.month < month)
  const leaveStart = leaveReferenceStart(endDate ?? `${month}-01`).slice(0, 7)
  const total = (list: ReadonlyArray<{ cents: number }>) => list.reduce((s, m) => s + m.cents, 0)
  // The gross pay of the calendar year before the end (CGI art. 80 duodecies, 1).
  const previousYear = String(Number(month.slice(0, 4)) - 1)
  return {
    last12MonthsCents: total(last12),
    months: new Set(last12.map((m) => m.month)).size,
    last3MonthsCents: total(last3),
    leavePeriodCents: total(months.filter((m) => m.month >= leaveStart && m.month < month)),
    previousYearCents: total(months.filter((m) => m.month.startsWith(`${previousYear}-`))),
  }
}
