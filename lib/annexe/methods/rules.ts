/**
 * Rules of accounting methods, changes of method or estimate and
 * corrections of errors (pure module, amounts in cents). Règlement ANC
 * 2014-03 (PCG), version of 1 January 2026:
 *
 * - art. 121-5: an entity applies its methods consistently; the reference
 *   methods (pensions, development costs, set-up costs in expenses,
 *   acquisition costs in the asset) are irreversible once adopted;
 * - art. 122-1: a change of method comes from a change of regulation or is
 *   the entity's own choice;
 * - art. 122-2: the entity's own change needs a choice between admitted
 *   methods and a better financial information, justified;
 * - art. 122-3: the effect is computed retrospectively; the impact at the
 *   opening, after tax, goes to "report à nouveau" from the opening of the
 *   year, unless tax rules make the entity book it in the result, then out
 *   of the current result (exceptional, art. 821-2); when the effect at the
 *   opening cannot be computed objectively, the change is prospective;
 * - art. 122-5: a change of estimate only affects the current and future
 *   years (prospective); when a modification cannot clearly be called a
 *   change of method, it is a change of estimate;
 * - art. 122-6: a correction of error goes to the result of the year it is
 *   found in, out of the current result, unless it corrects an entry booked
 *   directly in equity (then on a separate line of report à nouveau);
 * - art. 831-2: the annexe mentions and justifies each of them with its impact.
 *
 * Accounts (PCG chart, art. 1121-1): 110 report à nouveau (solde créditeur),
 * 119 (solde débiteur); 678 autres charges exceptionnelles, 778 autres
 * produits exceptionnels; 444 État, impôts sur les bénéfices.
 */

import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import * as Pcg_122_2 from '@kledg/law/Pcg_122_2'
import * as Pcg_122_3 from '@kledg/law/Pcg_122_3'
import * as Pcg_122_5 from '@kledg/law/Pcg_122_5'
import * as Pcg_122_6 from '@kledg/law/Pcg_122_6'
import { cents, money } from '@kledg/law/valeurs'
import { listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'

export const METHOD_TOPICS = [
  'inventory_valuation',
  'depreciation',
  'revenue_recognition',
  'long_term_contracts',
  'development_costs',
  'set_up_costs',
  'acquisition_costs',
  'borrowing_costs',
  'pension_commitments',
  'grants',
  'foreign_currency',
  'other',
] as const
export type MethodTopic = (typeof METHOD_TOPICS)[number]

export const METHOD_TOPIC_LABELS: Record<MethodTopic, string> = {
  inventory_valuation: 'Évaluation des stocks',
  depreciation: 'Amortissement des immobilisations',
  revenue_recognition: 'Comptabilisation du chiffre d’affaires',
  long_term_contracts: 'Contrats à long terme',
  development_costs: 'Frais de développement',
  set_up_costs: "Frais d'établissement",
  acquisition_costs: "Frais d'acquisition des immobilisations",
  borrowing_costs: "Coûts d'emprunt",
  pension_commitments: 'Engagements de retraite',
  grants: "Subventions d'investissement",
  foreign_currency: 'Opérations en devises',
  other: 'Autre méthode',
}

/** Usual choices per topic, offered in the form (the user may write another). */
export const METHOD_SUGGESTIONS: Partial<Record<MethodTopic, string[]>> = {
  inventory_valuation: ['Coût moyen unitaire pondéré', 'Premier entré, premier sorti (PEPS)'],
  depreciation: ['Linéaire sur la durée d’utilisation', 'Dégressif fiscal', 'Par composants'],
  revenue_recognition: ['À la livraison du bien', "À l'achèvement de la prestation", "À l'avancement"],
  long_term_contracts: ["Méthode à l'avancement (méthode de référence)", "Méthode à l'achèvement"],
  development_costs: ["Inscription à l'actif (méthode de référence)", 'Comptabilisation en charges'],
  set_up_costs: ['Comptabilisation en charges (méthode de référence)', "Inscription à l'actif"],
  acquisition_costs: ['Incorporés au coût d’acquisition (méthode de référence)', 'Comptabilisés en charges'],
  borrowing_costs: ['Comptabilisés en charges', 'Incorporés au coût des actifs éligibles'],
  pension_commitments: ['Provisionnés (méthode de référence)', "Mentionnés en engagements hors bilan dans l'annexe"],
}

export const CHANGE_KINDS = ['REGULATION_CHANGE', 'METHOD_CHANGE', 'ESTIMATE_CHANGE', 'ERROR_CORRECTION'] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]
export const CHANGE_TREATMENTS = ['EQUITY', 'RESULT', 'PROSPECTIVE'] as const
export type ChangeTreatment = (typeof CHANGE_TREATMENTS)[number]

export const CHANGE_KIND_LABELS: Record<ChangeKind, string> = {
  REGULATION_CHANGE: 'Changement de réglementation comptable',
  METHOD_CHANGE: 'Changement de méthode comptable',
  ESTIMATE_CHANGE: "Changement d'estimation",
  ERROR_CORRECTION: "Correction d'erreur",
}

export const TREATMENT_LABELS: Record<ChangeTreatment, string> = {
  EQUITY: 'Report à nouveau, à l’ouverture',
  RESULT: "Résultat exceptionnel de l'exercice",
  PROSPECTIVE: "Prospectif : sans écriture de rattrapage",
}

/** PCG articles behind each kind, quoted in the annexe and the UI. */
export const CHANGE_SOURCES: Record<ChangeKind, string> = {
  REGULATION_CHANGE: 'PCG art. 122-1, 122-3 et 831-2',
  METHOD_CHANGE: 'PCG art. 122-2, 122-3 et 831-2',
  ESTIMATE_CHANGE: 'PCG art. 122-5 et 831-2',
  ERROR_CORRECTION: 'PCG art. 122-6 et 831-2',
}

/** Kledg's treatment for where PCG art. 122-3 books the effect of a method change (`Pcg_122_3.Imputation`). */
const TREATMENT_OF_IMPUTATION: Record<Pcg_122_3.Imputation['tag'], ChangeTreatment> = {
  ReportANouveau: 'EQUITY',
  ResultatHorsResultatCourant: 'RESULT',
  AucuneALOuverture: 'PROSPECTIVE',
}

/** The treatment of a method change by its effect at the opening (PCG art. 122-3, `Pcg_122_3.traitementDuChangementDeMethode`). */
const methodTreatment = (c: { openingEffectComputable: boolean; taxRulesRequireResult?: boolean }): ChangeTreatment =>
  TREATMENT_OF_IMPUTATION[Pcg_122_3.traitementDuChangementDeMethode({ effetALOuvertureCalculableIn: c.openingEffectComputable, reglesFiscalesImposentLeResultatIn: c.taxRulesRequireResult ?? false, effetAvantImpotIn: money(0), impotIn: money(0) }).imputation.tag]

/** The treatment of an error correction (PCG art. 122-6, `Pcg_122_6.correctionDErreur`): equity when it corrects an entry booked there, else the result. */
const errorTreatment = (correctsEquityEntry: boolean): ChangeTreatment =>
  Pcg_122_6.correctionDErreur({ ecritureImputeeSurLesCapitauxPropresIn: correctsEquityEntry, significativeIn: true }).comptabilisation.tag === 'CapitauxPropres' ? 'EQUITY' : 'RESULT'

/**
 * The cases of each kind the form offers, the usual one first: for a method
 * change, effect at the opening computable (report à nouveau), tax rules
 * imposing the result, effect not computable (prospective); for an error,
 * an ordinary entry, then one booked directly in equity.
 */
const METHOD_CASES = [{ openingEffectComputable: true }, { openingEffectComputable: true, taxRulesRequireResult: true }, { openingEffectComputable: false }]

/**
 * The treatments of the cases of a kind (PCG art. 122-1 to 122-6, a null
 * when the change is refused): a method change of the entity (art. 122-2,
 * `Pcg_122_2.changementALInitiative`, several methods consistent with the
 * principles and a better information) is treated as one by art. 122-3; an
 * estimate (art. 122-5, `Pcg_122_5.changementDEstimation`) is prospective
 * unless it is an error.
 */
function treatmentsOf(kind: ChangeKind): (ChangeTreatment | null)[] {
  switch (kind) {
    case 'REGULATION_CHANGE':
      return METHOD_CASES.map(methodTreatment)
    case 'METHOD_CHANGE': {
      const q = Pcg_122_2.changementALInitiative({ choixEntreMethodesConformesIn: true, meilleureInformationFinanciereIn: true, remetEnCauseUneMeilleureMethodeIn: false, operationsNouvellesOuNonSignificativesIn: false }).qualification.tag
      if (q === 'ChangementDeMethodeRefuse') return [null]
      return q === 'ChangementDEstimation' ? ['PROSPECTIVE'] : METHOD_CASES.map(methodTreatment)
    }
    case 'ESTIMATE_CHANGE': {
      const r = Pcg_122_5.changementDEstimation({ donneesAnterieuresManifestementErroneesIn: false })
      if (r.qualification.tag === 'CorrectionDErreur') return [errorTreatment(false)]
      // Art. 122-5: a change of estimate is prospective (`prospectif`), on the fiscal year and the following ones
      return ['PROSPECTIVE']
    }
    case 'ERROR_CORRECTION':
      return [false, true].map(errorTreatment)
  }
}

/** Treatments a kind admits, the first being the default (PCG art. 122-1 to 122-6, `treatmentsOf`). */
export function allowedTreatments(kind: ChangeKind): readonly ChangeTreatment[] {
  return [...new Set(treatmentsOf(kind).filter((t) => t !== null))]
}

export function defaultTreatment(kind: ChangeKind): ChangeTreatment {
  return allowedTreatments(kind)[0]
}

/** Why a treatment is refused for a kind, in French; null when allowed. */
export function treatmentError(kind: ChangeKind, treatment: ChangeTreatment): string | null {
  if (allowedTreatments(kind).includes(treatment)) return null
  if (kind === 'ESTIMATE_CHANGE') return "Un changement d'estimation est prospectif : il n'affecte que l'exercice en cours et les suivants (PCG art. 122-5)."
  return "Une correction d'erreur passe en résultat, ou en report à nouveau quand elle corrige une écriture imputée directement sur les capitaux propres (PCG art. 122-6)."
}

/** Whether the counterpart of a catch-up entry may be `code`: a balance sheet account (classes 1 to 5), not the result nor report à nouveau. */
export function counterpartError(code: string): string | null {
  if (!/^[1-5]\d{2,9}$/.test(code)) return 'Le compte ajusté est un compte de bilan (classes 1 à 5) : stocks, provisions, immobilisations, dettes...'
  if (code.startsWith('11') || code.startsWith('12')) return 'Le compte ajusté ne peut pas être le report à nouveau ni le résultat : indiquez le poste du bilan que le changement modifie.'
  return null
}

export interface ChangeEntryInput {
  kind: ChangeKind
  treatment: ChangeTreatment
  label: string
  /** Impact before tax, signed: positive increases equity or the result. */
  impactCents: number
  /** Tax on that impact, positive (EQUITY only: in the result, the tax of the year carries it). */
  taxCents: number
  accountCode: string | null
  /** First day of the fiscal year: the day the labels of the accounts are read in the list of the PCG. */
  asOf: string
}

export interface ChangeEntryLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
}

/** The label of an account of the list of PCG art. 1121-1 on `asOf` (`Pcg_1131_1.compteDivisionnaire`). */
export function pcgLabel(code: string, asOf: string): string {
  const law = Pcg_1131_1.compteDivisionnaire(subdivisionIn(code, asOf))
  const label = law.applicable && law.dansLaListe ? listLabel(code) : null
  if (label === null) throw new Error(`Kledg ne connaît pas le compte ${code} de la liste du PCG (art. 1121-1) le ${asOf}.`)
  return label
}

/**
 * Whether a method held as giving better information (a reference method)
 * may be given up for another one: never, the change is refused (PCG art.
 * 121-5 and 122-2, `Pcg_122_2.changementALInitiative` going back on a
 * better method).
 */
export function referenceMethodReversible(): boolean {
  const law = Pcg_122_2.changementALInitiative({ choixEntreMethodesConformesIn: true, meilleureInformationFinanciereIn: false, remetEnCauseUneMeilleureMethodeIn: true, operationsNouvellesOuNonSignificativesIn: false })
  return law.qualification.tag !== 'ChangementDeMethodeRefuse'
}

/** The impact after tax, the tax (positive) going against the impact (PCG art. 122-3, `Pcg_122_3.traitementDuChangementDeMethode`). */
export function netImpactCents(impactCents: number, taxCents: number): number {
  const signedTax = impactCents >= 0 ? taxCents : -taxCents
  const law = Pcg_122_3.traitementDuChangementDeMethode({ effetALOuvertureCalculableIn: true, reglesFiscalesImposentLeResultatIn: false, effetAvantImpotIn: money(impactCents), impotIn: money(signedTax) })
  if (law.application.tag !== 'Retrospective') throw new Error('Impact après impôt non calculé (PCG art. 122-3).')
  return cents(law.impactApresImpot)
}

/**
 * Lines of the catch-up entry of a change, or null when there is none
 * (prospective, or no impact). Balanced by construction:
 * - positive impact G: debit the adjusted account G; credit 444 the tax T
 *   (equity only); credit 110 (equity) or 778 (result) the rest;
 * - negative impact: the mirror (credit the account, debit 444 and 119 or 678).
 */
export function changeEntryLines(input: ChangeEntryInput, accountLabel: string): ChangeEntryLine[] | null {
  if (input.treatment === 'PROSPECTIVE' || input.impactCents === 0 || !input.accountCode) return null
  const gross = Math.abs(input.impactCents)
  const tax = input.treatment === 'EQUITY' ? Math.min(input.taxCents, gross) : 0
  const net = gross - tax
  const up = input.impactCents > 0
  const equityCode = up ? '110' : '119'
  const resultCode = up ? '778' : '678'
  const target = input.treatment === 'EQUITY' ? equityCode : resultCode
  const lines: ChangeEntryLine[] = [{ code: input.accountCode, label: accountLabel, debitCents: up ? gross : 0, creditCents: up ? 0 : gross }]
  if (tax > 0) lines.push({ code: '444', label: pcgLabel('444', input.asOf), debitCents: up ? 0 : tax, creditCents: up ? tax : 0 })
  if (net > 0) lines.push({ code: target, label: pcgLabel(target, input.asOf), debitCents: up ? 0 : net, creditCents: up ? net : 0 })
  return lines
}

/** Description of the catch-up entry ("Changement de méthode : stocks au CMUP"). */
export function changeEntryDescription(kind: ChangeKind, label: string): string {
  return `${CHANGE_KIND_LABELS[kind]} : ${label}`.slice(0, 200)
}
