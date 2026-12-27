/**
 * Benefits in kind valued for the payslip (docs/paie.md), with the modules
 * of @kledg/law on the arrêté du 25 février 2025 (periods from 2025-02-01):
 * meals provided in the month (art. 1, `avantageNourritureDuMois`), housing (art. 2,
 * `forfaitLogement`, flat-rate scale), a company vehicle (art. 3,
 * `avantageVehicule`) and NTIC tools (art. 5, `avantageOutilsNtic`). The amounts of the
 * arrêté are those of 2025, revalued each 1 January by a forecast inflation
 * rate that no legal text gives (art. 8): the payroll settings hold one rate
 * per year from 2026, as the URSSAF publishes the resulting amounts. Any
 * other benefit is typed by the user at its value. Pure.
 */

import * as Arrete_2025_02_25_254024_1 from '@kledg/law/Arrete_2025_02_25_254024_1'
import * as Arrete_2025_02_25_254024_2 from '@kledg/law/Arrete_2025_02_25_254024_2'
import * as Arrete_2025_02_25_254024_3 from '@kledg/law/Arrete_2025_02_25_254024_3'
import * as Arrete_2025_02_25_254024_5 from '@kledg/law/Arrete_2025_02_25_254024_5'
import * as Arrete_2025_02_25_254024_6 from '@kledg/law/Arrete_2025_02_25_254024_6'
import * as Arrete_2025_02_25_254024_8 from '@kledg/law/Arrete_2025_02_25_254024_8'
import * as Arrete_2025_02_25_254024_10 from '@kledg/law/Arrete_2025_02_25_254024_10'
import { cents, date, decimal, integer, money, textInForce, type Decimal, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { socialSecurityCeiling } from './social-security-ceiling'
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
  sources: TextSource[]
}

const REVALUATION =
  'Indiquez dans les réglages de la paie le taux de revalorisation des avantages en nature de chaque année depuis 2026 (prévision d’inflation hors tabac du rapport annexé au projet de loi de finances, arrêté du 25 février 2025, art. 8) : l’URSSAF publie chaque année les montants qui en résultent.'

/**
 * The forecast rates of 2026 to the year of `asOf` (art. 8), as the modules take them: one per year from 2026, none
 * in 2025; a message for the user when the payroll settings do not give them all.
 */
function rates(asOf: string, revaluationRatesBp: number[]): Decimal[] {
  const years = Math.max(0, Number(asOf.slice(0, 4)) - 2025)
  if (revaluationRatesBp.length !== years || revaluationRatesBp.some((bp) => !Number.isSafeInteger(bp) || bp < -10_000 || bp > 10_000)) throw new ValidationError(REVALUATION)
  return revaluationRatesBp.map((bp) => decimal(`${bp}/10000`))
}

const LABEL = 'Arrêté du 25 février 2025 relatif à l’évaluation des avantages en nature pour le calcul des cotisations de sécurité sociale'

/** An article of the arrêté, linked from `module`'s version in force on `asOf`; none on a day before the arrêté. */
function articleSource(asOf: string, article: string, module: Versioned<string>): TextSource[] {
  const source = textSource(`${LABEL}, art. ${article}`, module, asOf)
  return source ? [source] : []
}

/**
 * The sources of a benefit valued on `asOf` (its article applies): its article, art. 6 (the forfaits are minimums;
 * not for meals), art. 8 (revaluation and rounding) and art. 10 (entry into force), as the payslip cites them.
 */
const sourcesOf = (asOf: string, article: string, module: Versioned<string>): TextSource[] => [
  ...articleSource(asOf, article, module),
  ...(article === '1' ? [] : articleSource(asOf, '6', Arrete_2025_02_25_254024_6)),
  ...articleSource(asOf, '8', Arrete_2025_02_25_254024_8),
  ...articleSource(asOf, '10', Arrete_2025_02_25_254024_10),
]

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
    const text = textInForce(Arrete_2025_02_25_254024_1, asOf)
    // The employee's contribution is deducted, and in a canteen the benefit is disregarded when it is at least half the forfait (`avantageNourritureDuMois`, URSSAF doctrine); count and contribution are at least 0 (the payroll schema checks them)
    const r = Arrete_2025_02_25_254024_1.avantageNourritureDuMois({ dateAppreciationIn: date(asOf), tauxRevalorisationIn: rates(asOf, revaluationRatesBp), nombreRepasIn: integer(meals.count, 'meals'), participationParRepasIn: money(meals.contributionPerMealCents, 'contributionPerMealCents'), cantineIn: meals.canteen })
    if (!text || !r.applicable) throw new ValidationError(NOT_APPLICABLE)
    const benefitPerMeal = cents(r.avantageParRepas)
    const monthly = cents(r.mensuel)
    if (monthly > 0) out.push({ key: 'avantage-repas', label: meals.canteen ? 'Avantage en nature repas (cantine)' : 'Avantage en nature repas', quantity: meals.count, rateCents: benefitPerMeal, amountCents: monthly, version: text.version, sources: sourcesOf(asOf, '1', Arrete_2025_02_25_254024_1) })
  }
  if (benefits?.housing) {
    const rooms = benefits.housing.rooms
    const text = textInForce(Arrete_2025_02_25_254024_2, asOf)
    const ceiling = socialSecurityCeiling(asOf)
    if (!text || !ceiling) throw new ValidationError(NOT_APPLICABLE)
    const r = Arrete_2025_02_25_254024_2.forfaitLogement({ dateAppreciationIn: date(asOf), tauxRevalorisationIn: rates(asOf, revaluationRatesBp), remunerationBruteMensuelleIn: money(input.grossBeforeBenefitsCents, 'grossBeforeBenefitsCents'), plafondMensuelIn: money(ceiling.monthlyCents), nombrePiecesIn: integer(rooms, 'rooms') })
    if (!r.applicable) throw new ValidationError(NOT_APPLICABLE)
    out.push({ key: 'avantage-logement', label: `Avantage en nature logement (${rooms} pièce${rooms > 1 ? 's' : ''})`, quantity: null, rateCents: null, amountCents: cents(r.mensuel), version: text.version, sources: [...sourcesOf(asOf, '2', Arrete_2025_02_25_254024_2), ...ceiling.sources] })
  }
  if (benefits?.vehicle) {
    const v = benefits.vehicle
    const text = textInForce(Arrete_2025_02_25_254024_3, asOf)
    const electric = v.electricEligible ?? false
    // The forecast rates revalue only the caps of the electric reduction of the forfait (art. 3 and 8)
    const revaluation = electric && v.method === 'flat' ? rates(asOf, revaluationRatesBp) : revaluationRatesBp.map((bp) => decimal(`${bp}/10000`))
    const r = Arrete_2025_02_25_254024_3.avantageVehicule({
      dateAppreciationIn: date(asOf),
      tauxRevalorisationIn: revaluation,
      dateMiseADispositionIn: date(v.providedOn),
      forfaitIn: v.method === 'flat',
      loueIn: v.leased,
      plusDeCinqAnsIn: v.olderThanFiveYears,
      carburantPayeIn: v.fuelPaidByEmployer,
      forfaitGlobalCarburantIn: v.fuelInFlatRate ?? false,
      electriqueEligibleIn: electric,
      coutAchatIn: money(v.purchaseCostCents ?? 0, 'purchaseCostCents'),
      coutGlobalAnnuelIn: money(v.yearlyLeaseCostCents ?? 0, 'yearlyLeaseCostCents'),
      carburantAnnuelIn: money(v.yearlyFuelCents ?? 0, 'yearlyFuelCents'),
      assuranceEntretienAnnuelsIn: money(v.yearlyInsuranceAndMaintenanceCents ?? 0, 'yearlyInsuranceAndMaintenanceCents'),
    })
    if (!text || !r.applicable) throw new ValidationError(NOT_APPLICABLE)
    out.push({ key: 'avantage-vehicule', label: v.method === 'flat' ? 'Avantage en nature véhicule (forfait)' : 'Avantage en nature véhicule (dépenses réelles)', quantity: null, rateCents: null, amountCents: cents(r.mensuel), version: text.version, sources: sourcesOf(asOf, '3', Arrete_2025_02_25_254024_3) })
  }
  if (benefits?.ntic) {
    const n = benefits.ntic
    const text = textInForce(Arrete_2025_02_25_254024_5, asOf)
    const r = Arrete_2025_02_25_254024_5.avantageOutilsNtic({ dateAppreciationIn: date(asOf), forfaitIn: n.method === 'flat', coutIn: money(n.costCents, 'costCents'), depensesReellesIn: money(n.actualYearlyCents ?? 0, 'actualYearlyCents') })
    if (!text || !r.applicable) throw new ValidationError(NOT_APPLICABLE)
    out.push({ key: 'avantage-ntic', label: 'Avantage en nature outils numériques', quantity: null, rateCents: null, amountCents: cents(r.mensuel), version: text.version, sources: sourcesOf(asOf, '5', Arrete_2025_02_25_254024_5) })
  }
  return out
}
