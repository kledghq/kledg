/**
 * The collective agreement of the employer's main activity (C. trav. art. L2261-2) and what Kledg checks of it
 * through the compiled modules of @kledg/law (PAY-COLLECTIVE-AGREEMENT):
 * - the agreements held, their name and their text on KALI (heldAgreements);
 * - the minimum wage of the employee's classification against the pay of the contract (Idcc1486_salaires_etam,
 *   Idcc1486_salaires_ingenieurs_et_cadres, Idcc1979_salaires_grille, Idcc2216_salaires_grille, with the SMIC of
 *   minimum-wage.ts), and for IDCC 1486 the yearly pay floor of the working-time arrangements "réalisation de
 *   missions" and "forfait annuel en jours" (Idcc1486_duree_travail_3_1 with the PASS, Idcc1486_duree_travail_4_4);
 * - at the end of a contract, the conventional notice (Idcc1486_ccn_1987_15, Idcc1486_ccn_4_2) and the conventional
 *   dismissal indemnity compared with the legal one, the higher applying (Idcc1486_ccn_1987_19, Idcc1486_ccn_4_5,
 *   with Travail_l1234_9, Travail_r1234_2, Travail_r1234_4).
 * An agreement @kledg/law does not hold is named, never checked: the payslip says so. Pure, client-safe. Amounts in
 * integer cents.
 */

import * as Ccn15 from '@kledg/law/Idcc1486_ccn_1987_15'
import * as Ccn18 from '@kledg/law/Idcc1486_ccn_1987_18'
import * as Ccn19 from '@kledg/law/Idcc1486_ccn_1987_19'
import * as Ccn42 from '@kledg/law/Idcc1486_ccn_4_2'
import * as Ccn45 from '@kledg/law/Idcc1486_ccn_4_5'
import * as Missions from '@kledg/law/Idcc1486_duree_travail_3_1'
import * as Forfait from '@kledg/law/Idcc1486_duree_travail_4_4'
import * as Etam from '@kledg/law/Idcc1486_salaires_etam'
import * as Ic from '@kledg/law/Idcc1486_salaires_ingenieurs_et_cadres'
import * as Hcr from '@kledg/law/Idcc1979_salaires_grille'
import * as Alim from '@kledg/law/Idcc2216_salaires_grille'
import * as Travail_l1234_9 from '@kledg/law/Travail_l1234_9'
import * as Travail_r1234_2 from '@kledg/law/Travail_r1234_2'
import * as Travail_r1234_4 from '@kledg/law/Travail_r1234_4'
import { UNIT, cents, date, integer, money, textInForce, type Decimal, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { minimumWage } from '@/lib/payroll/minimum-wage'
import { socialSecurityCeiling } from '@/lib/payroll/social-security-ceiling'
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

type Module = Versioned<string>

type Versions = Module['versions']

/** The first day of the earliest of `versions` (those of modules), null without any. */
function firstFrom(versions: readonly Versions[]): string | null {
  const days = versions.flatMap((vs) => Object.values(vs as Readonly<Record<string, { from?: string }>>).flatMap((v) => v.from ?? []))
  return days.length ? days.reduce((a, b) => (b < a ? b : a)) : null
}

// LAW-IN-KLEDG: the agreements Kledg holds (C. trav. art. L2261-2), their name, their text on KALI (KALICONT), the
// classification fields of their grid, and the modules of each clause: IDCC 1486 (Syntec: salaires minimaux, CCN
// art. 15, 18, 19 of 1987 and 4.2, 4.5 of the avenant n° 46, accord du 22 juin 1999 chap. II art. 3 and 4.4), IDCC
// 1979 (HCR: salaires) and IDCC 2216 (commerce alimentaire: salaires). The spans come from the modules' versions.
const AGREEMENTS: readonly { idcc: string; name: string; url: string; period: 'month' | 'hour'; fields: ClassificationField[]; minimumWage: Versions[]; notice: Versions[]; dismissal: Versions[]; workingTime: Versions[] }[] = [
  {
    idcc: '1486',
    name: "Bureaux d'études techniques, cabinets d'ingénieurs-conseils et sociétés de conseils (Syntec)",
    url: 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000005635173',
    period: 'month',
    fields: ['category', 'coefficient', 'arrangement'],
    minimumWage: [Etam.versions, Ic.versions],
    notice: [Ccn15.versions, Ccn42.versions],
    dismissal: [Ccn19.versions, Ccn45.versions],
    workingTime: [Missions.versions, Forfait.versions],
  },
  { idcc: '1979', name: 'Hôtels, cafés, restaurants (HCR)', url: 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000005635534', period: 'hour', fields: ['level', 'echelon'], minimumWage: [Hcr.versions], notice: [], dismissal: [], workingTime: [] },
  { idcc: '2216', name: 'Commerce de détail et de gros à prédominance alimentaire', url: 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000005635085', period: 'month', fields: ['level', 'welcomePeriod'], minimumWage: [Alim.versions], notice: [], dismissal: [], workingTime: [] },
]

const HELD: readonly HeldAgreement[] = AGREEMENTS.map((a) => ({
  idcc: a.idcc,
  name: a.name,
  url: a.url,
  period: a.period,
  fields: a.fields,
  minimumWageFrom: firstFrom(a.minimumWage) ?? '',
  noticeFrom: firstFrom(a.notice),
  dismissalIndemnityFrom: firstFrom(a.dismissal),
  workingTimePayFloorsFrom: firstFrom(a.workingTime),
}))

/** The agreements @kledg/law holds, by IDCC. */
export function heldAgreements(): HeldAgreement[] {
  return HELD.map((a) => ({ ...a, fields: [...a.fields] }))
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

/** A Catala decimal (an exact fraction) as a number. */
const num = (d: Decimal): number => Number(d.num) / Number(d.den)

/** The version of `module` in force on `asOf` and its page under `label`, or null that day. */
function inForce(module: Module, label: string, asOf: string): { version: string; sources: TextSource[] } | null {
  const text = textInForce(module, asOf)
  if (!text) return null
  const source = textSource(label, module, asOf)
  return { version: text.version, sources: source ? [source] : [] }
}

const CT = 'Code du travail, art. '
const SYNTEC_1987 = 'IDCC 1486, convention collective nationale du 15 décembre 1987, art. '
const SYNTEC_2023 = 'IDCC 1486, convention collective nationale mise à jour par avenant n° 46 du 16 juillet 2021, art. '
const SYNTEC_1999 = 'IDCC 1486, accord du 22 juin 1999 relatif à la durée du travail, chap. II, art. '

/** The minimum wage of a classification complete for its grid, or null when the grid does not hold it that day. */
interface GridMinimum {
  period: 'month' | 'hour'
  minimumCents: number
  floorCents: number
  shortfallCents: number
  version: string
  sources: TextSource[]
}

/**
 * The minimum wage of the grid of `held` for `c` on `asOf`, compared with `payCents`, and the SMIC of the same day
 * and period; null before the grid or for a classification it does not hold.
 */
function gridMinimum(held: HeldAgreement, c: ContractClassification, asOf: string, payCents: number): GridMinimum | null {
  const day = date(asOf)
  const pay = money(payCents, 'payCents')
  // LAW-IN-KLEDG: the grid of the agreement and of the category (IDCC 1486: ETAM or ingénieurs et cadres), Syntec
  // avenant n° 47 and accord du 26 juin 2024, HCR and IDCC 2216 avenants relatifs aux salaires.
  let r: { applicable: boolean; classificationConnue: boolean; salaireMinimal: Parameters<typeof cents>[0]; insuffisance: Parameters<typeof cents>[0] }
  let text: { version: string; sources: TextSource[] } | null
  if (held.idcc === '1486') {
    const ic = c.category === 'ic'
    const mod = ic ? Ic : Etam
    r = (ic ? Ic.salaireMinimal : Etam.salaireMinimal)({ dateAppreciationIn: day, coefficientIn: integer(c.coefficient ?? 0, 'coefficient'), remunerationIn: pay })
    text = inForce(mod, `IDCC 1486, salaires minimaux hiérarchiques, grille ${ic ? 'ingénieurs et cadres' : 'ETAM'}`, asOf)
  } else if (held.idcc === '1979') {
    r = Hcr.salaireMinimal({ dateAppreciationIn: day, niveauIn: integer(c.level ?? 0, 'level'), echelonIn: integer(c.echelon ?? 0, 'echelon'), remunerationIn: pay })
    text = inForce(Hcr, 'IDCC 1979, avenant relatif aux salaires, art. 2', asOf)
  } else {
    const a = Alim.salaireMinimal({ dateAppreciationIn: day, niveauIn: integer(c.level ?? 0, 'level'), periodeDAccueilIn: c.welcomePeriod, remunerationIn: pay })
    r = { ...a, classificationConnue: a.classificationConnue && !a.horsGrille }
    text = inForce(Alim, 'IDCC 2216, avenant relatif aux salaires, art. 2', asOf)
  }
  if (!r.applicable || !r.classificationConnue || !text) return null
  const minimumCents = cents(r.salaireMinimal)
  // LAW-IN-KLEDG: the SMIC prevails when higher than the agreement's minimum, C. trav. art. L3231-2.
  const smic = minimumWage(asOf)
  const smicCents = smic ? (held.period === 'hour' ? smic.hourlyCents : smic.monthlyCents) : null
  return {
    period: held.period,
    minimumCents,
    floorCents: smicCents === null ? minimumCents : Math.max(minimumCents, smicCents),
    shortfallCents: cents(r.insuffisance),
    version: text.version,
    sources: [...text.sources, ...(smic?.sources ?? [])],
  }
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

const sourcesText = (sources: TextSource[]) => sources.map((s) => s.label).join('\u00a0; ')

/**
 * IDCC 1486: the yearly pay floor of a working-time arrangement of the accord du 22 juin 1999, chap. II, on the
 * monthly minimum of the coefficient (`minimum`); null on a day it is not held.
 */
function workingTimePayFloor(arrangement: Exclude<WorkingTimeArrangement, 'standard'>, c: ContractClassification, asOf: string, minimum: GridMinimum, annualPayCents: number) {
  const day = date(asOf)
  const monthly = money(minimum.minimumCents, 'minimum')
  const pay = money(annualPayCents, 'annualPayCents')
  if (arrangement === 'missions') {
    // LAW-IN-KLEDG: the plafond annuel de la sécurité sociale of the day the floor of "réalisation de missions" must
    // also reach, accord du 22 juin 1999 chap. II art. 3 with CSS art. L241-3 and D242-17.
    const ceiling = socialSecurityCeiling(asOf)
    const text = inForce(Missions, `${SYNTEC_1999}3`, asOf)
    if (!ceiling || !text) return null
    const r = Missions.plancherRealisationDeMissions({ dateAppreciationIn: day, salaireMinimalMensuelIn: monthly, plafondAnnuelSecuriteSocialeIn: money(ceiling.yearlyCents, 'ceiling'), remunerationAnnuelleIn: pay })
    if (!r.applicable) return null
    return { rate: cents(r.plancherConventionnel) / (12 * minimum.minimumCents), ceilingCents: ceiling.yearlyCents, floorCents: cents(r.plancher), compliant: r.conforme, version: text.version, sources: [...text.sources, ...minimum.sources.slice(0, 1), ...ceiling.sources] }
  }
  const text = inForce(Forfait, `${SYNTEC_1999}4.4`, asOf)
  const r = Forfait.plancherForfaitJours({ dateAppreciationIn: day, salaireMinimalMensuelIn: monthly, position2_3In: c.category === 'ic' && c.coefficient === 150, remunerationAnnuelleIn: pay })
  if (!r.applicable || !text) return null
  return { rate: num(r.taux), ceilingCents: null, floorCents: cents(r.plancher), compliant: r.conforme, version: text.version, sources: [...text.sources, ...minimum.sources.slice(0, 1)] }
}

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
    sources: TextSource[]
  } | null
  /** IDCC 1486: the yearly pay floor of the working-time arrangement; null when not checked. */
  workingTimeFloor: {
    arrangement: Exclude<WorkingTimeArrangement, 'standard'>
    ratePercent: number
    floorCents: number
    annualPayCents: number
    shortfallCents: number
    version: string
    sources: TextSource[]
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
  const hourly = held.period === 'hour'
  const payCents = hourly ? input.hourlyCents : input.monthlyFullTimeCents
  const minimum = gridMinimum(held, c, asOf, payCents)
  if (!minimum) {
    const why = asOf < held.minimumWageFrom ? `Kledg tient ses grilles de salaires à partir du ${formatLawDay(held.minimumWageFrom)}` : `la classification ${label ?? ''} n’est pas dans la grille en vigueur`
    out.notes.push(`Convention collective ${title}\u00a0: salaire minimum conventionnel non vérifié au ${formatLawDay(asOf)}, ${why}. Vérifiez la classification du salarié.`)
  } else {
    const shortfallCents = minimum.shortfallCents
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
    const floor = minimum && workingTimePayFloor(arrangement, c, asOf, minimum, annualPayCents)
    const name = WORKING_TIME_ARRANGEMENT_LABELS[arrangement]
    if (!floor) {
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
  sources: TextSource[]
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
  const answer = syntecNotice(input.classification, input.notifiedOn, input.seniorityMonths, NO_NOTICE_REASONS.has(input.endReason ?? ''))
  if (!answer) return notComputed(`Kledg ne tient pas la règle au ${formatLawDay(input.notifiedOn)}`)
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

/** IDCC 1486: the notice in months on `asOf`, or null on a day no article holds. */
function syntecNotice(c: ContractClassification, asOf: string, seniorityMonths: number, noNotice: boolean) {
  const day = date(asOf)
  // LAW-IN-KLEDG: the article of the day, IDCC 1486 CCN de 1987 art. 15 until 30 April 2023, then art. 4.2 of the
  // CCN mise à jour par l'avenant n° 46.
  const articles = [
    { mod: Ccn42, run: Ccn42.dureeDuPreavis, category: c.category === 'ic' ? Ccn42.Categorie.IngenieurOuCadre(UNIT) : Ccn42.Categorie.Etam(UNIT), label: `${SYNTEC_2023}4.2` },
    { mod: Ccn15, run: Ccn15.dureeDuPreavis, category: c.category === 'ic' ? Ccn15.Categorie.IngenieurOuCadre(UNIT) : Ccn15.Categorie.Etam(UNIT), label: `${SYNTEC_1987}15` },
  ]
  for (const { mod, run, category, label } of articles) {
    const r = run({
      dateAppreciationIn: day,
      categorieIn: category,
      coefficientIn: integer(c.coefficient ?? 0, 'coefficient'),
      ancienneteMoisIn: integer(seniorityMonths, 'seniorityMonths'),
      sansPreavisIn: noNotice,
    })
    const text = r.applicable ? inForce(mod, label, asOf) : null
    if (text) return { noticeDue: r.preavisDu, months: Number(r.dureeMois), ...text }
  }
  return null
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
  sources: TextSource[]
}

/**
 * IDCC 1486: the conventional dismissal indemnity on `asOf` and the legal one, the higher applying; null on a day no
 * article holds. `months` (1 to 12) and the pay of the last twelve and three months give the reference salary of the
 * legal indemnity (C. trav. art. R1234-4).
 */
function syntecDismissal(c: ContractClassification, asOf: string, seniorityMonths: number, last12MonthsCents: number, months: number, last3MonthsCents: number, seriousMisconduct: boolean) {
  const day = date(asOf)
  const fullYears = integer(Math.floor(seniorityMonths / 12), 'fullYears')
  const extraMonths = integer(seniorityMonths % 12, 'extraMonths')
  const seniority = integer(seniorityMonths, 'seniorityMonths')
  const last12 = money(last12MonthsCents, 'last12MonthsCents')
  const ic = c.category === 'ic'
  const referenceText = inForce(Travail_r1234_4, `${CT}R1234-4`, asOf)
  const referenceCents = referenceText
    ? cents(Travail_r1234_4.salaireDeReference({ dateAppreciationIn: day, remunerationDouzeMoisIn: last12, nombreDeMoisIn: integer(months, 'months'), remunerationTroisMoisIn: money(last3MonthsCents, 'last3MonthsCents') }).salaireDeReference)
    : 0
  // LAW-IN-KLEDG: the article of the day, IDCC 1486 CCN art. 4.5 of the avenant n° 46 from 1 May 2023, else CCN de
  // 1987 art. 19 and 18.
  const r45 = Ccn45.indemniteDeLicenciement({
    dateAppreciationIn: day,
    categorieIn: ic ? Ccn45.Categorie.IngenieurOuCadre(UNIT) : Ccn45.Categorie.Etam(UNIT),
    ancienneteMoisIn: seniority,
    anneesPleinesIn: fullYears,
    moisCompletsIn: extraMonths,
    remunerationDouzeMoisIn: last12,
    salaireDeReferenceLegalIn: money(referenceCents),
    fauteGraveOuLourdeIn: seriousMisconduct,
  })
  const text45 = r45.applicable ? inForce(Ccn45, `${SYNTEC_2023}4.5`, asOf) : null
  if (text45) {
    return {
      due: r45.due,
      monthsOfPay: num(r45.moisDeRemuneration),
      conventionalCents: cents(r45.indemniteConventionnelle),
      legalCents: cents(r45.indemniteLegale),
      indemnityCents: cents(r45.indemnite),
      version: text45.version,
      sources: [...text45.sources, ...(referenceText?.sources ?? [])],
    }
  }
  const r19 = Ccn19.indemniteDeLicenciement({
    dateAppreciationIn: day,
    categorieIn: ic ? Ccn19.Categorie.IngenieurOuCadre(UNIT) : Ccn19.Categorie.Etam(UNIT),
    ancienneteMoisIn: seniority,
    anneesPleinesIn: fullYears,
    moisCompletsIn: extraMonths,
    remunerationDouzeMoisIn: last12,
    fauteGraveOuLourdeIn: seriousMisconduct,
    emploiEquivalentProcureIn: false,
  })
  const text19 = r19.applicable ? inForce(Ccn19, `${SYNTEC_1987}19`, asOf) : null
  if (!text19) return null
  // LAW-IN-KLEDG: the legal indemnity beside the conventional one of 1987, the higher applying, C. trav. art.
  // L1234-9, R1234-2 on the reference salary of R1234-4.
  const entitlementText = inForce(Travail_l1234_9, `${CT}L1234-9`, asOf)
  const entitled = entitlementText !== null && Travail_l1234_9.droitIndemnite({ dateAppreciationIn: day, contratADureeIndetermineeIn: true, moisAncienneteIn: seniority, fauteGraveIn: seriousMisconduct }).droit
  const legalText = entitled ? inForce(Travail_r1234_2, `${CT}R1234-2`, asOf) : null
  const legalCents = legalText ? cents(Travail_r1234_2.indemniteMinimale({ dateAppreciationIn: day, salaireDeReferenceIn: money(referenceCents), anneesPleinesIn: fullYears, moisCompletsIn: extraMonths }).indemnite) : 0
  const conventionalCents = cents(r19.indemnite)
  return {
    due: r19.due || legalCents > 0,
    monthsOfPay: num(r19.moisDeRemuneration),
    conventionalCents,
    legalCents,
    indemnityCents: Math.max(conventionalCents, legalCents),
    version: text19.version,
    sources: [
      ...text19.sources,
      ...[textSource(`${SYNTEC_1987}18`, Ccn18, asOf)].filter((x) => x !== null),
      ...(entitlementText?.sources ?? []),
      ...(legalText?.sources ?? []),
      ...(legalText ? (referenceText?.sources ?? []) : []),
    ],
  }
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
  const answer = syntecDismissal(input.classification, input.endDate, input.seniorityMonths, input.last12MonthsCents, Math.min(input.months, 12), input.last3MonthsCents, input.seriousMisconduct)
  if (!answer) return none(`Kledg ne tient pas la règle au ${formatLawDay(input.endDate)}`)
  const months = Math.round(answer.monthsOfPay * 100) / 100
  const note = !answer.due
    ? `Pas d’indemnité conventionnelle de licenciement (IDCC ${idcc}, ancienneté de ${input.seniorityMonths} mois ou faute grave). Source\u00a0: ${sourcesText(answer.sources)}.`
    : answer.conventionalCents > answer.legalCents
      ? `Indemnité conventionnelle de licenciement de ${formatEuros(answer.conventionalCents)} (${months.toLocaleString('fr-FR')} mois de salaire, IDCC ${idcc}), supérieure à l’indemnité légale de ${formatEuros(answer.legalCents)}\u00a0: c’est elle qui est due. Le salaire de référence est pris sur les bulletins bruts de Kledg\u00a0: retirez-en les majorations d’heures supplémentaires et les frais de déplacement s’il y en a. Source\u00a0: ${sourcesText(answer.sources)}.`
      : `Indemnité conventionnelle de licenciement de ${formatEuros(answer.conventionalCents)} (IDCC ${idcc}), pas plus élevée que l’indemnité légale de ${formatEuros(answer.legalCents)}\u00a0: l’indemnité légale s’applique. Source\u00a0: ${sourcesText(answer.sources)}.`
  return { computed: true, due: answer.due, conventionalCents: answer.conventionalCents, legalCents: answer.legalCents, indemnityCents: answer.due ? answer.indemnityCents : 0, monthsOfPay: answer.monthsOfPay, note, version: answer.version, sources: answer.sources }
}
