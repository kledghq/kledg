/**
 * Figures of the corporate tax rules shown in copy (rates, ceilings,
 * thresholds), read from the parameter functions of @kledg/law on the day
 * the copy is about, never a local copy. A rule with no version on that day
 * gives null, and the copy says so.
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { largestWhere } from '@/lib/utils/largest-where'
import { partnerInterestLimitRate } from '@/lib/corporate-tax/partner-interest-rate'
import * as Acompte2571_2025 from '@kledg/law/Acompte2571_2025_releve'
import * as Acompte2571_2026 from '@kledg/law/Acompte2571_2026_releve'
import * as Acompte2571 from '@kledg/law/Acompte2571_releve'
import { holdsMillesime } from '@/lib/law/millesime'
import * as F2033D2025 from '@kledg/law/F2033_2025_2033_d'
import * as F2033D2026 from '@kledg/law/F2033_2026_2033_d'
import * as F2058B2025 from '@kledg/law/F2050_2025_2058_b'
import * as F2058B2026 from '@kledg/law/F2050_2026_2058_b'
import { UNIT, cents, money, percentOf, date, decimal, int, integer, textInForce } from '@kledg/law/valeurs'
import * as Cgi1668d from '@kledg/law/Cgi_1668_d'
import * as Cgi209 from '@kledg/law/Cgi_209'
import * as Cgi219 from '@kledg/law/Cgi_219'
import * as Cgi235terzc from '@kledg/law/Cgi_235_ter_zc'
import * as Cgian3359 from '@kledg/law/Cgian3_359'

// LAW-IN-KLEDG: the millésimes of the relevé d'acompte 2571-SD held (2025 and 2026), each to its module, for `ligneDImputation`, whose Imputation differs by millésime (Acompte2571_releve dispatches the relevé)
const RELEVE_2571: Record<number, { ligneDImputation: typeof Acompte2571_2026.ligneDImputation; Imputation: typeof Acompte2571_2026.Imputation }> = {
  2025: { ligneDImputation: Acompte2571_2025.ligneDImputation, Imputation: Acompte2571_2025.Imputation },
  2026: { ligneDImputation: Acompte2571_2026.ligneDImputation, Imputation: Acompte2571_2026.Imputation },
}

// LAW-IN-KLEDG: the millésimes of the deficits tables held (2033-D-SD cadre II, 2058-B-SD cadre I; 2025 and 2026), each to its module
const DEFICIT_TABLES: Record<'simplified' | 'normal', Record<number, (input: Record<string, never>) => { cases: ReadonlyArray<{ tag: string }> }>> = {
  simplified: { 2025: F2033D2025.casesDesDeficits, 2026: F2033D2026.casesDesDeficits },
  normal: { 2025: F2058B2025.casesDesDeficits, 2026: F2058B2026.casesDesDeficits },
}

/** A credit or surplus a relevé 2571-SD sets off (lines A07 to A16), as its `Imputation`. */
type InstalmentCredit = keyof typeof Acompte2571_2026.Imputation

/** A percent with up to three decimals: 0.825 gives "0,825 %". */
export function formatPrecisePercent(percent: number): string {
  return `${percent.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}\u202f%`
}


/** A percent of @kledg/law in basis points (25 gives 2 500). */
const bpOf = (percent: number) => Math.round(percent * 100)

function memo<T>(compute: (key: string) => T): (key: string) => T {
  const cache = new Map<string, T>()
  return (key) => {
    if (!cache.has(key)) cache.set(key, compute(key))
    return cache.get(key) as T
  }
}

export interface CorporateTaxRates {
  /** Basis points. */
  reducedBp: number
  normalBp: number
  /** Ceiling of the reduced rate for twelve months. */
  reducedCeilingCents: number
  /** Largest turnover (twelve months) that keeps the reduced rate. */
  reducedTurnoverMaxCents: number | null
}

/** Rates of CGI art. 219, I and the ceilings of the reduced rate (b), for an exercice closed on `asOf` (Cgi_219.impotSurLesSocietes on twelve months). */
export const corporateTaxRates = memo((asOf: string): CorporateTaxRates | null => {
  if (textInForce(Cgi219, asOf) === null) return null
  const rule = Cgi219.impotSurLesSocietes({
    dateAppreciationIn: date(asOf),
    beneficeImposableIn: money(0),
    chiffreAffairesIn: money(0),
    dureeExerciceIn: Cgi219.DureeExercice.MoisEntiers(integer(12)),
    capitalEntierementLibereIn: true,
    detentionPersonnesPhysiquesIn: true,
  })
  return {
    reducedBp: bpOf(percentOf(rule.tauxReduit)),
    normalBp: bpOf(percentOf(rule.tauxNormal)),
    reducedCeilingCents: cents(rule.plafondBeneficeDouzeMois),
    reducedTurnoverMaxCents: cents(rule.plafondChiffreAffaires),
  }
})

/**
 * Share of the capital natural persons must hold for the reduced rate (CGI
 * art. 219, I, b), in basis points (Cgi_219.detentionCapital,
 * partMinimalePersonnesPhysiques); null when the law holds no rule on `asOf`.
 */
export const naturalPersonsShareBp = memo((asOf: string): number | null => {
  if (textInForce(Cgi219, asOf) === null) return null
  const r = Cgi219.detentionCapital({ dateAppreciationIn: date(asOf), capitalSouscritNonAppeleIn: money(0), capitalAppeleNonVerseIn: money(0), partPersonnesPhysiquesIn: decimal(0), societesIn: [], partCapitalRisqueSansDependanceIn: decimal(0) })
  return bpOf(percentOf(r.partMinimalePersonnesPhysiques))
})

const DAY_MS = 86_400_000
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS
const dayOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)
/** Range of closing days scanned for a window of a rule: 2000 to 2040. */
const SCAN_FROM = dayNumber('2000-01-31')
const SCAN_SPAN_DAYS = 41 * 366

/**
 * Closing days of the exercices whose debt waivers of CGI art. 39, 1, 9°
 * raise the deficit cap (CGI art. 209, I, al. 3): the first and last day on
 * which `deficitCarryForwardLimits` counts them (`article39WaiversCount`),
 * found by scanning month ends then narrowing to the day. Null when no
 * closing day of 2000 to 2040 counts them.
 */
export function article39WaiverWindow(): { firstClosing: string; lastClosing: string } | null {
  return waiverWindow('')
}

const waiverWindow = memo((): { firstClosing: string; lastClosing: string } | null => {
  const raises = (n: number) => {
    const asOf = dayOf(n)
    return textInForce(Cgi209, asOf) !== null && Cgi209.parametresImputationDeficits({ dateAppreciationIn: date(asOf) }).majorationAbandonsArticle39
  }
  let inside: number | null = null
  for (let y = 2000; y <= 2040 && inside === null; y++) {
    for (let m = 1; m <= 12; m++) {
      const n = Date.UTC(y, m, 0) / DAY_MS
      if (raises(n)) {
        inside = n
        break
      }
    }
  }
  if (inside === null) return null
  const start = inside
  const after = largestWhere(SCAN_SPAN_DAYS, (k) => raises(start + k)) ?? 0
  const before = largestWhere(Math.max(0, start - SCAN_FROM), (k) => raises(start - k)) ?? 0
  return { firstClosing: dayOf(start - before), lastClosing: dayOf(start + after) }
})

/** Contribution sociale of CGI art. 235 ter ZC: rate and allowance for an exercice closed on `asOf` (Cgi_235_ter_zc.parametresContributionSociale). */
export const socialContributionFigures = memo((asOf: string): { rateBp: number; allowanceCents: number } | null => {
  if (textInForce(Cgi235terzc, asOf) === null) return null
  const rule = Cgi235terzc.parametresContributionSociale({ dateAppreciationIn: date(asOf) })
  return { rateBp: bpOf(percentOf(rule.taux)), allowanceCents: cents(rule.abattementDouzeMois) }
})

/** Instalments of the contribution sociale (CGI art. 1668 D, Cgi_1668_d.parametresVersementsAnticipes): rate of one instalment on the reference tax above the allowance. */
export const socialContributionInstalmentFigures = memo((asOf: string): { instalmentPercent: number; allowanceCents: number } | null => {
  const contribution = socialContributionFigures(asOf)
  if (!contribution || textInForce(Cgi1668d, asOf) === null) return null
  const rule = Cgi1668d.parametresVersementsAnticipes({ dateAppreciationIn: date(asOf) })
  const instalments = int(rule.nombreDeVersements)
  if (instalments === 0) return null
  return { instalmentPercent: Math.round((percentOf(rule.taux) * 1000) / instalments) / 1000, allowanceCents: contribution.allowanceCents }
})

/** Deficit carry-forward of CGI art. 209, I: the fixed limit and the share of the profit above it, for an exercice closed on `asOf` (Cgi_209.parametresImputationDeficits). */
export const deficitFigures = memo((asOf: string): { limitCents: number; shareAboveBp: number } | null => {
  if (textInForce(Cgi209, asOf) === null) return null
  const rule = Cgi209.parametresImputationDeficits({ dateAppreciationIn: date(asOf) })
  return { limitCents: cents(rule.montantFixe), shareAboveBp: bpOf(percentOf(rule.fractionExcedent)) }
})

/** Acomptes of the IS (CGI art. 1668, 1; ann. III art. 359) due on `asOf`: share of the reference tax per acompte, and the reference tax up to which none is due (Cgian3_359.parametresAcompte). */
export const instalmentFigures = memo((asOf: string): { shareBp: number; exemptUpToCents: number | null } | null => {
  if (textInForce(Cgian3359, asOf) === null) return null
  const rule = Cgian3359.parametresAcompte({ dateAppreciationIn: date(asOf) })
  return { shareBp: bpOf(percentOf(rule.fractionDeLImpot)), exemptUpToCents: cents(rule.seuilDispense) }
})

/** Rates of the calculation aid of the relevé 2571-SD of a millésime (`releveDAcompte` of the 2571 modules, its taux): lines A01, A02, B01, and the B01 amount up to which nothing is paid. */
export const instalmentFormFigures = memo((key: string): { a01Bp: number; a02Bp: number; b01Bp: number; b01FreeUpToCents: number | null } | null => {
  const millesime = Number(key)
  if (!Number.isSafeInteger(millesime) || !holdsMillesime(Acompte2571, millesime)) return null
  const zero = money(0)
  const r = Acompte2571.releveDAcompte({
    millesimeIn: integer(millesime),
    beneficeTauxNormalIn: zero, beneficeTauxReduitIn: zero, resultatBrevetsIn: zero, regularisationPremierAcompteIn: zero, imputationsIn: [],
    recettesRevenusLocatifsIn: zero, impotDeReferenceContributionSocialeIn: zero, regularisationContributionSocialeIn: zero,
    contributionExceptionnelleEstimeeIn: zero, assietteTransportMaritimeIn: zero, plusValueSiicIn: zero,
  })
  return { a01Bp: bpOf(percentOf(r.tauxA01)), a02Bp: bpOf(percentOf(r.tauxA02)), b01Bp: bpOf(percentOf(r.tauxB01)), b01FreeUpToCents: cents(r.dispenseB01) }
})

/** The manual line kinds of the credits imputed on the acomptes (lib/corporate-tax/adjustments.ts), by credit of the relevé 2571-SD. */
const INSTALMENT_CREDITS = {
  'acompte-a07': { credit: 'CreditDImpotCompetitiviteEmploi', name: 'crédit d’impôt pour la compétitivité et l’emploi' },
  'acompte-a08': { credit: 'ReportEnArriereDeDeficit', name: 'créance de report en arrière de déficit' },
  'acompte-a09': { credit: 'CreditDImpotInvestissementCorse', name: 'crédit d’impôt pour investissement en Corse' },
  'acompte-a10': { credit: 'CreditDImpotRecherche', name: 'crédit d’impôt recherche' },
  'acompte-a11': { credit: 'ReductionDImpotMecenat', name: 'réduction d’impôt mécénat' },
  'acompte-a12': { credit: 'ReductionDImpotOutreMer', name: 'réduction d’impôt outre-mer (investissements productifs, logement)' },
  'acompte-a13': { credit: 'CreditDImpotRechercheCollaborative', name: 'crédit d’impôt recherche collaborative' },
  'acompte-a14': { credit: 'CreanceLogementLocatifIntermediaire', name: 'créance en faveur du logement locatif intermédiaire' },
  'acompte-a15': { credit: 'ReductionDImpotPretATauxZeroMobilite', name: 'réduction d’impôt prêt à taux zéro mobilité' },
  'acompte-a16': { credit: 'ExcedentDuPrecedentExercice', name: 'excédent de l’exercice précédent' },
} as const satisfies Record<string, { credit: InstalmentCredit; name: string }>

export type InstalmentCreditKind = keyof typeof INSTALMENT_CREDITS

export const INSTALMENT_CREDIT_KINDS = Object.keys(INSTALMENT_CREDITS) as InstalmentCreditKind[]

export function isInstalmentCreditKind(kind: string): kind is InstalmentCreditKind {
  return kind in INSTALMENT_CREDITS
}

/**
 * "Acomptes, ligne A10 : crédit d’impôt recherche": the line of the relevé
 * 2571-SD of `millesime` the credit is imputed on, and whether the notice
 * keeps it to the first acompte (`ligneDImputation` of the 2571 modules).
 */
export function instalmentCreditLabel(kind: InstalmentCreditKind, millesime: number): string {
  const { credit, name } = INSTALMENT_CREDITS[kind]
  const form = RELEVE_2571[millesime]
  if (!form) return `Acomptes\u00a0: ${name} (relevé 2571-SD ${millesime} non tenu par Kledg)`
  const line = form.ligneDImputation({ imputationIn: form.Imputation[credit](UNIT) })
  return `Acomptes, ligne ${line.ligne.tag.replace(/^Ligne/, '')}\u00a0: ${name}${line.premierAcompteSeulement ? ' (premier acompte seulement)' : ''}`
}

/**
 * Where the last return put the deficits left to carry (the opening of the
 * exercice that starts on `startDate`): the total box of the deficits table
 * of the previous exercice's liasse, 870 of the 2033-D-SD (régime simplifié)
 * or YK of the 2058-B-SD (régime normal), `casesDesDeficits` of the
 * 2033-D and 2058-B modules. The millésime is that of the previous closing (a closing on
 * 31 December files the next year's forms), else the nearest one held; null
 * when none is.
 */
export function previousDeficitsBox(regime: 'simplified' | 'normal', startDate: string): { form: string; box: string } | null {
  const previousClosing = new Date(Date.parse(`${startDate}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)
  const wanted = previousClosing.slice(5, 10) === '12-31' ? Number(previousClosing.slice(0, 4)) + 1 : Number(previousClosing.slice(0, 4))
  const held = nearestHeldMillesime(wanted, (millesime) => millesime in DEFICIT_TABLES[regime])
  if (!held) return null
  // The last box of the table is the total left to carry
  const total = DEFICIT_TABLES[regime][held.millesime]({}).cases.at(-1)
  return total ? { form: regime === 'simplified' ? '2033-D-SD' : '2058-B-SD', box: total.tag.replace(/^Case/, '').replace(/Bis$/, ' bis').replace(/Ter$/, ' ter') } : null
}

/**
 * The limit rate of the interest on the partners' current accounts of an
 * exercice (CGI art. 39, 1, 3°; partnerInterestLimitRate of lib/corporate-tax/partner-interest-rate.ts, the avis on usury of @kledg/law), in
 * hundredths of a percent, with the quarters it weighs; null when the law
 * covers none of the exercice (before 2019). Key: "opening|closing".
 */
export const partnerLimitRateFigures = memo((key: string): { rateBp: number; quarters: Array<{ quarter: string; months: number; rateBp: number }> } | null => {
  const [openingDate, closingDate] = key.split('|')
  const law = partnerInterestLimitRate(openingDate, closingDate)
  return law && { rateBp: law.rateBp, quarters: law.quarters }
})
