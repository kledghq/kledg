/**
 * Figures of the corporate tax rules shown in copy (rates, ceilings,
 * thresholds), read from the parameter functions of @kledg/law on the day
 * the copy is about, never a local copy. A rule with no version on that day
 * gives null, and the copy says so.
 */

import { largestWhere } from '@/lib/utils/largest-where'
import {
  corporateTaxInstalmentRates,
  corporateTaxRates as lawCorporateTaxRates,
  deficitCarryForward,
  deficitCarryForwardLimits,
  deficitTableBoxes,
  isInstalment2571Rates,
  isInstalmentCreditLine,
  partnerInterestLimitRate,
  reducedRateCapitalConditions,
  socialContributionInstalmentRates,
  socialContributionRates,
  type InstalmentCredit,
} from '@kledg/law'

/** A round amount of waivers (10 000 000 €) to see whether the waivers of art. 39, 1, 9° count on a closing day. */
const WAIVERS_PROBE_CENTS = 1_000_000_000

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

/** Rates of CGI art. 219, I and the ceilings of the reduced rate (b), for an exercice closed on `asOf` (`corporateTaxRates`). */
export const corporateTaxRates = memo((asOf: string): CorporateTaxRates | null => {
  const rule = lawCorporateTaxRates({ asOf })
  if (!rule.applicable) return null
  return {
    reducedBp: bpOf(rule.reducedRatePercent),
    normalBp: bpOf(rule.normalRatePercent),
    reducedCeilingCents: rule.reducedRateCeilingCents,
    reducedTurnoverMaxCents: rule.reducedRateTurnoverCeilingCents,
  }
})

/**
 * Share of the capital natural persons must hold for the reduced rate (CGI
 * art. 219, I, b), in basis points, read where `reducedRateCapitalConditions`
 * starts to answer yes; null when the law holds no rule on `asOf`.
 */
// LAW-MISSING: a parameter function giving the share of the capital natural persons must hold for the reduced rate (CGI art. 219, I, b: 75 %), e.g. reducedRateCapitalShare({ asOf }); read meanwhile from reducedRateCapitalConditions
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
// LAW-MISSING: a parameter function giving the closing days whose debt waivers of CGI art. 39, 1, 9° raise the deficit limit (CGI art. 209, I, version 2020-12-31 to 2023-12-30), e.g. a field `article39WaiversCount` of deficitCarryForwardLimits; scanned meanwhile from deficitCarryForward
export function article39WaiverWindow(): { firstClosing: string; lastClosing: string } | null {
  return waiverWindow('')
}

const waiverWindow = memo((): { firstClosing: string; lastClosing: string } | null => {
  const raises = (n: number) => {
    const asOf = dayOf(n)
    const without = deficitCarryForward({ asOf, taxResultCents: 0, openingDeficitsCents: 0 })
    const withWaivers = deficitCarryForward({ asOf, taxResultCents: 0, openingDeficitsCents: 0, article39WaiversCents: WAIVERS_PROBE_CENTS })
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

/** Contribution sociale of CGI art. 235 ter ZC: rate and allowance for an exercice closed on `asOf` (`socialContributionRates`). */
export const socialContributionFigures = memo((asOf: string): { rateBp: number; allowanceCents: number } | null => {
  const rule = socialContributionRates({ asOf })
  if (!rule.applicable) return null
  return { rateBp: bpOf(rule.ratePercent), allowanceCents: rule.allowanceCents }
})

/** Instalments of the contribution sociale (CGI art. 1668 D, `socialContributionInstalmentRates`): rate of one instalment on the reference tax above the allowance. */
export const socialContributionInstalmentFigures = memo((asOf: string): { instalmentPercent: number; allowanceCents: number } | null => {
  const contribution = socialContributionFigures(asOf)
  const rule = socialContributionInstalmentRates({ asOf })
  if (!contribution || !rule.applicable || rule.instalments === 0) return null
  return { instalmentPercent: Math.round((rule.ratePercent * 1000) / rule.instalments) / 1000, allowanceCents: contribution.allowanceCents }
})

/** Deficit carry-forward of CGI art. 209, I: the fixed limit and the share of the profit above it, for an exercice closed on `asOf` (`deficitCarryForwardLimits`). */
export const deficitFigures = memo((asOf: string): { limitCents: number; shareAboveBp: number } | null => {
  const rule = deficitCarryForwardLimits({ asOf })
  if (!rule.applicable) return null
  return { limitCents: rule.fixedLimitCents, shareAboveBp: bpOf(rule.shareAbovePercent) }
})

/** Acomptes of the IS (CGI art. 1668, 1; ann. III art. 359) due on `asOf`: share of the reference tax per acompte, and the reference tax up to which none is due (`corporateTaxInstalmentRates`). */
export const instalmentFigures = memo((asOf: string): { shareBp: number; exemptUpToCents: number | null } | null => {
  const rule = corporateTaxInstalmentRates({ asOf })
  if (!rule.applicable) return null
  return { shareBp: bpOf(rule.sharePercent), exemptUpToCents: rule.exemptUpToCents }
})

/** Rates of the calculation aid of the relevé 2571-SD of a millésime (`isInstalment2571Rates`): lines A01, A02, B01, and the B01 amount up to which nothing is paid. */
export const instalmentFormFigures = memo((key: string): { a01Bp: number; a02Bp: number; b01Bp: number; b01FreeUpToCents: number | null } | null => {
  const rates = isInstalment2571Rates({ millesime: Number(key) })
  if (!rates.available) return null
  return {
    a01Bp: bpOf(rates.normalRatePercent),
    a02Bp: bpOf(rates.reducedRatePercent),
    b01Bp: bpOf(rates.rentalRatePercent),
    b01FreeUpToCents: rates.rentalExemptUpToCents,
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

/**
 * Where the last return put the deficits left to carry (the opening of the
 * exercice that starts on `startDate`): the total box of the deficits table
 * of the previous exercice's liasse, 870 of the 2033-D-SD (régime simplifié)
 * or YK of the 2058-B-SD (régime normal), `deficitTableBoxes` of
 * @kledg/law. The millésime is that of the previous closing (a closing on
 * 31 December files the next year's forms), else the nearest one held; null
 * when none is.
 */
export function previousDeficitsBox(regime: 'simplified' | 'normal', startDate: string): { form: string; box: string } | null {
  const previousClosing = new Date(Date.parse(`${startDate}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)
  const wanted = previousClosing.slice(5, 10) === '12-31' ? Number(previousClosing.slice(0, 4)) + 1 : Number(previousClosing.slice(0, 4))
  for (let gap = 0; gap <= 10; gap++) {
    for (const millesime of gap === 0 ? [wanted] : [wanted + gap, wanted - gap]) {
      const law = deficitTableBoxes({ millesime, regime })
      if (law.available) return { form: regime === 'simplified' ? '2033-D-SD' : '2058-B-SD', box: law.total }
    }
  }
  return null
}

/**
 * The limit rate of the interest on the partners' current accounts of an
 * exercice (CGI art. 39, 1, 3°; partnerInterestLimitRate of @kledg/law), in
 * hundredths of a percent, with the quarters it weighs; null when the law
 * covers none of the exercice (before 2019). Key: "opening|closing".
 */
export const partnerLimitRateFigures = memo((key: string): { rateBp: number; quarters: Array<{ quarter: string; months: number; rateBp: number }> } | null => {
  const [openingDate, closingDate] = key.split('|')
  const law = partnerInterestLimitRate({ openingDate, closingDate })
  if (!law.applicable) return null
  const bp = (rate: number) => Math.round(rate * 10_000)
  return { rateBp: bp(law.roundedRate), quarters: law.quarters.map((q) => ({ quarter: q.quarter, months: q.months, rateBp: bp(q.rate) })) }
})
