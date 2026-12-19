/**
 * The documents de gestion prévisionnelle of the larger commercial
 * companies (C. com. L232-2, R232-2, R232-3, R232-6, R232-7): whether the
 * company draws them up for the exercice after the one closed, which ones,
 * the last day to draw each up, to send it with its report to the
 * commissaire aux comptes and the CSE, and for the auditor's observations.
 *
 * The criterion (the employees at the closing, those of the companies more
 * than half owned included, or the net turnover) and every day are the rule
 * of @kledg/law `provisionalDocuments`; the day to send a document drawn up
 * earlier than its last day is `provisionalDocumentCommunication`. Kledg
 * reads the turnover from the books and the employees at the closing from
 * the payroll; a fact it does not know is read with its lowest and highest
 * values, and the answer depends on it when they differ. Kledg draws up
 * none of these documents. Pure and client-safe.
 */

import { provisionalDocumentCommunication, provisionalDocuments, type LawSource, type ProvisionalDocumentKind } from '@kledg/law'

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
          const before = provisionalDocuments({ asOf: facts.closing, employees: facts.previous.employees, turnoverCents: facts.previous.turnoverCents })
          return before.applicable && before.criterionMet
        })()
      : false)
  const results = []
  for (const employees of employeesRead)
    for (const previousEmployees of previousRead) {
      const law = provisionalDocuments({
        asOf: facts.closing,
        ...(facts.nextFiscalYearEnd ? { nextFiscalYearEnd: facts.nextFiscalYearEnd } : {}),
        employees,
        turnoverCents: facts.turnoverCents,
        ...(facts.previous && previousEmployees !== null ? { previousExercice: { employees: previousEmployees, turnoverCents: facts.previous.turnoverCents } } : {}),
        previouslySubject,
      })
      if (!law.applicable) return null
      results.push(law)
    }
  const first = results[0]
  const required = results.every((r) => r.required === first.required) ? first.required : null
  const withDocs = results.find((r) => r.required) ?? first
  const documents =
    required === true
      ? withDocs.documents.map((d) => ({ kind: d.kind, ruleId: PROVISIONAL_DOCUMENT_RULES[d.kind], label: PROVISIONAL_DOCUMENT_LABELS[d.kind], dueBy: d.dueBy, communicateBy: d.communicateBy, auditorObservationsBy: d.auditorObservationsBy }))
      : []
  const today = provisionalDocumentCommunication({ asOf: facts.today })
  const sources = [...withDocs.sources, ...(today.applicable ? today.sources : [])].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  const summary =
    required === true
      ? `La société atteint le seuil de salariés ou de chiffre d’affaires de l’article R232-2 du Code de commerce\u00a0: elle établit les documents de gestion prévisionnelle de l’exercice suivant (${documents.length} documents), chacun dans son délai, et les adresse avec un rapport au commissaire aux comptes et au comité social et économique dans les huit jours. Kledg ne les établit pas.`
      : required === false
        ? `La société n’atteint ni le seuil de salariés ni celui de chiffre d’affaires de l’article R232-2 du Code de commerce à la clôture du ${fr(facts.closing)}\u00a0: pas de documents de gestion prévisionnelle.`
        : `Kledg ne peut dire si la société établit les documents de gestion prévisionnelle sans ${unknown.join(' et ')}.`
  return { required, unknown: required === null ? unknown : [], documents, communicateIfDrawnUpToday: today.applicable ? today.lastDay : null, summary, sources }
}
