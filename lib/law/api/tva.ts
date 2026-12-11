/** VAT rules: franchise en base, CA3 periodicity. */

import * as R from '../runtime'
import { art, cents, day, money, optionalCents, type CeilingPair, type Dated, type LawSource } from './common'
import * as Cgi293B from '../generated/Cgi_293_b'
import * as CibsL2333 from '../generated/Cibs_l233_3'
import * as Ca3 from '../generated/Cgi_287'

// Franchise en base de TVA

export type FranchiseActivity = 'general' | 'lawyer_author_performer'

/**
 * Turnover of an evaluation period, cents. For the general activity: all
 * operations and, among them, services other than sales to consume on the
 * spot and lodging. For avocats, auteurs and artistes-interprètes: their
 * professional operations (293 B, I bis, B; L233-11) and the others.
 */
export type FranchiseTurnover =
  | { allCents: number; servicesCents: number }
  | { professionalCents: number; otherCents: number }

export interface FranchiseInput {
  /** The day of the check; its calendar year is the current year. */
  asOf: string
  activity: FranchiseActivity
  previousYear: FranchiseTurnover
  /** From 1 January of the current year up to `asOf`. */
  currentYear: FranchiseTurnover
  /** Established in France (293 B) or attached to metropolitan France (L233-3, 1°); default true. */
  eligibleTerritory?: boolean
  /** Option for paying VAT (293 F) or renonciation (L233-3, 3°); default false. */
  waived?: boolean
}


export interface Franchise {
  eligible: boolean
  /** A previous-year ceiling is exceeded: the franchise ended on 1 January. */
  exceededPreviousYear: boolean
  /** A current-year ceiling is exceeded: the franchise ends on the day of the excess. */
  exceededCurrentYear: boolean
  /** All operations, or professional operations. */
  mainCeiling: CeilingPair
  /** Services, or other operations. */
  secondaryCeiling: CeilingPair
}

/** The text that applies: CGI 293 B until 2026, then CIBS L233-3, 9 and 10. */
export type FranchiseVersion = 'Cgi293B' | 'Cibs'

const FRANCHISE_SOURCES: Record<FranchiseVersion, LawSource[]> = {
  Cgi293B: [art('CGI, art. 293 B, I, I bis et II', 'LEGIARTI000052488142')],
  Cibs: [art('CIBS, art. L233-3', 'LEGIARTI000054524584'), art('CIBS, art. L233-9', 'LEGIARTI000054524566'), art('CIBS, art. L233-10', 'LEGIARTI000054524564')],
}

interface Turnover {
  toutesOperations: bigint
  prestationsDeServices: bigint
  operationsMetiers: bigint
  autresOperations: bigint
}

function franchiseTurnover(t: FranchiseTurnover, name: string): Turnover {
  const zero = BigInt(0)
  if ('allCents' in t) {
    return { toutesOperations: money(t.allCents, `${name}.allCents`), prestationsDeServices: money(t.servicesCents, `${name}.servicesCents`), operationsMetiers: zero, autresOperations: zero }
  }
  const professional = money(t.professionalCents, `${name}.professionalCents`)
  const other = money(t.otherCents, `${name}.otherCents`)
  return { toutesOperations: professional + other, prestationsDeServices: zero, operationsMetiers: professional, autresOperations: other }
}

/**
 * Whether a company benefits from the franchise en base de TVA on `asOf`.
 * Each article is its own Catala module: CIBS L233-3 (with L233-9 and
 * L233-10) from 2027, CGI 293 B from 1 March 2025 to 31 December 2026; each
 * says through its TexteApplicable scope whether it applies on that day.
 */
export function franchiseEligibility(input: FranchiseInput): Dated<Franchise & { version: FranchiseVersion }> {
  const general = input.activity === 'general'
  for (const [name, t] of [['previousYear', input.previousYear], ['currentYear', input.currentYear]] as const) {
    if (general !== 'allCents' in t) throw new TypeError(`${name}: the turnover split does not match the activity ${input.activity}`)
  }
  const asOf = day(input.asOf)
  const common = {
    dateAppreciationIn: asOf,
    territoireIn: input.eligibleTerritory ?? true,
    renonciationIn: input.waived ?? false,
    chiffreAffairesAnneePrecedenteIn: franchiseTurnover(input.previousYear, 'previousYear'),
    chiffreAffairesAnneeEnCoursIn: franchiseTurnover(input.currentYear, 'currentYear'),
  }
  let version: FranchiseVersion
  let r: { franchisee: boolean; depassementAnneePrecedente: boolean; depassementAnneeEnCours: boolean; plafondPrincipal: Ceiling; plafondSecondaire: Ceiling }
  if (CibsL2333.texteApplicable({ dateAppreciationIn: asOf }).texte.tag === 'Cibs') {
    version = 'Cibs'
    r = CibsL2333.entrepriseFranchisee({ ...common, activiteIn: general ? CibsL2333.Activite.Generale(null) : CibsL2333.Activite.AvocatAuteurArtisteInterprete(null) })
  } else if (Cgi293B.texteApplicable({ dateAppreciationIn: asOf }).texte.tag === 'Cgi293B') {
    version = 'Cgi293B'
    r = Cgi293B.entrepriseFranchisee({ ...common, activiteIn: general ? Cgi293B.Activite.Generale(null) : Cgi293B.Activite.AvocatAuteurArtisteInterprete(null) })
  } else {
    return { applicable: false, asOf: input.asOf }
  }
  const pair = (p: Ceiling): CeilingPair => ({ previousYearCents: cents(p.anneeCivilePrecedente), currentYearCents: cents(p.anneeEnCours) })
  return {
    applicable: true,
    asOf: input.asOf,
    version,
    sources: FRANCHISE_SOURCES[version],
    eligible: r.franchisee,
    exceededPreviousYear: r.depassementAnneePrecedente,
    exceededCurrentYear: r.depassementAnneeEnCours,
    mainCeiling: pair(r.plafondPrincipal),
    secondaryCeiling: pair(r.plafondSecondaire),
  }
}

interface Ceiling {
  anneeCivilePrecedente: bigint
  anneeEnCours: bigint
}

// CA3 periodicity (CGI art. 287)

export interface Ca3PeriodicityInput {
  /** First day of the period declared (month or quarter). */
  asOf: string
  /** Chiffre d'affaires majoré des acquisitions taxables of the previous calendar year, cents HT (2027 version). */
  previousYearCents: number
  /** The same, from 1 January to the end of the month considered. */
  currentYearCents: number
  /** VAT due over the year, cents (2025-2026 version: quarterly under 4 000 €). Required before 2027. */
  annualVatCents?: number
  /** Monthly returns chosen although quarterly ones are allowed; default false. */
  monthlyOption?: boolean
}

export interface Ca3Periodicity {
  periodicity: 'monthly' | 'quarterly'
  /** The conditions for quarterly returns are met (quarterly unless monthly is chosen). */
  quarterlyConditionsMet: boolean
  /** The current-year threshold is exceeded (2027 version): monthly from the first day of the month of the excess. */
  exceededCurrentYear: boolean
  /** Threshold of the annual VAT (2025-2026 version), else null. */
  annualVatThresholdCents: number | null
  /** Turnover thresholds of 287, 3, a and b (2027 version), else null. */
  turnoverThresholds: CeilingPair | null
}

const CA3_SOURCES: Record<Exclude<Ca3.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Cgi287_2026: [art('CGI, art. 287, 2 (version 2025-2026)', 'LEGIARTI000048826856')],
  Cgi287_2027: [art('CGI, art. 287, 3 et 3 bis', 'LEGIARTI000051190827')],
}

/**
 * Monthly or quarterly CA3 for a period starting on `asOf`. The 2025-2026
 * version covers the régime réel normal only (simplified regime: annual
 * CA12, 287, 3).
 */
export function ca3Periodicity(input: Ca3PeriodicityInput): Dated<Ca3Periodicity> {
  const asOf = day(input.asOf)
  const { texte } = Ca3.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  if (texte.tag === 'Cgi287_2026' && input.annualVatCents === undefined) throw new TypeError(`annualVatCents is required on ${input.asOf} (CGI 287, 2, 2025-2026 version)`)
  const r = Ca3.periodiciteCA3({
    dateAppreciationIn: asOf,
    chiffreAffairesAnneePrecedenteIn: money(input.previousYearCents, 'previousYearCents'),
    chiffreAffairesAnneeEnCoursIn: money(input.currentYearCents, 'currentYearCents'),
    taxeExigibleAnnuelleIn: money(input.annualVatCents ?? 0, 'annualVatCents'),
    optionMensuelleIn: input.monthlyOption ?? false,
  })
  const previous = optionalCents(r.seuilAnneePrecedente)
  const current = optionalCents(r.seuilAnneeEnCours)
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: CA3_SOURCES[texte.tag],
    periodicity: r.periodicite.tag === 'Mensuelle' ? 'monthly' : 'quarterly',
    quarterlyConditionsMet: r.conditionsTrimestriellesRemplies,
    exceededCurrentYear: r.depassementEnCoursDAnnee,
    annualVatThresholdCents: optionalCents(r.seuilTaxeAnnuelle),
    turnoverThresholds: previous !== null && current !== null ? { previousYearCents: previous, currentYearCents: current } : null,
  }
}
