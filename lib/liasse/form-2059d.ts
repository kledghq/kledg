/**
 * Tableau n° 2059-D-SD, réserve spéciale des plus-values à long terme et
 * réserve spéciale des provisions pour fluctuation des cours (personnes
 * morales soumises à l'impôt sur les sociétés seulement). "Le suivi de la
 * réserve spéciale des plus-values à long terme concerne en principe
 * exclusivement les entreprises dont le montant des sommes inscrites dans la
 * réserve spéciale était supérieur à 200 millions d'euros et qui n'ont pas
 * opté pour le virement optionnel en réserve ordinaire avant le 31 décembre
 * 2006" (notice n° 2032-NOT-SD, 2059-D), and a company that takes over the
 * reserve of an absorbed one (CGI art. 210 A, 3). The books do not split the
 * reserve by rate of taxation: the lines are typed (answers.ts, grids
 * specialReserve2059D and priceFluctuation2059D).
 *
 * Cadre I, by sub-account (the rates of the columns of the millésime,
 * `sousComptesDeLaReserve` of the 2059-D module: 10 %, 15 %, 18 %, 19 % and 25 % on
 * the forms of 2025 and 2026):
 * line 3 "TOTAL (lignes 1 et 2)", line 6 "TOTAL (lignes 4 et 5)", line 7
 * "Montant de la réserve spéciale à la clôture de l'exercice (ligne 3 -
 * ligne 6)". Cadre II: closing = opening + reserve of the absorbed
 * companies - withdrawals (columns 3 and 4). The withdrawals of line 4 and
 * of column 3 are added back to the taxable profit (line WQ of the
 * 2058-A-SD): a warning says so, the worksheet does not take it by itself.
 *
 * Whole euros: each typed amount is rounded; lines 3, 6, 7 and the closing
 * of cadre II come from `reserveSpecialeDesPlusValues` and
 * `reserveSpecialeFluctuationDesCours` of the 2059-D module (totals of rounded lines). The form prints no box code.
 * Source: form n° 2059-D-SD 2026.
 */

import { answered, centsAt, type LiasseAnswers } from './answers'
import * as F2059D2025 from '@kledg/law/F2050_2025_2059_d'
import * as F2059D2026 from '@kledg/law/F2050_2026_2059_d'
import { money, percentOf } from '@kledg/law/valeurs'
import { cell, check, eurosAmount, lawEuros, lawModule, wholeEuros, type LiasseCheck, type LiasseForm, type LiasseRow, liasseDay } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2059-D-SD held (2025 and 2026), each to its module
const F2059D = { 2025: { reserveSpecialeDesPlusValues: F2059D2025.reserveSpecialeDesPlusValues, reserveSpecialeFluctuationDesCours: F2059D2025.reserveSpecialeFluctuationDesCours, sousComptesDeLaReserve: F2059D2025.sousComptesDeLaReserve }, 2026: { reserveSpecialeDesPlusValues: F2059D2026.reserveSpecialeDesPlusValues, reserveSpecialeFluctuationDesCours: F2059D2026.reserveSpecialeFluctuationDesCours, sousComptesDeLaReserve: F2059D2026.sousComptesDeLaReserve } }

const GRID = 'specialReserve2059D' as const
const FLUCTUATION = 'priceFluctuation2059D' as const
const COMPUTED = 'Calculé sur les montants saisis.'
const LINES: ReadonlyArray<{ line: string; label: string }> = [
  { line: '1', label: "1. Montant de la réserve spéciale à la clôture de l'exercice précédent (N - 1)" },
  { line: '2', label: "2. Réserves figurant au bilan des sociétés absorbées au cours de l'exercice" },
  { line: '3', label: '3. Total (lignes 1 et 2)' },
  { line: '4', label: "4. Prélèvements opérés donnant lieu à complément d'IS" },
  { line: '5', label: "5. Prélèvements opérés ne donnant pas lieu à complément d'IS" },
  { line: '6', label: '6. Total (lignes 4 et 5)' },
  { line: '7', label: "7. Montant de la réserve spéciale à la clôture de l'exercice (ligne 3 - ligne 6)" },
]

export function buildForm2059D(answers: LiasseAnswers, millesime: number): LiasseForm {
  const typed = answered(answers, GRID, FLUCTUATION)
  const cents = (line: string, rate: string) => centsAt(answers, GRID, line, rate)
  const m2059D = lawModule(F2059D, millesime, '2059-D-SD')
  const rates = m2059D.sousComptesDeLaReserve({}).taux.map((t) => String(percentOf(t)))
  // Lines 3, 6 and 7 of each sub-account: `reserveSpecialeDesPlusValues` of the 2059-D module, the sub-accounts in the order of the columns
  const line = (n: string) => rates.map((rate) => money(cents(n, rate)))
  const special = m2059D.reserveSpecialeDesPlusValues({ ligne1In: line('1'), ligne2In: line('2'), ligne4In: line('4'), ligne5In: line('5') })
  const law = {
    accounts: Object.fromEntries(rates.map((rate, i) => [rate, { line3: lawEuros(special.ligne3[i] ?? money(0)), line6: lawEuros(special.ligne6[i] ?? money(0)), line7: lawEuros(special.ligne7[i] ?? money(0)) }])),
  }
  const accounts = rates.map((rate) => {
    const euros = (line: string) => wholeEuros(cents(line, rate), liasseDay(millesime))
    const lines = (law.accounts as Record<string, { line3: number; line6: number; line7: number }>)[rate]
    return { rate, values: { '1': euros('1'), '2': euros('2'), '3': lines.line3, '4': euros('4'), '5': euros('5'), '6': lines.line6, '7': lines.line7 } as Record<string, number> }
  })
  const rows: LiasseRow[] = LINES.map(({ line, label }) => {
    const computed = line === '3' || line === '6' || line === '7'
    return { id: `reserve-${line}`, label, ...(computed ? { total: true } : {}), cells: accounts.map((a) => cell(null, `Taxées à ${a.rate} %`, eurosAmount(a.values[line]), 'answer', computed ? { note: COMPUTED } : {})) }
  })
  const fc = (column: string) => centsAt(answers, FLUCTUATION, 'reserve', column)
  const f = (column: string) => wholeEuros(fc(column), liasseDay(millesime))
  const closing = lawEuros(
    m2059D.reserveSpecialeFluctuationDesCours({
      ouvertureIn: money(fc('opening')),
      societesAbsorbeesIn: money(fc('absorbed')),
      prelevesAvecComplementIn: money(fc('withdrawnWithTax')),
      prelevesSansComplementIn: money(fc('withdrawnWithoutTax')),
    }).cloture,
  )
  const fluctuation: LiasseRow = {
    id: 'price-fluctuation',
    label: 'Réserve spéciale des provisions pour fluctuation des cours',
    cells: [
      cell(null, "Montant de la réserve à l'ouverture de l'exercice", eurosAmount(f('opening')), 'answer'),
      cell(null, "Réserve figurant au bilan des sociétés absorbées au cours de l'année", eurosAmount(f('absorbed')), 'answer'),
      cell(null, "Montants prélevés donnant lieu à complément d'impôt", eurosAmount(f('withdrawnWithTax')), 'answer'),
      cell(null, "Montants prélevés ne donnant pas lieu à complément d'impôt", eurosAmount(f('withdrawnWithoutTax')), 'answer'),
      cell(null, "Montant de la réserve à la clôture de l'exercice", eurosAmount(closing), 'answer', { note: COMPUTED }),
    ],
  }
  const negative = accounts.filter((a) => a.values['7'] < 0).map((a) => `${a.rate} %`)
  const checks: LiasseCheck[] = typed
    ? [
        check('2059d-reserve', 'Réserve spéciale à la clôture (ligne 7) positive ou nulle pour chaque sous-compte', negative.length === 0, `Les prélèvements dépassent la réserve du sous-compte des plus-values taxées à ${negative.join(', ')} : vérifiez les lignes 1, 2, 4 et 5.`),
        check('2059d-fluctuation', 'Réserve pour fluctuation des cours à la clôture positive ou nulle', closing >= 0, 'Les montants prélevés dépassent la réserve à l’ouverture augmentée de celle des sociétés absorbées : vérifiez les colonnes du cadre II.'),
      ]
    : []
  const taxed = accounts.some((a) => a.values['4'] > 0) || f('withdrawnWithTax') > 0
  return {
    id: '2059-D',
    number: '2059-D-SD',
    title: 'Réserve spéciale des plus-values à long terme, réserve spéciale des provisions pour fluctuation des cours',
    sections: [
      { id: 'special-reserve', title: "I. Situation du compte affecté à l'enregistrement de la réserve spéciale pour l'exercice", columns: accounts.map((a) => `Taxées à ${a.rate} %`), rows },
      {
        id: 'price-fluctuation',
        title: 'II. Réserve spéciale des provisions pour fluctuation des cours',
        columns: ["Montant à l'ouverture", 'Réserve des sociétés absorbées', "Prélevés avec complément d'impôt", "Prélevés sans complément d'impôt", 'Montant à la clôture'],
        rows: [fluctuation],
      },
    ],
    checks,
    warnings: taxed
      ? ["Les prélèvements donnant lieu à complément d'impôt (ligne 4 du cadre I, colonne 3 du cadre II) sont à rapporter au résultat imposable de l'exercice, ligne WQ du tableau n° 2058-A-SD : ajoutez-les sur la page Impôt sur les sociétés, Kledg ne les y reporte pas."]
      : [],
    required: { value: typed, reason: typed ? null : "Tableau des seules sociétés qui suivent encore une réserve spéciale des plus-values à long terme ou une réserve pour fluctuation des cours : rien de saisi, néant." },
  }
}
