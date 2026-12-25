/**
 * The indemnities the law owes at the end of a contract, put on its last payslip (compute-payslip.ts), from the
 * rules of @kledg/law:
 * - the legal dismissal indemnity (C. trav. art. L1234-9, R1234-1 to R1234-4: Travail_l1234_9.droitIndemnite,
 *   Travail_r1234_4.salaireDeReference, Travail_r1234_2.indemniteMinimale);
 * - the floor of the indemnity of a rupture conventionnelle, the legal indemnity whatever the seniority (L1237-13:
 *   Travail_l1237_13.plancherSelonAnciennete);
 * - the special indemnity of a dismissal for unfitness of occupational origin, twice the legal one on the salary of
 *   L1226-16 (L1226-14: Travail_l1226_16.salaireDeReference, Travail_l1226_14.indemnites);
 * - the indemnité compensatrice de congés payés of the days earned and not taken (L3141-28, L3141-24:
 *   Travail_l3141_3.congeAcquis with Travail_l3141_5_1, Travail_l3141_24.maintienDeSalaire and indemniteConge).
 * The reason of the end is the DSN code of the contract (S21.G00.62.002). Pure, client-safe.
 */

import * as Travail_l1226_14 from '@kledg/law/Travail_l1226_14'
import * as Travail_l1226_16 from '@kledg/law/Travail_l1226_16'
import * as Travail_l1234_9 from '@kledg/law/Travail_l1234_9'
import * as Travail_l1237_13 from '@kledg/law/Travail_l1237_13'
import * as Travail_l3141_24 from '@kledg/law/Travail_l3141_24'
import * as Travail_l3141_3 from '@kledg/law/Travail_l3141_3'
import * as Travail_l3141_5_1 from '@kledg/law/Travail_l3141_5_1'
import * as Travail_r1234_2 from '@kledg/law/Travail_r1234_2'
import * as Travail_r1234_4 from '@kledg/law/Travail_r1234_4'
import { Decimal, cents, date, decimal, int, integer, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'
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
/** Licenciement pour inaptitude d’origine professionnelle (092): the indemnities of L1226-14. */
export const OCCUPATIONAL_UNFITNESS_REASON = '092'

export interface EndIndemnityRule {
  version: string
  sources: TextSource[]
}

export interface LegalDismissalIndemnity extends EndIndemnityRule {
  /** `unfitness`: a dismissal for unfitness of occupational origin, the special indemnity of L1226-14. */
  kind: 'dismissal' | 'agreed_termination' | 'unfitness'
  entitled: boolean
  minimumSeniorityMonths: number
  seniorityMonths: number
  /** Entitled, but no payslip of the contract before the month of the end in Kledg: the indemnity is not computed. */
  missingPay: boolean
  referenceSalaryCents: number
  indemnityCents: number
  /** Rupture conventionnelle with an indemnity entered: what it lacks to reach the floor (L1237-13); null otherwise. */
  agreedShortfallCents: number | null
}

/** Complete months from `from` to `to` included (yyyy-mm-dd): 1 September to 31 March is seven months. */
export function completeMonthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const next = new Date(`${to}T00:00:00.000Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const months = (next.getUTCFullYear() - fy) * 12 + (next.getUTCMonth() + 1 - fm) - (next.getUTCDate() < fd ? 1 : 0)
  return Math.max(months, 0)
}

function notHeld(what: string, asOf: string): Error {
  return new Error(`Kledg ne connaît pas la règle ${what} au ${asOf}.`)
}

/** The version of `module` in force on `asOf`, with its page under `label`; throws when @kledg/law holds none that day. */
function need(module: Versioned<string>, label: string, what: string, asOf: string): EndIndemnityRule {
  const inForce = textInForce(module, asOf)
  if (!inForce) throw notHeld(what, asOf)
  const source = textSource(label, module, asOf)
  return { version: inForce.version, sources: source ? [source] : [] }
}

const CT = 'Code du travail, art. '
/** A Catala decimal (an exact fraction) as a number. */
const num = (d: Decimal): number => Number(d.num) / Number(d.den)
/** The pages of the articles `texts` in force on `asOf`. */
const pages = (asOf: string, ...texts: [string, Versioned<string>][]): TextSource[] => texts.flatMap(([label, module]) => textSource(label, module, asOf) ?? [])

/** Reference salary of R1234-4: the better of the average of the last `months` months and the third of the last three. */
function dismissalReference(asOf: string, last12MonthsCents: number, months: number, last3MonthsCents: number): EndIndemnityRule & { referenceCents: number } {
  const rule = need(Travail_r1234_4, `${CT}R1234-4`, 'du salaire de référence (C. trav., art. R1234-4)', asOf)
  const r = Travail_r1234_4.salaireDeReference({ dateAppreciationIn: date(asOf), remunerationDouzeMoisIn: money(last12MonthsCents, 'last12MonthsCents'), nombreDeMoisIn: integer(months, 'months'), remunerationTroisMoisIn: money(last3MonthsCents, 'last3MonthsCents') })
  return { ...rule, referenceCents: cents(r.salaireDeReference) }
}

/**
 * The legal indemnity of a permanent contract ending on `endDate` for the reason `endReason`, from the pay of the
 * last twelve months (`last12MonthsCents` over `months` months) and of the last three: the legal minimum of a
 * dismissal (8 months of seniority, no faute grave, L1234-9); the floor of a rupture conventionnelle (the legal
 * indemnity whatever the seniority, L1237-13, checked against `agreedIndemnityCents` when entered); the special
 * indemnity of a dismissal for unfitness of occupational origin (twice the legal one on the average of the last
 * three months, whatever the seniority, L1226-14 and L1226-16; the compensatory indemnity equal to the notice
 * indemnity is not computed, Kledg does not hold the notice). Null when the end is none of them.
 */
export function legalDismissalIndemnity(input: {
  endReason: string | null | undefined
  permanentContract: boolean
  startDate: string
  endDate: string
  last12MonthsCents: number
  months: number
  last3MonthsCents: number
  agreedIndemnityCents?: number
}): LegalDismissalIndemnity | null {
  const reason = input.endReason ?? ''
  const kind = reason === OCCUPATIONAL_UNFITNESS_REASON ? 'unfitness' : DISMISSAL_REASONS.has(reason) ? 'dismissal' : reason === AGREED_TERMINATION_REASON ? 'agreed_termination' : null
  if (!kind) return null
  const asOf = input.endDate
  const seniorityMonths = completeMonthsBetween(input.startDate, input.endDate)
  const fullYears = Math.floor(seniorityMonths / 12)
  const extraMonths = seniorityMonths % 12
  // Not owed (`entitled` false), or owed with no payslip before the month to compute it (`missingPay`).
  const notComputed = (entitled: boolean, minimumSeniorityMonths: number, rule: EndIndemnityRule): LegalDismissalIndemnity => ({
    kind,
    entitled: entitled && input.months > 0,
    minimumSeniorityMonths,
    seniorityMonths,
    missingPay: entitled,
    referenceSalaryCents: 0,
    indemnityCents: 0,
    agreedShortfallCents: null,
    version: rule.version,
    sources: rule.sources,
  })
  if (kind === 'unfitness') {
    const referenceRule = need(Travail_l1226_16, `${CT}L1226-16`, 'du salaire de référence de l’inaptitude (C. trav., art. L1226-16)', asOf)
    const reference = { ...referenceRule, referenceCents: cents(Travail_l1226_16.salaireDeReference({ dateAppreciationIn: date(asOf), salaireTroisMoisIn: money(input.last3MonthsCents, 'last3MonthsCents') }).salaireMoyen) }
    if (!input.permanentContract || input.months === 0) return notComputed(input.permanentContract, 0, reference)
    const r = Travail_l1226_14.indemnites({
      dateAppreciationIn: date(asOf),
      indemniteDePreavisIn: money(0),
      salaireDeReferenceIn: money(reference.referenceCents),
      anneesPleinesIn: integer(fullYears, 'fullYears'),
      moisCompletsIn: integer(extraMonths, 'extraMonths'),
      indemniteConventionnelleIn: money(0),
      refusAbusifIn: false,
    })
    const inForce = textInForce(Travail_l1226_14, asOf)
    if (!r.applicable || !inForce) throw notHeld('des indemnités de l’inaptitude d’origine professionnelle (C. trav., art. L1226-14)', asOf)
    const indemnities = {
      specialIndemnityCents: cents(r.indemniteSpeciale),
      version: inForce.version,
      sources: pages(asOf, [`${CT}L1226-14`, Travail_l1226_14], [`${CT}L1226-16`, Travail_l1226_16], [`${CT}R1234-2`, Travail_r1234_2]),
    }
    return {
      kind,
      entitled: true,
      minimumSeniorityMonths: 0,
      seniorityMonths,
      missingPay: false,
      referenceSalaryCents: reference.referenceCents,
      indemnityCents: indemnities.specialIndemnityCents,
      agreedShortfallCents: null,
      version: indemnities.version,
      sources: [...reference.sources, ...indemnities.sources],
    }
  }
  if (kind === 'agreed_termination') {
    // A rupture conventionnelle ends a CDI (L1237-11); its floor needs no seniority.
    const reference = input.months > 0 ? dismissalReference(asOf, input.last12MonthsCents, Math.min(input.months, 12), input.last3MonthsCents) : null
    const r = Travail_l1237_13.plancherSelonAnciennete({
      dateAppreciationIn: date(asOf),
      indemniteConvenueIn: money(input.agreedIndemnityCents ?? 0, 'agreedIndemnityCents'),
      salaireDeReferenceIn: money(reference?.referenceCents ?? 0),
      anneesPleinesIn: integer(fullYears, 'fullYears'),
      moisCompletsIn: integer(extraMonths, 'extraMonths'),
    })
    const inForce = textInForce(Travail_l1237_13, asOf)
    if (!r.applicable || !inForce) throw notHeld('du plancher de l’indemnité de rupture conventionnelle (C. trav., art. L1237-13)', asOf)
    const floor = { floorCents: cents(r.plancher), shortfallCents: cents(r.insuffisance), version: inForce.version, sources: pages(asOf, [`${CT}L1237-13`, Travail_l1237_13], [`${CT}R1234-2`, Travail_r1234_2]) }
    if (!input.permanentContract || !reference) return notComputed(input.permanentContract, 0, floor)
    return {
      kind,
      entitled: true,
      minimumSeniorityMonths: 0,
      seniorityMonths,
      missingPay: false,
      referenceSalaryCents: reference.referenceCents,
      indemnityCents: floor.floorCents,
      agreedShortfallCents: input.agreedIndemnityCents ? floor.shortfallCents : null,
      version: floor.version,
      sources: [...reference.sources, ...floor.sources],
    }
  }
  const entitlementRule = need(Travail_l1234_9, `${CT}L1234-9`, 'du droit à l’indemnité de licenciement (C. trav., art. L1234-9)', asOf)
  const right = Travail_l1234_9.droitIndemnite({ dateAppreciationIn: date(asOf), contratADureeIndetermineeIn: input.permanentContract, moisAncienneteIn: integer(seniorityMonths, 'seniorityMonths'), fauteGraveIn: SERIOUS_MISCONDUCT_REASONS.has(reason) })
  const entitlement = { ...entitlementRule, entitled: right.droit, minimumSeniorityMonths: int(right.ancienneteMinimaleMois) }
  if (!entitlement.entitled || input.months === 0) return notComputed(entitlement.entitled, entitlement.minimumSeniorityMonths, entitlement)
  const reference = dismissalReference(asOf, input.last12MonthsCents, Math.min(input.months, 12), input.last3MonthsCents)
  const minimum = need(Travail_r1234_2, `${CT}R1234-2`, 'de l’indemnité légale de licenciement (C. trav., art. R1234-2)', asOf)
  const amount = Travail_r1234_2.indemniteMinimale({ dateAppreciationIn: date(asOf), salaireDeReferenceIn: money(reference.referenceCents), anneesPleinesIn: integer(fullYears, 'fullYears'), moisCompletsIn: integer(extraMonths, 'extraMonths') })
  const indemnity = { indemnityCents: cents(amount.indemnite), version: minimum.version, sources: minimum.sources }
  return {
    kind,
    entitled: true,
    minimumSeniorityMonths: entitlement.minimumSeniorityMonths,
    seniorityMonths,
    missingPay: false,
    referenceSalaryCents: reference.referenceCents,
    indemnityCents: indemnity.indemnityCents,
    agreedShortfallCents: null,
    version: indemnity.version,
    sources: [...entitlement.sources, ...reference.sources, ...indemnity.sources],
  }
}

/** The first day of the reference period of paid leave holding `day`: 1 June (C. trav. art. R3141-4). */
export function leaveReferenceStart(day: string): string {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  return `${month >= 6 ? year : year - 1}-06-01`
}

/** Working days (jours ouvrables) Kledg takes for the month the employee would have worked: not a rule of law, the schedule is not held. */
const WORKING_DAYS_OF_A_MONTH = 26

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
 * days (L3141-24, paidLeaveMaintainedPay). The days earned in the period are paidLeaveAccrual's (2,5 working days a
 * month, rounded up, L3141-7). Kledg does not hold the employee's working schedule: the leave days are working days
 * (jours ouvrables) and the month it would have worked is taken as 26 of them (Kledg's reading).
 */
export function compensatoryLeave(input: { startDate: string; endDate: string; daysPaid: number; referencePayCents: number; monthlyPayCents: number }): CompensatoryLeave {
  const asOf = input.endDate
  const start = input.startDate > leaveReferenceStart(input.endDate) ? input.startDate : leaveReferenceStart(input.endDate)
  const day = date(asOf)
  const accrualRule = need(Travail_l3141_3, `${CT}L3141-3`, 'de l’acquisition des congés payés (C. trav., art. L3141-3)', asOf)
  const sickRule = textInForce(Travail_l3141_5_1, asOf) ? Travail_l3141_5_1.congeMaladieNonProfessionnelle({ dateAppreciationIn: day, moisArretIn: decimal(0) }).joursOuvrables : decimal(0)
  const accrued = Travail_l3141_3.congeAcquis({ dateAppreciationIn: day, moisTravailEffectifIn: decimal(completeMonthsBetween(start, input.endDate)), joursMaladieNonProfessionnelleIn: sickRule })
  const accrual = { sources: [...accrualRule.sources, ...pages(asOf, [`${CT}L3141-5-1`, Travail_l3141_5_1])] }
  const daysEarned = Math.ceil(num(accrued.joursOuvrables))
  const maintained = need(Travail_l3141_24, `${CT}L3141-24, II`, 'du maintien de salaire des congés payés (C. trav., art. L3141-24, II)', asOf)
  const maintainedPayCents = cents(
    Travail_l3141_24.maintienDeSalaire({ dateAppreciationIn: day, salaireMensuelIn: money(input.monthlyPayCents, 'monthlyPayCents'), joursTravaillesDuMoisIn: decimal(WORKING_DAYS_OF_A_MONTH), joursDeCongeTravaillesIn: decimal(input.daysPaid) }).maintienDeSalaire,
  )
  const indemnityRule = need(Travail_l3141_24, `${CT}L3141-24`, 'de l’indemnité de congés payés (C. trav., art. L3141-24)', asOf)
  const daysOwed = decimal(Math.max(daysEarned, input.daysPaid))
  const r = Travail_l3141_24.indemniteConge({
    dateAppreciationIn: day,
    remunerationBruteIn: money(input.referencePayCents, 'referencePayCents'),
    remunerationMaladieNonProfessionnelleIn: money(0),
    joursDusIn: daysOwed,
    joursLegauxIn: daysOwed,
    joursPrisIn: decimal(input.daysPaid),
    maintienDeSalaireIn: money(maintainedPayCents),
  })
  const indemnity = { ...indemnityRule, tenthCents: cents(r.dixieme), indemnityCents: cents(r.indemnite), maintainedPayApplies: r.maintienRetenu }
  return {
    daysEarned,
    daysPaid: input.daysPaid,
    referencePayCents: input.referencePayCents,
    tenthCents: indemnity.tenthCents,
    maintainedPayCents,
    indemnityCents: indemnity.indemnityCents,
    maintainedPayApplies: indemnity.maintainedPayApplies,
    version: indemnity.version,
    sources: [...accrual.sources, ...maintained.sources, ...indemnity.sources],
  }
}

/** The note of the payslip for the legal dismissal indemnity. */
export function dismissalNote(legal: LegalDismissalIndemnity, typedCents: number): string {
  const name = legal.kind === 'agreed_termination' ? 'rupture conventionnelle' : legal.kind === 'unfitness' ? 'licenciement pour inaptitude d’origine professionnelle' : 'licenciement'
  if (legal.kind === 'unfitness') {
    if (legal.missingPay) return `Fin du contrat par ${name}\u00a0: l’indemnité spéciale de licenciement est due (C. trav., art. L1226-14), mais Kledg n’a aucun bulletin de ce contrat avant ce mois pour calculer le salaire de référence (L1226-16)\u00a0: saisissez l’indemnité.`
    if (!legal.entitled) return `Fin du contrat par ${name}\u00a0: l’indemnité spéciale de l’article L1226-14 du Code du travail suit un contrat à durée indéterminée.`
    const special = `Indemnité spéciale de licenciement de ${formatEuros(legal.indemnityCents)}\u00a0: le double de l’indemnité légale sur un salaire de référence de ${formatEuros(legal.referenceSalaryCents)} (moyenne des 3 derniers mois d’après les bulletins de Kledg, C. trav., art. L1226-14 et L1226-16), ${legal.seniorityMonths} mois d’ancienneté, sauf refus abusif du reclassement ou indemnité conventionnelle plus élevée. L’indemnité compensatrice égale à l’indemnité de préavis (L1234-5) n’est pas calculée\u00a0: saisissez-la.`
    if (typedCents === 0) return `${special} Kledg porte l’indemnité spéciale sur le bulletin, non imposable (CGI, art. 80 duodecies).`
    if (typedCents < legal.indemnityCents) return `${special} L’indemnité saisie de ${formatEuros(typedCents)} est inférieure de ${formatEuros(legal.indemnityCents - typedCents)}.`
    return `${special} L’indemnité saisie de ${formatEuros(typedCents)} l’atteint.`
  }
  if (legal.missingPay)
    return `Fin du contrat par ${name}\u00a0: une indemnité légale de licenciement est due (${legal.seniorityMonths} mois d’ancienneté, C. trav., art. L1234-9), mais Kledg n’a aucun bulletin de ce contrat avant ce mois pour calculer le salaire de référence (R1234-4)\u00a0: saisissez l’indemnité.`
  if (!legal.entitled)
    return `Fin du contrat par ${name}\u00a0: pas d’indemnité légale de licenciement (ancienneté de ${legal.seniorityMonths} mois pour ${legal.minimumSeniorityMonths} requis, CDI et pas de faute grave, C. trav., art. L1234-9).`
  const base = `Indemnité légale de licenciement de ${formatEuros(legal.indemnityCents)}\u00a0: salaire de référence de ${formatEuros(legal.referenceSalaryCents)} (meilleure de la moyenne des 12 derniers mois et du tiers des 3 derniers, d’après les bulletins de Kledg, C. trav., art. R1234-4), ${legal.seniorityMonths} mois d’ancienneté (R1234-2${legal.kind === 'agreed_termination' ? ', quelle que soit l’ancienneté pour une rupture conventionnelle, L1237-13' : ''}).`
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
