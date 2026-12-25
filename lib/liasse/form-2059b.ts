/**
 * Tableau n° 2059-B-SD, suivi des plus-values à court terme et des
 * plus-values de fusion ou d'apport. Kledg does not follow a spread
 * taxation: the lines are typed (answers.ts, grids yearGains2059B,
 * earlierGains2059B and contributionGains2059B), the amount left to
 * reintegrate of each line (the gain at the origin, "montant total de la
 * plus-value réalisée à l'origine et non du solde restant à réintégrer à la
 * clôture de l'exercice précédent", less what was reintegrated before and
 * what is reintegrated this year) and TOTAL 1, TOTAL 2 and TOTAL of cadre B
 * are computed.
 *
 * "Le dispositif d'étalement de l'imposition des plus-values à court terme
 * n'est pas applicable aux plus-values réalisées par les entreprises
 * soumises à l'impôt sur les sociétés" (notice n° 2032-NOT-SD, 2059-B),
 * except the gains born of insurance or expropriation indemnities spread
 * over the depreciation already practised (CGI art. 39 quaterdecies, 1 ter,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046860376),
 * line "sur une durée différente": a warning says so when the 3 or 10 year
 * lines are used.
 *
 * Whole euros: each typed amount is rounded, the amount left comes from the
 * rounded columns: both come from `suiviDesPlusValues` of the 2059-B module. The form prints no box code. Source: form n° 2059-B-SD 2026.
 */

import { CONTRIBUTION_GAIN_ROWS, EARLIER_GAIN_ROWS, YEAR_GAIN_ROWS, answered, centsAt, rowAnswered, textAt, type GridRow, type LiasseAnswers, type LiasseGridId } from './answers'
import * as F2059B2025 from '@kledg/law/F2050_2025_2059_b'
import * as F2059B2026 from '@kledg/law/F2050_2026_2059_b'
import { money } from '@kledg/law/valeurs'
import { cell, check, eurosAmount, lawEuros, lawModule, manual, wholeEuros, type LiasseCheck, type LiasseForm, type LiasseRow, type LiasseSection, liasseDay } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2059-B-SD held (2025 and 2026), each to its module
const F2059B = { 2025: { suiviDesPlusValues: F2059B2025.suiviDesPlusValues }, 2026: { suiviDesPlusValues: F2059B2026.suiviDesPlusValues } }

const COLUMNS = ["Montant net des plus-values réalisées à l'origine", 'Montant antérieurement réintégré', "Montant rapporté au résultat de l'exercice", 'Montant restant à réintégrer'] as const
const COMPUTED = 'Calculé sur les montants saisis.'

interface Group {
  rows: LiasseRow[]
  excess: string[]
}

function group(answers: LiasseAnswers, grid: LiasseGridId, rows: readonly GridRow[], totalLabel: string, withOrigin: boolean, millesime: number): Group {
  const lines = rows
    // Cadre B lists the operations typed only; cadre A prints every line
    .filter((r) => !withOrigin || rowAnswered(answers, grid, r.id))
    .map((r) => ({
      id: r.id,
      label: withOrigin ? textAt(answers, grid, r.id, 'origin') || r.label : r.label,
      cents: { netGainCents: centsAt(answers, grid, r.id, 'netGain'), previouslyReintegratedCents: centsAt(answers, grid, r.id, 'previously'), reintegratedThisYearCents: centsAt(answers, grid, r.id, 'reintegrated') },
    }))
  // The amount left on each line and the four totals: `suiviDesPlusValues` of the 2059-B module
  const r = lawModule(F2059B, millesime, '2059-B-SD').suiviDesPlusValues({
    montantsNetsIn: lines.map((l) => money(l.cents.netGainCents)),
    anterieurementReintegresIn: lines.map((l) => money(l.cents.previouslyReintegratedCents)),
    rapportesAuResultatIn: lines.map((l) => money(l.cents.reintegratedThisYearCents)),
  })
  const law = {
    remaining: r.restantAReintegrer.map(lawEuros),
    totals: {
      netGains: lawEuros(r.totalMontantsNets),
      previouslyReintegrated: lawEuros(r.totalAnterieurementReintegres),
      reintegratedThisYear: lawEuros(r.totalRapportesAuResultat),
      remaining: lawEuros(r.totalRestantAReintegrer),
    },
  }
  const withValues = lines.map((l, i) => ({
    ...l,
    values: [wholeEuros(l.cents.netGainCents, liasseDay(millesime)), wholeEuros(l.cents.previouslyReintegratedCents, liasseDay(millesime)), wholeEuros(l.cents.reintegratedThisYearCents, liasseDay(millesime)), law.remaining[i]],
  }))
  const totals = [law.totals.netGains, law.totals.previouslyReintegrated, law.totals.reintegratedThisYear, law.totals.remaining]
  const rowOf = (id: string, label: string, values: readonly number[], total: boolean): LiasseRow => ({
    id,
    label,
    ...(total ? { total } : {}),
    cells: COLUMNS.map((column, i) => cell(null, column, eurosAmount(values[i]), 'answer', total || i === 3 ? { note: COMPUTED } : {})),
  })
  return { rows: [...withValues.map((l) => rowOf(`${grid}-${l.id}`, l.label, l.values, false)), rowOf(`${grid}-total`, totalLabel, totals, true)], excess: withValues.filter((l) => l.values[3] < 0).map((l) => l.label) }
}

export function buildForm2059B(answers: LiasseAnswers, millesime: number): LiasseForm {
  const typed = answered(answers, 'yearGains2059B', 'earlierGains2059B', 'contributionGains2059B')
  const year = group(answers, 'yearGains2059B', YEAR_GAIN_ROWS, 'Total 1', false, millesime)
  const earlier = group(answers, 'earlierGains2059B', EARLIER_GAIN_ROWS, 'Total 2', false, millesime)
  const contributions = group(answers, 'contributionGains2059B', CONTRIBUTION_GAIN_ROWS, 'Total', true, millesime)
  const excess = [...year.excess, ...earlier.excess, ...contributions.excess]
  const checks: LiasseCheck[] = typed
    ? [
        check(
          '2059b-remaining',
          'Montant restant à réintégrer positif ou nul sur chaque ligne',
          excess.length === 0,
          `Les réintégrations dépassent la plus-value d'origine (${excess.join(' ; ')}) : la première colonne est la plus-value réalisée à l'origine, non le solde de l'exercice précédent.`,
        ),
      ]
    : []
  const spreadAtIs = ['threeYears', 'tenYears'].some((id) => rowAnswered(answers, 'yearGains2059B', id)) || EARLIER_GAIN_ROWS.filter((r) => r.id.startsWith('3-')).some((r) => rowAnswered(answers, 'earlierGains2059B', r.id))
  const sections: LiasseSection[] = [
    { id: 'year-gains', title: "Cadre A. Plus-values à court terme réalisées au cours de l'exercice", columns: [...COLUMNS], rows: year.rows },
    { id: 'earlier-gains', title: 'Cadre A. Plus-values à court terme réalisées au cours des exercices antérieurs', columns: [...COLUMNS], rows: earlier.rows },
    {
      id: 'contribution-kind',
      title: 'Cadre B. Nature des plus-values',
      columns: null,
      rows: answered(answers, 'contributionGains2059B')
        ? [
            { id: 'merger', label: "Plus-values de fusion, d'apport partiel ou de scission", cells: [manual(null, "Plus-values de fusion, d'apport partiel ou de scission (personnes morales soumises à l'impôt sur les sociétés seulement)", 'Case à cocher selon la nature des opérations saisies.')] },
            { id: 'individual', label: "Plus-values d'apport à une société d'une activité professionnelle exercée à titre individuel", cells: [manual(null, "Plus-values d'apport à une société d'une activité professionnelle exercée à titre individuel (toutes sociétés)", 'Case à cocher selon la nature des opérations saisies.')] },
          ]
        : [],
      note: 'Aucune plus-value de fusion ou d’apport saisie.',
    },
    { id: 'contribution-gains', title: 'Cadre B. Plus-values réintégrées dans les résultats des sociétés bénéficiaires des apports', columns: [...COLUMNS], rows: contributions.rows },
  ]
  return {
    id: '2059-B',
    number: '2059-B-SD',
    title: "Suivi des plus-values à court terme et des plus-values de fusion ou d'apport",
    sections,
    checks,
    warnings: spreadAtIs
      ? ["L'étalement sur 3 ans ou sur 10 ans des plus-values à court terme ne s'applique pas aux entreprises soumises à l'impôt sur les sociétés (notice n° 2032-NOT-SD) : seule la ligne « durée différente » (indemnités d'assurance ou d'expropriation, article 39 quaterdecies, 1 ter du CGI) les concerne."]
      : [],
    required: { value: typed, reason: typed ? null : "Aucune plus-value dont l'imposition est étalée, ni plus-value de fusion ou d'apport à réintégrer : rien de saisi, néant." },
  }
}
