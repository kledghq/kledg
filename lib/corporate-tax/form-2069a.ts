/**
 * Crédits d'impôt pour dépenses de recherche, form 2069-A-SD, from the
 * research and innovation expenses typed on the impôt sur les sociétés
 * worksheet (manual kinds research-* and innovation, adjustments.ts). The
 * lines the declarant fills are placed by Kledg; every line the form
 * computes comes from `creditsRecherche` of the Cir2069a module on the millésime of the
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

import * as Cir2069a_2026 from '@kledg/law/Cir2069a_2026_credits'
import { cents, money } from '@kledg/law/valeurs'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import type { ManualLine } from './adjustments'
import { liasseMillesimeOf } from './rules'

/** A line of the 2069-A-SD Kledg fills, by its number on the form. */
type Form2069AInputLine = '1' | '3a' | '16a' | '23a' | '65'

/** A line the form computes that Kledg shows (`creditsRecherche`), by its number. */
type Form2069AComputedLine = '6' | '7' | '14' | '17' | '18' | '21' | '22' | '26a' | '34a' | '35a' | '36' | '38a' | '46a' | '70' | '71' | '76a' | '77' | '79a' | '80a'

// LAW-IN-KLEDG: the millésimes of the 2069-A-SD held (2026), each to its module, with the form and its notice
const FORM_2069A: Record<number, { creditsRecherche: typeof Cir2069a_2026.creditsRecherche; sources: Array<{ label: string; url: string }> }> = {
  2026: {
    creditsRecherche: Cir2069a_2026.creditsRecherche,
    sources: [
      { label: 'Formulaire 2069-A-SD (cerfa n° 11081*28)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2069-a-sd/2026/2069-a-sd_5266.pdf' },
      { label: 'Notice 2069-A-NOT-SD (n° 50489#28)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2069-a-sd/2026/2069-a-sd_5270.pdf' },
    ],
  },
}

/** Every line the declarant fills on the 2069-A-SD (`creditsRecherche`), the ones Kledg does not fill at zero. */
const INPUT_LINES = ['ligne1In', 'ligne1JusquAu14FevrierIn', 'ligne2In', 'ligne3aIn', 'ligne3aJusquAu14FevrierIn', 'ligne3bIn', 'ligne3bJusquAu14FevrierIn', 'ligne4In', 'ligne4JusquAu14FevrierIn', 'ligne5In', 'ligne8In', 'ligne9In', 'ligne10In', 'ligne11In', 'ligne12In', 'ligne13In', 'ligne15aIn', 'ligne15bIn', 'ligne16aIn', 'ligne16bIn', 'ligne23aIn', 'ligne23bIn', 'ligne24In', 'ligne25In', 'ligne26bIn', 'ligne27In', 'ligne28In', 'ligne30In', 'ligne31In', 'ligne32In', 'ligne33bIn', 'ligne37In', 'ligne41In', 'ligne78In', 'ligne89In', 'ligne43In', 'ligne65In', 'ligne66In', 'ligne67In', 'ligne68In', 'ligne69In', 'ligne72In', 'ligne73In', 'ligne74In', 'ligne75In', 'ligne76bIn', 'ligne76cIn', 'ligne76dIn', 'ligne81In', 'ligne82aIn', 'ligne82bIn', 'ligne84In', 'ligne85In', 'ligne87In'] as const satisfies ReadonlyArray<keyof Cir2069a_2026.CreditsRechercheIn>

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
  const held = nearestHeldMillesime(liasseMillesimeOf(closing), (millesime) => millesime in FORM_2069A)
  if (!held) return null
  const form = FORM_2069A[held.millesime]
  const args = Object.fromEntries(INPUT_LINES.map((key) => [key, money(0)])) as Record<(typeof INPUT_LINES)[number], ReturnType<typeof money>>
  for (const [line, c] of Object.entries(linesCents) as Array<[Form2069AInputLine, number]>) args[`ligne${line}In`] = money(c, `linesCents.${line}`)
  const r = form.creditsRecherche(args)
  const computed = (line: Form2069AComputedLine) => cents(r[`ligne${line}`]) / 100
  const rows = SHOWN.flatMap((line): Form2069ARow[] => {
    const typed = linesCents[line as Form2069AInputLine]
    const input = (Object.values(LINE_OF_KIND) as string[]).includes(line)
    if (input && typed === undefined) return []
    const amount = typed !== undefined ? Math.round(typed / 100) : computed(line as Form2069AComputedLine)
    if (amount === 0) return []
    return [{ line, label: LABELS[line] ?? `Ligne ${line}`, amount, computed: typed === undefined }]
  })
  return { ...held, rows, frameIIIB: r.cadreIiiB, totalCredit: computed('80a'), sources: form.sources }
}
