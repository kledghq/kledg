/**
 * The liasse fiscale of a fiscal year as the page, the exports and the MCP
 * tool read it (pure): every table of the company's regime with where Kledg
 * prepares it, the tables prepared here with their cells, checks and
 * warnings, and the official sources.
 */

import type { CorporateTaxRegime } from '@/lib/corporate-tax/compute'
import { coverageOf, type LiasseForm } from './cells'
import * as Cgian3_38 from '@kledg/law/Cgian3_38'
import { date, textInForce, UNIT } from '@kledg/law/valeurs'
import type { MillesimeChoice } from '@/lib/forms/millesime'
import { FILING_NOTE, LIASSE_TABLES, liasseSources, RETURN_DOCUMENT_LABELS, type LiasseSource, type TableStatus } from './tables'

export interface LiasseTable {
  id: string
  number: string
  title: string
  status: TableStatus
  href: string | null
  note: string | null
  /** Tables prepared here: cells computed and cells to fill by hand, checks to look at, whether it is due. */
  coverage: { computed: number; manual: number; checksToReview: number; required: boolean } | null
}

export interface LiasseView {
  /**
   * ready: the liasse of the regime; not-subject: the company is not subject
   * to the impôt sur les sociétés (impôt sur le revenu, micro); missing-regime:
   * its regime is not set.
   */
  status: 'ready' | 'not-subject' | 'missing-regime'
  regime: CorporateTaxRegime | null
  company: { name: string; siren: string }
  fiscalYear: { id: string; year: number; startDate: string; endDate: string; isClosed: boolean }
  tables: LiasseTable[]
  forms: LiasseForm[]
  /** The millésime of the forms filled: the closing's (`requestedMillesime`, liasseMillesimeOf), else the nearest one @kledg/law holds (a warning says so); null without tables. */
  millesime: MillesimeChoice | null
  warnings: string[]
  sources: LiasseSource[]
  filing: string
}

export interface AssembleInput {
  status: LiasseView['status']
  regime: CorporateTaxRegime | null
  company: LiasseView['company']
  fiscalYear: LiasseView['fiscalYear']
  forms: LiasseForm[]
  millesime?: MillesimeChoice | null
  warnings: string[]
}

export function assembleLiasse(input: AssembleInput): LiasseView {
  const regime = input.status === 'ready' ? input.regime : null
  const tables: LiasseTable[] = regime
    ? LIASSE_TABLES[regime].map((def) => {
        const form = def.status === 'here' ? input.forms.find((f) => f.id === def.id) : undefined
        const coverage = form ? { ...coverageOf(form), checksToReview: form.checks.filter((c) => !c.ok).length, required: form.required.value } : null
        return { ...def, coverage }
      })
    : []
  return {
    status: input.status,
    regime,
    company: input.company,
    fiscalYear: input.fiscalYear,
    tables,
    forms: regime ? input.forms : [],
    millesime: regime ? (input.millesime ?? null) : null,
    warnings: regime ? [...input.warnings, ...attachmentWarnings(regime, input.fiscalYear.endDate)] : input.warnings,
    sources: regime ? liasseSources(regime) : [],
    filing: FILING_NOTE,
  }
}

/**
 * The documents CGI ann. III art. 38 asks to attach for the regime at the
 * closing (@kledg/law Cgian3_38.documentsJoints, a company being a legal person;
 * value added and revaluation as the tables 2033-E, 2059-E and 2054 bis
 * already ask) that no table of the liasse carries: a notice to attach them.
 */
function attachmentWarnings(regime: CorporateTaxRegime, closing: string): string[] {
  if (textInForce(Cgian3_38, closing) === null) return [`Kledg ne connaît pas la liste des documents à joindre à la déclaration de résultat en vigueur le ${closing} (CGI, annexe III, art. 38).`]
  const carried = new Set(LIASSE_TABLES[regime].flatMap((t) => t.documents))
  const law = Cgian3_38.documentsJoints({
    dateAppreciationIn: date(closing),
    regimeIn: regime === 'normal' ? Cgian3_38.Regime.ReelNormal(UNIT) : Cgian3_38.Regime.ReelSimplifie(UNIT),
    personneMoraleIn: true,
    valeurAjouteeADeclarerIn: true,
    ecartsDeReevaluationIn: true,
  })
  const missing = law.documents.map((d) => d.tag).filter((d) => !carried.has(d))
  return missing.length === 0 ? [] : [`À joindre aussi à la déclaration, hors des tableaux de la liasse : ${missing.map((d) => RETURN_DOCUMENT_LABELS[d]).join(' ; ')} (CGI, annexe III, art. 38).`]
}
