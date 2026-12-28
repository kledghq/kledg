/**
 * Who approves the annual accounts and how, for each legal form Kledg
 * supports; by when is @kledg/law (`approvalDeadlineLaw`, pack.ts). Pure: no database, no clock. Every rule cites its text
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

import * as Ccom_l223_1 from '@kledg/law/Ccom_l223_1'
import * as Ccom_l223_27 from '@kledg/law/Ccom_l223_27'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l227_1 from '@kledg/law/Ccom_l227_1'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import * as Ccom_l232_23 from '@kledg/law/Ccom_l232_23'
import * as Ccom_r221_3 from '@kledg/law/Ccom_r221_3'
import * as Ccom_r223_18 from '@kledg/law/Ccom_r223_18'
import * as Ccom_r223_20 from '@kledg/law/Ccom_r223_20'
import * as Ccom_r223_24 from '@kledg/law/Ccom_r223_24'
import * as Ccom_r223_26 from '@kledg/law/Ccom_r223_26'
import * as Ccom_r225_69 from '@kledg/law/Ccom_r225_69'
import * as Ccom_r225_95 from '@kledg/law/Ccom_r225_95'
import * as Ccom_r225_106 from '@kledg/law/Ccom_r225_106'
import * as Civil_1853 from '@kledg/law/Civil_1853'
import * as Civil_1856 from '@kledg/law/Civil_1856'
import * as Decret_78_704_40 from '@kledg/law/Decret_78_704_40'
import * as Decret_78_704_41 from '@kledg/law/Decret_78_704_41'
import { date, integer, isoDate, textInForce, UNIT } from '@kledg/law/valeurs'
import { APPROVAL_FORME, type ApprovalDeadlineForm } from './approval-deadline'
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
   * société civile (no article, `AucunArticle`). The deadline, and whether filing is due on the day,
   * come from @kledg/law (Ccom_l232_23.depotSelonLaForme, lib/deadlines/engine.ts); this
   * flag tells the screen which documents to show.
   */
  filing: { required: boolean; sources: LegalSource[] }
  /** Filing the signed accounts within the deadline is worth approval, under this condition: shown until the dirigeants are written in the approval; then pack.ts asks @kledg/law (Ccom_l223_31, Ccom_l227_9 `depotVautApprobation`) with the associé unique of the register and those dirigeants. */
  filingWorthApproval: { condition: string; sources: LegalSource[] } | null
  /** Attendance sheet: required (SA), useful in an assembly, none for a sole partner. */
  attendanceSheet: 'required' | 'meeting_only' | 'none'
  /** Agreements between the company and its officers or associés, and the text that governs them. */
  regulatedAgreements: { article: string; sources: LegalSource[] } | null
  /** Main sources of the approval itself. */
  sources: LegalSource[]
}

/**
 * Whether the approved accounts of the form are filed with the greffe, read
 * on the approval day (the deadline itself is computed from that day,
 * lib/deadlines/engine.ts), from `Ccom_l232_23.depotSelonLaForme`: L232-21
 * (SNC), L232-22 (SARL), L232-23 (sociétés par actions). Two different
 * answers make it false or an error:
 * - the law names no article for the form (`AucunArticle`, a société
 *   civile: no text makes it file its accounts): no duty, false;
 * - the law names an article but holds no version of it on the day
 *   (`applicable` false): Kledg does not know the rule, it throws.
 */
function filingRequired(form: ApprovalDeadlineForm | 'SCI', asOf: string): boolean {
  const r = Ccom_l232_23.depotSelonLaForme({
    dateAppreciationIn: date(asOf),
    formeIn: form === 'SCI' ? Ccom_l232_10.FormeSociale.SocieteCivile(UNIT) : APPROVAL_FORME[form](),
    associesTousAResponsabiliteLimiteeIn: false,
    depotElectroniqueIn: false,
    titresAdmisAuxNegociationsIn: false,
    soumiseAuxInformationsDeDurabiliteIn: false,
  })
  // No article covers the form: the law imposes no filing
  if (r.article.tag === 'AucunArticle') return false
  if (!r.applicable) throw new Error(`Kledg ne connaît pas la règle de dépôt des comptes (C. com. art. L232-22 et L232-23) en vigueur le ${asOf}.`)
  return r.depotObligatoire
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
 * approval day when no meeting date is set): C. com. R223-20
 * (Ccom_r223_20.convocation), R225-69 (Ccom_r225_69.convocation), décret
 * 78-704 art. 40 (Decret_78_704_40.convocation); the documents sent before
 * it (Ccom_r223_18.documents, R223-18; Decret_78_704_41.documents, art. 41).
 * Unknown wording: no delay and a notice instead of the copy.
 */
function convocationOf(form: 'SARL' | 'SA' | 'SCI', asOf: string): NonNullable<ApprovalRegime['convocation']> {
  const d = date(asOf)
  if (form === 'SARL') {
    const call = Ccom_r223_20.convocation({ dateAppreciationIn: d, decesDuGerantUniqueIn: false })
    const docs = Ccom_r223_18.documents({ dateAppreciationIn: d, rapportDurabiliteIn: false })
    const sources = [SOURCES.R223_20, SOURCES.R223_18, SOURCES.L223_26]
    if (!call.applicable || !docs.applicable) return { minDays: null, how: unknownDelay('des articles R. 223-18 et R. 223-20 du Code de commerce', asOf), sources }
    const minDays = Number(call.delaiJours)
    const docDays = daysBetween(isoDate(docs.dernierJourDEnvoi), asOf)
    return {
      minDays,
      how: `Lettre recommandée au moins ${daysWord(minDays)} jours avant l'assemblée, avec l'ordre du jour (ou voie électronique si l'associé l'a accepté). Les comptes, le rapport de gestion et le texte des résolutions sont adressés aux associés ${daysWord(docDays)} jours au moins avant l'assemblée.`,
      sources,
    }
  }
  if (form === 'SA') {
    const first = Ccom_r225_69.convocation({ dateAppreciationIn: d, convocationSuivanteIn: false, offrePubliqueIn: false })
    const later = Ccom_r225_69.convocation({ dateAppreciationIn: d, convocationSuivanteIn: true, offrePubliqueIn: false })
    const sources = [SOURCES.R225_69]
    if (!first.applicable || !later.applicable) return { minDays: null, how: unknownDelay("de l'article R. 225-69 du Code de commerce", asOf), sources }
    const minDays = Number(first.delaiJours)
    return {
      minDays,
      how: `Avis dans un journal d'annonces légales, ou lettre simple, recommandée ou courrier électronique quand toutes les actions sont nominatives, au moins ${daysWord(minDays)} jours avant l'assemblée sur première convocation (${daysWord(Number(later.delaiJours))} jours sur convocation suivante).`,
      sources,
    }
  }
  const call = Decret_78_704_40.convocation({ dateAppreciationIn: d })
  const docs = Decret_78_704_41.documents({ dateAppreciationIn: d, redditionDeCompteIn: true })
  const sources = [SOURCES.D78_704]
  if (!call.applicable || !docs.applicable) return { minDays: null, how: unknownDelay('des articles 40 et 41 du décret n° 78-704 du 3 juillet 1978', asOf), sources }
  const minDays = Number(call.delaiJours)
  const docDays = daysBetween(isoDate(docs.dernierJourDEnvoi), asOf)
  return {
    minDays,
    how: `Lettre recommandée au moins ${daysWord(minDays)} jours avant l'assemblée, avec l'ordre du jour ; le texte des résolutions et les documents sont adressés ${docDays === minDays ? 'dans le même délai' : `${daysWord(docDays)} jours au moins avant l'assemblée`}.`,
    sources,
  }
}

/**
 * Société civile: a written overall report whenever the gérants account for
 * their management (C. civ. 1856, Civil_1856.redditionDeCompte). Kledg
 * does not hold the day of the previous account: the call reads only
 * rapportEcritRequis, which the text does not tie to that day (the approval
 * day is passed for it). Unknown wording: the size rules apply.
 */
function civilManagementReport(asOf: string): ApprovalRegime['managementReport'] {
  const law = Civil_1856.redditionDeCompte({ dateAppreciationIn: date(asOf), derniereRedditionIn: date(asOf) })
  return law.applicable && law.rapportEcritRequis ? 'always' : 'unless_small'
}

/** The version of `module` in force on `asOf`, or an error naming the text Kledg does not hold for that day. */
function heldOn(module: Parameters<typeof textInForce>[0], text: string, asOf: string): void {
  if (!textInForce(module, asOf)) throw new Error(`Kledg ne connaît pas la rédaction ${text} en vigueur le ${asOf}.`)
}

/**
 * How the decision is recorded: the special register of the minutes of a
 * SARL (Ccom_r223_24.procesVerbal, Ccom_r221_3.registre) or an SA
 * (Ccom_r225_106.procesVerbal), the register of the associé unique of an
 * EURL (Ccom_r223_26.registre); whether it is coté et paraphé; the
 * attendance sheet the SA requires (Ccom_r225_95.feuilleDePresence), useful
 * only in an assembly otherwise.
 */
function recordsOf(form: 'SARL' | 'EURL' | 'SA', asOf: string): Pick<ApprovalRegime, 'attendanceSheet'> & { registerText: string } {
  const d = date(asOf)
  const held =
    form === 'SARL' ? textInForce(Ccom_r223_24, asOf) && textInForce(Ccom_r221_3, asOf) : form === 'EURL' ? textInForce(Ccom_r223_26, asOf) : textInForce(Ccom_r225_106, asOf) && textInForce(Ccom_r225_95, asOf)
  // R221-3, R223-24, R223-26 and R225-106 from 2019, R225-95 from 2018-03-03: before, a notice instead of the register
  if (!held) {
    const articles = form === 'SARL' ? 'des articles R. 221-3 et R. 223-24 du Code de commerce' : form === 'EURL' ? "de l'article R. 223-26 du Code de commerce" : 'des articles R. 225-95 et R. 225-106 du Code de commerce'
    // PRODUCT: the attendance sheet of each form when the articles are not held (an assembly of a SARL, none for an EURL, the sheet of an SA)
    return { registerText: `Kledg ne connaît pas la rédaction ${articles} en vigueur le ${asOf}\u00a0: vérifiez la tenue du registre.`, attendanceSheet: form === 'SARL' ? 'meeting_only' : form === 'EURL' ? 'none' : 'required' }
  }
  if (form === 'EURL') {
    const numbered = Ccom_r223_26.registre({ dateAppreciationIn: d }).coteEtParaphe ? ', coté et paraphé' : ''
    return { registerText: `Registre des décisions de l'associé unique${numbered}, tenu au siège.`, attendanceSheet: 'none' }
  }
  if (form === 'SARL') {
    const numbered = Ccom_r223_24.procesVerbal({ dateAppreciationIn: d, consultationEcriteIn: false }).registreDeLArticleR221_3 && Ccom_r221_3.registre({ dateAppreciationIn: d }).registreSpecialCoteEtParaphe
    return { registerText: `Registre des procès-verbaux des décisions des associés${numbered ? ', coté et paraphé' : ''}, tenu au siège.`, attendanceSheet: 'meeting_only' }
  }
  // R225-106 is silent on the numbering: the register of the SA is not said coté et paraphé
  const sheet = Ccom_r225_95.feuilleDePresence({ dateAppreciationIn: d, exclusivementADistanceIn: false })
  return { registerText: 'Registre spécial des procès-verbaux des assemblées, tenu au siège.', attendanceSheet: sheet.feuilleRequise ? 'required' : 'meeting_only' }
}

/**
 * The decision modes the law allows a form, the statuts allowing them (they
 * may narrow them): a SARL meets, or consults in writing when L223-27 allows
 * it for the accounts (Ccom_l223_27.consultationEcrite); the associés of an
 * SAS decide in the forms of their statuts (Ccom_l227_9.formeDeDecision,
 * L227-9, al. 1); a société civile may consult in writing when its statuts
 * provide it (Civil_1853.consultationEcrite).
 */
function collectiveModes(form: 'SARL' | 'SAS' | 'SCI', asOf: string): DecisionMode[] {
  const d = date(asOf)
  const allowed =
    form === 'SARL'
      ? textInForce(Ccom_l223_27, asOf) ? Ccom_l223_27.consultationEcrite({ dateAppreciationIn: d, statutsLeStipulentIn: true, approbationDesComptesIn: true }).permise : null
      : form === 'SAS'
        ? textInForce(Ccom_l227_9, asOf) ? Ccom_l227_9.formeDeDecision({ dateAppreciationIn: d, associeUniqueIn: false, formePrevueParLesStatutsIn: true }).formePermise : null
        : textInForce(Civil_1853, asOf) ? Civil_1853.consultationEcrite({ dateAppreciationIn: d, statutsLaPrevoientIn: true }).permise : null
  // PRODUCT: before 2000-09-21, when the Code de commerce takes over from loi n° 66-537 (the first versions of L223-27 and L227-9 held), Kledg's default: a SARL never approved its accounts in writing (as pack.ts reads it), a SAS may when the statuts say so
  // LAW-MISSING: no text before C. civ. 1853 in the wording of loi n° 78-9 (1978-07-01) lets a société civile consult its associés in writing: Kledg lets it when the statuts say so
  const written = allowed ?? form !== 'SARL'
  return written ? ['meeting', 'written'] : ['meeting']
}

/** Whether the company has an associé unique who exercises the powers of the associés: C. com. L223-1 (Ccom_l223_1) or L227-1 (Ccom_l227_1). */
function soleAssociateOf(form: 'SARL' | 'SAS', asOf: string, associates: number) {
  if (!Number.isSafeInteger(associates) || associates < 0) throw new RangeError(`associates must be a whole number, got ${associates}`)
  const args = { dateAppreciationIn: date(asOf), nombreDAssociesIn: integer(associates, 'associates') }
  const r = form === 'SARL' ? Ccom_l223_1.associeUnique(args) : Ccom_l227_1.associeUnique(args)
  return r.applicable ? r : null
}

/**
 * The associé unique of an EURL or a SASU decides alone (C. com. L223-1 and
 * L227-1, Ccom_l223_1.associeUnique, Ccom_l227_1.associeUnique: it exercises
 * the powers of the associés); a SASU's associé records the decision in a
 * register (L227-9, al. 3, Ccom_l227_9.formeDeDecision).
 */
function soleDecision(form: 'SARL' | 'SAS', asOf: string): { decisionModes: DecisionMode[]; register: boolean } {
  const sole = soleAssociateOf(form, asOf, 1)
  if (sole === null) throw new Error(`Kledg ne connaît pas la rédaction ${form === 'SARL' ? "de l'article L. 223-1 du Code de commerce" : "de l'article L. 227-1 du Code de commerce"} en vigueur le ${asOf}.`)
  if (!sole.pouvoirsExercesParLAssocieUnique) throw new Error(`Kledg ne sait pas qui approuve les comptes d'une société à associé unique le ${asOf}.`)
  if (form === 'SARL') return { decisionModes: ['sole'], register: true }
  heldOn(Ccom_l227_9, "de l'article L. 227-9 du Code de commerce", asOf)
  const sas = Ccom_l227_9.formeDeDecision({ dateAppreciationIn: date(asOf), associeUniqueIn: true, formePrevueParLesStatutsIn: false })
  return { decisionModes: sas.formePermise ? ['sole'] : [], register: sas.registreDeLAssocieUnique }
}

const SARL_HOLDERS = { singular: 'associé', plural: 'associés' }

const pickBody = (body: ReturnType<typeof decidingBodyOf>): Pick<ApprovalRegime, 'decidingBody' | 'majority'> => ({ decidingBody: body.decidingBody, majority: body.majority })
const SA_HOLDERS = { singular: 'actionnaire', plural: 'actionnaires' }

/** sole_associate: the associé unique; associates_collectively: the associés in the forms of the statuts (SAS); associates_meeting: the associés réunis en assemblée (SARL); ordinary_general_meeting: the assemblée générale ordinaire (SA). */
type ApprovalBody = 'sole_associate' | 'associates_collectively' | 'associates_meeting' | 'ordinary_general_meeting'

/** Who approves, as the documents write it, by the deciding body. */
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

/** The approval body of `Ccom_l227_9.approbationSelonLaForme`. */
const BODY_OF: Record<Ccom_l227_9.OrganeDApprobation['tag'], ApprovalBody | null> = {
  AucunOrgane: null,
  AssembleeDesAssocies: 'associates_meeting',
  AssocieUniqueDeLaSociete: 'sole_associate',
  AssembleeGeneraleOrdinaire: 'ordinary_general_meeting',
  CollectiviteDesAssociesSelonLesStatuts: 'associates_collectively',
}

/** Who approves the accounts of the form on the closing day (`Ccom_l227_9.approbationSelonLaForme`; `fallback` before the first version held), and whether its decisions go in a register (L223-31, L227-9 `regimeApprobation`). */
function decidingBodyOf(form: 'SARL' | 'EURL' | 'SA' | 'SAS' | 'SASU', closing: string, fallback: ApprovalBody): { decidingBody: string; majority: MajorityRule; decisionsRegister: boolean | null } {
  const d = { dateAppreciationIn: date(closing) }
  const sole = form === 'EURL' || form === 'SASU'
  const r = Ccom_l227_9.approbationSelonLaForme({ ...d, formeIn: APPROVAL_FORME[form](), associeUniqueIn: sole })
  const found = r.applicable ? BODY_OF[r.organe.tag] : null
  const register =
    found === null ? null
    : r.article.tag === 'ArticleL223_31' ? Ccom_l223_31.regimeApprobation(d).registreDesDecisions
    : r.article.tag === 'ArticleL227_9' ? Ccom_l227_9.regimeApprobation({ ...d, associeUniqueIn: sole }).registreDesDecisions
    : false
  // PRODUCT: before 2000-09-21, when the Code de commerce takes over from loi n° 66-537 (the first versions of L223-26, L223-31, L225-100 and L227-9 held), Kledg's default deciding body
  const body = found ?? fallback
  return { decidingBody: DECIDING_BODY[body], majority: MAJORITY_OF[body], decisionsRegister: register }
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
      filing: { required: filingRequired('EURL', asOf), sources: [SOURCES.L232_22] },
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
      filing: { required: filingRequired('SAS', asOf), sources: [SOURCES.L232_23] },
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
      // The associé unique records his decisions in a register (L227-9, al. 3: Ccom_l227_9.regimeApprobation, formeDeDecision)
      register: {
        text: (decidingBodyOf('SASU', closing, 'sole_associate').decisionsRegister ?? soleDecision('SAS', asOf).register) ? "Registre des décisions de l'associé unique." : 'Registre prévu par les statuts.',
        sources: [SOURCES.L227_9],
      },
      managementReport: 'unless_small',
      filing: { required: filingRequired('SASU', asOf), sources: [SOURCES.L232_23] },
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
      // LABELS: the deciding body of a société civile (C. civ. 1852); the majority is the one of the statuts, unanimity when they fix none (Civil_1852.decisionCollective)
      decidingBody: "l'assemblée des associés",
      decisionModes: collectiveModes('SCI', asOf),
      majority: 'statutes',
      convocation: convocationOf('SCI', asOf),
      register: { text: 'Registre des procès-verbaux des décisions des associés.', sources: [SOURCES.D78_704] },
      managementReport: civilManagementReport(asOf),
      // A société civile files no accounts: Ccom_l232_23.depotSelonLaForme names no article for it (L232-21 to L232-23 cover the commercial forms only)
      filing: { required: filingRequired('SCI', asOf), sources: [] },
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
 * whose recorded associés make an associé unique (C. com. L223-1 and
 * L227-1, Ccom_l223_1.associeUnique, Ccom_l227_1.associeUnique) is treated as unipersonnelle (EURL,
 * SASU): the sole partner rules apply (L223-31, L227-9), whatever the type
 * selected. SELARL reads as SARL and SELAS as SAS (loi n° 90-1258, Kledg's
 * reading: not in @kledg/law). Who decides is read on `closing`, the last
 * day of the fiscal year (decidingBodyOf); the approval day when absent.
 */
export function approvalRegime(legalType: string | null | undefined, asOf: string, holderCount?: number, closing: string = asOf): ApprovalRegime | null {
  const base = legalType ? FORM_OF[legalType] : undefined
  if (!base) return null
  let form = base
  if (holderCount !== undefined && holderCount > 0 && (form === 'SARL' || form === 'SAS')) {
    const sole = soleAssociateOf(form, asOf, holderCount)
    if (sole === null) throw new Error(`No version of C. com. L223-1 / L227-1 held on ${asOf}`)
    if (sole.associeUnique) form = form === 'SARL' ? 'EURL' : 'SASU'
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
