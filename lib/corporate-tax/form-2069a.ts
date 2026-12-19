/**
 * Crédits d'impôt pour dépenses de recherche, form 2069-A-SD, from the
 * research and innovation expenses typed on the impôt sur les sociétés
 * worksheet (manual kinds research-* and innovation, adjustments.ts). The
 * lines the declarant fills are placed by Kledg; every line the form
 * computes comes from @kledg/law `form2069ALines` on the millésime of the
 * return, else the nearest one it holds (lib/forms/millesime.ts):
 *
 * - research-depreciation: line 1 (dotations aux amortissements des
 *   immobilisations affectées à la recherche);
 * - research-staff: line 3a (dépenses de personnel des chercheurs et
 *   techniciens);
 * - research-entrusted: line 16a (opérations confiées en France à des
 *   organismes agréés sans lien de dépendance; Kledg does not tell France
 *   from another EU or EEA State, line 16b);
 * - research-grants: line 23a (subventions publiques);
 * - innovation: line 65, the first of the innovation expenses (65 to 69:
 *   Kledg holds their total only, which the declarant splits).
 *
 * The first page boxes, cadre III, B (above 100 M€), the shares of
 * partnerships (VI and VII) and the mobilisation of the claim are left to
 * the declarant. Pure, client-safe.
 */

import { form2069ALines, type Form2069AComputedLine, type Form2069AInputLine } from '@kledg/law'
import { readNearestMillesime } from '@/lib/forms/millesime'
import type { ManualLine } from './adjustments'
import { liasseMillesimeOf } from './rules'

/** The line of the form each research kind of the worksheet is typed on. */
const LINE_OF_KIND: Record<'research-depreciation' | 'research-staff' | 'research-entrusted' | 'research-grants' | 'innovation', Form2069AInputLine> = {
  'research-depreciation': '1',
  'research-staff': '3a',
  'research-entrusted': '16a',
  'research-grants': '23a',
  innovation: '65',
}

const LABELS: Partial<Record<Form2069AInputLine | Form2069AComputedLine, string>> = {
  '1': 'Dotations aux amortissements des immobilisations affectées à la recherche',
  '3a': 'Dépenses de personnel des chercheurs et techniciens de recherche',
  '6': 'Autres dépenses de fonctionnement',
  '7': 'Montant total des dépenses de fonctionnement',
  '14': 'Montant total des dépenses de recherche réalisées par l’entreprise',
  '16a': 'Opérations confiées à des organismes agréés sans lien de dépendance (France)',
  '17': 'Total des dépenses de recherche externalisée',
  '18': 'Plafonnement des dépenses de recherche externalisée',
  '21': 'Dépenses de recherche externalisée après plafonnements',
  '22': 'Dépenses de recherche ouvrant droit au crédit d’impôt',
  '23a': 'Subventions publiques remboursables ou non',
  '26a': 'Montant net total des dépenses de recherche',
  '34a': 'Montant net des dépenses de recherche et de collection',
  '35a': 'Dépenses de recherche retenues',
  '36': 'Crédit d’impôt recherche',
  '38a': 'Crédit d’impôt au titre des dépenses de recherche',
  '46a': 'Crédit d’impôt recherche et collection',
  '65': 'Dépenses d’innovation (total des lignes 65 à 69, à répartir)',
  '70': 'Montant total des dépenses d’innovation',
  '71': 'Dépenses d’innovation après plafonnement',
  '76a': 'Montant net des dépenses d’innovation',
  '77': 'Crédit d’impôt innovation',
  '79a': 'Montant total du crédit d’impôt innovation',
  '80a': 'Montant total du crédit d’impôt recherche, collection et innovation',
}

/** The lines shown, in the order of the form: the ones Kledg fills, then those the form computes. */
const SHOWN: ReadonlyArray<Form2069AInputLine | Form2069AComputedLine> = ['1', '3a', '6', '7', '14', '16a', '17', '18', '21', '22', '23a', '26a', '34a', '35a', '36', '38a', '46a', '65', '70', '71', '76a', '77', '79a', '80a']

export interface Form2069ARow {
  line: string
  label: string
  /** Whole euros. */
  amount: number
  /** Typed by the declarant (Kledg places the expense typed on the worksheet), or computed by the form. */
  computed: boolean
}

export interface Form2069AView {
  millesime: number
  requestedMillesime: number
  rows: Form2069ARow[]
  /** Cadre III, B applies (above 100 M€ of expenses): left to the declarant. */
  frameIIIB: boolean
  /** Line 80a, the credit of the form. */
  totalCredit: number
  sources: Array<{ label: string; url: string }>
}

/** The 2069-A-SD of the exercice closed on `closing`; null when no research or innovation expense is typed or @kledg/law holds no millésime of the form. */
export function form2069A(closing: string, lines: readonly ManualLine[]): Form2069AView | null {
  const linesCents: Partial<Record<Form2069AInputLine, number>> = {}
  for (const line of lines) {
    const target = LINE_OF_KIND[line.kind as keyof typeof LINE_OF_KIND]
    if (!target) continue
    linesCents[target] = (linesCents[target] ?? 0) + Math.max(line.amountCents, 0)
  }
  if (Object.keys(linesCents).length === 0) return null
  const law = readNearestMillesime(liasseMillesimeOf(closing), (millesime) => form2069ALines({ millesime, linesCents }))
  if (!law) return null
  const computed = law.lines as Record<string, number>
  const rows = SHOWN.flatMap((line): Form2069ARow[] => {
    const typed = linesCents[line as Form2069AInputLine]
    const amount = typed !== undefined ? Math.round(typed / 100) : computed[line]
    if (amount === undefined || amount === 0) return []
    return [{ line, label: LABELS[line] ?? `Ligne ${line}`, amount, computed: typed === undefined }]
  })
  return { millesime: law.millesime, requestedMillesime: law.requestedMillesime, rows, frameIIIB: law.frameIIIB, totalCredit: law.lines['80a'], sources: law.sources }
}
