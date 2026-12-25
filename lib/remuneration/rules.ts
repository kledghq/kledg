/**
 * Rates and thresholds of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md), read from @kledg/law for the year of the
 * pay. Usable on both sides. Amounts in cents, rates in basis points
 * (10 000 = 100 %).
 *
 * The income tax (scale, quotient familial, deduction of 10 %, contribution
 * on high incomes) is read from @kledg/law in income-tax.ts: the version of
 * the year after the incomes, the latest one held when it is not published
 * yet, which the page says.
 *
 * The IS rates are those of lib/corporate-tax/rules.ts (CGI art. 219, I),
 * reused, not repeated.
 *
 * The values of the year of the pay come from @kledg/law, with named
 * imports (the page, a client component, imports this module too): social
 * security ceiling, SMIC and minimum base of the basic pension, headcount
 * thresholds and the employer rates that depend on them (FNAL, training
 * contribution, forfait social), AGIRC-ARRCO rates, the rates of the régime
 * général, and the CSG, CRDS and prélèvement de solidarité (CGI art. 235 ter)
 * on dividends. RULES keeps only the lines of an assimilé salarié and their
 * bases.
 */

import * as Agirc_arrco_apec from '@kledg/law/Agirc_arrco_apec'
import * as Agirc_arrco_circulaire_fiche_4 from '@kledg/law/Agirc_arrco_circulaire_fiche_4'
import * as Cgi_154_quinquies from '@kledg/law/Cgi_154_quinquies'
import * as Construction_et_de_l_habitation_l813_5 from '@kledg/law/Construction_et_de_l_habitation_l813_5'
import * as Ordonnance_96_50_19 from '@kledg/law/Ordonnance_96_50_19'
import * as Prevoyance_cadres_1er from '@kledg/law/Prevoyance_cadres_1er'
import * as Securite_sociale_d136_5 from '@kledg/law/Securite_sociale_d136_5'
import * as Securite_sociale_d241_3_1 from '@kledg/law/Securite_sociale_d241_3_1'
import * as Securite_sociale_d242_3 from '@kledg/law/Securite_sociale_d242_3'
import * as Securite_sociale_d242_4 from '@kledg/law/Securite_sociale_d242_4'
import * as Securite_sociale_d633_2 from '@kledg/law/Securite_sociale_d633_2'
import * as Securite_sociale_d633_3 from '@kledg/law/Securite_sociale_d633_3'
import * as Securite_sociale_l136_3 from '@kledg/law/Securite_sociale_l136_3'
import * as Securite_sociale_l136_8 from '@kledg/law/Securite_sociale_l136_8'
import * as Securite_sociale_l137_16 from '@kledg/law/Securite_sociale_l137_16'
import * as Securite_sociale_l137_40 from '@kledg/law/Securite_sociale_l137_40'
import * as Securite_sociale_r242_2 from '@kledg/law/Securite_sociale_r242_2'
import * as Travail_l6241_1_1 from '@kledg/law/Travail_l6241_1_1'
import * as Travail_l6331_1 from '@kledg/law/Travail_l6331_1'
import * as Travail_l6331_3 from '@kledg/law/Travail_l6331_3'
import * as Travail_l6331_48 from '@kledg/law/Travail_l6331_48'
import { cents, date, decimal, int, integer, money, UNIT, type Decimal, type Versioned } from '@kledg/law/valeurs'
import { dividendSocialLeviesOf } from '@/lib/dividends/law'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { heldScope } from '@/lib/law/held'
import { bpOf, quantity } from '@/lib/law/numbers'
import { employerThresholds, type EmployerThreshold, type HeadcountMeasure } from '@/lib/payroll/headcount'
import { minimumWage } from '@/lib/payroll/minimum-wage'
import { socialSecurityCeiling } from '@/lib/payroll/social-security-ceiling'
import type { TextSource } from '@/lib/law/text-source'

/** Year of the pay and dividends the rates apply to; saved with each scenario. */
export const RULES_YEAR = 2026

/** Contribution à la formation professionnelle of a self-employed (Code du travail art. L6331-48), share of the PASS in basis points. */
export const TNS_TRAINING_KINDS = ['trade', 'trade_with_spouse', 'craft'] as const
export type TnsTrainingKind = (typeof TNS_TRAINING_KINDS)[number]

/**
 * First period of the assiette unique of the self-employed (LFSS 2024 art. 18, décret n° 2024-688: CSS art.
 * L131-6 and L136-3 for the periods from 1 January 2025). The simulator models it only: for an earlier year it
 * reads the rules of this day, and the page says so. Checked against @kledg/law (Securite_sociale_d136_5.bornesAbattement, Securite_sociale_l136_3.assietteContribution) in the tests.
 */
const ASSIETTE_UNIQUE_FIRST_DAY = '2025-01-01'

/**
 * Values Kledg uses when an input is left empty: product choices, not legal
 * values. No text sets the AT/MP rate of an employer: the CARSAT notifies a
 * rate to each establishment (CSS art. D242-6-1 and following), from the
 * rates of its activity set each year by arrêté. Kledg uses 0,75 % until
 * the notified rate is entered, and says so.
 */
export const PRODUCT_DEFAULTS = { accidentRateBp: 75 } as const

/**
 * What the contributions of a simulation depend on besides the pay: the
 * social security ceiling and the SMIC of the year, the kind of training
 * contribution of a self-employed, and the employer's own figures (headcount,
 * notified AT/MP rate, local versement mobilité rate), with the rates
 * @kledg/law gives for them.
 */
export interface ContributionContext {
  /** Year of the pay: its ceiling, SMIC and rates. */
  year: number
  /** Day the employer's rates and thresholds are read: the last day of the year. */
  asOf: string
  /** The ceiling of the year is the last one published, carried forward (no arrêté for the year yet). */
  ceilingProvisional: boolean
  passCents: number
  /** Minimum base of the basic pension of a self-employed (CSS art. D633-2). */
  basicPensionMinBaseCents: number
  /** Hourly SMIC on 1 January of the year, cents. */
  hourlyMinimumWageCents: number
  /**
   * Day the contributions of a self-employed are read: 1 January of the year, from the assiette unique (periods
   * from 1 January 2025, CSS art. L131-6 and L136-3), which the simulator models; for an earlier year, the first
   * day of the assiette unique (tnsRulesSubstituted, said on the page).
   */
  tnsAsOf: string
  tnsRulesSubstituted: boolean
  /** Training contribution of a self-employed, share of the PASS in basis points: 25, 34 or 29 (L6331-48). */
  tnsTrainingPassBp: number
  tnsTrainingCents: number
  tnsTraining: TnsTrainingKind
  headcount: number
  /** Headcounts of the five previous years, most recent first; absent: Kledg assumes the headcount of the year. */
  previousHeadcounts: number[]
  previousHeadcountsAssumed: boolean
  /** Thresholds of the employer (CSS art. L130-1, II: crossed after five consecutive years). */
  thresholds: Partial<Record<HeadcountMeasure, EmployerThreshold>>
  accidentRateBp: number
  /** The AT/MP rate is Kledg's default, not the employer's notified rate. */
  accidentRateDefault: boolean
  /** Rate of the versement mobilité applied: 0 when the employer is under its threshold. */
  mobilityRateBp: number
  /** FNAL: on the whole pay at the full rate from its threshold (CCH art. L813-5), on tranche 1 below. */
  fnal: { full: boolean; rateBp: number; threshold: number }
  /** Training contribution of the employer, hundredths of a percent (Code du travail art. L6331-1 or L6331-3). */
  trainingRateBp: number
  trainingElevenOrMore: boolean
  /** Forfait social on the employer's prévoyance contribution, basis points; null under its threshold (CSS art. L137-15, L137-16). */
  forfaitSocialPrevoyanceBp: number | null
  /** AGIRC-ARRCO, CEG, CET and APEC rates of the year, parts per million of the base (employer and employee). */
  complementaryPpm: { employer: Record<ComplementaryLine, number>; employee: Record<ComplementaryLine, number> }
  /**
   * Rates of the régime général of the year for an assimilé salarié, basis points, from @kledg/law: maladie (CSS
   * art. D242-3), vieillesse (D242-4), allocations familiales (D241-3-1), CSA (L137-40), prévoyance des cadres
   * (agreement of 17 November 2017), taxe d'apprentissage (Code du travail art. L6241-1-1), CSG (L136-8, I) split
   * by CGI art. 154 quinquies, I, and CRDS.
   */
  employerRatesBp: Record<'maladie' | 'vieillesse-plafonnee' | 'vieillesse-deplafonnee' | 'allocations-familiales' | 'csa' | 'prevoyance' | 'apprentissage', number>
  employeeRatesBp: Record<'vieillesse-plafonnee' | 'vieillesse-deplafonnee' | 'csg-deductible' | 'csg-crds', number>
  /** Months of pay of an assimilé salarié in the fiscal year (1 to 24); 12 by default. */
  payMonths: number
  /**
   * Ceiling of these months for an assimilé salarié (CSS art. R242-2): the monthly value (the annual ceiling of
   * the year over twelve, CSS art. D242-17) times the months paid. With the regularisation of R242-2, II, pay
   * spread over these months is capped, over the year, at their sum: the annual computation gives that total.
   * The TNS contributions keep the annual ceiling.
   */
  periodCeilingCents: number
}

export interface DividendLevies {
  csgBp: number
  crdsBp: number
  solidarityBp: number
  /** 17,2 % until 2025, 18,6 % from 2026 (dividendSocialLeviesOf, lib/dividends/law.ts). */
  totalBp: number
  /** What is withheld on these dividends, cents, each levy rounded to the cent. */
  totalCents: number
  /** The texts @kledg/law cites: CSS art. L136-7 and L136-8, ordonnance n° 96-50, CGI art. 235 ter. */
  sources: TextSource[]
}

export type ComplementaryLine = 'agirc-arrco-t1' | 'agirc-arrco-t2' | 'ceg-t1' | 'ceg-t2' | 'cet' | 'apec'

export interface ContributionSettings {
  ceilingYear?: number
  tnsTraining?: TnsTrainingKind
  headcount?: number
  previousHeadcounts?: number[]
  accidentRateBp?: number
  mobilityRateBp?: number
  payMonths?: number
}

/** A Catala rate in parts per million of the base, cut to the millionth (as the AGIRC-ARRCO rates are set). */
const ppmOf = (d: Decimal) => Number((d.num * BigInt(1_000_000)) / d.den)

/** The answer of a scope of `module` on `asOf`, or LawNotHeldError when the text is not in force or the scope says it does not apply. */
function rule<T extends { applicable?: boolean }>(module: Versioned<string>, what: string, asOf: string, run: () => T): T {
  return heldScope(module, what, asOf, () => {
    const r = run()
    if (r.applicable === false) throw new LawNotHeldError(what, asOf)
    return r
  })
}

const ZERO = money(0)

/**
 * The contribution context of a simulation, from its inputs (all optional: the year of the rules, a small
 * company). Every value comes from @kledg/law for the year; LawNotHeldError when it holds none.
 */
export function contributionContext(settings: ContributionSettings = {}): ContributionContext {
  // The optimiser asks the context of the same inputs for each scenario: read @kledg/law once per inputs object.
  const known = contexts.get(settings)
  if (known) return known
  const context = readContext(settings)
  contexts.set(settings, context)
  return context
}

const contexts = new WeakMap<ContributionSettings, ContributionContext>()

function readContext(settings: ContributionSettings): ContributionContext {
  const year = settings.ceilingYear ?? RULES_YEAR
  const january = `${year}-01-01`
  const asOf = `${year}-12-31`
  const day = date(asOf)
  const ceiling = socialSecurityCeiling(january)
  if (!ceiling) throw new LawNotHeldError('le plafond de la sécurité sociale', january)
  const passCents = ceiling.yearlyCents
  const pass = money(passCents)
  const smic = minimumWage(january)
  if (!smic) throw new LawNotHeldError('le SMIC', january)
  // The minimum base of the basic pension of the year: 11,5 % of the ceiling, then 450 hourly SMIC (CSS art. D633-2), on a full year of affiliation.
  const pensionWhat = 'l’assiette minimale de la retraite de base (CSS, art. D633-2)'
  const pensionMinBase = heldScope(Securite_sociale_d633_3, pensionWhat, january, () =>
    heldScope(Securite_sociale_d633_2, pensionWhat, january, () =>
      Securite_sociale_d633_2.assietteRetraiteBase({ dateAppreciationIn: date(january), revenuIn: ZERO, plafondIn: pass, smicHoraireIn: money(smic.hourlyCents), joursAffiliationIn: integer(365) }).assietteMinimale,
    ),
  )
  const tnsTraining = settings.tnsTraining ?? 'trade'
  // The simulator models the assiette unique of a self-employed: the 26 % abatement of CSS art. L136-3 applies from its first period.
  // LAW-IN-KLEDG: the bounds of the abatement of CSS D136-5 fed into the base of L136-3, III.
  const assietteUnique = (on: string) =>
    heldScope(Securite_sociale_l136_3, 'l’assiette de la CSG d’un non salarié (CSS, art. L136-3)', on, () => {
      const bounds = Securite_sociale_d136_5.bornesAbattement({ dateAppreciationIn: date(on), plafondIn: pass })
      return Securite_sociale_l136_3.assietteContribution({ dateAppreciationIn: date(on), montantIn: ZERO, plancherIn: bounds.plancher, plafondAbattementIn: bounds.plafondAbattement }).abattementApplicable
    })
  const tnsRulesSubstituted = !assietteUnique(january)
  const tnsAsOf = tnsRulesSubstituted ? ASSIETTE_UNIQUE_FIRST_DAY : january
  const tnsTrainingRule = heldScope(Travail_l6331_48, 'la contribution à la formation d’un non salarié (Code du travail, art. L6331-48)', tnsAsOf, () =>
    Travail_l6331_48.contributionFormation({
      dateAppreciationIn: date(tnsAsOf),
      categorieIn: tnsTraining === 'craft' ? Travail_l6331_48.Categorie.Artisan(UNIT) : Travail_l6331_48.Categorie.AutreTravailleurIndependant(UNIT),
      conjointCollaborateurIn: tnsTraining === 'trade_with_spouse',
      plafondIn: pass,
    }),
  )
  const headcount = settings.headcount ?? 0
  const previousHeadcountsAssumed = settings.previousHeadcounts === undefined
  const previousHeadcounts = (settings.previousHeadcounts ?? [headcount, headcount, headcount, headcount, headcount]).slice(0, 5)
  const employer = employerThresholds(asOf, headcount, previousHeadcounts)
  if (!employer) throw new LawNotHeldError('les seuils d’effectif', asOf)
  const thresholds: ContributionContext['thresholds'] = Object.fromEntries(employer.thresholds.map((t) => [t.measure, t]))
  const applies = (measure: HeadcountMeasure) => thresholds[measure]?.applies ?? false
  // FNAL at the full rate once its threshold applies (five-year rule), at the reduced rate otherwise.
  const fnalFull = applies('fnal_full_rate')
  const fnal = rule(Construction_et_de_l_habitation_l813_5, 'le taux du FNAL (CCH, art. L813-5)', asOf, () =>
    Construction_et_de_l_habitation_l813_5.contributionFnal({ dateAppreciationIn: day, effectifIn: quantity(fnalFull ? (thresholds.fnal_full_rate?.threshold ?? 0) : 0), employeurAgricoleIn: false, assiettePlafonneeIn: ZERO, assietteTotaleIn: ZERO }),
  )
  const trainingElevenOrMore = applies('training_contribution')
  const trainingWhat = 'la contribution à la formation professionnelle'
  // LAW-IN-KLEDG: the article by the threshold of eleven employees, C. trav. L6331-1 under it, L6331-3 from it.
  const trainingRate = trainingElevenOrMore
    ? heldScope(Travail_l6331_3, trainingWhat, asOf, () => Travail_l6331_3.contribution({ dateAppreciationIn: day, revenuActiviteIn: ZERO, remunerations231BisLIn: ZERO }).taux)
    : heldScope(Travail_l6331_1, trainingWhat, asOf, () => Travail_l6331_1.contribution({ dateAppreciationIn: day, revenuActiviteIn: ZERO, remunerationsApprentisIn: ZERO, remunerations231BisLIn: ZERO }).taux)
  const forfait = applies('forfait_social_supplementary_benefits')
    ? bpOf(rule(Securite_sociale_l137_16, 'le forfait social (CSS, art. L137-16)', asOf, () => Securite_sociale_l137_16.forfaitSocial({ dateAppreciationIn: day, categorieIn: Securite_sociale_l137_16.CategorieForfait.PrevoyanceComplementaire(UNIT), assietteIn: ZERO })).taux)
    : null
  const rates = rule(Agirc_arrco_circulaire_fiche_4, 'les taux de retraite complémentaire AGIRC-ARRCO', asOf, () => Agirc_arrco_circulaire_fiche_4.tauxRepartis({ dateAppreciationIn: day }))
  // The APEC rates of the circular of the year (cadres), none before 2021.
  const apecAnswer = Agirc_arrco_apec.cotisation({ dateAppreciationIn: day, remunerationIn: ZERO, plafondIn: ZERO })
  const apec = apecAnswer.applicable && Agirc_arrco_apec.texteApplicable({ dateAppreciationIn: day }).texte.tag !== 'AucunTexte' ? apecAnswer : null
  const side = (s: 'employeur' | 'salarie', apecRate: Decimal | undefined): Record<ComplementaryLine, number> => ({
    'agirc-arrco-t1': ppmOf(rates.tranche1[s]),
    'agirc-arrco-t2': ppmOf(rates.tranche2[s]),
    'ceg-t1': ppmOf(rates.cegTranche1[s]),
    'ceg-t2': ppmOf(rates.cegTranche2[s]),
    cet: ppmOf(rates.cet[s]),
    apec: apecRate ? ppmOf(apecRate) : 0,
  })
  const payMonths = Math.min(Math.max(Math.round(settings.payMonths ?? 12), 1), 24)
  // Ceiling of a whole month of pay (CSS art. R242-2, I), from the monthly value of the year.
  const monthCeiling = cents(
    rule(Securite_sociale_r242_2, 'le plafond d’une période de paie (CSS, art. R242-2)', asOf, () =>
      Securite_sociale_r242_2.plafondPeriode({
        dateAppreciationIn: day,
        valeurMensuelleIn: money(ceiling.monthlyCents),
        periodiciteIn: Securite_sociale_r242_2.Periodicite.Mensuelle(UNIT),
        joursPeriodeIn: integer(30),
        joursEmployesIn: integer(30),
        joursAbsenceIn: integer(0),
        correctionTempsPartielIn: false,
        dureeContractuelleIn: decimal(1),
        dureeReferenceIn: decimal(1),
      }),
    ).plafond,
  )
  // Rates of the régime général: the base does not change them, so they are read once with a nil base.
  const health = rule(Securite_sociale_d242_3, 'la cotisation d’assurance maladie (CSS, art. D242-3)', asOf, () => Securite_sociale_d242_3.cotisationMaladie({ dateAppreciationIn: day, assietteIn: ZERO, salarieArticleL131_9In: false, reductionTauxEmployeurIn: decimal(0) }))
  const oldAge = rule(Securite_sociale_d242_4, 'les cotisations d’assurance vieillesse (CSS, art. D242-4)', asOf, () => Securite_sociale_d242_4.cotisationsVieillesse({ dateAppreciationIn: day, assiettePlafonneeIn: ZERO, assietteTotaleIn: ZERO }))
  const family = rule(Securite_sociale_d241_3_1, 'la cotisation d’allocations familiales (CSS, art. D241-3-1)', asOf, () => Securite_sociale_d241_3_1.cotisationAllocationsFamiliales({ dateAppreciationIn: day, assietteIn: ZERO, reductionTauxIn: decimal(0) }))
  const csa = rule(Securite_sociale_l137_40, 'la contribution solidarité autonomie (CSS, art. L137-40)', asOf, () => Securite_sociale_l137_40.contributionSolidariteAutonomie({ dateAppreciationIn: day, assietteIn: ZERO }))
  const deathCover = rule(Prevoyance_cadres_1er, 'la prévoyance des cadres', asOf, () => Prevoyance_cadres_1er.cotisation({ dateAppreciationIn: day, remunerationIn: ZERO, plafondIn: pass }))
  // The taxe d'apprentissage leaves the apprentices' pay out under its threshold (Code du travail, art. L6241-1-1); its rate does not depend on it.
  const apprenticeshipWhat = 'la taxe d’apprentissage (Code du travail, art. L6241-1-1)'
  const apprentices = thresholds.apprenticeship_tax_apprentices
  if (!apprentices) throw new LawNotHeldError(apprenticeshipWhat, asOf)
  const apprenticeship = heldScope(Travail_l6241_1_1, apprenticeshipWhat, asOf, () =>
    Travail_l6241_1_1.taxe({ dateAppreciationIn: day, revenuActiviteIn: ZERO, remunerationsApprentisIn: ZERO, moinsDeOnzeSalariesIn: !apprentices.applies, mutuelleIn: false, alsaceMoselleIn: false }),
  )
  const csg = rule(Securite_sociale_l136_8, 'le taux de la CSG (CSS, art. L136-8)', asOf, () => Securite_sociale_l136_8.contributionSocialeGeneralisee({ dateAppreciationIn: day, categorieIn: Securite_sociale_l136_8.CategorieRevenu.RevenusActivite(UNIT), assietteIn: ZERO }))
  const csgSplit = rule(Cgi_154_quinquies, 'la CSG déductible (CGI, art. 154 quinquies)', asOf, () => Cgi_154_quinquies.csgDeductible({ dateAppreciationIn: day, revenuDeRemplacementIn: false, tauxContributionIn: csg.taux, assietteIn: ZERO }))
  const crdsBp = bpOf(rule(Ordonnance_96_50_19, 'la CRDS', asOf, () => Ordonnance_96_50_19.contributionRemboursementDetteSociale({ dateAppreciationIn: day, assietteIn: ZERO })).taux)
  return {
    year,
    asOf,
    ceilingProvisional: ceiling.provisional,
    passCents,
    basicPensionMinBaseCents: cents(pensionMinBase),
    hourlyMinimumWageCents: smic.hourlyCents,
    tnsAsOf,
    tnsRulesSubstituted,
    tnsTrainingPassBp: bpOf(tnsTrainingRule.taux),
    tnsTrainingCents: cents(tnsTrainingRule.contribution),
    tnsTraining,
    headcount,
    previousHeadcounts,
    previousHeadcountsAssumed,
    thresholds,
    accidentRateBp: settings.accidentRateBp ?? PRODUCT_DEFAULTS.accidentRateBp,
    accidentRateDefault: settings.accidentRateBp === undefined,
    mobilityRateBp: applies('mobility_payment') ? (settings.mobilityRateBp ?? 0) : 0,
    fnal: { full: !fnal.plafonnee, rateBp: bpOf(fnal.taux), threshold: int(fnal.seuilEffectif) },
    trainingRateBp: bpOf(trainingRate),
    trainingElevenOrMore,
    forfaitSocialPrevoyanceBp: forfait,
    complementaryPpm: { employer: side('employeur', apec?.tauxEmployeur), employee: side('salarie', apec?.tauxSalarie) },
    employerRatesBp: {
      maladie: bpOf(health.tauxEmployeur),
      'vieillesse-plafonnee': bpOf(oldAge.tauxPlafonneEmployeur),
      'vieillesse-deplafonnee': bpOf(oldAge.tauxDeplafonneEmployeur),
      'allocations-familiales': bpOf(family.taux),
      csa: bpOf(csa.taux),
      prevoyance: bpOf(deathCover.taux),
      apprentissage: bpOf(apprenticeship.taux),
    },
    employeeRatesBp: {
      'vieillesse-plafonnee': bpOf(oldAge.tauxPlafonneSalarie),
      'vieillesse-deplafonnee': bpOf(oldAge.tauxDeplafonneSalarie),
      'csg-deductible': bpOf(csgSplit.pointsDeductibles),
      'csg-crds': bpOf(csgSplit.pointsNonDeductibles) + crdsBp,
    },
    payMonths,
    // The ceilings of the months paid, added up as R242-2, II regularises them over the year (cappedBase takes their sum)
    periodCeilingCents: monthCeiling * payMonths,
  }
}

const bpOfRate = (rate: number) => Math.round(rate * 10_000)

/**
 * The prélèvements sociaux withheld at source on `grossCents` of dividends paid on `asOf` to an associé domiciled
 * in France (`dividendSocialLeviesOf`, lib/dividends/law.ts: CSS art. L136-7 and L136-8, ordonnance n° 96-50 art. 16
 * and 19, CGI art. 235 ter): CSG, CRDS and prélèvement de solidarité, each rounded to the cent. A SASU's président
 * bears them on all his dividends (no part subject to the CSG on activity income). LawNotHeldError before 2019.
 */
export function dividendSocialLeviesOn(asOf: string, grossCents: number) {
  const law = dividendSocialLeviesOf(asOf, grossCents)
  if (!law) throw new LawNotHeldError('les prélèvements sociaux sur les dividendes (CSS, art. L136-7)', asOf)
  return law
}

/** Prélèvements sociaux on `dividendsCents` received in `year`, read on the last day of the year (dividendSocialLeviesOn). */
export function dividendLevies(year: number, dividendsCents: number): DividendLevies {
  const law = dividendSocialLeviesOn(`${year}-12-31`, dividendsCents)
  return { csgBp: bpOfRate(law.csgRate), crdsBp: bpOfRate(law.crdsRate), solidarityBp: bpOfRate(law.solidarityRate), totalBp: bpOfRate(law.totalRate), totalCents: law.totalCents, sources: law.sources }
}

/**
 * Months of a fiscal year, from 1 to 24: whole months from its first day, a month begun counted when at least
 * half of it is covered (2026-01-01 to 2026-12-31: 12; 2025-07-01 to 2026-12-31: 18).
 */
export function fiscalYearMonths(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split('-').map(Number)
  const [ey, em, ed] = endDate.split('-').map(Number)
  const days = (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000 + 1
  return Math.min(Math.max(Math.round((days * 12) / 365.25), 1), 24)
}

export const RULES = {
  /**
   * Assimilé salarié (président of SAS or SASU, minority or equal gérant of
   * SARL): contributions of a cadre on the gross pay, without unemployment
   * insurance nor AGS (a corporate officer without employment contract is
   * not covered), at full rates (no réduction générale for an officer
   * without contract). Bases: T1 up to 1 ceiling, T2 from 1 to 8 ceilings
   * (CET and APEC as @kledg/law's Agirc_arrco_32.tranches, Agirc_arrco_37.contributionTechniqueDue, Agirc_arrco_circulaire_fiche_4.tauxRepartis applies them), CSG
   * and CRDS on the base of Securite_sociale_l136_2.assietteContributionActivite.
   *
   * Every rate comes from the contribution context (@kledg/law for the
   * year): maladie, vieillesse, allocations familiales, CSA, prévoyance des
   * cadres, taxe d'apprentissage, CSG and CRDS; the FNAL (reduced rate on
   * tranche 1, full rate on the whole pay once the threshold applies, CCH
   * art. L813-5), the AT/MP (the rate notified to the employer, CSS art.
   * D242-6-1; Kledg's default until it is entered), the training
   * contribution (Code du travail art. L6331-1 and L6331-3), the
   * AGIRC-ARRCO, CEG, CET and APEC contributions (complementaryPension); two
   * lines are added once their threshold applies: the forfait social on the
   * employer's prévoyance contribution (CSS art. L137-15 and L137-16) and the
   * versement mobilité at the local rate (CGCT art. L2333-64 and L2333-67).
   */
  employee: {
    employer: [
      { id: 'maladie', label: 'Assurance maladie', base: 'total' },
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 'capped' },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total' },
      { id: 'allocations-familiales', label: 'Allocations familiales', base: 'total' },
      { id: 'csa', label: 'Contribution solidarité autonomie', base: 'total' },
      { id: 'fnal', label: 'FNAL', base: 'capped' },
      { id: 'at-mp', label: 'Accidents du travail', base: 'total' },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1' },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2' },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1' },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2' },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet' },
      { id: 'apec', label: 'APEC', base: 'apec' },
      { id: 'prevoyance', label: 'Prévoyance des cadres', base: 't1' },
      { id: 'formation', label: 'Formation professionnelle', base: 'total' },
      { id: 'apprentissage', label: 'Taxe d’apprentissage', base: 'total' },
    ],
    employee: [
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 'capped' },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total' },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1' },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2' },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1' },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2' },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet' },
      { id: 'apec', label: 'APEC', base: 'apec' },
      { id: 'csg-deductible', label: 'CSG déductible', base: 'csg' },
      { id: 'csg-crds', label: 'CSG non déductible et CRDS', base: 'csg' },
    ],
  },
} as const

export type ContributionBase = 'total' | 'capped' | 't1' | 't2' | 'cet' | 'apec' | 'csg'
