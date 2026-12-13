/**
 * Figures of the corporate tax rules shown in copy (rates, ceilings,
 * thresholds), read from @kledg/law on the day the copy is about: the
 * parameter functions of the law (corporateTaxRates, socialContributionRates,
 * deficitCarryForwardLimits, corporateTaxInstalmentRates,
 * socialContributionInstalmentRates, isInstalment2571Rates), never a local
 * copy. Two figures have no parameter function yet and are still read from
 * the rule itself (naturalPersonsShareBp, article39WaiverWindow).
 * A rule with no version on that day gives null, and the copy says so.
 */

import { largestWhere } from '@/lib/utils/largest-where'
import {
  corporateTaxInstalmentRates,
  corporateTaxRates as lawCorporateTaxRates,
  deficitCarryForward,
  deficitCarryForwardLimits,
  isInstalment2571Rates,
  isInstalmentCreditLine,
  reducedRateCapitalConditions,
  socialContributionInstalmentRates,
  socialContributionRates,
  type InstalmentCredit,
} from '@kledg/law'

/** A round probe amount (10 000 000 €), for the window of art. 39, 1, 9° (no parameter function gives it). */
const PROBE_CENTS = 1_000_000_000

/** A percent with up to three decimals: 0.825 gives "0,825 %". */
export function formatPrecisePercent(percent: number): string {
  return `${percent.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}\u202f%`
}

export { largestWhere } from '@/lib/utils/largest-where'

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

/** Rates of CGI art. 219, I and the ceilings of the reduced rate (b), for an exercice closed on `asOf` (corporateTaxRates of @kledg/law). */
export const corporateTaxRates = memo((asOf: string): CorporateTaxRates | null => {
  const law = lawCorporateTaxRates({ asOf })
  if (!law.applicable) return null
  return {
    reducedBp: Math.round(law.reducedRatePercent * 100),
    normalBp: Math.round(law.normalRatePercent * 100),
    reducedCeilingCents: law.reducedRateCeilingCents,
    reducedTurnoverMaxCents: law.reducedRateTurnoverCeilingCents,
  }
})

/**
 * Share of the capital natural persons must hold for the reduced rate (CGI
 * art. 219, I, b), in basis points, read where `reducedRateCapitalConditions`
 * starts to answer yes; null when the law holds no rule on `asOf`.
 */
export const naturalPersonsShareBp = memo((asOf: string): number | null => {
  const held = (bp: number) => {
    const r = reducedRateCapitalConditions({ asOf, uncalledCapitalCents: 0, calledUnpaidCapitalCents: 0, naturalPersonsShare: bp / 10000 })
    return r.applicable && r.heldByNaturalPersons75
  }
  if (!held(10000)) return null
  const below = largestWhere(10000, (bp) => !held(bp))
  return below === null ? 0 : below + 1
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
 * which `deficitCarryForward` counts them, found by scanning month ends then
 * narrowing to the day. Null when no closing day of 2000 to 2040 counts them.
 */
export function article39WaiverWindow(): { firstClosing: string; lastClosing: string } | null {
  return waiverWindow('')
}

const waiverWindow = memo((): { firstClosing: string; lastClosing: string } | null => {
  const raises = (n: number) => {
    const asOf = dayOf(n)
    const without = deficitCarryForward({ asOf, taxResultCents: 0, openingDeficitsCents: 0 })
    const withWaivers = deficitCarryForward({ asOf, taxResultCents: 0, openingDeficitsCents: 0, article39WaiversCents: PROBE_CENTS })
    return without.applicable && withWaivers.applicable && withWaivers.limitCents > without.limitCents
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

/** Contribution sociale of CGI art. 235 ter ZC: rate and allowance for an exercice closed on `asOf` (socialContributionRates of @kledg/law). */
export const socialContributionFigures = memo((asOf: string): { rateBp: number; allowanceCents: number } | null => {
  const law = socialContributionRates({ asOf })
  if (!law.applicable) return null
  return { rateBp: Math.round(law.ratePercent * 100), allowanceCents: law.allowanceCents }
})

/** Instalments of the contribution sociale (CGI art. 1668 D, socialContributionInstalmentRates of @kledg/law): rate of one instalment on the reference tax above the allowance. */
export const socialContributionInstalmentFigures = memo((asOf: string): { instalmentPercent: number; allowanceCents: number } | null => {
  const contribution = socialContributionRates({ asOf })
  const law = socialContributionInstalmentRates({ asOf })
  if (!contribution.applicable || !law.applicable || law.instalments === 0) return null
  return { instalmentPercent: Math.round((law.ratePercent * 1000) / law.instalments) / 1000, allowanceCents: contribution.allowanceCents }
})

/** Deficit carry-forward of CGI art. 209, I: the fixed limit and the share of the profit above it, for an exercice closed on `asOf` (deficitCarryForwardLimits of @kledg/law). */
export const deficitFigures = memo((asOf: string): { limitCents: number; shareAboveBp: number } | null => {
  const law = deficitCarryForwardLimits({ asOf })
  if (!law.applicable) return null
  return { limitCents: law.fixedLimitCents, shareAboveBp: Math.round(law.shareAbovePercent * 100) }
})

/** Acomptes of the IS (CGI ann. III art. 359, corporateTaxInstalmentRates of @kledg/law) due on `asOf`: share of the reference tax per acompte, and the reference tax up to which none is due. */
export const instalmentFigures = memo((asOf: string): { shareBp: number; exemptUpToCents: number | null } | null => {
  const law = corporateTaxInstalmentRates({ asOf })
  if (!law.applicable) return null
  return { shareBp: Math.round(law.sharePercent * 100), exemptUpToCents: law.exemptUpToCents }
})

/** Rates of the calculation aid of the relevé 2571-SD of a millésime (isInstalment2571Rates of @kledg/law): lines A01, A02, B01, and the B01 amount up to which nothing is paid. */
export const instalmentFormFigures = memo((key: string): { a01Bp: number; a02Bp: number; b01Bp: number; b01FreeUpToCents: number | null } | null => {
  const law = isInstalment2571Rates({ millesime: Number(key) })
  if (!law.available) return null
  return {
    a01Bp: Math.round(law.normalRatePercent * 100),
    a02Bp: Math.round(law.reducedRatePercent * 100),
    b01Bp: Math.round(law.rentalRatePercent * 100),
    b01FreeUpToCents: law.rentalExemptUpToCents,
  }
})

/** The manual line kinds of the credits imputed on the acomptes (lib/corporate-tax/adjustments.ts), by credit of the relevé 2571-SD. */
const INSTALMENT_CREDITS = {
  'acompte-a07': { credit: 'cice', name: 'crédit d’impôt pour la compétitivité et l’emploi' },
  'acompte-a08': { credit: 'carryBack', name: 'créance de report en arrière de déficit' },
  'acompte-a09': { credit: 'corsicaInvestment', name: 'crédit d’impôt pour investissement en Corse' },
  'acompte-a10': { credit: 'research', name: 'crédit d’impôt recherche' },
  'acompte-a11': { credit: 'patronage', name: 'réduction d’impôt mécénat' },
  'acompte-a12': { credit: 'overseas', name: 'réduction d’impôt outre-mer (investissements productifs, logement)' },
  'acompte-a13': { credit: 'collaborativeResearch', name: 'crédit d’impôt recherche collaborative' },
  'acompte-a14': { credit: 'intermediateHousing', name: 'créance en faveur du logement locatif intermédiaire' },
  'acompte-a15': { credit: 'zeroRateMobilityLoan', name: 'réduction d’impôt prêt à taux zéro mobilité' },
  'acompte-a16': { credit: 'previousYearSurplus', name: 'excédent de l’exercice précédent' },
} as const satisfies Record<string, { credit: InstalmentCredit; name: string }>

export type InstalmentCreditKind = keyof typeof INSTALMENT_CREDITS

export const INSTALMENT_CREDIT_KINDS = Object.keys(INSTALMENT_CREDITS) as InstalmentCreditKind[]

export function isInstalmentCreditKind(kind: string): kind is InstalmentCreditKind {
  return kind in INSTALMENT_CREDITS
}

/**
 * "Acomptes, ligne A10 : crédit d’impôt recherche": the line of the relevé
 * 2571-SD of `millesime` the credit is imputed on, and whether the notice
 * keeps it to the first acompte (`isInstalmentCreditLine` of @kledg/law).
 */
export function instalmentCreditLabel(kind: InstalmentCreditKind, millesime: number): string {
  const { credit, name } = INSTALMENT_CREDITS[kind]
  const line = isInstalmentCreditLine({ millesime, credit })
  if (!line.available) return `Acomptes\u00a0: ${name} (relevé 2571-SD ${millesime} non tenu par Kledg)`
  return `Acomptes, ligne ${line.line}\u00a0: ${name}${line.firstInstalmentOnly ? ' (premier acompte seulement)' : ''}`
}
