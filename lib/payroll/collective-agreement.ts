/**
 * The collective agreement of the employer's main activity (C. trav. art. L2261-2) and what Kledg checks of it
 * through @kledg/law (PAY-COLLECTIVE-AGREEMENT):
 * - the agreements held, their name and their text on KALI (collectiveAgreements);
 * - the minimum wage of the employee's classification against the pay of the contract (agreementMinimumWage), and
 *   for IDCC 1486 the yearly pay floor of the working-time arrangements "réalisation de missions" and "forfait
 *   annuel en jours" (agreementWorkingTimePayFloor);
 * - at the end of a contract, the conventional notice (agreementNoticePeriod) and the conventional dismissal
 *   indemnity compared with the legal one, the higher applying (agreementDismissalIndemnity).
 * An agreement @kledg/law does not hold is named, never checked: the payslip says so. The classification fields each
 * agreement takes are those of the input of agreementMinimumWage. Pure, client-safe. Amounts in integer cents.
 */

import {
  agreementDismissalIndemnity,
  agreementMinimumWage,
  agreementNoticePeriod,
  agreementWorkingTimePayFloor,
  collectiveAgreements,
  type AgreementClassification,
  type CollectiveAgreement,
  type LawSource,
} from '@kledg/law'
import { formatEuros, formatLawDay } from '@/lib/utils/law-format'

/** IDCC of the DSN for an employer without collective agreement (S21.G00.40.017). */
export const NO_AGREEMENT = '9999'

/** The page of KALI that lists the agreements by IDCC, for an agreement Kledg does not hold. */
export const KALI_IDCC_LIST_URL = 'https://www.legifrance.gouv.fr/liste/idcc'

export const WORKING_TIME_ARRANGEMENTS = ['standard', 'missions', 'forfait-jours'] as const
export type WorkingTimeArrangement = (typeof WORKING_TIME_ARRANGEMENTS)[number]
export const WORKING_TIME_ARRANGEMENT_LABELS: Record<WorkingTimeArrangement, string> = {
  standard: 'modalités standard',
  missions: 'réalisation de missions',
  'forfait-jours': 'forfait annuel en jours',
}

export const AGREEMENT_CATEGORIES = ['etam', 'ic'] as const
export type AgreementCategory = (typeof AGREEMENT_CATEGORIES)[number]
export const AGREEMENT_CATEGORY_LABELS: Record<AgreementCategory, string> = { etam: 'ETAM', ic: 'Ingénieurs et cadres' }

/** A field of the classification an agreement's grid takes. */
export type ClassificationField = 'category' | 'coefficient' | 'level' | 'echelon' | 'welcomePeriod' | 'arrangement'

/**
 * The classification fields of each agreement held, as agreementMinimumWage reads them (IDCC 1486: category and
 * coefficient, and the working-time arrangement of its pay floors; IDCC 1979: level and échelon; IDCC 2216: level and
 * période d'accueil). An agreement @kledg/law adds later without an entry here asks for every field.
 */
const FIELDS: Record<number, ClassificationField[]> = {
  1486: ['category', 'coefficient', 'arrangement'],
  1979: ['level', 'echelon'],
  2216: ['level', 'welcomePeriod'],
}
const ALL_FIELDS: ClassificationField[] = ['category', 'coefficient', 'level', 'echelon', 'welcomePeriod']

/** An agreement @kledg/law holds, as the payroll pages list it. */
export interface HeldAgreement {
  idcc: string
  name: string
  /** Its text on KALI. */
  url: string
  /** The minimum wages are monthly (IDCC 1486, 2216) or hourly (IDCC 1979). */
  period: 'month' | 'hour'
  fields: ClassificationField[]
  /** First day of the salary grids held. */
  minimumWageFrom: string
  noticeFrom: string | null
  dismissalIndemnityFrom: string | null
  workingTimePayFloorsFrom: string | null
}

const toHeld = (a: CollectiveAgreement): HeldAgreement => ({
  idcc: String(a.idcc).padStart(4, '0'),
  name: a.name,
  url: a.source.url,
  period: a.minimumWage.period,
  fields: FIELDS[a.idcc] ?? ALL_FIELDS,
  minimumWageFrom: a.minimumWage.from,
  noticeFrom: a.noticePeriod?.from ?? null,
  dismissalIndemnityFrom: a.dismissalIndemnity?.from ?? null,
  workingTimePayFloorsFrom: a.workingTimePayFloors?.from ?? null,
})

/** The agreements @kledg/law holds, by IDCC. */
export function heldAgreements(): HeldAgreement[] {
  return collectiveAgreements().map(toHeld)
}

/** The agreement of `idcc` when @kledg/law holds it; null otherwise (9999, unknown, or not held). */
export function heldAgreement(idcc: string | null | undefined): HeldAgreement | null {
  if (!idcc || idcc === NO_AGREEMENT) return null
  return heldAgreements().find((a) => a.idcc === idcc) ?? null
}

/** The agreement that applies to a contract: its own IDCC, else the one of the company's main activity. */
export function effectiveIdcc(contractIdcc: string | null | undefined, companyIdcc: string | null | undefined): string | null {
  return contractIdcc || companyIdcc || null
}

/** The link to an agreement's text: on KALI for an agreement held, else the KALI list by IDCC. */
export function agreementUrl(idcc: string): string {
  return heldAgreement(idcc)?.url ?? KALI_IDCC_LIST_URL
}

/** The classification of a contract as Kledg stores it (EmploymentContract.agreement*). */
export interface ContractClassification {
  category: AgreementCategory | null
  coefficient: number | null
  level: number | null
  echelon: number | null
  welcomePeriod: boolean
  arrangement: WorkingTimeArrangement | null
}

export const NO_CLASSIFICATION: ContractClassification = { category: null, coefficient: null, level: null, echelon: null, welcomePeriod: false, arrangement: null }

/** The stored values of a contract, checked. */
export function classificationOf(row: {
  agreementCategory?: string | null
  agreementCoefficient?: number | null
  agreementLevel?: number | null
  agreementEchelon?: number | null
  agreementWelcomePeriod?: boolean | null
  workingTimeArrangement?: string | null
}): ContractClassification {
  return {
    category: (AGREEMENT_CATEGORIES as readonly string[]).includes(row.agreementCategory ?? '') ? (row.agreementCategory as AgreementCategory) : null,
    coefficient: row.agreementCoefficient ?? null,
    level: row.agreementLevel ?? null,
    echelon: row.agreementEchelon ?? null,
    welcomePeriod: row.agreementWelcomePeriod === true,
    arrangement: (WORKING_TIME_ARRANGEMENTS as readonly string[]).includes(row.workingTimeArrangement ?? '') ? (row.workingTimeArrangement as WorkingTimeArrangement) : null,
  }
}

/** The classification of the agreement `held`, as @kledg/law takes it, from the fields it reads. */
function lawClassification(held: HeldAgreement, c: ContractClassification): AgreementClassification {
  const out: AgreementClassification = {}
  if (held.fields.includes('category') && c.category) out.category = c.category
  if (held.fields.includes('coefficient') && c.coefficient !== null) out.coefficient = c.coefficient
  if (held.fields.includes('level') && c.level !== null) out.level = c.level
  if (held.fields.includes('echelon') && c.echelon !== null) out.echelon = c.echelon
  if (held.fields.includes('welcomePeriod') && c.welcomePeriod) out.welcomePeriod = true
  return out
}

/** The fields of the grid the classification lacks, in French; empty when complete. */
function missingFields(held: HeldAgreement, c: ContractClassification): string[] {
  const missing: string[] = []
  if (held.fields.includes('category') && !c.category) missing.push('la catégorie')
  if (held.fields.includes('coefficient') && c.coefficient === null) missing.push('le coefficient')
  if (held.fields.includes('level') && c.level === null) missing.push('le niveau')
  if (held.fields.includes('echelon') && c.echelon === null) missing.push('l’échelon')
  return missing
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V']

/** The classification in French, as the payslip and the payroll pages show it; null when none is given. */
export function classificationLabel(idcc: string | null | undefined, c: ContractClassification): string | null {
  const held = heldAgreement(idcc)
  const fields = held?.fields ?? ALL_FIELDS
  const parts: string[] = []
  if (fields.includes('category') && c.category) parts.push(AGREEMENT_CATEGORY_LABELS[c.category])
  if (fields.includes('coefficient') && c.coefficient !== null) parts.push(`coefficient ${c.coefficient}`)
  if (fields.includes('level') && c.level !== null) parts.push(`niveau ${held?.idcc === '1979' ? (ROMAN[c.level] ?? c.level) : c.level}`)
  if (fields.includes('echelon') && c.echelon !== null) parts.push(`échelon ${c.echelon}`)
  if (fields.includes('welcomePeriod') && c.welcomePeriod) parts.push('période d’accueil')
  if (fields.includes('arrangement') && c.arrangement && c.arrangement !== 'standard') parts.push(WORKING_TIME_ARRANGEMENT_LABELS[c.arrangement])
  return parts.length ? parts.join(', ') : null
}

/** The agreement as the payslip names it (C. trav. art. R3243-1, 4°). */
export function agreementTitle(idcc: string): string {
  const held = heldAgreement(idcc)
  return held ? `${held.name} (IDCC ${idcc})` : `IDCC ${idcc}`
}

const sourcesText = (sources: LawSource[]) => sources.map((s) => s.label).join('\u00a0; ')

/** What the payslip says of the agreement of the contract. */
export interface PayslipAgreement {
  idcc: string
  name: string | null
  /** @kledg/law holds the agreement: its minima are checked. */
  held: boolean
  url: string
  classification: string | null
  /** The minimum wage of the classification and the pay compared with it; null when not checked. */
  minimum: {
    period: 'month' | 'hour'
    minimumCents: number
    floorCents: number
    payCents: number
    shortfallCents: number
    version: string
    sources: LawSource[]
  } | null
  /** IDCC 1486: the yearly pay floor of the working-time arrangement; null when not checked. */
  workingTimeFloor: {
    arrangement: Exclude<WorkingTimeArrangement, 'standard'>
    ratePercent: number
    floorCents: number
    annualPayCents: number
    shortfallCents: number
    version: string
    sources: LawSource[]
  } | null
  /** What the employer should check, in French. */
  notes: string[]
}

/**
 * The agreement of a contract on `asOf` and the base pay checked against its minimum wage: `monthlyFullTimeCents`,
 * the monthly pay of the contract for full time (IDCC 1486, 2216; IDCC 1486 also gives twelve of it to the pay floor
 * of its working-time arrangements) or `hourlyCents`, the hourly rate of the contract (IDCC 1979). Null without an
 * agreement (none, or 9999).
 */
export function checkAgreementPay(input: {
  idcc: string | null | undefined
  asOf: string
  classification: ContractClassification
  monthlyFullTimeCents: number
  hourlyCents: number
  partTime: boolean
}): PayslipAgreement | null {
  const { idcc, asOf, classification: c } = input
  if (!idcc || idcc === NO_AGREEMENT) return null
  const held = heldAgreement(idcc)
  const label = classificationLabel(idcc, c)
  if (!held) {
    return {
      idcc,
      name: null,
      held: false,
      url: KALI_IDCC_LIST_URL,
      classification: label,
      minimum: null,
      workingTimeFloor: null,
      notes: [`Convention collective IDCC ${idcc}\u00a0: Kledg ne tient pas ses salaires minima et ne les a pas vérifiés (il tient les IDCC ${heldAgreements().map((a) => a.idcc).join(', ')}). Vérifiez le minimum conventionnel de la classification du salarié (C. trav., art. R2263-3).`],
    }
  }
  const title = `${held.name} (IDCC ${idcc})`
  const out: PayslipAgreement = { idcc, name: held.name, held: true, url: held.url, classification: label, minimum: null, workingTimeFloor: null, notes: [] }
  const missing = missingFields(held, c)
  if (missing.length) {
    out.notes.push(`Convention collective ${title}\u00a0: renseignez ${missing.join(' et ')} du salarié dans sa fiche pour que Kledg vérifie le salaire minimum conventionnel (C. trav., art. R2263-3).`)
    return out
  }
  const classification = lawClassification(held, c)
  const hourly = held.period === 'hour'
  const payCents = hourly ? input.hourlyCents : input.monthlyFullTimeCents
  const minimum = agreementMinimumWage({ idcc: Number(idcc), asOf, classification, payCents })
  if (!minimum.available) {
    const why = asOf < held.minimumWageFrom ? `Kledg tient ses grilles de salaires à partir du ${formatLawDay(held.minimumWageFrom)}` : `la classification ${label ?? ''} n’est pas dans la grille en vigueur`
    out.notes.push(`Convention collective ${title}\u00a0: salaire minimum conventionnel non vérifié au ${formatLawDay(asOf)}, ${why}. Vérifiez la classification du salarié.`)
  } else {
    const shortfallCents = minimum.shortfallCents ?? 0
    out.minimum = { period: minimum.period, minimumCents: minimum.minimumCents, floorCents: minimum.floorCents, payCents, shortfallCents, version: minimum.version, sources: minimum.sources }
    if (shortfallCents > 0) {
      const what = hourly ? 'Taux horaire' : input.partTime ? 'Salaire mensuel en équivalent temps plein' : 'Salaire mensuel'
      const unit = hourly ? 'par heure' : 'par mois'
      const comparison =
        idcc === '1486'
          ? ' La convention compare le minimum au douzième de la rémunération annuelle, avantages en nature compris\u00a0: des primes versées dans l’année peuvent combler l’écart.'
          : ''
      out.notes.push(
        `${what} de ${formatEuros(payCents)} sous le salaire minimum conventionnel de ${formatEuros(minimum.minimumCents)} (${label}, IDCC ${idcc})\u00a0: il manque ${formatEuros(shortfallCents)} ${unit}. Payer sous le minimum d’une convention étendue est une contravention de 4e classe par salarié (C. trav., art. R2263-3).${comparison} Source\u00a0: ${sourcesText(minimum.sources)}.`,
      )
    }
  }
  const arrangement = c.arrangement
  if (held.fields.includes('arrangement') && arrangement && arrangement !== 'standard') {
    const annualPayCents = input.monthlyFullTimeCents * 12
    const floor = agreementWorkingTimePayFloor({ idcc: Number(idcc), asOf, arrangement, classification, annualPayCents })
    const name = WORKING_TIME_ARRANGEMENT_LABELS[arrangement]
    if (!floor.available) {
      out.notes.push(`Convention collective ${title}\u00a0: plancher de rémunération du ${name} non vérifié au ${formatLawDay(asOf)}. Vérifiez-le (accord du 22 juin 1999, chap. II).`)
    } else {
      const shortfallCents = Math.max(floor.floorCents - annualPayCents, 0)
      const ratePercent = Math.round(floor.rate * 10_000) / 100
      out.workingTimeFloor = { arrangement, ratePercent, floorCents: floor.floorCents, annualPayCents, shortfallCents, version: floor.version, sources: floor.sources }
      if (!floor.compliant) {
        const ceiling = floor.ceilingCents !== null ? ` et au moins le plafond annuel de la sécurité sociale de ${formatEuros(floor.ceilingCents)}` : ''
        out.notes.push(
          `${name[0].toUpperCase()}${name.slice(1)}\u00a0: rémunération annuelle de ${formatEuros(annualPayCents)} (douze fois le salaire mensuel${input.partTime ? ' en équivalent temps plein' : ''}) sous le plancher de ${formatEuros(floor.floorCents)} (${ratePercent.toLocaleString('fr-FR')}\u00a0% du minimum annuel du coefficient${ceiling})\u00a0: il manque ${formatEuros(shortfallCents)} par an. Source\u00a0: ${sourcesText(floor.sources)}.`,
        )
      }
    }
  } else if (arrangement && arrangement !== 'standard' && !held.fields.includes('arrangement')) {
    out.notes.push(`Le ${WORKING_TIME_ARRANGEMENT_LABELS[arrangement]} relève de l’accord Syntec du 22 juin 1999\u00a0: Kledg ne le vérifie pas pour ${title}.`)
  }
  return out
}

/** S21.G00.62.002 codes with no notice under the agreement: faute grave (087), faute lourde (088), unfitness of non-occupational origin (091). */
const NO_NOTICE_REASONS = new Set(['087', '088', '091'])
/** Démission (059): the notice of the agreement applies to a resignation too. */
const RESIGNATION_REASON = '059'

/** The conventional notice of the end of a contract, or why it is not computed. */
export interface AgreementNotice {
  idcc: string
  /** @kledg/law holds the notice clauses of the agreement on that day. */
  computed: boolean
  noticeDue: boolean
  months: number
  /** With a notice start day: its last day. */
  endsOn: string | null
  text: string
  sources: LawSource[]
}

/**
 * The notice of the agreement for a dismissal or a resignation (`dismissal` true for a dismissal reason), on the day
 * it is notified, with the seniority at that day. Null without an agreement or when the end is neither.
 */
export function agreementNotice(input: {
  idcc: string | null | undefined
  classification: ContractClassification
  endReason: string | null | undefined
  dismissal: boolean
  startDate: string
  notifiedOn: string
  seniorityMonths: number
  noticeStartDate?: string | null
  addMonths: (day: string, months: number) => string
}): AgreementNotice | null {
  const { idcc } = input
  if (!idcc || idcc === NO_AGREEMENT) return null
  if (!input.dismissal && input.endReason !== RESIGNATION_REASON) return null
  const held = heldAgreement(idcc)
  const title = agreementTitle(idcc)
  const notComputed = (why: string): AgreementNotice => ({ idcc, computed: false, noticeDue: true, months: 0, endsOn: null, text: `Préavis de la convention ${title} non calculé\u00a0: ${why}. Appliquez celui de la convention ou, à défaut, le préavis légal (C. trav., art. L1234-1).`, sources: [] })
  if (!held || !held.noticeFrom) return notComputed(held ? 'Kledg ne tient pas ses clauses de préavis' : 'Kledg ne tient pas cette convention')
  const missing = missingFields(held, input.classification)
  if (missing.length) return notComputed(`renseignez ${missing.join(' et ')} du salarié dans sa fiche`)
  const answer = agreementNoticePeriod({
    idcc: Number(idcc),
    asOf: input.notifiedOn,
    classification: lawClassification(held, input.classification),
    seniorityMonths: input.seniorityMonths,
    noNotice: NO_NOTICE_REASONS.has(input.endReason ?? ''),
  })
  if (!answer.available) return notComputed(`Kledg ne tient pas la règle au ${formatLawDay(input.notifiedOn)}`)
  if (!answer.noticeDue) return { idcc, computed: true, noticeDue: false, months: 0, endsOn: null, text: `Pas de préavis (IDCC ${idcc}, faute grave ou lourde, ou inaptitude d’origine non professionnelle). Source\u00a0: ${sourcesText(answer.sources)}.`, sources: answer.sources }
  const endsOn = input.noticeStartDate ? addDaysBefore(input.addMonths(input.noticeStartDate, answer.months)) : null
  return {
    idcc,
    computed: true,
    noticeDue: true,
    months: answer.months,
    endsOn,
    text: `Préavis de ${answer.months} mois (IDCC ${idcc}, ${input.seniorityMonths} mois d’ancienneté à la notification${endsOn ? `, jusqu’au ${formatLawDay(endsOn)}` : ''}), sauf durée différente convenue entre les parties. Source\u00a0: ${sourcesText(answer.sources)}.`,
    sources: answer.sources,
  }
}

/** The day before `day` (yyyy-mm-dd): a notice of one month from 3 March ends on 2 April. */
function addDaysBefore(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** The conventional dismissal indemnity compared with the legal one. */
export interface ConventionalDismissal {
  /** @kledg/law computed it. */
  computed: boolean
  due: boolean
  conventionalCents: number
  /** The legal indemnity as @kledg/law computes it beside the conventional one. */
  legalCents: number
  /** The higher of the two. */
  indemnityCents: number
  monthsOfPay: number
  note: string
  version: string
  sources: LawSource[]
}

/**
 * The dismissal indemnity of the agreement for a dismissal ending on `endDate`, compared with the legal one (the
 * higher applies), from the pay of the last twelve and three months of the payslips of Kledg. Null without an
 * agreement or without pay to compute it on; `computed` false with a note when the agreement's clause is not held.
 */
export function conventionalDismissalIndemnity(input: {
  idcc: string | null | undefined
  classification: ContractClassification
  endDate: string
  seniorityMonths: number
  last12MonthsCents: number
  months: number
  last3MonthsCents: number
  seriousMisconduct: boolean
}): ConventionalDismissal | null {
  const { idcc } = input
  if (!idcc || idcc === NO_AGREEMENT || input.months === 0) return null
  const held = heldAgreement(idcc)
  const title = agreementTitle(idcc)
  const none = (why: string): ConventionalDismissal => ({ computed: false, due: false, conventionalCents: 0, legalCents: 0, indemnityCents: 0, monthsOfPay: 0, note: `Indemnité conventionnelle de licenciement (${title}) non calculée\u00a0: ${why}. Si elle est plus élevée que l’indemnité légale, saisissez-la.`, version: '', sources: [] })
  if (!held || !held.dismissalIndemnityFrom) return none(held ? 'Kledg ne tient pas cette clause de la convention' : 'Kledg ne tient pas cette convention')
  const missing = missingFields(held, input.classification)
  if (missing.length) return none(`renseignez ${missing.join(' et ')} du salarié dans sa fiche`)
  const answer = agreementDismissalIndemnity({
    idcc: Number(idcc),
    asOf: input.endDate,
    classification: lawClassification(held, input.classification),
    seniorityMonths: input.seniorityMonths,
    fullYears: Math.floor(input.seniorityMonths / 12),
    extraMonths: input.seniorityMonths % 12,
    last12MonthsCents: input.last12MonthsCents,
    months: Math.min(input.months, 12),
    last3MonthsCents: input.last3MonthsCents,
    seriousMisconduct: input.seriousMisconduct,
  })
  if (!answer.available) return none(`Kledg ne tient pas la règle au ${formatLawDay(input.endDate)}`)
  const months = Math.round(answer.monthsOfPay * 100) / 100
  const note = !answer.due
    ? `Pas d’indemnité conventionnelle de licenciement (IDCC ${idcc}, ancienneté de ${input.seniorityMonths} mois ou faute grave). Source\u00a0: ${sourcesText(answer.sources)}.`
    : answer.conventionalCents > answer.legalCents
      ? `Indemnité conventionnelle de licenciement de ${formatEuros(answer.conventionalCents)} (${months.toLocaleString('fr-FR')} mois de salaire, IDCC ${idcc}), supérieure à l’indemnité légale de ${formatEuros(answer.legalCents)}\u00a0: c’est elle qui est due. Le salaire de référence est pris sur les bulletins bruts de Kledg\u00a0: retirez-en les majorations d’heures supplémentaires et les frais de déplacement s’il y en a. Source\u00a0: ${sourcesText(answer.sources)}.`
      : `Indemnité conventionnelle de licenciement de ${formatEuros(answer.conventionalCents)} (IDCC ${idcc}), pas plus élevée que l’indemnité légale de ${formatEuros(answer.legalCents)}\u00a0: l’indemnité légale s’applique. Source\u00a0: ${sourcesText(answer.sources)}.`
  return { computed: true, due: answer.due, conventionalCents: answer.conventionalCents, legalCents: answer.legalCents, indemnityCents: answer.due ? answer.indemnityCents : 0, monthsOfPay: answer.monthsOfPay, note, version: answer.version, sources: answer.sources }
}
