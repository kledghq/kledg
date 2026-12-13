/**
 * Who approves the annual accounts and how, for each legal form Kledg
 * supports; by when is @kledg/law (`accountsApprovalDeadline`, pack.ts). Pure: no database, no clock. Every rule cites its text
 * (sources.ts); the docs page docs/approbation-des-comptes.md repeats them.
 *
 * - SARL (and SELARL): ordinary assembly of the associés within six months
 *   of the closing (C. com. L223-26), or a written consultation when the
 *   statuts allow it (L223-27); the gérant chairs. Majority: associés
 *   holding more than half of the parts; on a second consultation, the
 *   majority of the votes cast, unless the statuts say otherwise (L223-29).
 * - EURL: the associé unique decides alone within six months and records
 *   the decision in a register (L223-31, R223-26). When the associé unique
 *   is the only gérant, filing the signed inventory and accounts at the RCS
 *   within the six months is worth approval (L223-31).
 * - SAS (and SELAS): the associés decide collectively on the accounts in
 *   the forms, quorum and majority of the statuts (L227-9). The Code sets
 *   no six-month deadline for a multi-partner SAS: L227-1 excludes L225-100
 *   from the SA rules that apply to it; the statuts usually do.
 * - SASU: the associé unique approves within six months, in a register;
 *   when it is a natural person who is also the président, filing the signed
 *   accounts within the deadline is worth approval (L227-9). The officer of
 *   a SASU is its président, never a gérant (the gérant is the officer of
 *   SARL, EURL and sociétés civiles).
 * - SA (conseil d'administration): ordinary general meeting within six
 *   months (L225-100), quorum one fifth of the voting shares on first call,
 *   none on second call, majority of the votes cast (L225-98).
 * - SCI: the gérants account for their management at least once a year
 *   with a written report, the associés decide in the statuts' conditions,
 *   unanimously when the statuts are silent (C. civ. 1852, 1853, 1856). No
 *   legal six-month deadline and no filing with the greffe.
 *
 * Other forms (SNC, SCS, SCA, EI) are not covered: the pack says so instead
 * of guessing.
 */

import { accountsFiling } from '@kledg/law'
import { SOURCES, type LegalSource } from './sources'

export const APPROVAL_FORMS = ['SARL', 'EURL', 'SAS', 'SASU', 'SA', 'SCI'] as const
export type ApprovalForm = (typeof APPROVAL_FORMS)[number]

/** How the decision is taken: an assembly, a written consultation (when the statuts allow it), or the associé unique alone. */
export type DecisionMode = 'meeting' | 'written' | 'sole'

/** How resolutions are adopted. */
export type MajorityRule = 'sarl' | 'sa' | 'statutes' | 'sole'

export interface ApprovalRegime {
  form: ApprovalForm
  /** The legal type stored on the company (SELARL reads as SARL). */
  legalType: string
  /** Full name of the form, for the documents' heading. */
  formLabel: string
  sole: boolean
  /** Title of the officers: gérant (SARL, EURL, SCI), président (SAS, SASU), président du conseil d'administration (SA). */
  officerTitle: { singular: string; plural: string }
  /** What the holders are called: associé or actionnaire. */
  holderWord: { singular: string; plural: string }
  /** Who decides, as written in the documents. */
  decidingBody: string
  /** Decision modes the law allows (the statuts may narrow them). */
  decisionModes: DecisionMode[]
  majority: MajorityRule
  /** Convocation rule (null: none, the associé unique decides). */
  convocation: { minDays: number | null; how: string; sources: LegalSource[] } | null
  /** The register the minutes or decisions go to. */
  register: { text: string; sources: LegalSource[] }
  /** Whether a management report is always required (SCI) or only when the size exemption does not apply. */
  managementReport: 'always' | 'unless_small'
  /**
   * Filed with the greffe after approval (L232-22, L232-23); never for a
   * société civile. The deadline, and whether filing is due on the day,
   * come from @kledg/law (`accountsFiling`, lib/deadlines/engine.ts); this
   * flag tells the screen which documents to show.
   */
  filing: { required: boolean; sources: LegalSource[] }
  /** Filing the signed accounts within the deadline is worth approval, under this condition (the wording of @kledg/law `filingWorthApproval`, which Kledg cannot apply: it does not hold who the gérant or président is; the last day is the law's, pack.ts). */
  filingWorthApproval: { condition: string; sources: LegalSource[] } | null
  /** Attendance sheet: required (SA), useful in an assembly, none for a sole partner. */
  attendanceSheet: 'required' | 'meeting_only' | 'none'
  /** Agreements between the company and its officers or associés, and the text that governs them. */
  regulatedAgreements: { article: string; sources: LegalSource[] } | null
  /** Main sources of the approval itself. */
  sources: LegalSource[]
}

/**
 * Whether the approved accounts are filed with the greffe: accountsFiling of
 * @kledg/law, L232-22 for a SARL or an EURL ('SARL'), L232-23 for a société
 * par actions ('SA'), read on the day the module loads (the regime is a
 * table per form; the deadline itself is computed on the approval day,
 * lib/deadlines/engine.ts). A société civile is under none of these
 * articles (SCI below).
 */
function filingRequired(form: 'SARL' | 'SA'): boolean {
  const today = new Date().toISOString().slice(0, 10)
  const law = accountsFiling({ asOf: today, form, online: false })
  if (!law.applicable) throw new Error(`Kledg ne connaît pas la règle de dépôt des comptes (C. com. art. L232-22 et L232-23) en vigueur le ${today}.`)
  return law.required
}

const SARL_HOLDERS = { singular: 'associé', plural: 'associés' }
const SA_HOLDERS = { singular: 'actionnaire', plural: 'actionnaires' }

// LAW-MISSING: approval regime of each form (deciding body, decision modes, majority kind, register), C. com. L223-26, L223-27, L223-31, L227-9, L225-10
const REGIMES: Record<ApprovalForm, Omit<ApprovalRegime, 'legalType'>> = {
  SARL: {
    form: 'SARL',
    formLabel: 'Société à responsabilité limitée',
    sole: false,
    officerTitle: { singular: 'gérant', plural: 'cogérants' },
    holderWord: SARL_HOLDERS,
    decidingBody: "l'assemblée générale ordinaire des associés",
    decisionModes: ['meeting', 'written'],
    majority: 'sarl',
    // LAW-MISSING: SARL convocation by registered letter fifteen days before, documents sent fifteen days before, C. com. R223-20 and R223-18
    convocation: {
      minDays: 15,
      how: "Lettre recommandée au moins quinze jours avant l'assemblée, avec l'ordre du jour (ou voie électronique si l'associé l'a accepté). Les comptes, le rapport de gestion et le texte des résolutions sont adressés aux associés quinze jours au moins avant l'assemblée.",
      sources: [SOURCES.R223_20, SOURCES.R223_18, SOURCES.L223_26],
    },
    register: { text: 'Registre des procès-verbaux des décisions des associés, coté et paraphé, tenu au siège.', sources: [SOURCES.R223_24, SOURCES.R221_3] },
    managementReport: 'unless_small',
    filing: { required: filingRequired('SARL'), sources: [SOURCES.L232_22] },
    filingWorthApproval: null,
    attendanceSheet: 'meeting_only',
    regulatedAgreements: { article: 'L. 223-19', sources: [SOURCES.L223_19] },
    sources: [SOURCES.L223_26, SOURCES.L223_27, SOURCES.L223_29],
  },
  EURL: {
    form: 'EURL',
    formLabel: 'Société à responsabilité limitée à associé unique',
    sole: true,
    officerTitle: { singular: 'gérant', plural: 'cogérants' },
    holderWord: SARL_HOLDERS,
    decidingBody: "l'associé unique",
    decisionModes: ['sole'],
    majority: 'sole',
    convocation: null,
    register: { text: "Registre des décisions de l'associé unique, coté et paraphé, tenu au siège.", sources: [SOURCES.L223_31, SOURCES.R223_26] },
    managementReport: 'unless_small',
    filing: { required: filingRequired('SARL'), sources: [SOURCES.L232_22] },
    filingWorthApproval: {
      condition:
        "Quand l'associé unique est le seul gérant, le dépôt au greffe de l'inventaire et des comptes annuels signés dans le délai d'approbation vaut approbation, sans inscrire le récépissé au registre. La décision d'affectation du résultat reste à déposer.",
      sources: [SOURCES.L223_31, SOURCES.L232_22],
    },
    attendanceSheet: 'none',
    regulatedAgreements: { article: 'L. 223-19', sources: [SOURCES.L223_19] },
    sources: [SOURCES.L223_31],
  },
  SAS: {
    form: 'SAS',
    formLabel: 'Société par actions simplifiée',
    sole: false,
    officerTitle: { singular: 'président', plural: 'présidents' },
    holderWord: SARL_HOLDERS,
    decidingBody: 'la collectivité des associés',
    decisionModes: ['meeting', 'written'],
    majority: 'statutes',
    convocation: {
      minDays: null,
      how: 'Dans les formes et délais prévus par les statuts.',
      sources: [SOURCES.L227_9],
    },
    register: { text: 'Registre des décisions collectives prévu par les statuts.', sources: [SOURCES.L227_9] },
    managementReport: 'unless_small',
    filing: { required: filingRequired('SA'), sources: [SOURCES.L232_23] },
    filingWorthApproval: null,
    attendanceSheet: 'meeting_only',
    regulatedAgreements: { article: 'L. 227-10', sources: [SOURCES.L227_10] },
    sources: [SOURCES.L227_9, SOURCES.L227_1],
  },
  SASU: {
    form: 'SASU',
    formLabel: 'Société par actions simplifiée unipersonnelle',
    sole: true,
    officerTitle: { singular: 'président', plural: 'présidents' },
    holderWord: SARL_HOLDERS,
    decidingBody: "l'associé unique",
    decisionModes: ['sole'],
    majority: 'sole',
    convocation: null,
    register: { text: "Registre des décisions de l'associé unique.", sources: [SOURCES.L227_9] },
    managementReport: 'unless_small',
    filing: { required: filingRequired('SA'), sources: [SOURCES.L232_23] },
    filingWorthApproval: {
      condition:
        "Quand l'associé unique, personne physique, est le président, le dépôt au greffe de l'inventaire et des comptes annuels signés dans le délai d'approbation vaut approbation, sans inscrire le récépissé au registre. La décision d'affectation du résultat reste à déposer.",
      sources: [SOURCES.L227_9, SOURCES.L232_23],
    },
    attendanceSheet: 'none',
    regulatedAgreements: { article: 'L. 227-10', sources: [SOURCES.L227_10] },
    sources: [SOURCES.L227_9],
  },
  SA: {
    form: 'SA',
    formLabel: 'Société anonyme',
    sole: false,
    officerTitle: { singular: "président du conseil d'administration", plural: "présidents du conseil d'administration" },
    holderWord: SA_HOLDERS,
    decidingBody: "l'assemblée générale ordinaire des actionnaires",
    decisionModes: ['meeting'],
    majority: 'sa',
    // LAW-MISSING: SA convocation fifteen days before on first call, ten days on later calls (applied in pack.ts), C. com. R225-69
    convocation: {
      minDays: 15,
      how: "Avis dans un journal d'annonces légales, ou lettre simple, recommandée ou courrier électronique quand toutes les actions sont nominatives, au moins quinze jours avant l'assemblée sur première convocation (dix jours sur convocation suivante).",
      sources: [SOURCES.R225_69],
    },
    register: { text: 'Registre spécial des procès-verbaux des assemblées, tenu au siège.', sources: [SOURCES.R225_106] },
    managementReport: 'unless_small',
    filing: { required: filingRequired('SA'), sources: [SOURCES.L232_23] },
    filingWorthApproval: null,
    attendanceSheet: 'required',
    regulatedAgreements: { article: 'L. 225-38', sources: [SOURCES.L225_38] },
    sources: [SOURCES.L225_100, SOURCES.L225_98],
  },
  SCI: {
    form: 'SCI',
    formLabel: 'Société civile immobilière',
    sole: false,
    officerTitle: { singular: 'gérant', plural: 'cogérants' },
    holderWord: SARL_HOLDERS,
    decidingBody: "l'assemblée des associés",
    decisionModes: ['meeting', 'written'],
    majority: 'statutes',
    // LAW-MISSING: SCI convocation by registered letter fifteen days before with the agenda, décret n° 78-704 art. 40 and 41
    convocation: {
      minDays: 15,
      how: "Lettre recommandée au moins quinze jours avant l'assemblée, avec l'ordre du jour ; le texte des résolutions et les documents sont adressés dans le même délai.",
      sources: [SOURCES.D78_704],
    },
    register: { text: 'Registre des procès-verbaux des décisions des associés.', sources: [SOURCES.D78_704] },
    // LAW-MISSING: written management report of the gérants at least once a year, C. civ. 1856
    managementReport: 'always',
    // A société civile files no accounts: L232-21 to L232-23 name the commercial forms only
    filing: { required: false, sources: [] },
    filingWorthApproval: null,
    attendanceSheet: 'meeting_only',
    regulatedAgreements: null,
    sources: [SOURCES.CIV_1856, SOURCES.CIV_1852, SOURCES.CIV_1853],
  },
}

const FORM_OF: Record<string, ApprovalForm> = {
  SARL: 'SARL',
  SELARL: 'SARL',
  EURL: 'EURL',
  SAS: 'SAS',
  SELAS: 'SAS',
  SASU: 'SASU',
  SA: 'SA',
  SCI: 'SCI',
}

/** Why a legal type has no approval pack, in French. */
export function unsupportedReason(legalType: string | null | undefined): string | null {
  if (!legalType) return "La forme juridique de la société n'est pas renseignée : indiquez-la dans les informations de la société."
  if (FORM_OF[legalType]) return null
  if (legalType === 'EI') return "Un entrepreneur individuel n'a pas d'associés : il n'y a pas d'approbation des comptes."
  return `La forme juridique ${legalType} n'est pas encore prise en charge (SNC, SCS et SCA ont des règles propres) : faites préparer ces documents par votre conseil.`
}

/**
 * The approval regime of a company. A SARL or SAS recorded with a single
 * associé is treated as unipersonnelle (EURL, SASU): the law then applies
 * the sole partner rules (L223-31, L227-9), whatever the type selected.
 */
// LAW-MISSING: a SARL or SAS with one associé follows the sole partner rules (EURL, SASU), C. com. L223-31 and L227-9
export function approvalRegime(legalType: string | null | undefined, holderCount?: number): ApprovalRegime | null {
  const base = legalType ? FORM_OF[legalType] : undefined
  if (!base) return null
  let form = base
  if (holderCount === 1 && form === 'SARL') form = 'EURL'
  if (holderCount === 1 && form === 'SAS') form = 'SASU'
  return { ...REGIMES[form], legalType: legalType as string }
}

/** The regime of a form, for tests and documentation tables. */
export function regimeOf(form: ApprovalForm): ApprovalRegime {
  return { ...REGIMES[form], legalType: form }
}

/** The title of the document that records the decision. */
export function decisionTitle(regime: ApprovalRegime, mode: DecisionMode, extraordinary = false): string {
  if (regime.sole) return "Décision de l'associé unique"
  if (mode === 'written') return 'Procès-verbal des décisions des associés prises par consultation écrite'
  if (regime.form === 'SAS') return 'Procès-verbal des décisions collectives des associés'
  // A decision on an early dissolution is extraordinary: the same meeting is then a mixed one
  if (extraordinary) return "Procès-verbal de l'assemblée générale mixte (ordinaire annuelle et extraordinaire)"
  return "Procès-verbal de l'assemblée générale ordinaire annuelle"
}

/** The default decision mode of a regime. */
export function defaultDecisionMode(regime: ApprovalRegime): DecisionMode {
  return regime.decisionModes[0]
}

/**
 * What the officers do with the accounts before the decision: the gérance
 * or the président "arrête" the accounts (L232-1), in an SA the conseil
 * d'administration.
 */
export function accountsPreparedBy(regime: ApprovalRegime): string {
  if (regime.form === 'SA') return "le conseil d'administration"
  if (regime.form === 'SAS' || regime.form === 'SASU') return 'le président'
  return 'la gérance'
}
