/**
 * Theoretical depreciation plan of a fixed asset: the monthly breakdown from
 * the depreciation start date until the base is fully depreciated. Two
 * methods: linear (prorata temporis in days) and declining (French tax rule).
 *
 * Sources:
 * - PCG art. 214-12 (ANC 2014-03): depreciation starts on the date the asset
 *   starts being used (start of consumption of its economic benefits), so the
 *   first year carries a prorata of the annual allowance (the linear
 *   allowance of each exercice is Pcg_214_12.dotationDeLExercice's, @kledg/law; Kledg
 *   holds one start date, the user's, so Pcg_214_12.debutDeLAmortissement would return it
 *   unchanged). Art. 214-13: the
 *   plan spreads the depreciable amount over the useful life.
 * - CGI art. 39, 1-2° and BOFiP BOI-BIC-AMT-20-20-20-10: linear depreciation
 *   runs from the in-service date, prorata temporis; the annual allowance
 *   (base x rate) is reduced in proportion to the time of use in the year.
 *
 * Opening accumulated depreciation: an asset acquired before the first fiscal
 * year Kledg follows may carry the depreciation booked before it
 * (openingDepreciation, as of openingDepreciationDate). The months before
 * that day then add up to it, and the months after it are rescaled so the
 * plan still ends on the base at its original end: the remaining depreciable
 * amount is spread over the remaining useful life (PCG art. 214-14, a change
 * of estimate applied prospectively). Fully depreciated already: nothing
 * after. Past the plan's end with something left: the rest in the month of
 * the opening day. An opening day inside a month splits that month at the
 * day: its days before carry their share of the opening amount, its days
 * from the opening day their share of the rest (`opening` of the plan).
 *
 * Dates are calendar days stored at midnight UTC: every computation uses UTC
 * components, so the plan does not depend on the server timezone.
 */

import * as Cgi_39_a from '@kledg/law/Cgi_39_a'
import * as Cgian2_22 from '@kledg/law/Cgian2_22'
import * as Cgian2_23 from '@kledg/law/Cgian2_23'
import * as Loi_2008_1443_29 from '@kledg/law/Loi_2008_1443_29'
import * as Pcg_214_12 from '@kledg/law/Pcg_214_12'
import { cents, date, decimal, decimalOf, int, money, textInForce } from '@kledg/law/valeurs'
import { largestWhere } from '@/lib/utils/largest-where'
import { formatIsoDateFr, toUtcDateOnly, utcDaysInclusive } from '@/lib/utils/date'
import { fromCents, toCents } from '@/lib/utils/money'

type Num = number | string | { toString(): string } | null | undefined

/** A rate, duration or coefficient (Prisma Decimal, string or number); `fallback` when absent or not a number. */
function toNumber(v: Num, fallback = 0): number {
  if (v === null || v === undefined) return fallback
  const text = typeof v === 'number' ? '' : String(v).trim()
  const n = typeof v === 'number' ? v : text === '' ? Number.NaN : Number(text)
  return Number.isFinite(n) ? n : fallback
}

/** Cents of an amount, 0 when absent or not a decimal. */
function amountCents(v: Num): number {
  return v === null || v === undefined ? 0 : (toCents(v) ?? 0)
}

export interface FixedAssetPlanInput {
  acquisitionValue: Num
  amortizableAmount: Num
  depreciationMethod: string
  depreciationRate: Num
  depreciationDuration: Num
  decliningCoefficient: Num
  depreciationStartDate: Date
  /** Month (1 to 12) the company's fiscal years close: the years of the declining method; December when absent. */
  fiscalYearClosingMonth?: number | null
  /**
   * The company's fiscal years: a declining allowance is computed per real
   * exercice, an 18-month first year carrying 18/12 of the annual
   * allowance (#128). Months past the last one follow fiscalYearClosingMonth.
   */
  fiscalYears?: ReadonlyArray<{ startDate: Date; endDate: Date }>
  /** Depreciation booked before openingDepreciationDate, outside Kledg; both set or both absent. */
  openingDepreciation?: Num
  openingDepreciationDate?: Date | null
}

function monthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`
}

function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365
}

/** Days of depreciation in the window [windowStart, windowEnd], both included. */
function daysInWindow(
  windowStart: Date,
  windowEnd: Date,
  depreciationStart: Date
): number {
  if (windowEnd < depreciationStart) return 0
  const effectiveStart =
    depreciationStart > windowStart ? depreciationStart : windowStart
  return utcDaysInclusive(effectiveStart, windowEnd)
}

const DAY_MS = 86_400_000
/** Days searched for the first version of CGI ann. II art. 22 that @kledg/law holds: from 1 January 1960. */
const ART22_SCAN_FROM = Date.UTC(1960, 0, 1)
const ART22_SCAN_DAYS = 200 * 366

let firstArticle22Day: string | null | undefined
/**
 * The first day @kledg/law holds a version of CGI ann. II art. 22 for
 * (Cgian2_22; 1996-07-18 in 0.17.0, LEGI holding no
 * earlier version): found from its answers by a binary search, not copied.
 * Null when it holds none.
 */
export function decliningAllowedFirstKnownDay(): string | null {
  if (firstArticle22Day !== undefined) return firstArticle22Day
  const dayAt = (n: number) => new Date(ART22_SCAN_FROM + n * DAY_MS).toISOString().slice(0, 10)
  const held = (n: number) => textInForce(Cgian2_22, dayAt(n)) !== null
  if (!held(ART22_SCAN_DAYS)) return (firstArticle22Day = null)
  // The last day before the first version, the versions being in force from then on
  const before = largestWhere(ART22_SCAN_DAYS, (n) => !held(n))
  return (firstArticle22Day = dayAt(before === null ? 0 : before + 1))
}

/** Whether @kledg/law holds the coefficients of the declining method for an asset acquired that day (CGI art. 39 A, 1; versions from 2000-12-31 in 0.17.0). */
export function decliningCoefficientKnownOn(asOf: string): boolean {
  return textInForce(Cgi_39_a, asOf) !== null
}

/**
 * Coefficient of the declining method by normal duration of use, when the
 * asset does not give one (Loi_2008_1443_29.biensConcernes, CGI art. 39 A, 1:
 * 1,25 for 3 or 4 years, 1,75 for 5 or 6 years, 2,25 beyond; raised by 0,5
 * for an asset acquired from 2008-12-04 to 2009-12-31, loi n° 2008-1443,
 * art. 29). Null under three years: the text gives no coefficient there,
 * and CGI ann. II art. 22 excludes these assets from the declining method.
 * Null too when @kledg/law holds no text for the day (before 2000-12-31):
 * decliningCoefficientWarning asks for the coefficient of the plan.
 * `asOf`: the day the asset was acquired (yyyy-mm-dd).
 */
export function legalDecliningCoefficient(duration: number, asOf: string): number | null {
  if (!Number.isFinite(duration) || duration <= 0) return null
  if (textInForce(Cgi_39_a, asOf) === null) return null
  // The coefficient of art. 39 A, 1 on the acquisition day, raised by the loi for the assets it covers
  const rule = Loi_2008_1443_29.biensConcernes({ dateAppreciationIn: date(asOf), dateAcquisitionIn: date(asOf), dureeNormaleIn: decimal(duration) })
  return rule.coefficientPrevu ? decliningCoefficientOf(rule) : null
}

/** A coefficient of art. 39 A, 1 as a number (1,25, 1,75...). */
const decliningCoefficientOf = (rule: { coefficient: Parameters<typeof decimalOf>[0] }) => decimalOf(rule.coefficient)

/** Duration in years of a plan given by its duration, else by its annual rate in percent (100 / rate). */
export function planDurationYears(duration: number | null | undefined, ratePercent: number | null | undefined): number | null {
  if (duration && duration > 0) return duration
  if (ratePercent && ratePercent > 0) return Math.round(100 / ratePercent)
  return null
}

/**
 * Refusal of the declining method for an asset whose normal duration of use
 * is under three years: "sont exclus du bénéfice de l'amortissement
 * dégressif [...] ceux dont la durée normale d'utilisation est inférieure à
 * trois ans" (CGI ann. II art. 22; the coefficients of CGI art. 39 A, 1
 * start at three years). Null when the duration is allowed or unknown.
 */
export function decliningDurationRefusal(duration: number | null, asOf: string): string | null {
  if (duration === null) return null
  // Before the first version @kledg/law holds (1996-07-18): the same check, read from its first text (as plan-rules.ts)
  const day = textInForce(Cgian2_22, asOf) ? asOf : decliningAllowedFirstKnownDay()
  const rule = day === null ? null : Cgian2_22.amortissementDegressifOuvert({ dateAppreciationIn: date(day), categorieEnumereeIn: true, bienUsageALAcquisitionIn: false, dureeNormaleIn: decimal(duration) })
  if (!rule || !rule.excluDuree) return null
  const years = decimalOf(rule.dureeMinimale)
  return `L'amortissement dégressif n'est ouvert qu'aux biens dont la durée normale d'utilisation est d'au moins ${years} ans (CGI, annexe II, art. 22) : choisissez l'amortissement linéaire ou une durée de ${years} ans au moins.`
}

/**
 * Warning when the coefficient given differs from the legal one of the
 * duration (CGI art. 39 A, 1: 1,25, 1,75, 2,25). A higher coefficient is
 * only admitted for a continuous use of the equipment (same article); the
 * depreciation above the legal plan is not deductible.
 */
export function decliningCoefficientWarning(duration: number | null, coefficient: number | null | undefined, asOf: string): string | null {
  if (duration === null) return null
  if (!decliningCoefficientKnownOn(asOf) && (!coefficient || coefficient <= 0)) {
    return `Kledg ne connaît pas les coefficients dégressifs en vigueur pour un bien acquis le ${formatIsoDateFr(asOf)} (CGI, art. 39 A, 1) : indiquez le coefficient de votre plan.`
  }
  if (!coefficient || coefficient <= 0) return null
  const legal = legalDecliningCoefficient(duration, asOf)
  if (legal === null) return null
  if (Math.abs(coefficient - legal) < 0.001) return null
  const fr = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2 })
  return `Le coefficient dégressif légal d'un bien amorti sur ${duration} ans est de ${fr(legal)} (CGI, art. 39 A, 1) ; ${fr(coefficient)} n'est admis qu'en cas d'utilisation continue du matériel, sinon l'amortissement au-delà du plan légal n'est pas déductible.`
}

export interface DepreciationPlan {
  /** Depreciation of each month, keyed "YYYY-MM". */
  byMonth: Map<string, number>
  /** Depreciable base. */
  baseAmount: number
  /** Depreciation start date (midnight UTC). */
  start: Date
  /** Method. */
  method: 'linear' | 'declining' | 'none'
  /** Effective duration (years). */
  duration: number
  /** Last day in service of a linear plan that ends mid-month (its last month's amount covers the days up to it); absent otherwise. */
  end?: Date
  /**
   * Opening day inside a month: the part of that month's amount that belongs
   * to its days before `asOf` (cents); the days from `asOf` carry the rest.
   * Absent without opening depreciation or when it falls on its month's first day in service.
   */
  opening?: { asOf: Date; beforeCents: number }
}

/**
 * Builds the full theoretical monthly plan. Returns an empty plan when the
 * asset is not depreciable or misconfigured.
 */
export function buildDepreciationPlan(
  asset: FixedAssetPlanInput
): DepreciationPlan {
  const plan = buildTheoreticalPlan(asset)
  if (asset.openingDepreciation === null || asset.openingDepreciation === undefined || !asset.openingDepreciationDate) return plan
  return withOpeningDepreciation(plan, amountCents(asset.openingDepreciation), toUtcDateOnly(new Date(asset.openingDepreciationDate)))
}

/** Spreads `totalCents` over `weights` in proportion, rounded on the cumulative amount (the parts add up exactly). */
function spread(weights: number[], totalCents: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  let done = 0
  let cumulativeWeight = 0
  return weights.map((w) => {
    cumulativeWeight += w
    const cumulative = sum > 0 ? Math.round((totalCents * cumulativeWeight) / sum) : 0
    const part = cumulative - done
    done = cumulative
    return part
  })
}

/** First day in service, last day and day count of the month `y`-`m` in the plan. */
function serviceDaysOfMonth(plan: DepreciationPlan, y: number, m: number): { firstDay: number; length: number } {
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const firstDay = plan.start.getUTCFullYear() === y && plan.start.getUTCMonth() === m ? plan.start.getUTCDate() : 1
  const lastDay = plan.end && plan.end.getUTCFullYear() === y && plan.end.getUTCMonth() === m ? plan.end.getUTCDate() : daysInMonth
  return { firstDay, length: lastDay - firstDay + 1 }
}

/** Days in service of the month of `day` before `day`, between 0 and the month's days in service. */
function serviceDaysBefore(plan: DepreciationPlan, day: Date): { elapsed: number; length: number } {
  const { firstDay, length } = serviceDaysOfMonth(plan, day.getUTCFullYear(), day.getUTCMonth())
  return { elapsed: Math.min(Math.max(day.getUTCDate() - firstDay, 0), Math.max(length, 0)), length }
}

/**
 * The plan with the depreciation booked before `asOf` set to `openingCents`
 * (at most the base) and the months from `asOf` on rescaled to the rest.
 * Pure; see the module comment.
 */
export function withOpeningDepreciation(plan: DepreciationPlan, openingCents: number, asOf: Date): DepreciationPlan {
  const baseCents = toCents(plan.baseAmount) ?? 0
  if (plan.method === 'none' || baseCents <= 0) return plan
  const opening = Math.min(Math.max(0, openingCents), baseCents)
  const pivot = monthKey(asOf.getUTCFullYear(), asOf.getUTCMonth())
  const keys = [...plan.byMonth.keys()].sort()
  const before = keys.filter((k) => k < pivot)
  const after = keys.filter((k) => k >= pivot)
  const centsOf = (k: string) => toCents(plan.byMonth.get(k) ?? 0) ?? 0
  const amounts = new Map<string, number>()
  const add = (k: string, cents: number) => cents && amounts.set(k, (amounts.get(k) ?? 0) + cents)

  // The opening month is split at the opening day: its days before go with the months before
  const pivotCents = centsOf(pivot)
  const { elapsed, length } = serviceDaysBefore(plan, asOf)
  const pivotBefore = pivotCents && length > 0 ? Math.round((pivotCents * elapsed) / length) : 0
  const beforeWeights = [...before.map(centsOf), pivotBefore]
  const afterWeights = [pivotCents - pivotBefore, ...after.filter((k) => k !== pivot).map(centsOf)]
  const beforeKeys = [...before, pivot]
  const afterKeys = [pivot, ...after.filter((k) => k !== pivot)]

  // Before: the months of the plan carry the opening amount; none, the month before the opening day
  let openingInPivot = 0
  if (opening > 0) {
    if (beforeWeights.some((w) => w > 0)) {
      spread(beforeWeights, opening).forEach((c, i) => {
        add(beforeKeys[i], c)
        if (i === beforeKeys.length - 1) openingInPivot = c
      })
    } else {
      const previous = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() - 1, 1))
      add(monthKey(previous.getUTCFullYear(), previous.getUTCMonth()), opening)
    }
  }
  // After: the rest over the remaining days, in their proportions; past the plan's end, in the opening month
  const rest = baseCents - opening
  if (rest > 0) {
    if (afterWeights.some((w) => w > 0)) spread(afterWeights, rest).forEach((c, i) => add(afterKeys[i], c))
    else add(pivot, rest)
  }
  const byMonth = new Map<string, number>()
  for (const [k, cents] of amounts) byMonth.set(k, fromCents(cents))
  const result: DepreciationPlan = { ...plan, byMonth }
  delete result.opening
  // The opening day cuts its month: the days before it carry only their share of the opening amount
  if (pivotBefore > 0) result.opening = { asOf, beforeCents: openingInPivot }
  return result
}

/**
 * The exercices from the one holding `from`: the company's known fiscal
 * years, then twelve months at a time to the closing month (`closingMonth`,
 * 0 for January), at most `maxYears` of them.
 */
function exercicesFrom(from: Date, closingMonth: number, fiscalYears: ReadonlyArray<{ startDate: Date; endDate: Date }>, maxYears: number): Array<{ start: Date; end: Date }> {
  const known = fiscalYears.map((fy) => ({ start: toUtcDateOnly(new Date(fy.startDate)), end: toUtcDateOnly(new Date(fy.endDate)) })).sort((a, b) => a.start.getTime() - b.start.getTime())
  const periods: Array<{ start: Date; end: Date }> = []
  let cursor = from
  while (periods.length < maxYears) {
    const fy = known.find((k) => k.start <= cursor && cursor <= k.end)
    let period: { start: Date; end: Date }
    if (fy) period = fy
    else {
      const year = cursor.getUTCMonth() <= closingMonth ? cursor.getUTCFullYear() : cursor.getUTCFullYear() + 1
      const endDay = new Date(Date.UTC(year, closingMonth + 1, 0))
      const next = known.find((k) => k.start > cursor && k.start <= endDay)
      period = { start: cursor, end: next ? new Date(next.start.getTime() - 86_400_000) : endDay }
    }
    periods.push(period)
    cursor = new Date(period.end.getTime() + 86_400_000)
  }
  return periods
}

/** The plan from the asset's own terms, without opening depreciation. */
function buildTheoreticalPlan(asset: FixedAssetPlanInput): DepreciationPlan {
  const method = (asset.depreciationMethod || 'linear') as
    | 'linear'
    | 'declining'
    | 'none'
  const baseCents = amountCents(asset.amortizableAmount) || amountCents(asset.acquisitionValue)
  const baseAmount = fromCents(baseCents)
  const start = toUtcDateOnly(new Date(asset.depreciationStartDate))

  const empty: DepreciationPlan = {
    byMonth: new Map(),
    baseAmount,
    start,
    method,
    duration: 0,
  }

  if (method === 'none' || baseAmount <= 0) return empty

  let annualRate = 0
  const durationInput = toNumber(asset.depreciationDuration)
  const rateInput = toNumber(asset.depreciationRate)
  if (durationInput > 0) annualRate = 1 / durationInput
  else if (rateInput > 0) annualRate = rateInput / 100
  if (annualRate <= 0) return empty

  const duration = durationInput > 0 ? durationInput : Math.round(1 / annualRate)

  if (method === 'declining') {
    const given = toNumber(asset.decliningCoefficient)
    // Under three years the law gives no coefficient (the method is refused on entry): the linear rate
    const coef = given > 0 ? given : (legalDecliningCoefficient(duration, start.toISOString().slice(0, 10)) ?? 1)
    return {
      ...empty,
      byMonth: buildDecliningMonthlyMap(baseCents, duration, coef, start, (asset.fiscalYearClosingMonth ?? 12) - 1, asset.fiscalYears ?? []),
      duration,
    }
  }

  // Linear, prorata temporis in days (Pcg_214_12.dotationDeLExercice of @kledg/law, PCG
  // art. 214-12): the allowance of each exercice is the annual allowance
  // (base x rate) times its days in service over the 365 or 366 days of the
  // year ending on its closing day, rounded on the cumulative total and
  // capped at the base, so the plan ends exactly on it. Within an exercice
  // each month earns its days in service, the last one the remainder.
  const end = new Date(Date.UTC(start.getUTCFullYear() + Math.round(1 / annualRate), start.getUTCMonth(), start.getUTCDate() - 1))
  const byMonth = new Map<string, number>()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  // The law takes the annual allowance in whole cents
  const annualCents = Math.round(baseCents * annualRate)
  let exactCumulative = 0
  let postedCents = 0
  for (const period of exercicesFrom(start, (asset.fiscalYearClosingMonth ?? 12) - 1, asset.fiscalYears ?? [], duration + 2)) {
    if (postedCents >= baseCents) break
    const law = Pcg_214_12.dotationDeLExercice({ debutDeLAmortissementIn: date(iso(start)), ouvertureDeLExerciceIn: date(iso(period.start)), clotureDeLExerciceIn: date(iso(period.end)), annuiteIn: money(annualCents, 'annualCents') })
    exactCumulative += cents(law.dotation)
    const cumulative = Math.min(baseCents, Math.round(exactCumulative))
    const periodCents = cumulative - postedCents
    postedCents = cumulative
    if (periodCents <= 0) continue
    // The months of the exercice, weighted by their days in service (up to the end of the plan)
    const months: Array<{ key: string; days: number }> = []
    for (let cursor = new Date(Date.UTC(period.start.getUTCFullYear(), period.start.getUTCMonth(), 1)); cursor <= period.end; cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) {
      const monthEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0))
      const windowStart = cursor < period.start ? period.start : cursor
      const windowEnd = monthEnd > period.end ? period.end : monthEnd
      const lastDay = windowEnd > end && postedCents >= baseCents ? end : windowEnd
      const days = lastDay < windowStart ? 0 : daysInWindow(windowStart, lastDay, start)
      months.push({ key: monthKey(cursor.getUTCFullYear(), cursor.getUTCMonth()), days })
    }
    // Each day earns the annual allowance over the days of the year ending on
    // the closing day, rounded on the cumulative total; the last month in
    // service takes what is left of the exercice's allowance.
    const yearDays = utcDaysInclusive(new Date(Date.UTC(period.end.getUTCFullYear() - 1, period.end.getUTCMonth(), period.end.getUTCDate() + 1)), period.end)
    const lastIndex = months.reduce((last, m, k) => (m.days > 0 ? k : last), -1)
    const amounts = lastIndex < 0 ? spread(months.map(() => 1), periodCents) : months.map(() => 0)
    if (lastIndex >= 0) {
      let days = 0
      let given = 0
      months.forEach((m, k) => {
        if (k > lastIndex || m.days === 0) return
        days += m.days
        const upTo = k === lastIndex ? periodCents : Math.min(periodCents, Math.round((annualCents * days) / yearDays))
        amounts[k] = upTo - given
        given = upTo
      })
    }
    amounts.forEach((cents, k) => {
      if (cents > 0) byMonth.set(months[k].key, (byMonth.get(months[k].key) ?? 0) + fromCents(cents))
    })
  }

  // Linear prorata temporis ends the day before the anniversary of the start: its last month is cut there
  return { byMonth, baseAmount, start, method, duration, ...(start.getUTCDate() > 1 && { end }) }
}

// LAW-MISSING: CGI ann. II art. 23 from 2001-05-17 to 2002-03-30: LEGI holds no version of the article for those days (Cgian2_23 gives AucunTexte); Kledg reads the exercices closed then on the version of 2002-03-31, whose annuity is computed as in the one before
const DECLINING_ANNUITY_GAP = { from: '2001-05-17', readOn: '2002-03-31' } as const

/** yyyy-mm-dd of the first or last day of a month index (year x 12 + month). */
const monthDay = (index: number, last: boolean) => new Date(Date.UTC(Math.floor(index / 12), (index % 12) + (last ? 1 : 0), last ? 0 : 1)).toISOString().slice(0, 10)

/**
 * Declining-balance plan (French tax rule): the annuity of each exercice is
 * Cgian2_23.annuiteDegressive (CGI ann. II art. 23): in the first
 * exercice, the cost times the rate reduced by the months from the month of
 * the start to the closing over the months of the exercice; afterwards, the
 * rate applied to the residual value, or the residual value over the years
 * left once that is higher. Works in cents: each allowance is spread over
 * its months with the remainder on the last one, and the last period takes
 * what is left, so the months of a period add up to its allowance and the
 * plan ends exactly on the base.
 *
 * The periods are the company's real fiscal years. The text does not
 * reduce the annuity of an exercice that is not twelve months; Kledg
 * applies the doctrine (BOI-BIC-AMT-20-20-30-20: the allowance applies per
 * exercice, in proportion to its length when it is not twelve months): an
 * 18-month exercice carries 18/12 of the annuity, a 6-month one 6/12
 * (#128); a twelve-month exercice carries the annuity of the law as it is.
 * The first period runs from the month of the start to the end of its
 * exercice; past the known exercices, twelve months at a time to the
 * closing month (December by default). The plan covers `duration` years of
 * months from the start, the last period cut where they end.
 */
function buildDecliningMonthlyMap(
  baseCents: number,
  duration: number,
  coefficient: number,
  depreciationStart: Date,
  closingMonth = 11,
  fiscalYears: ReadonlyArray<{ startDate: Date; endDate: Date }> = [],
): Map<string, number> {
  const decliningRate = (1 / duration) * coefficient
  const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth()
  const startIndex = monthIndex(depreciationStart)
  const endIndex = startIndex + Math.round(duration * 12) // exclusive
  const acquiredOn = depreciationStart.toISOString().slice(0, 10)
  const years = fiscalYears
    .map((fy) => ({ first: monthIndex(new Date(fy.startDate)), last: monthIndex(new Date(fy.endDate)) }))
    .sort((a, b) => a.first - b.first)

  // The periods of the plan: [first month, number of months], and the first and last month of their exercice
  const periods: Array<{ first: number; months: number; opening: number; closing: number }> = []
  for (let cursor = startIndex; cursor < endIndex; ) {
    const known = years.find((fy) => fy.first <= cursor && cursor <= fy.last)
    const lastOfYear = known ? known.last : cursor + ((closingMonth - (cursor % 12) + 12) % 12)
    const last = Math.min(lastOfYear, endIndex - 1)
    periods.push({ first: cursor, months: last - cursor + 1, opening: known ? known.first : lastOfYear - 11, closing: lastOfYear })
    cursor = last + 1
  }

  const result = new Map<string, number>()
  let bookCents = baseCents

  for (let y = 0; y < periods.length; y++) {
    if (bookCents <= 0) break
    const { first, months, opening, closing } = periods[y]
    const closingDay = monthDay(closing, true)
    const readOn = !textInForce(Cgian2_23, closingDay) && closingDay >= DECLINING_ANNUITY_GAP.from && closingDay < DECLINING_ANNUITY_GAP.readOn ? DECLINING_ANNUITY_GAP.readOn : closingDay
    if (!textInForce(Cgian2_23, readOn)) throw new RangeError(`No rule of the declining annuity (CGI ann. II art. 23) for ${closingDay}`)
    if (!Number.isFinite(decliningRate) || decliningRate < 0) throw new RangeError(`decliningRate must be a non-negative number, got ${decliningRate}`)
    // TECHNICAL: the article counts the months of the first exercice up to the day it is read on (the closing); read on another
    // day, the acquisition and the opening move by the same whole months, so the months counted stay those of the exercice
    const shift = monthIndex(new Date(`${readOn}T00:00:00.000Z`)) - closing
    const law = Cgian2_23.annuiteDegressive({
      dateAppreciationIn: date(readOn),
      prixDeRevientIn: money(baseCents),
      valeurResiduelleIn: money(bookCents),
      tauxIn: decimal(decliningRate),
      premierExerciceIn: y === 0,
      dateAcquisitionIn: date(shift === 0 ? acquiredOn : monthDay(startIndex + shift, false)),
      ouvertureExerciceIn: date(monthDay(opening + shift, false)),
      anneesRestantesIn: decimal(Math.max(duration - y, 1)),
      optionLineaireIn: true,
    })
    const annuityCents = cents(law.annuite)
    // The doctrine's prorata of an exercice that is not twelve months: the first annuity already holds the months of the period over those of the exercice
    const scaleMonths = y === 0 ? int(law.moisDeLExercice) : months
    let yearCents = scaleMonths === 12 ? annuityCents : Math.round((annuityCents * scaleMonths) / 12)
    if (yearCents > bookCents || y === periods.length - 1) yearCents = bookCents // ends exactly on the base

    // Rounded on the cumulative amount: the months add up to the allowance
    let spreadCents = 0
    for (let i = 0; i < months; i++) {
      const cumulative = Math.round((yearCents * (i + 1)) / months)
      const g = first + i
      result.set(monthKey(Math.floor(g / 12), g % 12), fromCents(cumulative - spreadCents))
      spreadCents = cumulative
    }
    bookCents -= yearCents
  }
  return result
}

/** Sum of the plan's monthly amounts for the months of [from, to] (UTC calendar months), in euros. */
export function sumPlanForPeriod(
  plan: DepreciationPlan,
  from: Date,
  to: Date
): number {
  return fromCents(sumPlanCentsForPeriod(plan, from, to))
}

/**
 * Depreciation of the plan before `day` (midnight UTC), in cents: the whole
 * months before its month, plus the share of its month already elapsed, by
 * day. Rounded once, so periods computed as differences add up exactly.
 */
function cumulativeCentsBefore(plan: DepreciationPlan, day: Date): number {
  const y = day.getUTCFullYear()
  const m = day.getUTCMonth()
  const pivot = monthKey(y, m)
  let total = 0
  for (const [key, euros] of plan.byMonth) if (key < pivot) total += toCents(euros) ?? 0
  const monthCents = toCents(plan.byMonth.get(pivot) ?? 0) ?? 0
  if (!monthCents) return total
  // The month's amount runs over its days in service: from the in-service day in the first month
  const { elapsed, length } = serviceDaysBefore(plan, day)
  if (length <= 0 || elapsed <= 0) return total
  const opening = plan.opening
  if (opening && monthKey(opening.asOf.getUTCFullYear(), opening.asOf.getUTCMonth()) === pivot) {
    // The opening month: its days before the opening day carry `beforeCents`, the others the rest
    const cut = serviceDaysBefore(plan, opening.asOf).elapsed
    if (elapsed <= cut) return total + (cut > 0 ? Math.round((opening.beforeCents * elapsed) / cut) : 0)
    const afterCents = monthCents - opening.beforeCents
    return total + opening.beforeCents + Math.round((afterCents * (elapsed - cut)) / (length - cut))
  }
  total += Math.round((monthCents * elapsed) / length)
  return total
}

/**
 * Depreciation of the plan for the days of [from, to] (calendar days, UTC),
 * in cents. A month cut by the period counts for its days only: with a
 * fiscal year closing mid-month (14 March), the month shared by two years is
 * split between them instead of counted in both. Periods made of whole
 * months give the sum of those months, as before.
 */
export function sumPlanCentsForPeriod(
  plan: DepreciationPlan,
  from: Date,
  to: Date
): number {
  const after = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() + 1))
  return Math.max(0, cumulativeCentsBefore(plan, after) - cumulativeCentsBefore(plan, from))
}

/** The closing month (1 to 12) of fiscal years ending on `endDate`: the years of the declining method. */
export function closingMonthOf(endDate: Date | null | undefined): number | undefined {
  return endDate ? new Date(endDate).getUTCMonth() + 1 : undefined
}

export { monthKey }
