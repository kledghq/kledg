/**
 * Benefits in kind valued for the payslip (docs/paie.md), with the functions
 * of @kledg/law on the arrêté du 25 février 2025 (periods from 2025-02-01):
 * meals provided in the month (art. 1, mealBenefit), housing (art. 2,
 * housingBenefit, flat-rate scale), a company vehicle (art. 3,
 * vehicleBenefit) and NTIC tools (art. 5, nticBenefit). The amounts of the
 * arrêté are those of 2025, revalued each 1 January by a forecast inflation
 * rate that no legal text gives (art. 8): the payroll settings hold one rate
 * per year from 2026, as the URSSAF publishes the resulting amounts. Any
 * other benefit is typed by the user at its value. Pure.
 */

import * as law from '@kledg/law'
import type { LawSource } from '@kledg/law'
import { ValidationError } from '@/lib/accounting/errors'

export interface MealFacts {
  /** Meals provided in the month, outside business travel. */
  count: number
  /** What the employee pays per meal, cents. */
  contributionPerMealCents: number
  /** Meals taken in a company canteen. */
  canteen: boolean
}

export interface VehicleFacts {
  /** Day the vehicle was put at the employee's disposal. */
  providedOn: string
  method: 'flat' | 'actual'
  leased: boolean
  olderThanFiveYears: boolean
  fuelPaidByEmployer: boolean
  fuelInFlatRate?: boolean
  /** Exclusively electric and, provided from 2025-02-01, meeting C. énergie D251-1 (checked by the user). */
  electricEligible?: boolean
  purchaseCostCents?: number
  yearlyLeaseCostCents?: number
  yearlyFuelCents?: number
  yearlyInsuranceAndMaintenanceCents?: number
}

export interface NticFacts {
  method: 'flat' | 'actual'
  /** Purchase cost or yearly subscription, all taxes included, cents. */
  costCents: number
  actualYearlyCents?: number
}

/** The benefits a contract gives every month. */
export interface ContractBenefits {
  housing?: { rooms: number } | null
  vehicle?: VehicleFacts | null
  ntic?: NticFacts | null
}

export type BenefitKey = 'avantage-repas' | 'avantage-logement' | 'avantage-vehicule' | 'avantage-ntic'

export interface ValuedBenefit {
  key: BenefitKey
  label: string
  quantity: number | null
  rateCents: number | null
  amountCents: number
  version: string
  sources: LawSource[]
}

const REVALUATION =
  'Indiquez dans les réglages de la paie le taux de revalorisation des avantages en nature de chaque année depuis 2026 (prévision d’inflation hors tabac du rapport annexé au projet de loi de finances, arrêté du 25 février 2025, art. 8) : l’URSSAF publie chaque année les montants qui en résultent.'

/** Runs a valuation of @kledg/law, turning a missing revaluation rate into a message for the user. */
function valued<T>(run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof RangeError && /revaluationRatesBp/.test(error.message)) throw new ValidationError(REVALUATION)
    throw error
  }
}

const NOT_APPLICABLE = 'Les avantages en nature se calculent selon l’arrêté du 25 février 2025, applicable depuis le 1er février 2025.'

/**
 * The benefits in kind of a month, valued with @kledg/law: the meals of the month and the housing, vehicle and NTIC
 * tools of the contract. `asOf` is a day of the month; `grossBeforeBenefitsCents` is the gross pay of the month
 * before the benefits, which sets the housing band (art. 2, III).
 */
export function valueBenefits(input: { asOf: string; revaluationRatesBp: number[]; meals: MealFacts | null | undefined; benefits: ContractBenefits | null | undefined; grossBeforeBenefitsCents: number }): ValuedBenefit[] {
  const { asOf, revaluationRatesBp, meals, benefits } = input
  const out: ValuedBenefit[] = []
  if (meals && meals.count > 0) {
    const r = valued(() => law.mealBenefit({ asOf, revaluationRatesBp, meals: meals.count, employeeContributionPerMealCents: meals.contributionPerMealCents, canteen: meals.canteen }))
    if (!r.applicable) throw new ValidationError(NOT_APPLICABLE)
    if (r.monthlyCents > 0) out.push({ key: 'avantage-repas', label: meals.canteen ? 'Avantage en nature repas (cantine)' : 'Avantage en nature repas', quantity: meals.count, rateCents: r.benefitPerMealCents, amountCents: r.monthlyCents, version: r.version, sources: r.sources })
  }
  if (benefits?.housing) {
    const rooms = benefits.housing.rooms
    const r = valued(() => law.housingBenefit({ asOf, revaluationRatesBp, monthlyGrossCents: input.grossBeforeBenefitsCents, rooms }))
    if (!r.applicable) throw new ValidationError(NOT_APPLICABLE)
    out.push({ key: 'avantage-logement', label: `Avantage en nature logement (${rooms} pièce${rooms > 1 ? 's' : ''})`, quantity: null, rateCents: null, amountCents: r.monthlyCents, version: r.version, sources: r.sources })
  }
  if (benefits?.vehicle) {
    const v = benefits.vehicle
    const r = valued(() => law.vehicleBenefit({ asOf, revaluationRatesBp, ...v }))
    if (!r.applicable) throw new ValidationError(NOT_APPLICABLE)
    out.push({ key: 'avantage-vehicule', label: v.method === 'flat' ? 'Avantage en nature véhicule (forfait)' : 'Avantage en nature véhicule (dépenses réelles)', quantity: null, rateCents: null, amountCents: r.monthlyCents, version: r.version, sources: r.sources })
  }
  if (benefits?.ntic) {
    const n = benefits.ntic
    const r = law.nticBenefit({ asOf, method: n.method, costCents: n.costCents, actualYearlyCents: n.actualYearlyCents })
    if (!r.applicable) throw new ValidationError(NOT_APPLICABLE)
    out.push({ key: 'avantage-ntic', label: 'Avantage en nature outils numériques', quantity: null, rateCents: null, amountCents: r.monthlyCents, version: r.version, sources: r.sources })
  }
  return out
}
