/**
 * The approval pack of one fiscal year: from the books and the company
 * record (ApprovalContext) and what the user entered (ApprovalDetails),
 * everything the screen and the documents need: the legal regime, the
 * proposed allocation of the result, the resolutions with their outcome,
 * the deadlines, which documents are required and what each still misses,
 * the size category and its consequences, and the filing checklist.
 *
 * Pure: no database, no clock (the day is in the context). Rules and their
 * sources are in legal-regime.ts, votes.ts, size.ts; the allocation is the
 * one Kledg books (lib/accounting/result-allocation/compute.ts, C. com.
 * L232-10 and L232-11).
 *
 * Nothing is invented: a value the law requires and Kledg does not hold is
 * listed in `missing` for the document that needs it, and that document is
 * not generated until the user gives it.
 */

import * as Ccom_l123_16 from '@kledg/law/Ccom_l123_16'
import * as Ccom_l223_27 from '@kledg/law/Ccom_l223_27'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l225_37 from '@kledg/law/Ccom_l225_37'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import * as Ccom_l232_1 from '@kledg/law/Ccom_l232_1'
import * as Ccom_l232_25 from '@kledg/law/Ccom_l232_25'
import * as Ccom_r223_20 from '@kledg/law/Ccom_r223_20'
import * as Ccom_r223_22 from '@kledg/law/Ccom_r223_22'
import * as Ccom_r223_36 from '@kledg/law/Ccom_r223_36'
import * as Ccom_r225_69 from '@kledg/law/Ccom_r225_69'
import * as Ccom_r225_101 from '@kledg/law/Ccom_r225_101'
import * as Ccom_r225_166 from '@kledg/law/Ccom_r225_166'
import * as Civil_1853 from '@kledg/law/Civil_1853'
import * as Decret_78_704_40 from '@kledg/law/Decret_78_704_40'
import * as Cgi_158 from '@kledg/law/Cgi_158'
import { date, integer, isoDate, textInForce, UNIT, int, money } from '@kledg/law/valeurs'
import * as Cgi206 from '@kledg/law/Cgi_206'
import * as Cgi243Bis from '@kledg/law/Cgi_243_bis'
import { bpOf } from '@/lib/law/numbers'
import { addMonthsEom, approvalDeadlineOf, filingDeadlineOf } from '@/lib/deadlines/engine'
import {
  legalReserveApplies,
  planAllocation,
  type AllocationBalances,
  type AllocationPlan,
} from '@/lib/accounting/result-allocation/compute'
import { addIsoDays } from '@/lib/utils/date'
import { approvalRegime, decisionTitle, defaultDecisionMode, unsupportedReason, type ApprovalRegime, type DecisionMode } from './legal-regime'
import type { ApprovalDetails, AttendanceStatus, ConfidentialityOption, ResolutionId } from './schemas'
import { equityBelowHalfCapital, type EquityAlert } from './equity'
import { fiscalYearMonths, mediumCategoryExists, proposeCategory, SIZE_LABELS, type SizeCategory } from './size'
import { SOURCES, sourcesOn, type LegalSource, type SourceDayKind } from './sources'
import { eur } from './documents/model'
import { paymentDelaysLaw as paymentDelaysLawOf, paymentDelaysTables, type DelayInvoice, type PaymentDelays } from '@/lib/late-payments/payment-delays'
import { accountsFilingSanction } from '@/lib/late-obligations/law'
import { textSource } from '@/lib/law/text-source'
import type { ApprovalDeadlineForm } from './approval-deadline'
import { stakeMention, stakeOutcome, type StakeOutcome } from './stakes'
import { auditorObligation, controlledLinks, type AuditorView, type ControlLink } from './auditor'
import { provisionalDocumentsOf, type ProvisionalDocumentsView } from './provisional-documents'
import { disclosureHolders, disclosureStakes, participationsDisclosureOf, type ParticipationsDisclosureView } from './participations-disclosure'
import { extraordinaryOutcome, voteOutcome, type VoteContext, type VoteOutcome } from './votes'

export interface ApprovalHolder {
  id: string
  name: string
  kind: 'PHYSICAL' | 'LEGAL'
  shares: number | null
}

/** What the books and the company record say, loaded by get-approval.service.ts. */
export interface ApprovalContext {
  today: string
  company: {
    name: string
    siren: string
    legalType: string | null
    shareCapitalCents: number | null
    /** Head office, one line; null when not recorded. */
    address: string | null
    /** Company.isHolding: its activity is managing participations (excluded from the micro option and the report exemption). */
    isHolding: boolean
    /** Company.corporateTaxRegime: normal or simplified means subject to IS; null when unknown. */
    corporateTaxRegime: string | null
    /** Deadline settings: accounts filed online by default. */
    accountsFiledOnline: boolean
    /** Company.foundationDate: the day the company was formed (L223-30); null or absent when not recorded. */
    foundedOn?: string | null
  }
  fiscalYear: { id: string; year: number; startDate: string; endDate: string; isClosed: boolean }
  /** The fiscal years of the company after this one, when Kledg holds them: closes of the equity deadlines (equity.ts). */
  followingYears?: Array<{ startDate: string; endDate: string }>
  holders: ApprovalHolder[]
  /** Company.totalShares; null when not recorded. */
  totalShares: number | null
  /** Balances for the allocation, the result of the year included (validated entries). */
  balances: AllocationBalances
  /** Figures of the year and the previous one for the size category, cents. */
  figures: {
    revenueCents: number
    totalAssetsCents: number
    /** `months`: length of the previous fiscal year (fiscalYearMonths), twelve when absent. */
    previous: { revenueCents: number; totalAssetsCents: number; months?: number } | null
    /** Gifts booked in the year (debits of 6238 and 6713), a hint for the mécénat item; absent when not read. */
    donationsCents?: number
    /** Debits of 261 and 266 in the year, opening entries excluded: stakes acquired, a hint for L233-6; absent when not read. */
    participationsAcquiredCents?: number
  }
  /** Validated entries only: drafts of the year, which may change the result. */
  draftEntries: number
  /** Capitaux propres at the close, classes 10 to 14 with the result of the year (equity.ts). */
  equityCents: number
  /** Invoices Kledg holds for the payment delays of the management report (lib/late-payments/load-payment-delays.service.ts); absent: not read. */
  delayInvoices?: { invoices: DelayInvoice[]; truncated: boolean } | null
  /**
   * What the payroll and the share register say for the commissaire aux comptes (auditor.ts) and the documents de
   * gestion prévisionnelle (provisional-documents.ts): the average headcount of the exercice and of the one before
   * (lib/annexe/headcount.ts, null when Kledg cannot tell), the employees at each closing, the companies the company
   * holds a share of and its holders that are companies; the closing of the next exercice when Kledg holds it.
   * Absent: not read (the headcount entered on the form is used).
   */
  companyFacts?: {
    averageHeadcount: number | null
    previousAverageHeadcount: number | null
    employeesAtClosing: number | null
    previousEmployeesAtClosing: number | null
    holdings: ControlLink[]
    corporateHolders: ControlLink[]
    nextFiscalYearEnd: string | null
  }
}

/** What the commissaire aux comptes of the exercice is read on: the figures of the books, the payroll, the registers (ApprovalContext). */
export type AuditorContext = Pick<ApprovalContext, 'figures' | 'companyFacts'> & { company: Pick<ApprovalContext['company'], 'legalType'>; fiscalYear: Pick<ApprovalContext['fiscalYear'], 'startDate' | 'endDate'> }

/**
 * The commissaire aux comptes of the exercice (C. com. L227-9-1, L821-43, L821-44, auditor.ts): figures of the books,
 * headcount of the payroll (else the one entered), the stakes entered and the answers of the approval form. Shared by
 * the pack and the company checks of the dashboard, which compute only this (get-approval.service.ts loadAuditorObligation).
 */
export function auditorOf(context: AuditorContext, details: Pick<ApprovalDetails, 'size' | 'stakesTaken' | 'auditorFacts' | 'hasAuditor' | 'auditorName'>): AuditorView | null {
  const facts = context.companyFacts
  return auditorObligation({
    legalType: context.company.legalType,
    fiscalYear: context.fiscalYear,
    figures: { balanceSheetTotalCents: context.figures.totalAssetsCents, turnoverCents: context.figures.revenueCents, averageHeadcount: facts?.averageHeadcount ?? details.size.employees },
    previous: context.figures.previous ? { balanceSheetTotalCents: context.figures.previous.totalAssetsCents, turnoverCents: context.figures.previous.revenueCents, averageHeadcount: facts?.previousAverageHeadcount ?? null } : null,
    holdings: [...(facts?.holdings ?? []), ...details.stakesTaken.filter((s) => s.company).map((s) => ({ name: s.company as string, ownershipBp: Math.round(s.closingPercent * 100) }))],
    corporateHolders: facts?.corporateHolders ?? [],
    groupFigures: details.auditorFacts.groupFigures,
    groupHeadRequired: details.auditorFacts.groupHeadRequired,
    associatesRequest: details.auditorFacts.associatesRequest,
    hasAuditor: details.hasAuditor ?? null,
    auditorName: details.auditorName ?? null,
  })
}

/** 'annexe' is added by get-approval.service.ts from lib/annexe (it reads the books, the pack is pure). */
export const DOCUMENT_IDS = ['convocation', 'management-report', 'decision', 'attendance', 'confidentiality', 'annexe', 'equity-notice', 'filing-pack', 'filing-checklist'] as const
export type DocumentId = (typeof DOCUMENT_IDS)[number]

export interface PackDocument {
  id: DocumentId
  title: string
  /** Required by law in this situation (false: useful or optional). */
  required: boolean
  /** Why it is needed, with its source. */
  reason: string
  sources: LegalSource[]
  /** What the user must still give before it can be generated, in French. */
  missing: string[]
}

export interface PackResolution {
  id: ResolutionId
  title: string
  outcome: VoteOutcome
}

export interface ChecklistItem {
  text: string
  sources: LegalSource[]
}

export interface ConfidentialityChoice {
  value: ConfidentialityOption
  label: string
  available: boolean
  reason: string | null
}

export interface ApprovalPack {
  regime: ApprovalRegime | null
  unsupported: string | null
  decisionMode: DecisionMode | null
  decisionTitle: string | null
  holders: Array<ApprovalHolder & { status: AttendanceStatus | null; proxy: string | null; votes: number }>
  /**
   * SA meeting: the scrutateurs the bureau needs (C. com. R225-101), at most
   * two, and the shareholders present or represented with the most votes,
   * proposed to the user (they must accept). Empty for other forms.
   */
  tellers: { needed: number; suggested: string[] }
  totalVotes: number
  presentVotes: number
  plan: AllocationPlan
  resultCents: number
  /**
   * Dividends of the three previous years are recalled in the report and the
   * allocation resolution (CGI art. 243 bis, LEGIARTI000006304154). The
   * article names "les assemblées générales d'associés ou d'actionnaires"
   * without a condition on the tax regime, and the doctrine held by
   * @kledg/law (BOI-RPPM-RCM-20-10-30-30, BOI-CF-INF-20-10-20 § 250) adds
   * none: every company whose associés decide on the result.
   */
  priorDividendsRequired: boolean
  /**
   * The company is subject to corporate tax: its distributions may be
   * eligible to the 40 % allowance (CGI art. 158, 3, 2°: "distribués par les
   * sociétés passibles de l'impôt sur les sociétés"), so the split is asked;
   * and it approves the expenses of CGI art. 39, 4 (art. 223 quater:
   * "sociétés et personnes morales passibles de l'impôt sur les sociétés").
   */
  subjectToCorporateTax: boolean
  /** The recall is split by category of shares or parts (CGI art. 243 bis): the company has several. */
  priorDividendsByCategory: boolean
  size: {
    proposed: SizeCategory
    certain: boolean
    confirmed: SizeCategory | null
    label: string | null
  }
  managementReport: {
    required: boolean | null
    produced: boolean
    reason: string
    sources: LegalSource[]
    /** The mécénat item applies: report drawn up from 2027-01-01 (L232-1 II 5° bis). */
    patronage: boolean
    /** The key performance indicators item applies (L232-1 II 4°). */
    keyIndicators: boolean
    /** The financial instruments and risks item applies (L232-1 II 6°). */
    financialInstruments: boolean
    /** The intangible resources item applies: large company (L232-1 II 7°). */
    intangibleResources: boolean
    /**
     * Stakes entered (details.stakesTaken), in the same order: the fractions of
     * L233-6 each crossed during the year and the mention the report carries
     * (null: none required).
     */
    stakes: Array<StakeOutcome & { company: string | null; mention: string | null }>
    /**
     * The tables of the payment delays of suppliers and customers (C. com. L441-14, D441-6, I), from the invoices Kledg
     * holds, when the report gives them (accounts certified); `auditorAttestation`: the auditor attests their sincerity.
     */
    paymentDelays: (PaymentDelays & { auditorAttestation: boolean; sources: LegalSource[] }) | null
    /**
     * C. com. L233-6, L233-13, L233-15 (Ccom_l233_15.tableau, Ccom_l233_13.detenteur, Ccom_l233_6.priseDeParticipation of @kledg/law): the stakes to mention, the holders of
     * the capital the report names, whether the annexe carries the table of subsidiaries and participations.
     */
    disclosure: ParticipationsDisclosureView | null
  }
  /** Commissaire aux comptes of a SAS or SASU (Ccom_l227_9_1.designation, Ccom_l821_43.designationGroupe, Ccom_l823_2_2.designationGroupe of @kledg/law); null for the other forms. */
  auditor: AuditorView | null
  /** Documents de gestion prévisionnelle of the next exercice (Ccom_r232_2.assujettissement, Ccom_l232_2.documents, Ccom_r232_3.delais of @kledg/law); null when no rule is held. */
  provisionalDocuments: ProvisionalDocumentsView | null
  confidentiality: { choices: ConfidentialityChoice[]; chosen: ConfidentialityOption }
  resolutions: PackResolution[]
  deadlines: {
    /** Last day to approve (null: per statuts or no legal deadline). */
    approval: string | null
    approvalNote: string
    /** Last day to send the convocation, from the meeting date. */
    convocation: string | null
    /** Last day to file with the greffe (null: no filing). */
    filing: string | null
    filingBasis: 'approval' | 'deadline' | null
    sources: LegalSource[]
  }
  documents: PackDocument[]
  publication: { required: boolean; items: ChecklistItem[]; notes: string[] }
  /** Equity below half the share capital (C. com. L223-42, L225-248); null when not the case. */
  equityAlert: EquityAlert | null
  /** Things to look at, in French: they do not block the documents. */
  warnings: string[]
}

const ATTENDING: ReadonlySet<AttendanceStatus> = new Set(['present', 'represented', 'remote'])

/**
 * Day the management report is drawn up: signed with the convocation, else
 * the decision day; before they are known, the day after the closing at the
 * earliest (a report is written after the closing), or today.
 */
export function reportDayOf(context: Pick<ApprovalContext, 'today' | 'fiscalYear'>, details: ApprovalDetails): string {
  const known = details.meeting.convocationDate ?? details.meeting.date
  if (known) return known
  const afterClosing = addIsoDays(context.fiscalYear.endDate, 1)
  return context.today > afterClosing ? context.today : afterClosing
}

/** The convening rule of each form with an assembly; none for a SAS (statuts). */
const CONVENING_FORM: Partial<Record<ApprovalRegime['form'], 'sarl' | 'sa' | 'civile'>> = { SARL: 'sarl', SA: 'sa', SCI: 'civile' }

/**
 * Last day to convene a meeting held on `meetingDate`, and the delay: C. com. R223-20 for a
 * SARL (Ccom_r223_20.convocation), R225-69 for an SA on first or later call
 * (Ccom_r225_69.convocation), décret 78-704 art. 40 for a société civile
 * (Decret_78_704_40.convocation); null before the first version held.
 */
// LAW-IN-KLEDG: the convening article of the form (C. com. R223-20 SARL, R225-69 SA, décret 78-704 art. 40 société civile)
function conveningOf(form: 'sarl' | 'sa' | 'civile', meetingDate: string, secondCall: boolean): { lastDay: string; minDays: number } | null {
  const d = date(meetingDate)
  if (form === 'sarl') {
    const r = Ccom_r223_20.convocation({ dateAppreciationIn: d, decesDuGerantUniqueIn: false })
    return r.applicable ? { lastDay: isoDate(r.dernierJourDEnvoi), minDays: Number(r.delaiJours) } : null
  }
  if (form === 'sa') {
    const r = Ccom_r225_69.convocation({ dateAppreciationIn: d, convocationSuivanteIn: secondCall, offrePubliqueIn: false })
    return r.applicable ? { lastDay: isoDate(r.dernierJourDeConvocation), minDays: Number(r.delaiJours) } : null
  }
  const r = Decret_78_704_40.convocation({ dateAppreciationIn: d })
  return r.applicable ? { lastDay: isoDate(r.dernierJourDEnvoi), minDays: Number(r.delaiJours) } : null
}

/** The size category as C. com. L123-16 names it (Ccom_l123_16.Categorie). */
const CATEGORIE: Record<SizeCategory, Ccom_l123_16.Categorie> = {
  micro: Ccom_l123_16.Categorie.Micro(UNIT),
  small: Ccom_l123_16.Categorie.Petite(UNIT),
  medium: Ccom_l123_16.Categorie.Moyenne(UNIT),
  large: Ccom_l123_16.Categorie.Grande(UNIT),
}

/** The items of L232-1 II and the exemption of IV on `asOf` (Ccom_l232_1.rapportDeGestion); null before the first version held. */
function managementReportLaw(asOf: string, category: SizeCategory, excludedEntity: boolean, holdsSecurities: boolean) {
  if (!textInForce(Ccom_l232_1, asOf)) return null
  const r = Ccom_l232_1.rapportDeGestion({ dateAppreciationIn: date(asOf), categorieIn: CATEGORIE[category], societeL123_16_2In: excludedEntity, gestionDeTitresIn: holdsSecurities })
  return {
    exempt: r.dispensee,
    items: {
      situationAndOutlook: r.situationEtEvolution,
      postClosingEvents: r.evenementsPosterieurs,
      researchAndDevelopment: r.rechercheEtDeveloppement,
      branches: r.succursales,
      debtAnalysis: r.analyseEndettement,
      keyIndicators: r.indicateursClefs,
      risks: r.risquesEtIncertitudes,
      patronage: r.mecenat,
      financialInstruments: r.instrumentsFinanciers,
      intangibleResources: r.ressourcesIncorporelles,
    },
  }
}

/** Publicity of the decision on equity below half the capital: C. com. R223-36 for a SARL (Ccom_r223_36.publicite), R225-166 for an SA or SAS (Ccom_r225_166.publicite); null before the first version held. */
// LAW-IN-KLEDG: the publicity article of the form (C. com. R223-36 SARL, R225-166 SA and SAS through L227-1)
function equityPublicity(form: 'SARL' | 'SA' | 'SAS', asOf: string): { legalNotice: boolean; filingAtGreffe: boolean; rcsRegistration: boolean; sources: LegalSource[] } | null {
  const input = { dateAppreciationIn: date(asOf), capitauxPropresInferieursALaMoitieIn: true }
  const r = form === 'SARL' ? Ccom_r223_36.publicite(input) : Ccom_r225_166.publicite(input)
  if (!r.applicable) return null
  const source = form === 'SARL' ? textSource('Code de commerce, art. R223-36', Ccom_r223_36, asOf) : textSource('Code de commerce, art. R225-166', Ccom_r225_166, asOf)
  return { legalNotice: r.annonceLegale, filingAtGreffe: r.depotAuGreffe, rcsRegistration: r.inscriptionAuRcs, sources: source ? [source] : [] }
}

/**
 * What a missing filing exposes to (accountsFilingSanction of lib/late-obligations/law.ts,
 * C. com. R247-3 and L123-5-1), read on `asOf`, the filing deadline.
 */
function filingSanctionNote(asOf: string): string {
  const first = accountsFilingSanction({ asOf, filingMissing: true })
  const again = accountsFilingSanction({ asOf, filingMissing: true, recidivism: true })
  if (!first.available || !again.available) return `Kledg ne connaît pas les sanctions du défaut de dépôt en vigueur le ${longDate(asOf)}\u00a0: vérifiez-les.`
  const fine = first.value.fifthClassContravention
    ? `de l'amende des contraventions de la cinquième classe (${eur(first.value.maximumFineCents)} au plus, ${eur(again.value.maximumFineCents)} en cas de récidive)`
    : `d'une amende de ${eur(first.value.maximumFineCents)} au plus`
  const injunction = first.value.injunctionPossible ? ' et peut donner lieu à une injonction de déposer sous astreinte' : ''
  return `Un défaut de dépôt est puni ${fine}${injunction} (${first.sources.map((source) => source.label).join(', ')}).`
}

/** Whether a SARL may approve its accounts by written consultation on `asOf`, the clause of the statuts given (C. com. L223-27, Ccom_l223_27.consultationEcrite); null before the first version held. */
function sarlWrittenAllowed(asOf: string, statutesAllowIt: boolean): boolean | null {
  if (!textInForce(Ccom_l223_27, asOf)) return null
  return Ccom_l223_27.consultationEcrite({ dateAppreciationIn: date(asOf), statutsLeStipulentIn: statutesAllowIt, approbationDesComptesIn: true }).permise
}

/** "30 juin 2026" from yyyy-mm-dd. */
export function longDate(iso: string): string {
  const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
  const day = Number(iso.slice(8, 10))
  return `${day === 1 ? '1er' : day} ${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
}

/** A small count in words ("trois"), digits beyond ten. */
function countWord(n: number): string {
  return ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'][n] ?? String(n)
}

/** A name compared without case, accents or extra spaces. */
const sameName = (a: string, b: string) => {
  const norm = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
  return norm(a) !== '' && norm(a) === norm(b)
}

/**
 * Whether filing the signed accounts is worth approval (EURL, SASU), with
 * its last day: @kledg/law `depotVautApprobation` (C. com. L223-31, L227-9),
 * read on the closing, with the facts Kledg holds: the associé unique of
 * the share register (a natural person or not) and the dirigeants written
 * in the approval (the associé among them, the only one for an EURL). When
 * the dirigeants are not written yet, the condition is the user's to check.
 * The filing day is not known before it happens: the day after the closing
 * stands for one within the deadline, which the note gives.
 */
function filingWorthApprovalNote(regime: ApprovalRegime, closing: string, context: Pick<ApprovalContext, 'holders'>, details: Pick<ApprovalDetails, 'officers'>): string {
  const condition = regime.filingWorthApproval?.condition ?? ''
  const filedOn = addIsoDays(closing, 1)
  const holder = context.holders.length === 1 ? context.holders[0] : null
  const officers = details.officers.map((o) => o.name?.trim() ?? '').filter((name) => name !== '')
  const known = holder !== null && officers.length > 0
  const holderIsOfficer = holder !== null && officers.some((name) => sameName(name, holder.name))
  // C. com. L223-31 (Ccom_l223_31.depotVautApprobation) and L227-9 (Ccom_l227_9.depotVautApprobation), read on the closing
  const filed = date(filedOn)
  const law =
    regime.form === 'EURL'
      ? textInForce(Ccom_l223_31, closing)
        ? Ccom_l223_31.depotVautApprobation({ dateAppreciationIn: date(closing), associeUniqueSeulGerantIn: known ? holderIsOfficer && officers.length === 1 : true, dateDepotIn: filed })
        : undefined
      : regime.form === 'SASU'
        ? textInForce(Ccom_l227_9, closing)
          ? Ccom_l227_9.depotVautApprobation({ dateAppreciationIn: date(closing), associeUniqueIn: true, associePersonnePhysiqueIn: known ? holder.kind === 'PHYSICAL' : true, associePresidentIn: known ? holderIsOfficer : true, dateDepotIn: filed })
          : undefined
        : null
  if (law === null) return condition
  if (law === undefined) return `${condition} Kledg ne connaît pas la rédaction du Code de commerce en vigueur à la clôture du ${longDate(closing)}\u00a0: vérifiez le délai de ce dépôt.`
  const deadline = `Délai de ce dépôt\u00a0: le ${longDate(isoDate(law.dateLimite))} au plus tard.`
  if (!known) return `${condition} ${deadline}`
  if (law.vautApprobation) {
    const who = regime.form === 'EURL' ? `${holder.name}, associé unique, est le seul gérant` : `${holder.name}, associé unique personne physique, est le président`
    return `${who}\u00a0: le dépôt au greffe de l'inventaire et des comptes annuels signés dans le délai d'approbation vaut approbation, sans inscrire le récépissé au registre. La décision d'affectation du résultat reste à déposer. ${deadline}`
  }
  const why =
    regime.form === 'EURL'
      ? "l'associé unique n'est pas le seul gérant"
      : holder.kind !== 'PHYSICAL'
        ? "l'associé unique n'est pas une personne physique"
        : "l'associé unique n'est pas le président"
  return `D'après les dirigeants indiqués, ${why}\u00a0: le dépôt des comptes ne vaut pas approbation, l'associé unique approuve les comptes par une décision inscrite au registre (${regime.filingWorthApproval?.sources.map((source) => source.label).join(', ') ?? ''}).`
}

/** The form of CGI art. 206 (@kledg/law `Cgi_206.assujettissementImpotSocietes`): EURL and SELARL are SARL, SASU and SELAS are SAS, an SCI a société civile. */
const TAX_FORM: Record<ApprovalRegime['form'], Cgi206.Forme> = {
  SARL: Cgi206.Forme.SocieteAResponsabiliteLimitee(UNIT),
  EURL: Cgi206.Forme.SocieteAResponsabiliteLimitee(UNIT),
  SAS: Cgi206.Forme.SocieteParActionsSimplifiee(UNIT),
  SASU: Cgi206.Forme.SocieteParActionsSimplifiee(UNIT),
  SA: Cgi206.Forme.SocieteAnonyme(UNIT),
  SCI: Cgi206.Forme.SocieteCivile(UNIT),
}

/**
 * Whether the company is at the IS: the regime recorded, else the rule of
 * its legal form on the closing day (CGI art. 206, 1 and 3, art. 8, 4°,
 * @kledg/law `Cgi_206.assujettissementImpotSocietes`): an EURL whose associé unique is a
 * natural person and a société civile are at the income tax unless they
 * opted. Null when Kledg holds no version of the article on that day.
 */
function isSubjectToCorporateTax(context: ApprovalContext, regime: ApprovalRegime): boolean | null {
  const r = context.company.corporateTaxRegime
  if (r === 'normal' || r === 'simplified') return true
  if (r !== null) return false
  const soleHolder = regime.sole && context.holders.length === 1 ? context.holders[0] : null
  const asOf = context.fiscalYear.endDate
  if (textInForce(Cgi206, asOf) === null) return null
  const law = Cgi206.assujettissementImpotSocietes({
    dateAppreciationIn: date(asOf),
    formeIn: TAX_FORM[regime.form],
    optionImpotSurLesSocietesIn: false,
    optionSocietesDePersonnesIn: false,
    associeUniquePersonnePhysiqueIn: soleHolder?.kind === 'PHYSICAL',
    activiteDesArticles34Et35In: false,
  })
  return law.assujettissement.tag === 'DePleinDroit'
}

/** The form of the approval and filing articles (approval-deadline.ts, lib/deadlines/engine.ts); null for a société civile. */
const DEADLINE_FORM: Record<ApprovalRegime['form'], ApprovalDeadlineForm | null> = { SARL: 'SARL', EURL: 'EURL', SAS: 'SAS', SASU: 'SASU', SA: 'SA', SCI: null }

const SIZE_CATEGORIES = Object.keys(SIZE_LABELS) as SizeCategory[]

/**
 * The options of L232-25 (Ccom_l232_25.confidentialite of @kledg/law on the filing
 * day) and, for a closed one, why: the fact without which the law would open
 * it (the category, an entity of L123-16-2, the management of securities,
 * a group within L233-16), each asked to the law with that fact changed.
 * Membership of a group not said yet: an option is open when the law opens
 * it whether or not the company belongs to one.
 */
function confidentialityChoices(category: SizeCategory | null, details: ApprovalDetails, context: ApprovalContext, filingDay: string): ConfidentialityChoice[] {
  type Facts = { category: SizeCategory; excludedEntity: boolean; holdsSecurities: boolean; groupMember: boolean }
  type Key = 'annualAccounts' | 'incomeStatement' | 'simplifiedPresentation'
  const choice = (value: ConfidentialityOption, label: string, why: string | null): ConfidentialityChoice => ({ value, label, available: why === null, reason: why })
  const held = textInForce(Ccom_l232_25, filingDay) !== null
  const ask = (facts: Facts): ({ applicable: true } & Record<Key, boolean>) | { applicable: false } => {
    if (!held) return { applicable: false }
    const r = Ccom_l232_25.confidentialite({ dateAppreciationIn: date(filingDay), categorieIn: CATEGORIE[facts.category], societeL123_16_2In: facts.excludedEntity, gestionDeTitresIn: facts.holdsSecurities, appartientAUnGroupeIn: facts.groupMember })
    return { applicable: true, annualAccounts: r.comptesAnnuelsNonPublics, incomeStatement: r.compteDeResultatNonPublic, simplifiedPresentation: r.presentationSimplifiee }
  }
  const unknown = `Kledg ne connaît pas la rédaction de l’article L. 232-25 du Code de commerce en vigueur le ${longDate(filingDay)}.`
  const closedByLaw = `L’article L. 232-25 du Code de commerce en vigueur le ${longDate(filingDay)} n’ouvre pas cette option à la société.`
  const reason = (key: Key): string | null => {
    if (category === null) return 'Indiquez la catégorie de la société.'
    const base = { category, excludedEntity: details.excludedEntity, holdsSecurities: context.company.isHolding }
    const memberships = details.groupMember == null ? [true, false] : [details.groupMember]
    const answers = memberships.map((groupMember) => ask({ ...base, groupMember }))
    if (answers.some((a) => !a.applicable)) return unknown
    const opens = (facts: Facts) => {
      const r = ask(facts)
      return r.applicable && r[key]
    }
    const facts: Facts = { ...base, groupMember: details.groupMember ?? false }
    if (answers.every((a) => a.applicable && a[key])) return null
    if (answers.some((a) => a.applicable && a[key])) return 'Indiquez si la société contrôle une autre société ou est contrôlée par une société (C. com. art. L. 233-16).'
    const categories = SIZE_CATEGORIES.filter((c) => opens({ ...facts, category: c }))
    if (categories.length > 0 && !categories.includes(category)) return `Réservé aux sociétés de catégorie ${categories.map((c) => SIZE_LABELS[c].toLowerCase()).join(' ou ')}.`
    if (facts.excludedEntity && opens({ ...facts, excludedEntity: false })) return 'Exclu pour les entités de l’article L. 123-16-2 du Code de commerce.'
    if (facts.holdsSecurities && opens({ ...facts, holdsSecurities: false })) return 'Exclu pour une société dont l’activité consiste à gérer des titres de participations ou des valeurs mobilières.'
    if (facts.groupMember && opens({ ...facts, groupMember: false })) {
      return 'Exclu pour une société qui contrôle une autre société ou qui est contrôlée par une société, groupe au sens de l’article L. 233-16 du Code de commerce.'
    }
    return closedByLaw
  }
  return [
    choice('none', 'Publication de tous les comptes', null),
    choice('full', 'Comptes annuels non publiés (micro-entreprise)', reason('annualAccounts')),
    choice('income_statement', 'Compte de résultat non publié (petite entreprise)', reason('incomeStatement')),
    choice('simplified', 'Bilan et annexe publiés sous forme simplifiée (moyenne entreprise)', reason('simplifiedPresentation')),
  ]
}

/**
 * Sources cited once each: a form's own articles often also govern its
 * register or its filing (L223-31, L227-9), and a citation shown twice in
 * the same parenthesis reads as a mistake.
 */
function uniqueSources(sources: readonly LegalSource[]): LegalSource[] {
  const seen = new Set<string>()
  return sources.filter((s) => (seen.has(s.label) ? false : (seen.add(s.label), true)))
}

/** The pack of a fiscal year. */
export function buildApprovalPack(context: ApprovalContext, details: ApprovalDetails): ApprovalPack {
  const holderCount = context.holders.length
  // The regime (filing, convocation delays) is read on the day of the decision, else today; who decides on the closing day
  const decisionDay = details.meeting.date ?? context.today
  const regime = approvalRegime(context.company.legalType, decisionDay, holderCount, context.fiscalYear.endDate)
  const unsupported = regime ? null : unsupportedReason(context.company.legalType)
  const warnings: string[] = []

  // L223-27 al. 1: until 13 September 2024 a SARL could not approve its accounts by written consultation
  // (loi n° 2024-537, art. 14, in force 14 September 2024); the day of the decision picks the wording
  // (Ccom_l223_27.consultationEcrite of @kledg/law; before the first version it holds, not allowed either).
  const writtenExcludedByLaw = regime?.form === 'SARL' && details.decisionMode === 'written' && sarlWrittenAllowed(decisionDay, true) !== true
  const mode: DecisionMode | null = regime
    ? regime.sole
      ? 'sole'
      : details.decisionMode && regime.decisionModes.includes(details.decisionMode) && !writtenExcludedByLaw
        ? details.decisionMode
        : defaultDecisionMode(regime)
    : null
  if (writtenExcludedByLaw) {
    warnings.push(
      "Jusqu'au 13 septembre 2024, l'approbation des comptes annuels d'une SARL ne pouvait pas se décider par consultation écrite (C. com. art. L. 223-27, rédaction alors en vigueur)\u00a0: la décision se prend en assemblée.",
    )
  }

  // Holders, attendance and votes (one vote per part or share).
  const attendance = new Map(details.attendance.map((a) => [a.shareholderId, a]))
  const holders = context.holders.map((h) => {
    const a = attendance.get(h.id)
    return { ...h, status: regime?.sole ? ('present' as const) : (a?.status ?? null), proxy: a?.proxy ?? null, votes: h.shares ?? 0 }
  })
  const sumShares = holders.reduce((s, h) => s + h.votes, 0)
  const totalVotes = context.totalShares && context.totalShares > 0 ? context.totalShares : sumShares
  // SARL: the associés taking part remotely are not deemed present when the assembly decides on the accounts,
  // whatever the statuts say (L223-27 al. 3, "hors les cas où l'assemblée délibère sur les opérations mentionnées
  // aux articles L. 232-1 et L. 233-16")
  // (Ccom_l223_27.participationADistance); before the first version @kledg/law holds, not counted either (the rule Kledg applied)
  const remoteCounted =
    regime?.form !== 'SARL' ||
    (textInForce(Ccom_l223_27, decisionDay) !== null && Ccom_l223_27.participationADistance({ dateAppreciationIn: date(decisionDay), statutsLePrevoientIn: true, deliberationSurLesComptesIn: true }).comptee)
  const counted = (status: AttendanceStatus | null) => status !== null && ATTENDING.has(status) && (status !== 'remote' || remoteCounted)
  const presentVotes = holders.filter((h) => counted(h.status)).reduce((s, h) => s + h.votes, 0)

  // Result and allocation, as Kledg books it (L232-10, L232-11).
  const allocationDay = details.meeting.date ?? context.today
  const plan = planAllocation(context.balances, details.allocation, {
    legalReserveRequired: legalReserveApplies(context.company.legalType, allocationDay),
    asOf: allocationDay,
  })
  const resultCents = context.balances.resultCents

  // Size category (L123-16, L230-1, D123-200): the average headcount of the exercice computed from the contracts of the
  // payroll (lib/annexe/headcount.ts, Securite_sociale_r130_1.effectifAnnuel and Securite_sociale_r130_1.partDuSalarie of @kledg/law), else the one entered.
  const employees = context.companyFacts?.averageHeadcount ?? details.size.employees
  const previousEmployees = context.companyFacts?.previousAverageHeadcount ?? employees
  // Thresholds of the opening day of the year, revenue brought to twelve months (L123-16 "sur une base annuelle")
  const proposal = proposeCategory(
    {
      totalAssetsCents: context.figures.totalAssetsCents,
      revenueCents: context.figures.revenueCents,
      employees,
      months: fiscalYearMonths(context.fiscalYear.startDate, context.fiscalYear.endDate),
    },
    context.figures.previous ? { ...context.figures.previous, employees: previousEmployees } : null,
    context.fiscalYear.startDate,
  )
  const category = details.size.category

  // Management report (L232-1 IV; C. civ. 1856). The wording is that of the day the report is drawn up: the day it is
  // sent with the convocation, else the day of the decision, else today.
  const reportDay = details.meeting.convocationDate ?? details.meeting.date ?? context.today
  let reportRequired: boolean | null = null
  let reportReason = ''
  let reportSources: LegalSource[] = []
  // L232-1 in the wording of the report day (Ccom_l232_1.rapportDeGestion of @kledg/law)
  const reportLaw = category !== null ? managementReportLaw(reportDay, category, details.excludedEntity, context.company.isHolding) : null
  if (regime?.managementReport === 'always') {
    reportRequired = true
    reportReason = 'Les gérants rendent compte de leur gestion au moins une fois par an par un rapport écrit sur l’activité, les bénéfices et les pertes.'
    reportSources = [SOURCES.CIV_1856]
  } else if (regime) {
    reportSources = [SOURCES.L232_1, SOURCES.L230_1, SOURCES.L123_16_2]
    if (category === null) {
      reportReason = 'Indiquez la catégorie de la société : les micro et petites entreprises commerciales sont dispensées du rapport de gestion.'
    } else if (reportLaw === null) {
      reportReason = `Kledg ne connaît pas la rédaction de l’article L. 232-1 du Code de commerce en vigueur le ${longDate(reportDay)}\u00a0: vérifiez si la société est dispensée du rapport de gestion.`
    } else if (!reportLaw.exempt && category === 'micro' && !details.excludedEntity && !context.company.isHolding) {
      // The wording in force from 1 January to 2 May 2025 exempted only the petites entreprises of L230-1
      reportRequired = true
      reportReason =
        'Micro-entreprise\u00a0: pour un rapport établi entre le 1er janvier et le 2 mai 2025, la dispense ne visait que les petites entreprises au sens de l’article L. 230-1 du Code de commerce, qui ne comprennent pas les micro-entreprises (art. L. 232-1, IV, rédaction alors en vigueur). La loi les dispense de nouveau depuis le 3 mai 2025.'
    } else if (reportLaw.exempt) {
      reportRequired = false
      reportReason = `${SIZE_LABELS[category]} : la société est dispensée du rapport de gestion.`
    } else {
      reportRequired = true
      reportReason =
        category === 'micro' || category === 'small'
          ? 'La dispense ne s’applique pas aux sociétés dont l’activité consiste à gérer des titres de participations ou des valeurs mobilières, ni aux entités de l’article L. 123-16-2.'
          : `${SIZE_LABELS[category]} : le rapport de gestion est obligatoire.`
    }
  }
  const reportProduced = reportRequired === true || details.managementReport.produce

  const equityAlert = equityBelowHalfCapital({
    form: regime?.form ?? null,
    capitalCents: context.company.shareCapitalCents ?? (context.balances.capitalCents > 0 ? context.balances.capitalCents : null),
    equityCents: context.equityCents,
    fiscalYear: context.fiscalYear,
    approvedOn: details.approvedOn ?? null,
    // Until the approval is recorded, the version of the articles is read on the planned decision day, or today
    expectedApprovalOn: details.meeting.date ?? (context.today > context.fiscalYear.endDate ? context.today : null),
    followingYears: context.followingYears,
    inSafeguardOrReceivership: details.safeguardProceedings,
    totalAssetsCents: context.figures.totalAssetsCents,
  })
  // Resolutions and their outcome.
  const voteContext: VoteContext = {
    totalVotes,
    presentVotes,
    secondCall: details.meeting.secondCall,
    statutoryRule: details.statutoryRule ?? null,
    sarlBefore2005: regime?.form === 'SARL' && details.sarlBefore2005,
    formedOn: context.company.foundedOn ?? null,
    decisionDay: details.meeting.date ?? null,
    statutesExcludeSecondConsultation: regime?.form === 'SARL' && details.statutesExcludeSecondConsultation,
    saStatutoryQuorumPercent: regime?.form === 'SA' ? details.saStatutoryQuorumPercent : null,
    saListed: regime?.form === 'SA' && details.saListed,
    // L225-96 al. 2 (SA) and L223-30 al. 3 (SARL under the 2005 rule) let the statuts set higher quorums
    extraordinaryStatutoryQuorum: regime?.form === 'SA' || (regime?.form === 'SARL' && !details.sarlBefore2005) ? details.extraordinaryStatutoryQuorum : null,
    totalHolders: holderCount,
    presentHolders: holders.filter((h) => counted(h.status)).length,
  }
  const resolutionIds: ResolutionId[] = ['approval']
  if (regime?.regulatedAgreements && !(regime.sole && details.regulatedAgreements !== 'some')) resolutionIds.push('agreements')
  resolutionIds.push('allocation')
  // Equity below half the capital: the associés decide on an early dissolution (C. com. L223-42, L225-248)
  const continuation = Boolean(equityAlert && regime && regime.form !== 'SCI')
  if (continuation) resolutionIds.push('continuation')
  resolutionIds.push('powers')
  const RESOLUTION_TITLES: Record<ResolutionId, string> = {
    approval: 'Approbation des comptes annuels',
    agreements: 'Conventions réglementées',
    allocation: 'Affectation du résultat',
    continuation: 'Décision sur la dissolution anticipée de la société',
    powers: 'Pouvoirs pour les formalités',
  }
  const resolutions: PackResolution[] = regime
    ? resolutionIds.map((id) => ({
        id,
        title: RESOLUTION_TITLES[id],
        outcome: id === 'continuation' ? extraordinaryOutcome(regime, voteContext, details.votes[id]) : voteOutcome(regime, voteContext, details.votes[id]),
      }))
    : []

  // Deadlines (shared with the calendar, lib/deadlines/engine.ts).
  const end = context.fiscalYear.endDate
  const deadlineForm = regime ? DEADLINE_FORM[regime.form] : null
  // Six months after the closing (L221-7, L223-26, L223-31, L225-100, L227-9, approval-deadline.ts); none for a multi-partner SAS
  const approvalLaw = deadlineForm ? approvalDeadlineOf(end, deadlineForm) : null
  const approvalDeadline = approvalLaw?.deadline ?? null
  const online = details.filedOnline ?? context.company.accountsFiledOnline
  // One month after the approval, two online (L232-22, L232-23, lib/deadlines/engine.ts); from the approval deadline until it is recorded
  // A multi-partner SAS: counted from six months after the closing, the usual term of the statuts (L227-9 leaves it to them)
  const filingBase = details.approvedOn ?? approvalDeadline ?? (deadlineForm === 'SAS' ? addMonthsEom(end, 6) : null)
  const filingLaw = deadlineForm && filingBase ? filingDeadlineOf(filingBase, deadlineForm, online) : null
  const filing = filingLaw?.required ? filingLaw.deadline : null
  const meetingDate = details.meeting.date ?? null
  // SARL written consultation: the draft resolutions are received fifteen days before the answer deadline (R223-22, @kledg/law)
  const writtenReceipt =
    mode === 'written' && regime?.form === 'SARL' && meetingDate && textInForce(Ccom_r223_22, meetingDate) ? isoDate(Ccom_r223_22.receptionAuPlusTard({ dateAppreciationIn: date(meetingDate) }).receptionAuPlusTard) : null
  // Last day to convene (conveningOf: R223-20 SARL, R225-69 SA on first or later call, décret 78-704
  // art. 40 société civile); a SAS follows its statuts
  const conveningForm = regime && mode !== 'sole' ? CONVENING_FORM[regime.form] : undefined
  const convening = conveningForm && meetingDate ? conveningOf(conveningForm, meetingDate, details.meeting.secondCall) : null
  const convocation = writtenReceipt ?? convening?.lastDay ?? null
  const approvalNote = !regime
    ? ''
    : deadlineForm !== null && approvalLaw === null
      ? `Kledg ne connaît pas la rédaction du Code de commerce en vigueur à la clôture du ${longDate(end)}\u00a0: vérifiez le délai d’approbation des comptes.`
      : approvalDeadline
        ? approvalLaw?.extendableByCourt
          ? `Au plus tard le ${longDate(approvalDeadline)}, sauf prolongation accordée par ordonnance du président du tribunal de commerce saisi avant l’échéance.`
          : `Au plus tard le ${longDate(approvalDeadline)}.`
        : regime.form === 'SAS'
          ? 'Le Code de commerce ne fixe pas de délai pour une SAS pluripersonnelle : celui des statuts s’applique, six mois le plus souvent.'
          : 'Au moins une fois par an, dans les conditions des statuts (C. civ. art. 1856).'

  // Documents and what each misses.
  const missingCommon: string[] = []
  if (!context.company.address) missingCommon.push('Adresse du siège (informations de la société)')
  if (!details.rcsCity) missingCommon.push('Ville du greffe (RCS) où la société est immatriculée')
  if (context.company.shareCapitalCents === null) missingCommon.push('Capital social (informations de la société)')
  const officers = details.officers.filter((o) => o.name)
  const missingOfficers = officers.length === 0 ? [`Nom du ${regime?.officerTitle.singular ?? 'dirigeant'}`] : []
  const missingHolders: string[] = []
  if (holderCount === 0) missingHolders.push('Associés de la société (informations de la société, rubrique associés)')
  else if (holders.some((h) => h.shares === null || h.shares <= 0)) missingHolders.push('Nombre de titres de chaque associé (informations de la société)')
  const soleHolder = regime?.sole ? holders[0] : undefined
  const missingSole = soleHolder?.kind === 'LEGAL' && !soleHolder.proxy ? ['Représentant de l’associé unique (personne morale)'] : []

  // The exercices recalled and the allowance of CGI art. 243 bis (Cgi_243_bis.rappelDividendes of @kledg/law, at the closing)
  const rappel = textInForce(Cgi243Bis, end) ? Cgi243Bis.rappelDividendes({ dateAppreciationIn: date(end), dividendesDistribuesIn: money(0), revenusEligiblesIn: money(0) }) : null
  const recall = rappel && { exercices: int(rappel.exercicesARappeler), allowanceBp: bpOf(rappel.tauxAbattement) }
  if (regime && !recall) {
    warnings.push(`Kledg ne connaît pas la rédaction de l’article 243 bis du CGI en vigueur le ${longDate(end)}\u00a0: vérifiez le rappel des dividendes des exercices précédents.`)
  }
  const recalledExercices = recall ? `${countWord(recall.exercices)} exercices précédents` : 'exercices précédents'
  const allowanceRate = recall ? `${(recall.allowanceBp / 100).toLocaleString('fr-FR')}\u00a0%` : null
  // CGI art. 243 bis sets no condition on the tax regime. A company not subject to corporate tax whose minutes
  // are already approved keeps them as adopted (Kledg asked the recall of the companies under corporate tax only)
  const corporateTaxKnown = regime ? isSubjectToCorporateTax(context, regime) : false
  if (corporateTaxKnown === null) {
    warnings.push(
      `Kledg ne connaît pas la rédaction de l’article 206 du CGI en vigueur le ${longDate(end)}\u00a0: indiquez le régime d’imposition de la société pour savoir si ses dividendes ouvrent droit à l’abattement de ${allowanceRate ?? 'l’article 158 du CGI'}.`,
    )
  }
  // Unknown: treated as subject, so the split of CGI art. 243 bis is asked rather than skipped
  const subjectToCorporateTax = corporateTaxKnown ?? true
  const priorDividendsRequired = Boolean(regime) && recall !== null && (subjectToCorporateTax || !details.approvedOn || details.priorDividends != null)
  const priorDividendsByCategory = priorDividendsRequired && details.shareCategories.length > 1
  const missingDecision: string[] = [...missingCommon, ...missingOfficers, ...missingHolders, ...missingSole]
  if (!meetingDate) missingDecision.push(mode === 'sole' ? 'Date de la décision' : mode === 'written' ? 'Date de clôture de la consultation' : "Date de l'assemblée")
  if (mode === 'meeting' && !details.meeting.place) missingDecision.push("Lieu de l'assemblée")
  if (mode === 'meeting' && !details.chair?.name) missingDecision.push('Président de séance')
  // SA: the bureau is the chair, two scrutateurs and a secretary it appoints (R225-101); the minutes give its
  // composition and are signed by its members (R225-106), the attendance sheet is certified by it (R225-95).
  const attendingHolders = holders.filter((h) => h.status && ATTENDING.has(h.status))
  // The two scrutateurs are the members with the most votes who accept the office (Ccom_r225_101.scrutateurs of @kledg/law,
  // R225-101), in the order of the attendance sheet on equal votes; those who declined are left out
  const tellersNeeded = regime?.form === 'SA' && mode === 'meeting' ? Math.min(2, attendingHolders.length || 2) : 0
  const tellerNames = [details.tellers.first, details.tellers.second].filter((t): t is string => Boolean(t))
  const declined = new Set(details.tellers.declined)
  const tellersLaw =
    tellersNeeded > 0
      ? Ccom_r225_101.scrutateurs({ dateAppreciationIn: date(decisionDay), membresIn: attendingHolders.map((h, i) => ({ rang: BigInt(i), voix: integer(h.votes, 'votes'), accepte: !declined.has(h.name) })) })
      : null
  if (tellersLaw && !tellersLaw.applicable) {
    warnings.push(`Kledg ne connaît pas la rédaction de l’article R. 225-101 du Code de commerce en vigueur le ${longDate(decisionDay)}\u00a0: désignez les scrutateurs vous-même.`)
  }
  const suggestedTellers = tellersLaw?.applicable ? tellersLaw.scrutateurs.map((i) => attendingHolders[Number(i)].name) : []
  const declinedTellers = tellerNames.filter((t) => declined.has(t))
  if (declinedTellers.length > 0) {
    warnings.push(`${declinedTellers.join(' et ')} ${declinedTellers.length > 1 ? 'ont' : 'a'} refusé la fonction de scrutateur\u00a0: choisissez parmi les actionnaires présents qui l’acceptent (C. com. art. R. 225-101).`)
  }
  const missingBureau: string[] = []
  if (tellersNeeded > 0 && tellerNames.length < tellersNeeded) {
    missingBureau.push(
      tellersNeeded > 1
        ? 'Scrutateurs : les deux actionnaires présents disposant du plus grand nombre de voix qui acceptent la fonction (C. com. art. R. 225-101)'
        : "Scrutateur : l'actionnaire présent disposant du plus grand nombre de voix qui accepte la fonction (C. com. art. R. 225-101)",
    )
  }
  if (tellersNeeded > 0 && !details.secretary) missingBureau.push('Secrétaire de l’assemblée, désigné par le bureau (C. com. art. R. 225-101)')
  missingDecision.push(...missingBureau)
  if (!details.signatureCity) missingDecision.push('Ville de signature')
  if (mode === 'written' && !details.meeting.convocationDate) missingDecision.push('Date d’envoi de la consultation')
  // A written consultation needs a clause of the statuts (SARL: L223-27 al. 1; société civile: C. civ. 1853; SAS: L227-9)
  // Société civile: only when the statuts provide it (C. civ. 1853, Civil_1853.consultationEcrite); SARL: the clause given to
  // L223-27 al. 1 (Ccom_l223_27.consultationEcrite); SAS: the associés decide in the forms their statuts provide (L227-9 al. 1,
  // Ccom_l227_9.formeDeDecision). Null before the first version held: not allowed
  const clause = details.statutesAllowWrittenConsultation
  const writtenAnswer: boolean | null | undefined =
    mode !== 'written'
      ? undefined
      : regime?.form === 'SCI'
        ? textInForce(Civil_1853, decisionDay) ? Civil_1853.consultationEcrite({ dateAppreciationIn: date(decisionDay), statutsLaPrevoientIn: clause }).permise : null
        : regime?.form === 'SARL'
          ? sarlWrittenAllowed(decisionDay, clause)
          : regime?.form === 'SAS'
            ? textInForce(Ccom_l227_9, decisionDay) ? Ccom_l227_9.formeDeDecision({ dateAppreciationIn: date(decisionDay), associeUniqueIn: false, formePrevueParLesStatutsIn: clause }).formePermise : null
            : undefined
  const writtenClauseMissing =
    mode === 'written' && (writtenAnswer !== undefined ? writtenAnswer !== true : !clause)
      ? `Clause des statuts prévoyant la consultation écrite (${regime?.form === 'SCI' ? 'C. civ. art. 1853' : regime?.form === 'SAS' ? 'C. com. art. L. 227-9' : 'C. com. art. L. 223-27'})\u00a0: confirmez-la, ou choisissez l’assemblée`
      : null
  if (writtenClauseMissing) missingDecision.push(writtenClauseMissing)
  if (mode !== 'sole' && regime && holders.some((h) => h.status === null)) missingDecision.push('Présence de chaque associé')
  if (regime?.majority === 'statutes' && regime.form === 'SAS' && !details.statutoryRule) missingDecision.push('Règle de majorité des statuts')
  if (regime && mode !== 'sole') {
    for (const r of resolutions) {
      if (r.outcome.adopted === null && r.outcome.quorumMet !== false) missingDecision.push(`Résultat du vote : ${r.title.toLowerCase()}`)
    }
  }
  if (plan.errors.length > 0 && resultCents !== 0) missingDecision.push(`Affectation du résultat : ${plan.errors.join(' ')}`)
  if (resultCents === 0) missingDecision.push("Résultat de l'exercice : aucun résultat dans les écritures validées (comptes 6, 7, 120 et 129 soldés)")
  if (priorDividendsRequired && details.priorDividends == null) missingDecision.push(`Dividendes des ${recalledExercices} (CGI art. 243 bis)`)
  // CGI art. 223 quater: the associés approve the expenses of art. 39, 4; unanswered (no worksheet to read them from), said
  if (regime && subjectToCorporateTax && details.nonDeductibleExpensesCents == null && !details.approvedOn) {
    warnings.push('Dépenses non déductibles de l’article 39, 4 du CGI non renseignées\u00a0: indiquez leur montant (0 s’il n’y en a pas), la décision les approuve (CGI art. 223 quater).')
  }
  // CGI art. 243 bis: the recall splits each dividend between the income eligible to the 40 % allowance and the rest.
  // Minutes already approved keep the wording they were adopted with.
  // Asked when the company's distributions may be eligible (Cgi_158.eligibiliteAbattement of @kledg/law, CGI art. 158, 3, 2°
  // and 3°): a company not liable to corporate tax distributes no eligible income. Kledg's companies have their seat in
  // France and the dividends recalled were decided by the associés.
  const allowanceHeld = textInForce(Cgi_158, end) !== null
  if (priorDividendsRequired && !allowanceHeld) {
    warnings.push(`Kledg ne connaît pas la rédaction de l’article 158 du CGI en vigueur le ${longDate(end)}\u00a0: vérifiez si les dividendes ouvrent droit à l’abattement.`)
  }
  const allowanceEligible = !allowanceHeld || Cgi_158.eligibiliteAbattement({ dateAppreciationIn: date(end), distributricePassibleIsIn: subjectToCorporateTax, siegeUeOuConventionIn: true, decisionReguliereIn: true, casExcluIn: false }).eligible
  const allowanceSplitMissing =
    priorDividendsRequired && allowanceEligible && !details.approvedOn && (details.priorDividends ?? []).some((d) => d.amountCents > 0 && d.eligibleCents == null)
      ? `Part des dividendes des exercices précédents éligible à l’abattement de ${allowanceRate} (CGI art. 243 bis)`
      : null
  if (allowanceSplitMissing) missingDecision.push(allowanceSplitMissing)
  // "Ventilés par catégorie d'actions ou de parts": each dividend paid is split between the categories of the company
  const categoryNames = new Set(details.shareCategories.map((c) => c.toLowerCase()))
  const categorySplitMissing =
    priorDividendsByCategory &&
    !details.approvedOn &&
    (details.priorDividends ?? []).some((d) => d.amountCents > 0 && (d.byCategory.length === 0 || d.byCategory.some((c) => !categoryNames.has(c.category.toLowerCase()))))
      ? 'Ventilation des dividendes des exercices précédents par catégorie d’actions ou de parts (CGI art. 243 bis)'
      : null
  if (categorySplitMissing) missingDecision.push(categorySplitMissing)
  if (regime?.regulatedAgreements && details.regulatedAgreements == null) missingDecision.push('Conventions réglementées conclues ou non au cours de l’exercice')

  const missingConvocation = [...missingCommon, ...missingOfficers, ...missingHolders]
  if (!meetingDate) missingConvocation.push(mode === 'written' ? 'Date limite de réponse' : "Date de l'assemblée")
  if (mode === 'meeting' && !details.meeting.time) missingConvocation.push("Heure de l'assemblée")
  if (mode === 'meeting' && !details.meeting.place) missingConvocation.push("Lieu de l'assemblée")
  if (!details.meeting.convocationDate) missingConvocation.push('Date d’envoi de la convocation')
  if (writtenClauseMissing) missingConvocation.push(writtenClauseMissing)
  if (!details.signatureCity) missingConvocation.push('Ville de signature')

  const missingAttendance = [...missingCommon, ...missingHolders]
  if (!meetingDate) missingAttendance.push("Date de l'assemblée")
  if (!details.meeting.place) missingAttendance.push("Lieu de l'assemblée")
  if (holders.some((h) => h.status === null)) missingAttendance.push('Présence de chaque associé')
  if (regime?.form === 'SA' && !details.chair?.name) missingAttendance.push('Président de séance')
  missingAttendance.push(...missingBureau)

  // Stakes taken during the year (C. com. L233-6): fractions crossed and mention, from the percentages entered
  const stakes = details.stakesTaken.map((stake) => ({ company: stake.company, ...stakeOutcome(stake, end), mention: stakeMention(stake, end) }))
  const missingReport = [...missingCommon, ...missingOfficers]
  const commercialReport = Boolean(regime && regime.form !== 'SCI')
  // Items of L232-1 II in the wording of the report day (Ccom_l232_1.rapportDeGestion of @kledg/law, with the company's category and exclusions):
  // situation and outlook, post-closing events, research and development and branches in every version, mécénat (5° bis) from
  // 2027-01-01, intangible resources (7°) for a large company, the debt (1°) and risks (5°) items; an item stays asked while
  // the law cannot answer (category unknown)
  const reportItems = category === null ? null : (managementReportLaw(reportDayOf(context, details), category, details.excludedEntity, context.company.isHolding)?.items ?? null)
  // A société civile's report (C. civ. 1856) gives the activity and outlook too
  const situationItem = !commercialReport || reportItems?.situationAndOutlook !== false
  if (situationItem && !details.managementReport.activity) missingReport.push('Activité et situation de la société pendant l’exercice')
  if (situationItem && !details.managementReport.outlook) missingReport.push('Évolution prévisible et perspectives')
  const patronageItem = commercialReport && (reportItems?.patronage ?? false)
  const intangibleItem = commercialReport && (reportItems?.intangibleResources ?? false)
  // L232-1 II 4° and 6°: the key performance indicators and the financial instruments and risks, when the version in force lists them
  const keyIndicatorsItem = commercialReport && (reportItems?.keyIndicators ?? false)
  const financialInstrumentsItem = commercialReport && (reportItems?.financialInstruments ?? false)
  if (commercialReport) {
    const report = details.managementReport
    // L232-1 II: events after the closing and research and development are mentioned, "Aucun" when there are none.
    if (reportItems?.postClosingEvents !== false && !report.postClosingEvents) missingReport.push('Événements importants depuis la clôture (écrivez « Aucun » s’il n’y en a pas)')
    if (reportItems?.researchAndDevelopment !== false && !report.research) missingReport.push('Activités de recherche et de développement (écrivez « Aucune » s’il n’y en a pas)')
    // The other items of L232-1 II and L233-6, asked when the law requires the report (a report written
    // voluntarily prints them when given).
    if (reportRequired === true) {
      if (reportItems?.debtAnalysis !== false && !report.debt) missingReport.push('Situation d’endettement de la société (C. com. art. L. 232-1, II, 1°)')
      if (reportItems?.branches !== false && !report.branches) missingReport.push('Succursales existantes (écrivez « Aucune » s’il n’y en a pas, C. com. art. L. 232-1, II, 3°)')
      if (keyIndicatorsItem && !report.keyIndicators) {
        missingReport.push('Indicateurs clés de performance de nature financière et, le cas échéant, non financière (C. com. art. L. 232-1, II, 4°)')
      }
      if (reportItems?.risks !== false && !report.risks) missingReport.push('Principaux risques et incertitudes (C. com. art. L. 232-1, II, 5°)')
      if (patronageItem && !report.patronage) {
        missingReport.push(
          'Mécénat : dons ouvrant droit à la réduction d’impôt (CGI art. 238 bis), bénéficiaires, actions soutenues, effets attendus, contreparties reçues (écrivez « Aucun » s’il n’y en a pas, C. com. art. L. 232-1, II, 5° bis)',
        )
      }
      if (financialInstrumentsItem && !report.financialInstruments) {
        missingReport.push('Utilisation des instruments financiers et exposition aux risques de prix, de crédit, de liquidité et de trésorerie (C. com. art. L. 232-1, II, 6°)')
      }
      if (intangibleItem && !report.intangibleResources) {
        missingReport.push('Ressources incorporelles essentielles et modèle commercial (grande entreprise, C. com. art. L. 232-1, II, 7°)')
      }
      // L233-6: the stakes entered with their percentages carry the mention; without any, the text says so
      if (!report.participations && !stakes.some((s) => s.mentionRequired)) {
        missingReport.push('Prises de participation et de contrôle de l’exercice dans des sociétés ayant leur siège en France (écrivez « Aucune » s’il n’y en a pas, C. com. art. L. 233-6)')
      }
    }
    if (stakes.some((s) => s.mentionRequired && !s.company)) missingReport.push('Nom de la société dans laquelle une participation a été prise (C. com. art. L. 233-6)')
  }
  if (!details.signatureCity) missingReport.push('Ville de signature')
  if (plan.errors.length > 0 && resultCents !== 0) missingReport.push(`Affectation du résultat : ${plan.errors.join(' ')}`)
  if (priorDividendsRequired && details.priorDividends == null) missingReport.push(`Dividendes des ${recalledExercices} (CGI art. 243 bis)`)
  if (allowanceSplitMissing) missingReport.push(allowanceSplitMissing)
  if (categorySplitMissing) missingReport.push(categorySplitMissing)

  // The version of the dated articles (sources.ts, DATED_VERSIONS) is read on the day of the decision, of the report or of the filing
  const sourceDays: Record<SourceDayKind, string> = {
    decision: details.meeting.date ?? details.approvedOn ?? context.today,
    report: reportDay,
    filing: details.filedOn ?? details.approvedOn ?? details.meeting.date ?? context.today,
  }
  const dated = (sources: readonly LegalSource[]) => uniqueSources(sourcesOn(sources, sourceDays))
  const choices = regime ? confidentialityChoices(category, details, context, sourceDays.filing) : []
  const chosen = details.confidentiality
  const chosenChoice = choices.find((c) => c.value === chosen)
  const missingConfidentiality = [...missingCommon, ...missingOfficers]
  if (chosenChoice && !chosenChoice.available && chosenChoice.reason) missingConfidentiality.push(chosenChoice.reason)
  if (!details.signatureCity) missingConfidentiality.push('Ville de signature')

  const documents: PackDocument[] = []
  if (regime) {
    if (mode !== 'sole' && regime.convocation) {
      documents.push({
        id: 'convocation',
        title: mode === 'written' ? 'Lettre de consultation écrite des associés' : "Convocation à l'assemblée générale",
        required: true,
        reason: regime.convocation.how,
        sources: regime.convocation.sources,
        missing: missingConvocation,
      })
    }
    if (reportProduced) {
      documents.push({
        id: 'management-report',
        title: regime.form === 'SCI' ? 'Rapport écrit de la gérance' : 'Rapport de gestion',
        required: reportRequired === true,
        reason: reportRequired === true ? reportReason : 'Établi à votre demande : la société en est dispensée.',
        sources: reportSources,
        missing: missingReport,
      })
    }
    documents.push({
      id: 'decision',
      title: decisionTitle(regime, mode as DecisionMode, continuation),
      required: true,
      reason: regime.sole
        ? `L’associé unique approuve les comptes et décide de l’affectation du résultat ; la décision est consignée au registre. ${regime.register.text}`
        : `Les associés approuvent les comptes et décident de l’affectation du résultat. ${regime.register.text}`,
      sources: uniqueSources([...regime.sources, ...regime.register.sources]),
      missing: missingDecision,
    })
    if (mode === 'meeting' && regime.attendanceSheet !== 'none') {
      documents.push({
        id: 'attendance',
        title: 'Feuille de présence',
        required: regime.attendanceSheet === 'required',
        reason:
          regime.attendanceSheet === 'required'
            ? 'Une feuille de présence est tenue à chaque assemblée d’actionnaires.'
            : 'Elle établit le quorum et la majorité ; utile même quand la loi ne l’impose pas.',
        sources: regime.attendanceSheet === 'required' ? [SOURCES.R225_95] : [],
        missing: missingAttendance,
      })
    }
    if (regime.filing.required && chosen !== 'none') {
      documents.push({
        id: 'confidentiality',
        title: chosen === 'simplified' ? 'Déclaration de publication simplifiée' : 'Déclaration de confidentialité des comptes annuels',
        required: true,
        reason: 'Jointe au dépôt des comptes pour demander que les comptes, ou une partie, ne soient pas rendus publics.',
        sources: [SOURCES.L232_25, SOURCES.R123_111_1],
        missing: missingConfidentiality,
      })
    }
    if (continuation) {
      // The decision taken when the equity falls below half the capital is published (C. com. R225-166 for an SA or SAS, R223-36 for a SARL)
      const noticeForm = regime.form === 'SARL' || regime.form === 'EURL' ? 'SARL' : regime.form === 'SA' ? 'SA' : 'SAS'
      const noticeLaw = equityPublicity(noticeForm, decisionDay)
      if (noticeLaw === null || noticeLaw.legalNotice) {
        documents.push({
          id: 'equity-notice',
          title: 'Avis de continuation malgré la perte de la moitié du capital',
          required: true,
          reason: 'La décision de ne pas dissoudre la société est publiée dans un support d’annonces légales, déposée au greffe et inscrite au registre du commerce et des sociétés.',
          sources: noticeLaw !== null ? noticeLaw.sources : [noticeForm === 'SARL' ? SOURCES.L223_42 : SOURCES.L225_248],
          missing: [...missingCommon, ...(details.approvedOn ? [] : [mode === 'sole' ? 'Date de la décision' : 'Date de la décision des associés'])],
        })
      }
    }
    if (regime.filing.required) {
      // One file with what is filed: the checklist and deadline, the decision with the allocation, the declaration of confidentiality
      documents.push({
        id: 'filing-pack',
        title: 'Dossier de dépôt des comptes',
        required: false,
        reason: 'Réunit la liste des pièces et le délai, la décision d’approbation et d’affectation du résultat et, le cas échéant, la déclaration de confidentialité ; les comptes annuels (et l’annexe s’il y en a une) s’y joignent depuis la page Rapports.',
        sources: regime.filing.sources,
        missing: [...new Set([...missingDecision, ...(chosen !== 'none' ? missingConfidentiality : [])])],
      })
      documents.push({
        id: 'filing-checklist',
        title: 'Liste du dépôt des comptes au greffe',
        required: false,
        reason: 'Les pièces à déposer, le délai et le canal de dépôt.',
        sources: regime.filing.sources,
        missing: [],
      })
    }
  }

  // Filing checklist (L232-22, L232-23, L232-25).
  const items: ChecklistItem[] = []
  const notes: string[] = []
  if (regime?.filing.required) {
    items.push({
      text:
        chosen === 'full'
          ? 'Comptes annuels (bilan, compte de résultat et, si elle est établie, annexe), accompagnés de la déclaration de confidentialité : ils ne seront pas rendus publics.'
          : category === 'micro'
            ? 'Comptes annuels : bilan et compte de résultat (une micro-entreprise peut ne pas établir d’annexe).'
            : 'Comptes annuels : bilan, compte de résultat et annexe.',
      sources: [regime.filing.sources[0], ...(category === 'micro' ? [SOURCES.L123_16_1] : [])],
    })
    items.push({ text: "Proposition d'affectation du résultat et décision d'affectation votée (procès-verbal ou décision de l'associé unique, ou un extrait).", sources: regime.filing.sources })
    if (details.hasAuditor) items.push({ text: 'Rapport du commissaire aux comptes sur les comptes annuels.', sources: regime.filing.sources })
    if (chosen !== 'none') items.push({ text: chosen === 'simplified' ? 'Déclaration de publication simplifiée.' : 'Déclaration de confidentialité.', sources: [SOURCES.L232_25, SOURCES.R123_111_1] })
    if (continuation) {
      // Publicity of the decision (equityPublicity: C. com. R223-36 for a SARL, R225-166 for an SA or SAS)
      const publicityForm = regime.form === 'SARL' || regime.form === 'EURL' ? 'SARL' : regime.form === 'SA' ? 'SA' : 'SAS'
      const publicity = equityPublicity(publicityForm, decisionDay)
      const formalities = publicity !== null
        ? [
            publicity.filingAtGreffe ? 'dépôt au greffe' : null,
            publicity.legalNotice ? "avis dans un journal d'annonces légales" : null,
            publicity.rcsRegistration ? 'inscription au registre du commerce et des sociétés' : null,
          ].filter((f): f is string => f !== null)
        : []
      items.push({
        text: publicity !== null
          ? `Décision sur la dissolution anticipée (capitaux propres inférieurs à la moitié du capital)\u00a0: ${formalities.join(', ')}.`
          : `Décision sur la dissolution anticipée (capitaux propres inférieurs à la moitié du capital)\u00a0: Kledg ne connaît pas les formalités de publicité en vigueur le ${longDate(decisionDay)}, vérifiez-les.`,
        sources: [...(equityAlert?.sources ?? (publicityForm === 'SARL' ? [SOURCES.L223_42] : [SOURCES.L225_248])), ...(publicity !== null ? publicity.sources : [])],
      })
    }
    items.push({
      text: "En cas de refus d'approbation : une copie de la délibération, dans le même délai.",
      sources: regime.filing.sources,
    })
    // The last day of each channel from the approval (or its deadline) on (lib/deadlines/engine.ts, L232-22, L232-23)
    const otherChannel = deadlineForm && filingBase ? filingDeadlineOf(filingBase, deadlineForm, !online) : null
    const reportFiledLaw = deadlineForm && filingBase ? filingDeadlineOf(filingBase, deadlineForm, online, false, regime.form === 'SA' && details.saListed) : null
    const fromDay = details.approvedOn ? `après l'approbation du ${longDate(details.approvedOn)}` : `compté depuis la date limite d'approbation`
    notes.push(
      filing
        ? `Délai : le ${longDate(filing)} au plus tard pour un dépôt ${online ? 'en ligne' : 'papier'}${otherChannel?.required ? `, le ${longDate(otherChannel.deadline)} ${online ? 'pour un dépôt papier' : 'en cas de dépôt en ligne'}` : ''} (${fromDay}).`
        : "Délai : compté depuis la date d'approbation des comptes, plus long pour un dépôt en ligne (C. com. art. L. 232-22 et L. 232-23).",
      "Dépôt sur le guichet unique des formalités des entreprises (formalites.entreprises.gouv.fr). Des frais de greffe s'appliquent : vérifiez le montant au paiement.",
      // Whether the management report is filed with the accounts: accountsFiling.managementReportFiled for a listed société par
      // actions (saListed); Kledg does not hold whether the company is subject to sustainability reporting (L232-6-3, L233-28-4)
      reportFiledLaw?.managementReportFiled
        ? `Le rapport de gestion est déposé avec les comptes (${reportFiledLaw.sources.map((source) => source.label).join(', ')}).`
        : `Le rapport de gestion n'est pas déposé${reportFiledLaw ? ` (${reportFiledLaw.sources.map((source) => source.label).join(', ')})` : ''}, sauf par une société soumise à la publication d'informations en matière de durabilité (C. com. art. L. 232-6-3 ou L. 233-28-4)\u00a0: il est tenu à la disposition de toute personne qui en fait la demande.`,
      filingSanctionNote(filing ?? end),
    )
    if (regime.filingWorthApproval) notes.push(filingWorthApprovalNote(regime, end, context, details))
  } else if (regime) {
    notes.push(
      "Une société civile ne dépose pas ses comptes au greffe : le procès-verbal et le rapport de la gérance sont conservés au registre de la société. Une société civile qui dépasse les seuils lui imposant un commissaire aux comptes peut avoir d'autres obligations : vérifiez avec votre conseil.",
    )
  }

  // Warnings.
  if (!context.fiscalYear.isClosed) warnings.push("L'exercice n'est pas clôturé : le résultat peut encore changer. Clôturez-le avant de faire approuver les comptes.")
  if (context.draftEntries > 0) warnings.push(
      context.draftEntries > 1
        ? `${context.draftEntries} écritures en brouillon sur l'exercice ne sont pas comptées dans le résultat.`
        : "1 écriture en brouillon sur l'exercice n'est pas comptée dans le résultat.",
    )
  if (regime && (context.company.legalType === 'EURL' || context.company.legalType === 'SASU') && holderCount > 1) {
    warnings.push(`La société est une ${context.company.legalType} mais ${holderCount} associés sont enregistrés : vérifiez la forme juridique ou la liste des associés.`)
  }
  if (regime?.sole && context.company.legalType !== 'EURL' && context.company.legalType !== 'SASU') {
    warnings.push(`Un seul associé est enregistré : les règles de l'associé unique (${regime.form}) s'appliquent.`)
  }
  if (approvalDeadline && meetingDate && meetingDate > approvalDeadline) {
    warnings.push(
      approvalLaw?.extendableByCourt
        ? `La date de la décision (${longDate(meetingDate)}) dépasse le délai d'approbation (${longDate(approvalDeadline)}) : demandez une prolongation au président du tribunal de commerce avant l'échéance.`
        : `La date de la décision (${longDate(meetingDate)}) dépasse le délai d'approbation (${longDate(approvalDeadline)}).`,
    )
  }
  // SARL written consultation: fifteen days at least from the receipt of the draft resolutions (R223-22), so the
  // registered letter must arrive by the latest sending day Kledg computes from the response deadline.
  const writtenSarl = mode === 'written' && regime?.form === 'SARL'
  if (writtenSarl && convocation && details.meeting.convocationDate && details.meeting.convocationDate >= convocation) {
    warnings.push(
      `Les associés disposent de quinze jours au moins à compter de la réception des projets de résolution (C. com. art. R. 223-22)\u00a0: envoyée le ${longDate(details.meeting.convocationDate)}, la lettre recommandée doit leur parvenir au plus tard le ${longDate(convocation)}. Envoyez la consultation plus tôt ou reportez la date limite de réponse.`,
    )
  } else if (convocation && details.meeting.convocationDate && details.meeting.convocationDate > convocation) {
    warnings.push(`La convocation du ${longDate(details.meeting.convocationDate)} arrive moins de ${convening ? convening.minDays : ''} jours avant l'assemblée : envoyez-la au plus tard le ${longDate(convocation)}.`)
  }
  if (regime?.form === 'SARL' && holders.some((h) => h.status === 'remote')) {
    warnings.push(
      "Dans une SARL, les associés qui participent à distance ne sont pas réputés présents quand l'assemblée délibère sur les comptes annuels, quoi que prévoient les statuts (C. com. art. L. 223-27)\u00a0: Kledg ne les compte pas parmi les présents, ne comptez pas leurs voix.",
    )
  }
  if (meetingDate && meetingDate <= context.fiscalYear.endDate) warnings.push("La date de la décision doit être postérieure à la clôture de l'exercice.")
  if (details.filedOn && details.approvedOn && details.filedOn < details.approvedOn) warnings.push("La date de dépôt précède la date d'approbation.")
  if (filing && !details.filedOn && context.today > filing) warnings.push(`Le délai de dépôt au greffe est dépassé depuis le ${longDate(filing)}.`)
  if (approvalDeadline && !details.approvedOn && context.today > approvalDeadline) warnings.push(`Le délai d'approbation est dépassé depuis le ${longDate(approvalDeadline)}.`)
  const approval = resolutions.find((r) => r.id === 'approval')
  if (approval?.outcome.adopted === false) warnings.push("Les comptes ne sont pas approuvés : la délibération de refus est à déposer au greffe dans le même délai.")
  // Payment delays in the management report of a company whose accounts are certified (paymentDelaysLaw, C. com. L441-14, D441-6):
  // the tables of D441-6, I from the invoices Kledg holds
  const paymentDelaysLaw = reportProduced && regime?.form !== 'SCI' ? paymentDelaysLawOf(end, details.hasAuditor === true) : null
  let paymentDelays: ApprovalPack['managementReport']['paymentDelays'] = null
  if (paymentDelaysLaw?.required) {
    const read = context.delayInvoices ?? { invoices: [], truncated: false }
    paymentDelays = {
      ...paymentDelaysTables({ startDate: context.fiscalYear.startDate, closingDate: end, invoices: read.invoices, law: paymentDelaysLaw }),
      auditorAttestation: paymentDelaysLaw.auditorAttestation,
      sources: paymentDelaysLaw.sources,
    }
    if (read.invoices.length === 0) {
      warnings.push(
        `Le rapport de gestion d'une société dont les comptes sont certifiés indique les délais de paiement des fournisseurs et des clients (${paymentDelaysLaw.sources.map((source) => source.label).join(', ')})\u00a0: Kledg ne tient aucune facture de l'exercice, les tableaux du rapport sont vides. Saisissez les factures dans Kledg ou complétez les tableaux.`,
      )
    } else if (read.truncated) {
      warnings.push(`Kledg n'a lu que les ${read.invoices.length} factures les plus récentes pour les tableaux des délais de paiement du rapport de gestion\u00a0: vérifiez-les.`)
    }
  }
  const saysNone = (text: string | null) => text !== null && /^\s*aucun/i.test(text)
  const donations = context.figures.donationsCents ?? 0
  if (reportProduced && patronageItem && donations > 0 && saysNone(details.managementReport.patronage)) {
    warnings.push(`Le rapport de gestion ne mentionne aucun mécénat alors que ${eur(donations)} de dons sont comptabilisés sur l'exercice (comptes 6238 et 6713) : vérifiez ceux qui ouvrent droit à la réduction d'impôt (CGI art. 238 bis).`)
  }
  const stakesBooked = context.figures.participationsAcquiredCents ?? 0
  const stakesMentioned = stakes.filter((s) => s.mentionRequired)
  if (reportProduced && commercialReport && stakesMentioned.length > 0 && saysNone(details.managementReport.participations)) {
    warnings.push(
      `Le texte du rapport de gestion indique qu'aucune participation n'a été prise alors que ${stakesMentioned.length > 1 ? `${stakesMentioned.length} participations saisies franchissent` : 'une participation saisie franchit'} un seuil de l'article L. 233-6 du Code de commerce : le rapport les mentionne, corrigez le texte.`,
    )
  }
  if (reportProduced && commercialReport && stakesBooked > 0 && stakesMentioned.length === 0 && saysNone(details.managementReport.participations)) {
    warnings.push(`Le rapport de gestion ne mentionne aucune prise de participation alors que ${eur(stakesBooked)} sont portés au débit des comptes 261 et 266 sur l'exercice : une participation de plus du vingtième du capital d'une société française se mentionne (C. com. art. L. 233-6).`)
  }
  if (equityAlert) warnings.push(equityAlert.message)
  // Corporate governance report of an SA with a conseil d'administration, the SA Kledg supports (Ccom_l225_37.rapportGouvernement of @kledg/law, C. com. L225-37)
  const governance = regime?.form === 'SA' ? Ccom_l225_37.rapportGouvernement({ dateAppreciationIn: date(decisionDay), conseilDAdministrationIn: true }) : null
  if (governance?.applicable && governance.rapportRequis) {
    warnings.push(
      `Une SA établit aussi le rapport sur le gouvernement d'entreprise (Code de commerce, art. L225-37)${governance.sectionDuRapportDeGestionPossible ? ', qui peut être une section du rapport de gestion' : ''}\u00a0: Kledg ne le génère pas.`,
    )
  } else if (governance && !governance.applicable) {
    warnings.push(`Kledg ne connaît pas la rédaction de l’article L. 225-37 du Code de commerce en vigueur le ${longDate(decisionDay)}\u00a0: vérifiez si la société établit un rapport sur le gouvernement d'entreprise.`)
  }
  if (proposal.notice) warnings.push(proposal.notice)
  // L123-16 before 31 May 2019: no medium companies, above the small thresholds a company is large (D123-200 of 2014)
  if (category === 'medium' && !mediumCategoryExists(context.fiscalYear.startDate)) {
    warnings.push(
      "Pour un exercice ouvert avant le 31\u00a0mai 2019, le Code de commerce ne connaît pas de moyenne entreprise (C. com. art. L. 123-16 et D. 123-200, rédaction de 2014)\u00a0: au-delà des seuils de la petite entreprise, la société est une grande entreprise.",
    )
  }
  if (category && proposal.category !== category) {
    warnings.push(`Les chiffres de Kledg suggèrent la catégorie ${SIZE_LABELS[proposal.category].toLowerCase()} : vérifiez la catégorie retenue (deux exercices consécutifs).`)
  }

  // Commissaire aux comptes (C. com. L227-9-1, L821-43, L821-44)
  const facts = context.companyFacts
  const auditor = auditorOf(context, details)
  if (auditor?.warning) warnings.push(auditor.warning)

  // Documents de gestion prévisionnelle of the next exercice (C. com. L232-2, R232-2, R232-3)
  const provisionalDocuments = regime && regime.form !== 'SCI'
    ? provisionalDocumentsOf({
        closing: context.fiscalYear.endDate,
        nextFiscalYearEnd: facts?.nextFiscalYearEnd ?? null,
        employees: facts ? facts.employeesAtClosing : null,
        turnoverCents: context.figures.revenueCents,
        previous: context.figures.previous ? { employees: facts?.previousEmployeesAtClosing ?? null, turnoverCents: context.figures.previous.revenueCents } : null,
        controlsCompanies: controlledLinks(facts?.holdings ?? [], context.fiscalYear.endDate).length > 0,
        today: context.today,
      })
    : null
  if (provisionalDocuments?.required) {
    const firstDue = provisionalDocuments.documents.map((d) => d.dueBy).sort()[0]
    warnings.push(`La société établit les documents de gestion prévisionnelle de l’exercice suivant (C. com., art. L232-2)${firstDue ? `, les premiers au plus tard le ${longDate(firstDue)}` : ''} : Kledg ne les établit pas, ils figurent dans les échéances.`)
  }

  // Participations and holders (C. com. L233-6, L233-13, L233-15)
  const disclosure = commercialReport
    ? participationsDisclosureOf({
        asOf: end,
        stakes: disclosureStakes(details.stakesTaken, facts?.holdings ?? []),
        holders: disclosureHolders(context.holders, context.totalShares),
      })
    : null

  return {
    regime,
    unsupported,
    auditor,
    provisionalDocuments,
    decisionMode: mode,
    decisionTitle: regime && mode ? decisionTitle(regime, mode, continuation) : null,
    holders,
    tellers: { needed: tellersNeeded, suggested: suggestedTellers },
    totalVotes,
    presentVotes,
    plan,
    resultCents,
    priorDividendsRequired,
    subjectToCorporateTax,
    priorDividendsByCategory,
    size: { proposed: proposal.category, certain: proposal.certain, confirmed: category, label: category ? SIZE_LABELS[category] : null },
    managementReport: {
      required: reportRequired,
      produced: reportProduced,
      reason: reportReason,
      sources: dated(reportRequired === true && commercialReport ? [...reportSources, SOURCES.L233_6] : reportSources),
      patronage: patronageItem,
      keyIndicators: keyIndicatorsItem,
      financialInstruments: financialInstrumentsItem,
      intangibleResources: intangibleItem,
      stakes,
      paymentDelays,
      disclosure,
    },
    confidentiality: { choices, chosen },
    resolutions,
    deadlines: {
      approval: approvalDeadline,
      approvalNote,
      convocation,
      filing,
      filingBasis: filing ? (details.approvedOn ? 'approval' : 'deadline') : null,
      sources: regime ? dated([...regime.sources, ...regime.filing.sources]) : [],
    },
    documents: documents.map((d) => ({ ...d, sources: dated(d.sources) })),
    publication: { required: Boolean(regime?.filing.required), items: items.map((i) => ({ ...i, sources: dated(i.sources) })), notes },
    equityAlert,
    warnings,
  }
}
