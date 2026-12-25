/**
 * Tableau n° 2054 bis-SD, écarts de réévaluation sur immobilisations
 * amortissables: filed by the companies that revalued their depreciable
 * assets under CGI art. 238 bis J, "jusqu'à (et y compris) l'exercice au
 * cours duquel la provision spéciale (col. 6) devient nulle". Neither the
 * books nor the register hold the revaluation item by item: the columns are
 * typed (answers.ts, grids revaluation2054bis and imputedDeficits2054bis),
 * the arithmetic of the form is computed here.
 *
 * Cadre A, lines 1 to 9: the gap ("col. 1 - col. 2"), the cumulative use of
 * the extra depreciation margin at the end (column 5: "le montant total des
 * sommes portées aux colonnes 3 et 4" and "le montant cumulé à la fin de
 * l'exercice précédent"), the special provision at the end (column 6:
 * "(col. 1 - col. 2) - col. 5") and the totals of line 10; the total of
 * column 6 goes to "Provisions réglementées" of the 2051-SD. Cadre B: line 2
 * is the columns 3 and 4 of cadre A times the deficit imputed over the
 * provision it was imputed on, line 3 is line 1 less line 2.
 *
 * Whole euros: each typed amount is rounded, the computed columns come from
 * the rounded ones, by `ecartsDeReevaluation` and
 * `deficitsImputesSurLaProvisionSpeciale` of the 2054 bis module. The form prints no box
 * code. Source: form n° 2054 bis-SD 2026 (liasse 2050, cerfa n° 15949*08).
 */

import { REVALUATION_ROWS, answered, centsAt, rowAnswered, type LiasseAnswers } from './answers'
import * as F2054Bis2025 from '@kledg/law/F2050_2025_2054_bis'
import * as F2054Bis2026 from '@kledg/law/F2050_2026_2054_bis'
import { money } from '@kledg/law/valeurs'
import { cell, check, eurosAmount, lawEuros, lawModule, wholeEuros, type LiasseCheck, type LiasseForm, type LiasseRow, liasseDay } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2054 bis-SD held (2025 and 2026), each to its module
const F2054Bis = { 2025: { deficitsImputesSurLaProvisionSpeciale: F2054Bis2025.deficitsImputesSurLaProvisionSpeciale, ecartsDeReevaluation: F2054Bis2025.ecartsDeReevaluation }, 2026: { deficitsImputesSurLaProvisionSpeciale: F2054Bis2026.deficitsImputesSurLaProvisionSpeciale, ecartsDeReevaluation: F2054Bis2026.ecartsDeReevaluation } }

const GRID = 'revaluation2054bis' as const
const DEFICITS = 'imputedDeficits2054bis' as const
const COLUMNS = [
  'Augmentation du montant brut des immobilisations (col. 1)',
  'Augmentation du montant des amortissements (col. 2)',
  "Suppléments d'amortissement de l'exercice (col. 3)",
  'Fraction résiduelle correspondant aux éléments cédés (col. 4)',
  "Montant cumulé à la fin de l'exercice (col. 5)",
  "Provision spéciale à la fin de l'exercice (col. 6)",
] as const
const COMPUTED = 'Calculé sur les montants saisis.'

export function buildForm2054Bis(answers: LiasseAnswers, millesime: number): LiasseForm {
  const typed = answered(answers, GRID, DEFICITS)
  const typedRows = REVALUATION_ROWS.map((r) => {
    const cents = (column: string) => centsAt(answers, GRID, r.id, column)
    return {
      grossIncreaseCents: cents('grossIncrease'),
      depreciationIncreaseCents: cents('depreciationIncrease'),
      extraDepreciationCents: cents('extraDepreciation'),
      residualFractionCents: cents('residualFraction'),
      previousCumulativeCents: cents('previousCumulative'),
    }
  })
  // Columns 5 and 6 and line 10: `ecartsDeReevaluation` of the 2054 bis module
  const form = lawModule(F2054Bis, millesime, '2054 bis-SD')
  const column = (key: keyof (typeof typedRows)[number]) => typedRows.map((t) => money(t[key], key))
  const r = form.ecartsDeReevaluation({
    augmentationsDuBrutIn: column('grossIncreaseCents'),
    augmentationsDesAmortissementsIn: column('depreciationIncreaseCents'),
    supplementsDAmortissementIn: column('extraDepreciationCents'),
    fractionsResiduellesIn: column('residualFractionCents'),
    cumulsPrecedentsIn: column('previousCumulativeCents'),
  })
  const law = {
    rows: r.cumulsFin.map((cumulative, i) => ({ cumulative: lawEuros(cumulative), specialProvision: lawEuros(r.provisionsSpeciales[i]) })),
    totals: [r.totalColonne1, r.totalColonne2, r.totalColonne3, r.totalColonne4, r.totalColonne5, r.totalColonne6].map(lawEuros),
  }
  const lines = REVALUATION_ROWS.map((r, i) => {
    const t = typedRows[i]
    const computed = law.rows[i]
    return {
      id: r.id,
      label: r.label,
      values: [wholeEuros(t.grossIncreaseCents, liasseDay(millesime)), wholeEuros(t.depreciationIncreaseCents, liasseDay(millesime)), wholeEuros(t.extraDepreciationCents, liasseDay(millesime)), wholeEuros(t.residualFractionCents, liasseDay(millesime)), computed.cumulative, computed.specialProvision],
    }
  })
  const totals = law.totals
  const rowOf = (id: string, label: string, values: readonly number[], total: boolean): LiasseRow => ({
    id,
    label,
    ...(total ? { total } : {}),
    cells: COLUMNS.map((column, i) => cell(null, column, eurosAmount(values[i]), 'answer', total || i >= 4 ? { note: COMPUTED } : {})),
  })
  const line1 = wholeEuros(centsAt(answers, DEFICITS, 'cadreB', 'openingFraction'), liasseDay(millesime))
  const sumOf = (key: 'extraDepreciationCents' | 'residualFractionCents') => typedRows.reduce((s, t) => s + t[key], 0)
  const imputed = form.deficitsImputesSurLaProvisionSpeciale({
    ligne1In: money(centsAt(answers, DEFICITS, 'cadreB', 'openingFraction'), 'openingFractionCents'),
    totalColonne3In: money(sumOf('extraDepreciationCents'), 'column3TotalCents'),
    totalColonne4In: money(sumOf('residualFractionCents'), 'column4TotalCents'),
    deficitImputeIn: money(centsAt(answers, DEFICITS, 'cadreB', 'imputedDeficit'), 'imputedDeficitCents'),
    provisionALImputationIn: money(centsAt(answers, DEFICITS, 'cadreB', 'provisionAtImputation'), 'provisionAtImputationCents'),
  })
  const cadreBLaw = { line2: lawEuros(imputed.ligne2), line3: lawEuros(imputed.ligne3) }
  const line2 = cadreBLaw.line2
  const cadreB = [
    cell(null, "1. Fraction incluse dans la provision spéciale au début de l'exercice", eurosAmount(line1), 'answer'),
    cell(null, "2. Fraction rattachée au résultat de l'exercice", eurosAmount(line2), 'answer', { note: 'Colonnes 3 et 4 du cadre A, multipliées par le déficit imputé sur la provision au moment de l’imputation.' }),
    cell(null, "3. Fraction incluse dans la provision spéciale en fin d'exercice", eurosAmount(cadreBLaw.line3), 'answer', { note: COMPUTED }),
  ]
  const negative = lines.filter((l) => l.values[5] < 0)
  const checks: LiasseCheck[] = typed
    ? [
        check(
          '2054bis-provision',
          "Provision spéciale à la fin de l'exercice (col. 6) positive ou nulle sur chaque ligne",
          negative.length === 0,
          `La marge supplémentaire d'amortissement utilisée dépasse l'écart de réévaluation sur ${negative.length > 1 ? 'les lignes' : 'la ligne'} ${negative.map((l) => l.id).join(', ')} : vérifiez les colonnes 1 à 4 et le cumul précédent.`,
        ),
      ]
    : []
  return {
    id: '2054-bis',
    number: '2054 bis-SD',
    title: 'Tableau des écarts de réévaluation sur immobilisations amortissables',
    sections: [
      { id: 'revaluation', title: 'Cadre A. Détermination du montant des écarts et utilisation de la marge supplémentaire d’amortissement', columns: [...COLUMNS], rows: [...lines.map((l) => rowOf(`revaluation-${l.id}`, `${l.id}. ${l.label}`, l.values, false)), rowOf('revaluation-total', '10. Totaux', totals, true)] },
      {
        id: 'imputed-deficits',
        title: 'Cadre B. Déficits reportables au 31 décembre 1976 imputés sur la provision spéciale au point de vue fiscal',
        columns: null,
        rows: rowAnswered(answers, DEFICITS, 'cadreB') ? cadreB.map((c, i) => ({ id: `imputed-${i}`, label: c.label, total: i === 2, cells: [c] })) : [],
        note: 'Servi par les seules entreprises qui ont imputé ces déficits sur la provision spéciale : rien de saisi.',
      },
    ],
    checks,
    warnings: typed && totals[5] !== 0 ? ['Le total de la colonne 6 est à reporter au passif du bilan (tableau n° 2051-SD), ligne « Provisions réglementées ».'] : [],
    required: { value: typed, reason: typed ? null : "Tableau à joindre seulement après la réévaluation légale des immobilisations amortissables (article 238 bis J du CGI) : rien de saisi, néant." },
  }
}
