/**
 * Social contributions on the director's pay, approximated for the
 * remuneration simulator (docs/remuneration-dividendes.md). Pure.
 *
 * Assimilé salarié: each contribution of RULES.employee on its base (the
 * whole gross pay, T1 up to 1 PASS, T2 from 1 to 8 PASS, CSG and CRDS on the
 * base of @kledg/law's employeeCsgBase, CSS art. L136-2, I), at the rates of
 * the context; the AGIRC-ARRCO, CEG, CET and APEC amounts are those of
 * complementaryPension. The lines that depend on the employer
 * follow the contribution context (rules.ts, rates of @kledg/law): FNAL,
 * training contribution, forfait social and versement mobilité by the
 * headcount thresholds (CSS art. L130-1, II), AT/MP at the notified rate,
 * AGIRC-ARRCO rates of the year. The company spends the gross pay
 * plus the employer contributions; the director receives the gross pay
 * minus the employee contributions. A budget is turned into a gross pay by
 * searching the gross pay whose cost fits it (the cost grows with the pay).
 *
 * Travailleur non salarié: the assiette unique (LFSS 2024 art. 18; décret
 * n° 2024-688): the base is the income before social contributions, here
 * the whole budget the company spends on the gérant (pay plus the
 * contributions it pays for him), less 26 % within 1,76 % and 130 % of the
 * PASS. The contributions of @kledg/law (CSS art. D613-1, D621-1, D621-3,
 * D632-1, D633-2, D635-7, L136-8) apply to that base, with their minimum
 * bases; the pay is the budget less the contributions. Below the
 * minimum contributions the pay is negative: the gérant owes them anyway.
 *
 * Approximations, stated on the page: no réduction générale (a corporate
 * officer without employment contract has none, so generalReductionSplit of
 * @kledg/law has no use here), AT/MP at Kledg's default rate unless the
 * notified one is entered, prévoyance of the
 * cadres included, no mutuelle, no provisional instalments of the TNS (only
 * the regularised year).
 *
 * Ceiling of an assimilé salarié (CSS art. R242-2, LEGIARTI000039222466):
 * the monthly value for each month paid, reduced for the periods the
 * director is not in office (I), and regularised each month over the pay
 * since 1 January (II), so that over a calendar year the capped base is the
 * pay within the sum of the ceilings of the months paid. The simulator takes
 * the months of pay of the fiscal year (payMonths) times the monthly ceiling
 * of the ceiling year: the yearly result of the regularisation for pay spread
 * over these months. Left out: a month begun or ended in the month (days),
 * pay concentrated in some months of a year that straddles two calendar
 * years (each calendar year is regularised on its own), and a fiscal year
 * across two years whose ceilings differ (one monthly value is used).
 *
 * Every function takes the contribution context (ceiling and SMIC of the
 * year, employer's figures); without it, the 2026 defaults.
 */

import { rate } from './income-tax'
import * as Agirc_arrco_32 from '@kledg/law/Agirc_arrco_32'
import * as Agirc_arrco_37 from '@kledg/law/Agirc_arrco_37'
import * as Agirc_arrco_apec from '@kledg/law/Agirc_arrco_apec'
import * as Agirc_arrco_circulaire_fiche_4 from '@kledg/law/Agirc_arrco_circulaire_fiche_4'
import * as Ordonnance_96_50_19 from '@kledg/law/Ordonnance_96_50_19'
import * as Securite_sociale_d136_5 from '@kledg/law/Securite_sociale_d136_5'
import * as Securite_sociale_d613_1 from '@kledg/law/Securite_sociale_d613_1'
import * as Securite_sociale_d621_1 from '@kledg/law/Securite_sociale_d621_1'
import * as Securite_sociale_d621_2 from '@kledg/law/Securite_sociale_d621_2'
import * as Securite_sociale_d621_3 from '@kledg/law/Securite_sociale_d621_3'
import * as Securite_sociale_d632_1 from '@kledg/law/Securite_sociale_d632_1'
import * as Securite_sociale_d632_2 from '@kledg/law/Securite_sociale_d632_2'
import * as Securite_sociale_d633_2 from '@kledg/law/Securite_sociale_d633_2'
import * as Securite_sociale_d633_3 from '@kledg/law/Securite_sociale_d633_3'
import * as Securite_sociale_d635_7 from '@kledg/law/Securite_sociale_d635_7'
import * as Securite_sociale_l131_6 from '@kledg/law/Securite_sociale_l131_6'
import * as Securite_sociale_l136_2 from '@kledg/law/Securite_sociale_l136_2'
import * as Securite_sociale_l136_3 from '@kledg/law/Securite_sociale_l136_3'
import * as Securite_sociale_l136_8 from '@kledg/law/Securite_sociale_l136_8'
import * as Securite_sociale_r242_2 from '@kledg/law/Securite_sociale_r242_2'
import { cents, date, decimal, integer, money, UNIT, type Decimal, type Versioned } from '@kledg/law/valeurs'
import { deductibleCsg } from '@kledg/law'
import { held, LawNotHeldError } from '@/lib/corporate-tax/rules'
import { heldScope } from '@/lib/law/held'
import { bpOf } from '@/lib/law/numbers'
import { contributionContext, RULES, type ComplementaryLine, type ContributionBase, type ContributionContext } from './rules'

const ZERO = money(0)

let defaultContext: ContributionContext | null = null
/** The context of the rules year for a small company, read once from @kledg/law when first needed. */
const DEFAULT_CONTEXT = () => (defaultContext ??= contributionContext())

export interface ContributionLine {
  id: string
  label: string
  baseCents: number
  cents: number
}

/** The bases of a pay: T1 and T2 as complementaryPension takes them, the CSG base of employeeCsgBase. */
interface PayBases {
  gross: number
  /** The pay within the ceilings of the months paid (CSS art. R242-2, II, cappedBase). */
  capped: number
  t1: number
  t2: number
  csg: number
  /** The pay exceeds the ceiling (the CET is due). */
  aboveCeiling: boolean
  pass: number
}

/**
 * The base shown on a line. The CET and APEC bases are shown only: their amounts are those of complementaryPension
 * (CET on tranches 1 and 2 once the pay exceeds the ceiling, APEC up to four ceilings, as it describes them).
 */
function baseOf(kind: ContributionBase, bases: PayBases): number {
  switch (kind) {
    case 'total':
      return bases.gross
    case 'capped':
      return bases.capped
    case 't1':
      return bases.t1
    case 't2':
      return bases.t2
    case 'cet':
      return bases.aboveCeiling ? bases.t1 + bases.t2 : 0
    case 'apec':
      return Math.min(bases.gross, 4 * bases.pass)
    case 'csg':
      return bases.csg
  }
}

/** The AGIRC-ARRCO, CEG, CET and APEC amounts of one side of a pay, cents. */
interface ComplementaryPensionShare {
  tranche1Cents: number
  tranche2Cents: number
  cegTranche1Cents: number
  cegTranche2Cents: number
  cetCents: number
  apecCents: number
}

const COMPLEMENTARY_FIELDS: Record<ComplementaryLine, keyof ComplementaryPensionShare> = {
  'agirc-arrco-t1': 'tranche1Cents',
  'agirc-arrco-t2': 'tranche2Cents',
  'ceg-t1': 'cegTranche1Cents',
  'ceg-t2': 'cegTranche2Cents',
  cet: 'cetCents',
  apec: 'apecCents',
}

export interface EmployeePay {
  grossCents: number
  employer: ContributionLine[]
  employee: ContributionLine[]
  employerCents: number
  employeeCents: number
  /** What the company spends: gross pay and employer contributions. */
  costCents: number
  /** Net pay before income tax. */
  netCents: number
  /** Net taxable pay: net pay plus the CSG and CRDS that are not deductible. */
  taxableCents: number
}

type ContributionRule = { id: string; label: string; base: ContributionBase; rateBp: number; complementary?: ComplementaryLine }

const COMPLEMENTARY_LINES: readonly string[] = ['agirc-arrco-t1', 'agirc-arrco-t2', 'ceg-t1', 'ceg-t2', 'cet', 'apec'] satisfies readonly ComplementaryLine[]

/** A rate in hundredths of a percent, for a label: 0,10 %. */
const percentLabel = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0%`

/** The lines whose rate comes from the contribution context: FNAL, AT/MP and training by headcount and notified rate, AGIRC-ARRCO rates of the year. */
function contextRule(line: { id: string; label: string; base: ContributionBase }, context: ContributionContext, side: 'employer' | 'employee'): ContributionRule {
  const c: ContributionRule = { ...line, rateBp: 0 }
  if (COMPLEMENTARY_LINES.includes(c.id)) {
    const complementary = c.id as ComplementaryLine
    const ratePpm = context.complementaryPpm[side][complementary]
    return c.id === 'apec' ? { ...c, label: `APEC (${(ratePpm / 10_000).toLocaleString('fr-FR', { maximumFractionDigits: 4 })}\u00a0%)`, complementary } : { ...c, complementary }
  }
  if (side === 'employee') return { ...c, rateBp: context.employeeRatesBp[c.id as keyof ContributionContext['employeeRatesBp']] }
  if (c.id === 'prevoyance') return { ...c, label: `Prévoyance des cadres (${percentLabel(context.employerRatesBp.prevoyance)} T1)`, rateBp: context.employerRatesBp.prevoyance }
  if (c.id in context.employerRatesBp) return { ...c, rateBp: context.employerRatesBp[c.id as keyof ContributionContext['employerRatesBp']] }
  if (c.id === 'fnal') {
    return context.fnal.full
      ? { ...c, label: `FNAL (${context.fnal.threshold} salariés et plus, ${percentLabel(context.fnal.rateBp)})`, base: 'total', rateBp: context.fnal.rateBp }
      : { ...c, label: `FNAL (moins de ${context.fnal.threshold} salariés, ${percentLabel(context.fnal.rateBp)})`, rateBp: context.fnal.rateBp }
  }
  if (c.id === 'at-mp') {
    return context.accidentRateDefault
      ? { ...c, label: `Accidents du travail (${percentLabel(context.accidentRateBp)}, taux par défaut de Kledg, pas le taux notifié)`, rateBp: context.accidentRateBp }
      : { ...c, label: 'Accidents du travail (taux notifié saisi)', rateBp: context.accidentRateBp }
  }
  if (c.id === 'formation') {
    return { ...c, label: `Formation professionnelle (${context.trainingElevenOrMore ? '11 salariés et plus' : 'moins de 11 salariés'}, ${percentLabel(context.trainingRateBp)})`, rateBp: context.trainingRateBp }
  }
  throw new Error(`No rate in the contribution context for ${c.id}`)
}

const rulesOfContext = new WeakMap<ContributionContext, { employer: ContributionRule[]; employee: ContributionRule[]; forfaitLabel: string }>()

/** The lines of an assimilé salarié with the rates and labels of the context, built once per context (the pay search calls employeePay often). */
function contextRules(context: ContributionContext) {
  const known = rulesOfContext.get(context)
  if (known) return known
  const rules = {
    employer: RULES.employee.employer.map((c) => contextRule(c, context, 'employer')),
    employee: RULES.employee.employee.map((c) => contextRule(c, context, 'employee')),
    forfaitLabel: context.forfaitSocialPrevoyanceBp === null ? '' : `Forfait social sur la prévoyance (${percentLabel(context.forfaitSocialPrevoyanceBp)})`,
  }
  rulesOfContext.set(context, rules)
  return rules
}

/** The answer of a scope of `module` on `asOf`, or LawNotHeldError when the text is not in force or the scope says it does not apply. */
function rule<T extends { applicable?: boolean }>(module: Versioned<string>, what: string, asOf: string, run: () => T): T {
  return heldScope(module, what, asOf, () => {
    const r = run()
    if (r.applicable === false) throw new LawNotHeldError(what, asOf)
    return r
  })
}

/** An amount times a rate, rounded to the nearest cent as Catala rounds a money times a decimal (both zero or more here). */
const times = (amount: bigint, r: Decimal): number => cents((BigInt(2) * amount * r.num + r.den) / (BigInt(2) * r.den))

/**
 * AGIRC-ARRCO contributions of a cadre on a gross pay, employer and employee: pension and CEG on tranches 1 and 2
 * (agreement of 17 November 2017, art. 32), CET on both when the pay exceeds the ceiling (art. 37), at the rates split
 * by the circular 2019-1-DRJ, fiche 4, and APEC up to its multiple of the ceiling (Agirc-Arrco circulars, from 2021).
 *
 * LAW-IN-KLEDG: the amounts of each line from the tranches of art. 32, the CET due of art. 37, the split rates of the
 * circular and the APEC rates; agreement of 17 November 2017 art. 32, 35 to 38, circular 2019-1-DRJ, Apec circulars.
 */
function complementaryPension(asOf: string, grossCents: number, ceilingCents: number) {
  const what = 'la retraite complémentaire AGIRC-ARRCO'
  const day = date(asOf)
  const gross = money(grossCents)
  const pass = money(ceilingCents)
  const rates = rule(Agirc_arrco_circulaire_fiche_4, what, asOf, () => Agirc_arrco_circulaire_fiche_4.tauxRepartis({ dateAppreciationIn: day }))
  const t = rule(Agirc_arrco_32, what, asOf, () => Agirc_arrco_32.tranches({ dateAppreciationIn: day, assietteIn: gross, plafondIn: pass }))
  const cetDue = Agirc_arrco_37.contributionTechniqueDue({ dateAppreciationIn: day, remunerationIn: gross, plafondIn: pass }).due
  const apecAnswer = Agirc_arrco_apec.cotisation({ dateAppreciationIn: day, remunerationIn: ZERO, plafondIn: ZERO })
  const apec = apecAnswer.applicable && Agirc_arrco_apec.texteApplicable({ dateAppreciationIn: day }).texte.tag !== 'AucunTexte' ? apecAnswer : null
  const apecCap = apec ? pass * apec.multiplePlafond : BigInt(0)
  const apecBase = apec ? (gross < apecCap ? gross : apecCap) : BigInt(0)
  const share = (s: 'employeur' | 'salarie', apecRate: Decimal | undefined): ComplementaryPensionShare => ({
    tranche1Cents: times(t.tranche1, rates.tranche1[s]),
    tranche2Cents: times(t.tranche2, rates.tranche2[s]),
    cegTranche1Cents: times(t.tranche1, rates.cegTranche1[s]),
    cegTranche2Cents: times(t.tranche2, rates.cegTranche2[s]),
    cetCents: cetDue ? times(t.tranche1 + t.tranche2, rates.cet[s]) : 0,
    apecCents: apecRate ? times(apecBase, apecRate) : 0,
  })
  return { tranche1BaseCents: cents(t.tranche1), tranche2BaseCents: cents(t.tranche2), employer: share('employeur', apec?.tauxEmployeur), employee: share('salarie', apec?.tauxSalarie) }
}

/** Contributions of an assimilé salarié on a gross pay. */
export function employeePay(grossCents: number, context: ContributionContext = DEFAULT_CONTEXT()): EmployeePay {
  const gross = Math.max(grossCents, 0)
  // The ceiling of the months paid (CSS art. R242-2): T1, T2, the 4 and 8 ceilings follow it.
  const pass = context.periodCeilingCents
  // AGIRC-ARRCO, CEG, CET and APEC of a cadre on the ceiling of the months paid.
  const complementary = complementaryPension(context.asOf, gross, pass)
  // The capped base: the pay of the year within the sum of the ceilings of its months, nothing retained before (CSS art. R242-2, II).
  const capped = cents(
    rule(Securite_sociale_r242_2, 'l’assiette plafonnée (CSS, art. R242-2)', context.asOf, () =>
      Securite_sociale_r242_2.regularisationProgressive({ dateAppreciationIn: date(context.asOf), remunerationsCumuleesIn: money(gross), plafondsCumulesIn: money(pass), assiettePlafonneeAnterieureIn: ZERO }),
    ).assiettePlafonneeCumulee,
  )
  const bases: PayBases = { gross, capped, t1: complementary.tranche1BaseCents, t2: complementary.tranche2BaseCents, csg: 0, aboveCeiling: gross > pass, pass }
  const line = (c: ContributionRule, base: number, side: 'employer' | 'employee'): ContributionLine => ({
    id: c.id,
    label: c.label,
    baseCents: base,
    cents: c.complementary === undefined ? rate(base, c.rateBp) : complementary[side][COMPLEMENTARY_FIELDS[c.complementary]],
  })
  const rules = contextRules(context)
  const employer = rules.employer.map((rule) => line(rule, baseOf(rule.base, bases), 'employer'))
  const prevoyance = employer.find((l) => l.id === 'prevoyance')?.cents ?? 0
  // Forfait social on the employer's prévoyance contribution once its threshold applies (CSS art. L137-15, L137-16).
  if (context.forfaitSocialPrevoyanceBp !== null) {
    employer.push({ id: 'forfait-social', label: rules.forfaitLabel, baseCents: prevoyance, cents: rate(prevoyance, context.forfaitSocialPrevoyanceBp) })
  }
  // Versement mobilité at the rate voted where the company is set up, once its threshold applies (CGCT art. L2333-64, L2333-67).
  if (context.mobilityRateBp > 0) employer.push({ id: 'versement-mobilite', label: 'Versement mobilité (taux local saisi)', baseCents: gross, cents: rate(gross, context.mobilityRateBp) })
  // CSG and CRDS: the gross pay after the reduction for professional expenses, plus the employer's prévoyance contribution without it (CSS art. L136-2, I).
  bases.csg = cents(
    heldScope(Securite_sociale_l136_2, 'l’assiette de la CSG sur les salaires (CSS, art. L136-2)', context.asOf, () =>
      Securite_sociale_l136_2.assietteContributionActivite({ dateAppreciationIn: date(context.asOf), revenuBrutIn: money(gross), revenuSansReductionIn: money(prevoyance), plafondIn: money(pass) }),
    ).assiette,
  )
  const employee = rules.employee.map((rule) => line(rule, baseOf(rule.base, bases), 'employee'))
  const employerCents = employer.reduce((s, l) => s + l.cents, 0)
  const employeeCents = employee.reduce((s, l) => s + l.cents, 0)
  const netCents = gross - employeeCents
  const nonDeductible = employee.find((l) => l.id === 'csg-crds')?.cents ?? 0
  return { grossCents: gross, employer, employee, employerCents, employeeCents, costCents: gross + employerCents, netCents, taxableCents: netCents + nonDeductible }
}

/** The largest gross pay whose cost for the company does not exceed `costCents` (binary search, the cost grows with the pay). */
export function employeePayForCost(costCents: number, context: ContributionContext = DEFAULT_CONTEXT()): EmployeePay {
  if (costCents <= 0) return employeePay(0, context)
  let low = 0
  let high = costCents
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (employeePay(mid, context).costCents <= costCents) low = mid
    else high = mid - 1
  }
  return employeePay(low, context)
}

const TRAINING_KIND_LABELS = { trade: '', trade_with_spouse: ', avec conjoint collaborateur', craft: ', artisan' } as const

export interface TnsContributions {
  /** Income before social contributions (the budget, plus dividends taxed as activity income). */
  incomeCents: number
  abatementCents: number
  /** Assiette unique: income less the abatement. */
  baseCents: number
  lines: ContributionLine[]
  totalCents: number
  /** CSG and CRDS not deductible from the taxable income. */
  nonDeductibleCents: number
}

/** Contributions of a travailleur non salarié on an income before social contributions. */
/** Results by income for each context: the search of a scenario asks for the same incomes many times, and the law calls are not free. */
const tnsCache = new WeakMap<ContributionContext, Map<number, TnsContributions>>()
const TNS_CACHE_SIZE = 4_096

export function tnsContributions(incomeCents: number, context: ContributionContext = DEFAULT_CONTEXT()): TnsContributions {
  let cache = tnsCache.get(context)
  if (cache === undefined) tnsCache.set(context, (cache = new Map()))
  const known = cache.get(incomeCents)
  if (known !== undefined) return known
  if (cache.size >= TNS_CACHE_SIZE) cache.clear()
  const result = computeTnsContributions(incomeCents, context)
  cache.set(incomeCents, result)
  return result
}

function computeTnsContributions(incomeCents: number, context: ContributionContext): TnsContributions {
  const asOf = context.tnsAsOf
  const day = date(asOf)
  const pass = money(context.passCents)
  const income = Math.max(incomeCents, 0)
  const lines: ContributionLine[] = []
  const add = (id: string, label: string, baseCents: number, amount: number) => lines.push({ id, label, baseCents, cents: amount })

  // Assiette unique (CSS art. L136-3 and L131-6): the income less 26 %, within 1,76 % and 130 % of the ceiling.
  // LAW-IN-KLEDG: the bounds of CSS D136-5 fed into the abatement of L136-3, III, whose base is that of L131-6.
  const csgBase = heldScope(Securite_sociale_l136_3, 'l’assiette de la CSG d’un non salarié (CSS, art. L136-3)', asOf, () => {
    const bounds = Securite_sociale_d136_5.bornesAbattement({ dateAppreciationIn: day, plafondIn: pass })
    return Securite_sociale_l136_3.assietteContribution({ dateAppreciationIn: day, montantIn: money(income), plancherIn: bounds.plancher, plafondAbattementIn: bounds.plafondAbattement })
  })
  const csgBaseCents = cents(csgBase.assiette)
  const baseMoney = heldScope(Securite_sociale_l131_6, 'l’assiette des cotisations d’un non salarié (CSS, art. L131-6)', asOf, () =>
    Securite_sociale_l131_6.assietteCotisations({ dateAppreciationIn: day, montantIn: csgBase.assiette, sommeTauxIn: decimal(0), epargneSalarialeIn: ZERO, revenusRemplacementIn: ZERO }),
  ).assiette
  const base = cents(baseMoney)
  const self = { dateAppreciationIn: day, assietteIn: baseMoney, plafondIn: pass }

  // LAW-IN-KLEDG: the rate under the threshold of CSS D621-1 is the reduced rate of D621-2, computed from the base rate of D621-1.
  const health = heldScope(Securite_sociale_d621_1, 'la cotisation maladie d’un non salarié (CSS, art. D621-1)', asOf, () => {
    const first = Securite_sociale_d621_1.cotisationMaladie({ ...self, tauxSousLeSeuilIn: decimal(0) })
    const reduced = Securite_sociale_d621_2.tauxReduitMaladie({ ...self, tauxBaseIn: first.tauxBase })
    return Securite_sociale_d621_1.cotisationMaladie({ ...self, tauxSousLeSeuilIn: reduced.taux })
  })
  add('maladie', 'Maladie-maternité', cents(health.assietteRetenue), cents(health.cotisation))
  const daily = heldScope(Securite_sociale_d621_3, 'la cotisation d’indemnités journalières (CSS, art. D621-3)', asOf, () =>
    Securite_sociale_d621_3.cotisationIndemnitesJournalieres({ ...self, categorieIn: Securite_sociale_d621_3.Categorie.ArtisanCommercant(UNIT) }),
  )
  add('indemnites-journalieres', 'Indemnités journalières', cents(daily.assietteRetenue), cents(daily.cotisation))
  // LAW-IN-KLEDG: the bases of the basic pension of CSS D633-2 (minimum of 450 hourly SMIC, a full year of affiliation) taxed at the rates of D633-3.
  const pensionWhat = 'la retraite de base d’un non salarié (CSS, art. D633-2 et D633-3)'
  const pension = heldScope(Securite_sociale_d633_3, pensionWhat, asOf, () =>
    heldScope(Securite_sociale_d633_2, pensionWhat, asOf, () => {
      const b = Securite_sociale_d633_2.assietteRetraiteBase({ dateAppreciationIn: day, revenuIn: baseMoney, plafondIn: pass, smicHoraireIn: money(context.hourlyMinimumWageCents), joursAffiliationIn: integer(365) })
      return { totalBase: b.assietteTotale, ...Securite_sociale_d633_3.cotisationRetraiteBase({ dateAppreciationIn: day, assiettePlafonneeIn: b.assiettePlafonnee, assietteTotaleIn: b.assietteTotale }) }
    }),
  )
  add('retraite-base', 'Retraite de base', cents(pension.totalBase), cents(pension.cotisation))
  // From 2025 the first bracket of the supplementary pension stops at the annual ceiling (CSS art. D635-7).
  const supplementary = heldScope(Securite_sociale_d635_7, 'la retraite complémentaire d’un non salarié (CSS, art. D635-7)', asOf, () =>
    Securite_sociale_d635_7.cotisationRetraiteComplementaire({ dateAppreciationIn: day, assietteIn: baseMoney, plafondPremiereTrancheIn: pass, plafondIn: pass }),
  )
  add('retraite-complementaire', 'Retraite complémentaire', cents(supplementary.premiereTranche) + cents(supplementary.secondeTranche), cents(supplementary.cotisation))
  // LAW-IN-KLEDG: the base of CSS D632-1 (at least 11,5 % of the ceiling) taxed at the rate of D632-2.
  const disabilityWhat = 'la cotisation invalidité-décès (CSS, art. D632-1 et D632-2)'
  const disability = heldScope(Securite_sociale_d632_2, disabilityWhat, asOf, () =>
    heldScope(Securite_sociale_d632_1, disabilityWhat, asOf, () => {
      const b = Securite_sociale_d632_1.assietteInvaliditeDeces({ dateAppreciationIn: day, revenuIn: baseMoney, plafondIn: pass })
      return { base: b.assiette, ...Securite_sociale_d632_2.cotisationInvaliditeDeces({ dateAppreciationIn: day, assietteIn: b.assiette }) }
    }),
  )
  add('invalidite-deces', 'Invalidité-décès', cents(disability.base), cents(disability.cotisation))
  const family = heldScope(Securite_sociale_d613_1, 'la cotisation d’allocations familiales d’un non salarié (CSS, art. D613-1)', asOf, () =>
    Securite_sociale_d613_1.tauxAllocationsFamiliales({ dateAppreciationIn: day, revenuIn: baseMoney, plafondIn: pass }),
  )
  add('allocations-familiales', 'Allocations familiales', base, cents(family.cotisation))
  // CSG (CSS art. L136-8, I, 1°) and CRDS on the CSG base; the CSG deductible from the taxable income (CGI art. 154 quinquies, I).
  const csgRateBp = bpOf(heldScope(Securite_sociale_l136_8, 'le taux de la CSG (CSS, art. L136-8)', asOf, () => Securite_sociale_l136_8.tauxContribution({ dateAppreciationIn: day, natureIn: Securite_sociale_l136_8.NatureRevenu.RevenuActivite(UNIT) })).taux)
  const csg = rate(csgBaseCents, csgRateBp)
  const crds = cents(rule(Ordonnance_96_50_19, 'la CRDS', asOf, () => Ordonnance_96_50_19.contributionRemboursementDetteSociale({ dateAppreciationIn: day, assietteIn: csgBase.assiette })).contribution)
  const deductible = held(deductibleCsg({ asOf, income: 'activity', baseCents: csgBaseCents }), 'la CSG déductible (CGI, art. 154 quinquies)', asOf).deductibleCents
  add('csg-crds', 'CSG et CRDS', csgBaseCents, csg + crds)
  add('formation', `Contribution à la formation professionnelle (${(context.tnsTrainingPassBp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} % du plafond${TRAINING_KIND_LABELS[context.tnsTraining]})`, context.passCents, context.tnsTrainingCents)

  return {
    incomeCents: income,
    abatementCents: cents(csgBase.abattement),
    baseCents: base,
    lines,
    totalCents: lines.reduce((s, l) => s + l.cents, 0),
    nonDeductibleCents: csg + crds - deductible,
  }
}

export interface TnsPay {
  /** What the company spends on the gérant: pay and the contributions it pays for him. */
  costCents: number
  contributions: TnsContributions
  /** Pay after contributions (negative when the minimum contributions exceed the budget). */
  netCents: number
  /** Taxable pay (CGI art. 62): the pay plus the CSG and CRDS that are not deductible. */
  taxableCents: number
}

/** Pay of a TNS gérant for a budget of the company. */
export function tnsPayForCost(costCents: number, context: ContributionContext = DEFAULT_CONTEXT()): TnsPay {
  const cost = Math.max(costCents, 0)
  const contributions = tnsContributions(cost, context)
  const net = cost - contributions.totalCents
  return { costCents: cost, contributions, netCents: net, taxableCents: Math.max(net + contributions.nonDeductibleCents, 0) }
}
