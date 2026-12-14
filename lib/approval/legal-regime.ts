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

import {
  accountsApprovalRegime,
  accountsFiling,
  approvalRecords,
  civilCompanyAccountsDocuments,
  civilCompanyManagementReport,
  civilCompanyWrittenConsultation,
  conveningDelay,
  sarlMeetingDocuments,
  sarlWrittenConsultationAllowed,
  sasDecisionFormAllowed,
  soleAssociate,
  type ApprovalBody,
  type ApprovalRegimeForm,
} from '@kledg/law'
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
  /** Filing the signed accounts within the deadline is worth approval, under this condition: shown until the dirigeants are written in the approval; then pack.ts asks @kledg/law `filingWorthApproval` with the associé unique of the register and those dirigeants. */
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
 * par actions ('SA'), read on the approval day (the deadline itself is
 * computed from that day, lib/deadlines/engine.ts). A société civile is under
 * none of these articles (SCI below).
 */
function filingRequired(form: 'SARL' | 'SA', asOf: string): boolean {
  const law = accountsFiling({ asOf, form, online: false })
  if (!law.applicable) throw new Error(`Kledg ne connaît pas la règle de dépôt des comptes (C. com. art. L232-22 et L232-23) en vigueur le ${asOf}.`)
  return law.required
}

/** Calendar days from one ISO day to a later one. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** A small count in words ("quinze"), digits otherwise. */
function daysWord(n: number): string {
  return ({ 4: 'quatre', 6: 'six', 8: 'huit', 10: 'dix', 15: 'quinze' } as Record<number, string>)[n] ?? String(n)
}

const unknownDelay = (article: string, asOf: string) =>
  `Kledg ne connaît pas la rédaction ${article} en vigueur le ${asOf}\u00a0: vérifiez le délai de convocation.`

/**
 * The convocation of each form with an assembly, on the meeting day (the
 * approval day when no meeting date is set): conveningDelay of @kledg/law
 * (C. com. R223-20, R225-69; décret 78-704 art. 40), the documents sent
 * before it (sarlMeetingDocuments, R223-18; civilCompanyAccountsDocuments,
 * art. 41). Unknown wording: no delay and a notice instead of the copy.
 */
function convocationOf(form: 'SARL' | 'SA' | 'SCI', asOf: string): NonNullable<ApprovalRegime['convocation']> {
  if (form === 'SARL') {
    const call = conveningDelay({ form: 'sarl', meetingDate: asOf })
    const docs = sarlMeetingDocuments({ meetingDate: asOf })
    const sources = [SOURCES.R223_20, SOURCES.R223_18, SOURCES.L223_26]
    if (!call.applicable || !docs.applicable) return { minDays: null, how: unknownDelay('des articles R. 223-18 et R. 223-20 du Code de commerce', asOf), sources }
    const docDays = daysBetween(docs.lastDayToSend, asOf)
    return {
      minDays: call.minDays,
      how: `Lettre recommandée au moins ${daysWord(call.minDays)} jours avant l'assemblée, avec l'ordre du jour (ou voie électronique si l'associé l'a accepté). Les comptes, le rapport de gestion et le texte des résolutions sont adressés aux associés ${daysWord(docDays)} jours au moins avant l'assemblée.`,
      sources,
    }
  }
  if (form === 'SA') {
    const first = conveningDelay({ form: 'sa', meetingDate: asOf })
    const later = conveningDelay({ form: 'sa', meetingDate: asOf, secondCall: true })
    const sources = [SOURCES.R225_69]
    if (!first.applicable || !later.applicable) return { minDays: null, how: unknownDelay("de l'article R. 225-69 du Code de commerce", asOf), sources }
    return {
      minDays: first.minDays,
      how: `Avis dans un journal d'annonces légales, ou lettre simple, recommandée ou courrier électronique quand toutes les actions sont nominatives, au moins ${daysWord(first.minDays)} jours avant l'assemblée sur première convocation (${daysWord(later.minDays)} jours sur convocation suivante).`,
      sources,
    }
  }
  const call = conveningDelay({ form: 'civile', meetingDate: asOf })
  const docs = civilCompanyAccountsDocuments({ meetingDate: asOf, managersAccount: true })
  const sources = [SOURCES.D78_704]
  if (!call.applicable || !docs.applicable) return { minDays: null, how: unknownDelay('des articles 40 et 41 du décret n° 78-704 du 3 juillet 1978', asOf), sources }
  const docDays = daysBetween(docs.lastDayToSend, asOf)
  return {
    minDays: call.minDays,
    how: `Lettre recommandée au moins ${daysWord(call.minDays)} jours avant l'assemblée, avec l'ordre du jour ; le texte des résolutions et les documents sont adressés ${docDays === call.minDays ? 'dans le même délai' : `${daysWord(docDays)} jours au moins avant l'assemblée`}.`,
    sources,
  }
}

/**
 * Société civile: a written overall report whenever the gérants account for
 * their management (C. civ. 1856, civilCompanyManagementReport of
 * @kledg/law). Kledg does not hold the day of the previous account: the call
 * reads only writtenReportRequired, which the text does not tie to that day
 * (the approval day is passed for it). Unknown wording: the size rules apply.
 */
function civilManagementReport(asOf: string): ApprovalRegime['managementReport'] {
  const law = civilCompanyManagementReport({ asOf, lastAccount: asOf })
  return law.applicable && law.writtenReportRequired ? 'always' : 'unless_small'
}

/** The answer of a rule of @kledg/law on `asOf`, or an error naming the text Kledg does not hold for that day. */
function inForceOn<T extends { applicable: boolean }>(rule: T, text: string, asOf: string): Extract<T, { applicable: true }> {
  if (!rule.applicable) throw new Error(`Kledg ne connaît pas la rédaction ${text} en vigueur le ${asOf}.`)
  return rule as Extract<T, { applicable: true }>
}

/**
 * How the decision is recorded (approvalRecords of @kledg/law): the special
 * register of the minutes of a SARL (R223-24, R221-3) or an SA (R225-106),
 * the register of the associé unique of an EURL (R223-26); whether it is
 * coté et paraphé; the attendance sheet the SA requires (R225-95), useful
 * only in an assembly otherwise.
 */
function recordsOf(form: 'SARL' | 'EURL' | 'SA', asOf: string): Pick<ApprovalRegime, 'attendanceSheet'> & { registerText: string } {
  const law = approvalRecords({ asOf, form })
  if (!law.applicable) {
    // LAW-MISSING: the register and the attendance sheet before the versions approvalRecords holds (R221-3 and R223-26 from 2020, R225-106 from 2019-11-04, R225-95 from 2018-03-03), C. com. R223-24, R221-3, R223-26, R225-106, R225-95
    if (form === 'SARL') return { registerText: 'Registre des procès-verbaux des décisions des associés, coté et paraphé, tenu au siège.', attendanceSheet: 'meeting_only' }
    if (form === 'EURL') return { registerText: "Registre des décisions de l'associé unique, coté et paraphé, tenu au siège.", attendanceSheet: 'none' }
    return { registerText: 'Registre spécial des procès-verbaux des assemblées, tenu au siège.', attendanceSheet: 'required' }
  }
  const numbered = law.numberedAndInitialled ? ', coté et paraphé' : ''
  const registerText =
    law.register === 'soleAssociate'
      ? `Registre des décisions de l'associé unique${numbered}, tenu au siège.`
      : form === 'SA'
        ? `Registre spécial des procès-verbaux des assemblées${numbered}, tenu au siège.`
        : `Registre des procès-verbaux des décisions des associés${numbered}, tenu au siège.`
  return { registerText, attendanceSheet: law.attendanceSheet ? 'required' : law.register === 'soleAssociate' ? 'none' : 'meeting_only' }
}

/**
 * The decision modes the law allows a form, the statuts allowing them (they
 * may narrow them): a SARL meets, or consults in writing when
 * sarlWrittenConsultationAllowed allows it for the accounts (L223-27); the
 * associés of an SAS decide in the forms of their statuts
 * (sasDecisionFormAllowed, L227-9, al. 1); a société civile may consult in
 * writing when its statuts provide it (civilCompanyWrittenConsultation, C.
 * civ. 1853).
 */
function collectiveModes(form: 'SARL' | 'SAS' | 'SCI', asOf: string): DecisionMode[] {
  const law =
    form === 'SARL'
      ? sarlWrittenConsultationAllowed({ asOf, statutesAllowIt: true, accountsApproval: true })
      : form === 'SAS'
        ? sasDecisionFormAllowed({ asOf, soleAssociate: false, statutesProvideForm: true })
        : civilCompanyWrittenConsultation({ asOf, statutesProvideIt: true })
  // LAW-MISSING: L223-27 before 2017-05-06, L227-9 before 2009, C. civ. 1853 before 1978-07-01 (not held): a SARL never approved its accounts in writing (as pack.ts reads it), the others may when the statuts say so
  const written = law.applicable ? law.allowed : form !== 'SARL'
  return written ? ['meeting', 'written'] : ['meeting']
}

/**
 * The associé unique of an EURL or a SASU decides alone (soleAssociate of
 * @kledg/law, C. com. L223-1 and L227-1: it exercises the powers of the
 * associés); a SASU's associé records the decision in a register (L227-9,
 * al. 3, sasDecisionFormAllowed).
 */
function soleDecision(form: 'SARL' | 'SAS', asOf: string): { decisionModes: DecisionMode[]; register: boolean } {
  const sole = inForceOn(soleAssociate({ asOf, form, associates: 1 }), form === 'SARL' ? "de l'article L. 223-1 du Code de commerce" : "de l'article L. 227-1 du Code de commerce", asOf)
  if (!sole.exercisesCollectivePowers) throw new Error(`Kledg ne sait pas qui approuve les comptes d'une société à associé unique le ${asOf}.`)
  if (form === 'SARL') return { decisionModes: ['sole'], register: true }
  const sas = inForceOn(sasDecisionFormAllowed({ asOf, soleAssociate: true, statutesProvideForm: false }), "de l'article L. 227-9 du Code de commerce", asOf)
  return { decisionModes: sas.allowed ? ['sole'] : [], register: sas.soleAssociateRegister }
}

const SARL_HOLDERS = { singular: 'associé', plural: 'associés' }

const pickBody = (body: ReturnType<typeof decidingBodyOf>): Pick<ApprovalRegime, 'decidingBody' | 'majority'> => ({ decidingBody: body.decidingBody, majority: body.majority })
const SA_HOLDERS = { singular: 'actionnaire', plural: 'actionnaires' }

/** Who approves, as the documents write it, by the body accountsApprovalRegime of @kledg/law gives. */
const DECIDING_BODY: Record<ApprovalBody, string> = {
  associates_meeting: "l'assemblée générale ordinaire des associés",
  sole_associate: "l'associé unique",
  associates_collectively: 'la collectivité des associés',
  ordinary_general_meeting: "l'assemblée générale ordinaire des actionnaires",
}

/** How resolutions are adopted, by the deciding body: the vote of a SARL (L223-29) or an SA (L225-98), the statuts of a SAS (L227-9), none for an associé unique. */
const MAJORITY_OF: Record<ApprovalBody, MajorityRule> = {
  associates_meeting: 'sarl',
  sole_associate: 'sole',
  associates_collectively: 'statutes',
  ordinary_general_meeting: 'sa',
}

/**
 * Who approves the accounts of a commercial form and how resolutions are
 * adopted: accountsApprovalRegime of @kledg/law, read on the closing day
 * (C. com. L223-26, L223-31, L225-100, L227-9). `fallback` before the first
 * version it holds.
 */
function decidingBodyOf(form: ApprovalRegimeForm, closing: string, fallback: ApprovalBody): { decidingBody: string; majority: MajorityRule; decisionsRegister: boolean | null } {
  const law = accountsApprovalRegime({ form, closing })
  // LAW-MISSING: the deciding body before the versions accountsApprovalRegime holds, C. com. L223-26, L223-31, L225-100, L227-9
  const body = law.applicable ? law.decidingBody : fallback
  return { decidingBody: DECIDING_BODY[body], majority: MAJORITY_OF[body], decisionsRegister: law.applicable ? law.decisionsRegister : null }
}

const regimes = (asOf: string, closing: string): Record<ApprovalForm, () => Omit<ApprovalRegime, 'legalType'>> => {
  const sarl = () => recordsOf('SARL', asOf)
  const eurl = () => recordsOf('EURL', asOf)
  const sa = () => recordsOf('SA', asOf)
  return {
    SARL: () => ({
      form: 'SARL',
      formLabel: 'Société à responsabilité limitée',
      sole: false,
      officerTitle: { singular: 'gérant', plural: 'cogérants' },
      holderWord: SARL_HOLDERS,
      ...pickBody(decidingBodyOf('SARL', closing, 'associates_meeting')),
      decisionModes: collectiveModes('SARL', asOf),
      convocation: convocationOf('SARL', asOf),
      register: { text: sarl().registerText, sources: [SOURCES.R223_24, SOURCES.R221_3] },
      managementReport: 'unless_small',
      filing: { required: filingRequired('SARL', asOf), sources: [SOURCES.L232_22] },
      filingWorthApproval: null,
      attendanceSheet: sarl().attendanceSheet,
      regulatedAgreements: { article: 'L. 223-19', sources: [SOURCES.L223_19] },
      sources: [SOURCES.L223_26, SOURCES.L223_27, SOURCES.L223_29],
    }),
    EURL: () => ({
      form: 'EURL',
      formLabel: 'Société à responsabilité limitée à associé unique',
      sole: true,
      officerTitle: { singular: 'gérant', plural: 'cogérants' },
      holderWord: SARL_HOLDERS,
      ...pickBody(decidingBodyOf('EURL', closing, 'sole_associate')),
      decisionModes: soleDecision('SARL', asOf).decisionModes,
      convocation: null,
      register: { text: eurl().registerText, sources: [SOURCES.L223_31, SOURCES.R223_26] },
      managementReport: 'unless_small',
      filing: { required: filingRequired('SARL', asOf), sources: [SOURCES.L232_22] },
      filingWorthApproval: {
        condition:
          "Quand l'associé unique est le seul gérant, le dépôt au greffe de l'inventaire et des comptes annuels signés dans le délai d'approbation vaut approbation, sans inscrire le récépissé au registre. La décision d'affectation du résultat reste à déposer.",
        sources: [SOURCES.L223_31, SOURCES.L232_22],
      },
      attendanceSheet: eurl().attendanceSheet,
      regulatedAgreements: { article: 'L. 223-19', sources: [SOURCES.L223_19] },
      sources: [SOURCES.L223_31],
    }),
    SAS: () => ({
      form: 'SAS',
      formLabel: 'Société par actions simplifiée',
      sole: false,
      officerTitle: { singular: 'président', plural: 'présidents' },
      holderWord: SARL_HOLDERS,
      ...pickBody(decidingBodyOf('SAS', closing, 'associates_collectively')),
      decisionModes: collectiveModes('SAS', asOf),
      convocation: {
        minDays: null,
        how: 'Dans les formes et délais prévus par les statuts.',
        sources: [SOURCES.L227_9],
      },
      register: { text: 'Registre des décisions collectives prévu par les statuts.', sources: [SOURCES.L227_9] },
      managementReport: 'unless_small',
      filing: { required: filingRequired('SA', asOf), sources: [SOURCES.L232_23] },
      filingWorthApproval: null,
      attendanceSheet: 'meeting_only',
      regulatedAgreements: { article: 'L. 227-10', sources: [SOURCES.L227_10] },
      sources: [SOURCES.L227_9, SOURCES.L227_1],
    }),
    SASU: () => ({
      form: 'SASU',
      formLabel: 'Société par actions simplifiée unipersonnelle',
      sole: true,
      officerTitle: { singular: 'président', plural: 'présidents' },
      holderWord: SARL_HOLDERS,
      ...pickBody(decidingBodyOf('SASU', closing, 'sole_associate')),
      decisionModes: soleDecision('SAS', asOf).decisionModes,
      convocation: null,
      // The associé unique records his decisions in a register (L227-9, al. 3: accountsApprovalRegime, sasDecisionFormAllowed)
      register: {
        text: (decidingBodyOf('SASU', closing, 'sole_associate').decisionsRegister ?? soleDecision('SAS', asOf).register) ? "Registre des décisions de l'associé unique." : 'Registre prévu par les statuts.',
        sources: [SOURCES.L227_9],
      },
      managementReport: 'unless_small',
      filing: { required: filingRequired('SA', asOf), sources: [SOURCES.L232_23] },
      filingWorthApproval: {
        condition:
          "Quand l'associé unique, personne physique, est le président, le dépôt au greffe de l'inventaire et des comptes annuels signés dans le délai d'approbation vaut approbation, sans inscrire le récépissé au registre. La décision d'affectation du résultat reste à déposer.",
        sources: [SOURCES.L227_9, SOURCES.L232_23],
      },
      attendanceSheet: 'none',
      regulatedAgreements: { article: 'L. 227-10', sources: [SOURCES.L227_10] },
      sources: [SOURCES.L227_9],
    }),
    SA: () => ({
      form: 'SA',
      formLabel: 'Société anonyme',
      sole: false,
      officerTitle: { singular: "président du conseil d'administration", plural: "présidents du conseil d'administration" },
      holderWord: SA_HOLDERS,
      ...pickBody(decidingBodyOf('SA', closing, 'ordinary_general_meeting')),
      decisionModes: ['meeting'],
      convocation: convocationOf('SA', asOf),
      register: { text: sa().registerText, sources: [SOURCES.R225_106] },
      managementReport: 'unless_small',
      filing: { required: filingRequired('SA', asOf), sources: [SOURCES.L232_23] },
      filingWorthApproval: null,
      attendanceSheet: sa().attendanceSheet,
      regulatedAgreements: { article: 'L. 225-38', sources: [SOURCES.L225_38] },
      sources: [SOURCES.L225_100, SOURCES.L225_98],
    }),
    SCI: () => ({
      form: 'SCI',
      formLabel: 'Société civile immobilière',
      sole: false,
      officerTitle: { singular: 'gérant', plural: 'cogérants' },
      holderWord: SARL_HOLDERS,
      // LAW-MISSING: the deciding body and the majority of a société civile (C. civ. 1852, 1853), accountsApprovalRegime covers the commercial forms only
      decidingBody: "l'assemblée des associés",
      decisionModes: collectiveModes('SCI', asOf),
      majority: 'statutes',
      // LAW-MISSING: SCI convocation by registered letter fifteen days before with the agenda, décret n° 78-704 art. 40 and 41
      convocation: {
        minDays: 15,
        how: "Lettre recommandée au moins quinze jours avant l'assemblée, avec l'ordre du jour ; le texte des résolutions et les documents sont adressés dans le même délai.",
        sources: [SOURCES.D78_704],
      },
      register: { text: 'Registre des procès-verbaux des décisions des associés.', sources: [SOURCES.D78_704] },
      managementReport: civilManagementReport(asOf),
      // A société civile files no accounts: L232-21 to L232-23 name the commercial forms only
      filing: { required: false, sources: [] },
      filingWorthApproval: null,
      attendanceSheet: 'meeting_only',
      regulatedAgreements: null,
      sources: [SOURCES.CIV_1856, SOURCES.CIV_1852, SOURCES.CIV_1853],
    }),
  }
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
 * The approval regime of a company on the approval day (the meeting or
 * decision day, else today): the filing, the convocation delays and the
 * management report of a société civile are read on it. A SARL or SAS
 * whose recorded associés make an associé unique (soleAssociate of
 * @kledg/law, C. com. L223-1 and L227-1) is treated as unipersonnelle (EURL,
 * SASU): the sole partner rules apply (L223-31, L227-9), whatever the type
 * selected. SELARL reads as SARL and SELAS as SAS (loi n° 90-1258, Kledg's
 * reading: not in @kledg/law). Who decides is read on `closing`, the last
 * day of the fiscal year (accountsApprovalRegime); the approval day when absent.
 */
export function approvalRegime(legalType: string | null | undefined, asOf: string, holderCount?: number, closing: string = asOf): ApprovalRegime | null {
  const base = legalType ? FORM_OF[legalType] : undefined
  if (!base) return null
  let form = base
  if (holderCount !== undefined && holderCount > 0 && (form === 'SARL' || form === 'SAS')) {
    const sole = soleAssociate({ asOf, form, associates: holderCount })
    if (!sole.applicable) throw new Error(`No version of C. com. L223-1 / L227-1 held on ${asOf}`)
    if (sole.soleAssociate) form = form === 'SARL' ? 'EURL' : 'SASU'
  }
  return { ...regimes(asOf, closing)[form](), legalType: legalType as string }
}

/** The regime of a form on a day, for tests and documentation tables. */
export function regimeOf(form: ApprovalForm, asOf: string, closing: string = asOf): ApprovalRegime {
  return { ...regimes(asOf, closing)[form](), legalType: form }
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
