/**
 * The documents de gestion prévisionnelle of the larger commercial
 * companies (C. com. L232-2, R232-2, R232-3, R232-6, R232-7): whether the
 * company draws them up for the exercice after the one closed, which ones,
 * the last day to draw each up, to send it with its report to the
 * commissaire aux comptes and the CSE, and for the auditor's observations.
 *
 * The criterion (the employees at the closing, those of the companies more
 * than half owned included, or the net turnover) and every day are the
 * Catala of @kledg/law (`Ccom_r232_2.assujettissement`, `Ccom_l232_2.documents`,
 * `Ccom_r232_3.delais`, `Ccom_r232_6.communication`,
 * `Ccom_r232_7.rapportDuCommissaire`), composed in `provisionalDocumentsLaw`;
 * the day to send a document drawn up earlier than its last day is
 * `Ccom_r232_6.communication`. Kledg
 * reads the turnover from the books and the employees at the closing from
 * the payroll; a fact it does not know is read with its lowest and highest
 * values, and the answer depends on it when they differ. Kledg draws up
 * none of these documents. Pure and client-safe.
 */

import * as Ccom_l232_2 from '@kledg/law/Ccom_l232_2'
import * as Ccom_r232_2 from '@kledg/law/Ccom_r232_2'
import * as Ccom_r232_3 from '@kledg/law/Ccom_r232_3'
import * as Ccom_r232_6 from '@kledg/law/Ccom_r232_6'
import * as Ccom_r232_7 from '@kledg/law/Ccom_r232_7'
import { date, isoDate, money, textInForce, type CDate } from '@kledg/law/valeurs'
import { quantity } from '@/lib/law/numbers'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { addIsoDays } from '@/lib/utils/date'

type LawSource = TextSource

/** The documents of L232-2 and R232-3. */
export type ProvisionalDocumentKind =
  | 'liquidity-statement-first-half'
  | 'liquidity-statement-second-half'
  | 'financing-table'
  | 'forecast-financing-plan'
  | 'forecast-income-statement'
  | 'forecast-income-statement-revision'

interface ProvisionalDocumentLaw {
  kind: ProvisionalDocumentKind
  dueBy: string
  communicateBy: string
  auditorObservationsBy: string
}

/** One year after a closing, the day kept or the month end: the closing of the next exercice when Kledg does not hold it. */
function nextYearEnd(closing: string): string {
  const [y, m, d] = closing.split('-').map(Number)
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate()
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/**
 * Whether a commercial company draws up the documents de gestion
 * prévisionnelle for the exercice after `asOf`, and their last days (C. com.
 * L232-2, R232-2, R232-3), the last days to send them (R232-6) and for the
 * auditor's observations (R232-7); null when L232-2 or R232-2 has no version
 * on `asOf`.
 */
// LAW-IN-KLEDG: the documents de gestion prévisionnelle, C. com. L232-2 with R232-2 (criterion), R232-3 (days, read on the
// opening of the next exercice), R232-6 (communication) and R232-7 (auditor's observations), read together
function provisionalDocumentsLaw(input: { asOf: string; nextFiscalYearEnd?: string; employees: number; turnoverCents: number; previousExercice?: { employees: number; turnoverCents: number }; previouslySubject: boolean }) {
  if (!textInForce(Ccom_r232_2, input.asOf) || !textInForce(Ccom_l232_2, input.asOf)) return null
  const asOf = date(input.asOf)
  const prev = input.previousExercice ?? { employees: 0, turnoverCents: 0 }
  const a = Ccom_r232_2.assujettissement({
    dateAppreciationIn: asOf,
    dernierExerciceIn: { salaries: quantity(input.employees, 'employees'), chiffreAffaires: money(input.turnoverCents, 'turnoverCents') },
    exercicePrecedentIn: { salaries: quantity(prev.employees, 'previousExercice.employees'), chiffreAffaires: money(prev.turnoverCents, 'previousExercice.turnoverCents') },
    dejaAssujettieIn: input.previouslySubject,
  })
  const docs = Ccom_l232_2.documents({ dateAppreciationIn: asOf, critereRempliIn: a.assujettie })
  const sources: LawSource[] = []
  const cite = (label: string, module: Parameters<typeof textSource>[1], day: string) => {
    const s = textSource(label, module, day)
    if (s) sources.push(s)
  }
  cite('C. com., art. L232-2', Ccom_l232_2, input.asOf)
  cite('C. com., art. R232-2', Ccom_r232_2, input.asOf)
  const documents: ProvisionalDocumentLaw[] = []
  const openingIso = addIsoDays(input.asOf, 1)
  if (a.assujettie && textInForce(Ccom_r232_3, openingIso)) {
    const r = Ccom_r232_3.delais({ dateAppreciationIn: date(openingIso), clotureDeLExerciceIn: date(input.nextFiscalYearEnd ?? nextYearEnd(input.asOf)) })
    const entry = (kind: ProvisionalDocumentKind, due: CDate): ProvisionalDocumentLaw => ({
      kind,
      dueBy: isoDate(due),
      communicateBy: isoDate(Ccom_r232_6.communication({ dateAppreciationIn: due }).dernierJour),
      auditorObservationsBy: isoDate(Ccom_r232_7.rapportDuCommissaire({ dateAppreciationIn: due }).dernierJour),
    })
    if (docs.situationActifRealisablePassifExigible) documents.push(entry('liquidity-statement-first-half', r.situationPremierSemestre), entry('liquidity-statement-second-half', r.situationSecondSemestre))
    if (docs.tableauDeFinancement) documents.push(entry('financing-table', r.tableauDeFinancement))
    if (docs.planDeFinancementPrevisionnel) documents.push(entry('forecast-financing-plan', r.planDeFinancementPrevisionnel))
    if (docs.compteDeResultatPrevisionnel) documents.push(entry('forecast-income-statement', r.compteDeResultatPrevisionnel), entry('forecast-income-statement-revision', r.revisionDuCompteDeResultatPrevisionnel))
    documents.sort((x, y) => (x.dueBy < y.dueBy ? -1 : x.dueBy > y.dueBy ? 1 : 0))
    cite('C. com., art. R232-3', Ccom_r232_3, openingIso)
    cite('C. com., art. R232-6', Ccom_r232_6, openingIso)
    cite('C. com., art. R232-7', Ccom_r232_7, openingIso)
  }
  return { sources, criterionMet: a.critereRempli, required: a.assujettie, documents }
}

export const PROVISIONAL_DOCUMENT_LABELS: Record<ProvisionalDocumentKind, string> = {
  'liquidity-statement-first-half': 'Situation de l’actif réalisable et disponible et du passif exigible du premier semestre',
  'liquidity-statement-second-half': 'Situation de l’actif réalisable et disponible et du passif exigible du second semestre',
  'financing-table': 'Tableau de financement',
  'forecast-financing-plan': 'Plan de financement prévisionnel',
  'forecast-income-statement': 'Compte de résultat prévisionnel',
  'forecast-income-statement-revision': 'Révision du compte de résultat prévisionnel',
}

/** The deadline rule of each document (lib/deadlines/rules.ts). */
export const PROVISIONAL_DOCUMENT_RULES = {
  'liquidity-statement-first-half': 'previsionnel-situation-s1',
  'liquidity-statement-second-half': 'previsionnel-situation-s2',
  'financing-table': 'previsionnel-tableau-financement',
  'forecast-financing-plan': 'previsionnel-plan-financement',
  'forecast-income-statement': 'previsionnel-compte-resultat',
  'forecast-income-statement-revision': 'previsionnel-compte-resultat-revision',
} as const satisfies Record<ProvisionalDocumentKind, string>

export type ProvisionalDocumentRuleId = (typeof PROVISIONAL_DOCUMENT_RULES)[ProvisionalDocumentKind]

export interface ProvisionalDocumentsFacts {
  /** Closing of the exercice just closed, and of the next one when Kledg holds it. */
  closing: string
  nextFiscalYearEnd: string | null
  /** Employees at the closing (payroll); null when Kledg cannot tell. */
  employees: number | null
  turnoverCents: number
  previous: { employees: number | null; turnoverCents: number } | null
  /** The company drew them up for the exercice just closed; absent: read from the figures of the exercice before (its criterion met). */
  previouslySubject?: boolean
  /** The company controls other companies: their employees count and Kledg does not read them. */
  controlsCompanies?: boolean
  /** The day the page is read: when a document drawn up today is to be sent. */
  today: string
}

export interface ProvisionalDocumentView {
  kind: ProvisionalDocumentKind
  ruleId: ProvisionalDocumentRuleId
  label: string
  dueBy: string
  communicateBy: string
  auditorObservationsBy: string
}

export interface ProvisionalDocumentsView {
  /** Null: depends on what Kledg does not know (`unknown`). */
  required: boolean | null
  unknown: string[]
  documents: ProvisionalDocumentView[]
  /** Last day to send a document drawn up today (R232-6), null when the library holds no rule for today. */
  communicateIfDrawnUpToday: string | null
  summary: string
  sources: LawSource[]
}

const HIGH_EMPLOYEES = 1e6
const fr = (iso: string) => iso.split('-').reverse().join('/')

/** The documents due for the exercice after `facts.closing`, or null when the library holds no version of the articles that day. */
export function provisionalDocumentsOf(facts: ProvisionalDocumentsFacts): ProvisionalDocumentsView | null {
  const unknown: string[] = []
  const employeesRead = facts.employees === null ? [0, HIGH_EMPLOYEES] : facts.controlsCompanies ? [facts.employees, HIGH_EMPLOYEES] : [facts.employees]
  if (facts.employees === null) unknown.push('l’effectif salarié à la clôture (aucune paie dans Kledg)')
  else if (facts.controlsCompanies) unknown.push('les salariés des sociétés détenues à plus de la moitié, qui comptent dans l’effectif')
  const previousRead = facts.previous ? (facts.previous.employees === null ? [0, HIGH_EMPLOYEES] : [facts.previous.employees]) : [null]
  // Subject for the exercice just closed when the exercice before met the criterion (L232-2, R232-2)
  const previouslySubject =
    facts.previouslySubject ??
    (facts.previous && facts.previous.employees !== null
      ? (() => {
          const before = provisionalDocumentsLaw({ asOf: facts.closing, employees: facts.previous.employees, turnoverCents: facts.previous.turnoverCents, previouslySubject: false })
          return before !== null && before.criterionMet
        })()
      : false)
  const results = []
  for (const employees of employeesRead)
    for (const previousEmployees of previousRead) {
      const law = provisionalDocumentsLaw({
        asOf: facts.closing,
        ...(facts.nextFiscalYearEnd ? { nextFiscalYearEnd: facts.nextFiscalYearEnd } : {}),
        employees,
        turnoverCents: facts.turnoverCents,
        ...(facts.previous && previousEmployees !== null ? { previousExercice: { employees: previousEmployees, turnoverCents: facts.previous.turnoverCents } } : {}),
        previouslySubject,
      })
      if (!law) return null
      results.push(law)
    }
  const first = results[0]
  const required = results.every((r) => r.required === first.required) ? first.required : null
  const withDocs = results.find((r) => r.required) ?? first
  const documents =
    required === true
      ? withDocs.documents.map((d) => ({ kind: d.kind, ruleId: PROVISIONAL_DOCUMENT_RULES[d.kind], label: PROVISIONAL_DOCUMENT_LABELS[d.kind], dueBy: d.dueBy, communicateBy: d.communicateBy, auditorObservationsBy: d.auditorObservationsBy }))
      : []
  // R232-6: the last day to send a document drawn up today
  const todaySource = textSource('C. com., art. R232-6', Ccom_r232_6, facts.today)
  const today = todaySource ? { lastDay: isoDate(Ccom_r232_6.communication({ dateAppreciationIn: date(facts.today) }).dernierJour) } : null
  const sources = [...withDocs.sources, ...(todaySource ? [todaySource] : [])].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  const summary =
    required === true
      ? `La société atteint le seuil de salariés ou de chiffre d’affaires de l’article R232-2 du Code de commerce\u00a0: elle établit les documents de gestion prévisionnelle de l’exercice suivant (${documents.length} documents), chacun dans son délai, et les adresse avec un rapport au commissaire aux comptes et au comité social et économique dans les huit jours. Kledg ne les établit pas.`
      : required === false
        ? `La société n’atteint ni le seuil de salariés ni celui de chiffre d’affaires de l’article R232-2 du Code de commerce à la clôture du ${fr(facts.closing)}\u00a0: pas de documents de gestion prévisionnelle.`
        : `Kledg ne peut dire si la société établit les documents de gestion prévisionnelle sans ${unknown.join(' et ')}.`
  return { required, unknown: required === null ? unknown : [], documents, communicateIfDrawnUpToday: today ? today.lastDay : null, summary, sources }
}
