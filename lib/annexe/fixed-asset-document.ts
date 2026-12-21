/**
 * The fixed asset report written as a document (PDF through the document
 * renderer of the approval pack, lib/approval/documents) and as CSV (pure
 * module). Each amount carries the box code of the official form, so the
 * figures are copied into the liasse box by box. The forms are written in
 * whole euros, their totals adding the rounded lines (notice 2032-NOT-SD,
 * "Les arrondis fiscaux"); the checks compare the books to the cent.
 */

import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { buildCsv } from '@/lib/reports/csv-safe'
import { eurosText } from '@/lib/liasse/liasse-document'
import type { AssetColumn, DepreciationColumn, SimplifiedAssetColumn } from './fixed-asset-forms'
import type { FixedAssetReport } from './fixed-asset-report'
import type { FormRow } from './movements'

export const COLUMN_LABELS: { asset: Record<AssetColumn, string>; depreciation: Record<DepreciationColumn, string>; simplified: Record<SimplifiedAssetColumn, string> } = {
  asset: {
    opening: 'Valeur brute au début',
    revaluation: 'Augmentations : réévaluation',
    increase: 'Acquisitions, créations, apports, virements',
    transferOut: 'Diminutions : virements de poste à poste',
    disposal: 'Diminutions : cessions, mises hors service',
    closing: 'Valeur brute à la fin',
    origin: "Réévaluation légale : valeur d'origine",
  },
  depreciation: {
    opening: 'Amortissements au début',
    allowance: "Dotations de l'exercice",
    decrease: 'Diminutions : éléments sortis, reprises',
    closing: 'Amortissements à la fin',
  },
  simplified: {
    opening: 'Valeur brute au début',
    increase: 'Augmentations',
    decrease: 'Diminutions',
    closing: 'Valeur brute à la fin',
  },
}

function cell<C extends string>(row: FormRow<C>, column: C): string {
  const amount = row.boxes[column]
  const code = row.codes[column]
  const value = amount === null ? 'non suivi' : eurosText(amount)
  return code ? `${code} : ${value}` : value
}

function table<C extends string>(rows: readonly FormRow<C>[], columns: readonly C[], labels: Record<C, string>): Block {
  return {
    kind: 'table',
    columns: ['Immobilisations', ...columns.map((c) => labels[c])],
    rows: rows.map((r) => [r.isTotal ? r.label.toUpperCase() : r.label, ...columns.map((c) => cell(r, c))]),
    numeric: columns.map((_, i) => i + 1),
  }
}

/** 2059-A-SD beyond the table of the assets: columns 3 and 5 as typed, lines 13 to 20, cadres A, B and C, and the line N of 2059-C-SD cadre I. */
function gains2059A(report: FixedAssetReport): Block[] {
  const { rows, form2059a, form2059c } = report.disposals
  const typed = form2059a.otherItems.filter((i) => i.shortTerm !== 0 || i.longTerm19 !== 0 || i.longTerm15 !== 0 || i.longTerm0 !== 0 || i.taxableAt19 !== 0)
  if (rows.length === 0 && typed.length === 0) return []
  const result = (euros: number | null) => (euros === null ? 'non suivi' : eurosText(euros))
  const revalued = rows.filter((r) => r.euros.revaluedNet !== null || r.euros.otherDepreciation !== 0)
  return [
    { kind: 'heading', text: 'Formulaire 2059-A-SD : colonnes 3 et 5, lignes 13 à 20, résultats' },
    ...(revalued.length > 0
      ? [{ kind: 'list' as const, items: revalued.map((r) => `${r.label} : valeur nette réévaluée (col. 3) ${r.euros.revaluedNet === null ? 'néant' : eurosText(r.euros.revaluedNet)}, autres amortissements (col. 5) ${eurosText(r.euros.otherDepreciation)}`) }]
      : []),
    ...(typed.length > 0
      ? [
          {
            kind: 'table' as const,
            columns: ['Ligne', 'Court terme', 'Long terme 19 %', 'Long terme 15 % ou 12,80 %', 'Long terme 0 %', 'Taxable à 19 %'],
            rows: typed.map((i) => [`${i.line}. ${i.label}`, eurosText(i.shortTerm), eurosText(i.longTerm19), eurosText(i.longTerm15), eurosText(i.longTerm0), eurosText(i.taxableAt19)]),
            numeric: [1, 2, 3, 4, 5],
          },
        ]
      : []),
    {
      kind: 'list',
      items: [
        `Cadre A, plus ou moins-value nette à court terme : ${result(form2059a.cadreA)}`,
        `Cadre B, plus ou moins-value nette à long terme : ${result(form2059a.cadreB?.total ?? null)}${form2059a.cadreB ? ` (19 % : ${eurosText(form2059a.cadreB.at19)}, 15 % ou 12,80 % : ${eurosText(form2059a.cadreB.at15)}, 0 % : ${eurosText(form2059a.cadreB.at0)})` : ''}`,
        `Cadre C, autres plus-values taxables à 19 % : ${eurosText(form2059a.cadreC)}`,
        ...(form2059c
          ? [`2059-C-SD cadre I : plus-value de l'exercice à 15 % ou 12,8 % ${eurosText(form2059c.yearGain)}, moins-values nettes de l'exercice (ligne N) ${eurosText(form2059c.yearLoss)}, à imputer sur les plus-values à long terme des dix exercices suivants (CGI, art. 39 quindecies, I, 2)`]
          : []),
      ],
    },
  ]
}

export function fixedAssetDocument(report: FixedAssetReport, company: { name: string; siren: string }): GeneratedDocument {
  const fy = report.fiscalYear
  const blocks: Block[] = [
    { kind: 'heading', text: 'Formulaire 2054-SD : immobilisations, cadre A' },
    table(report.form2054, ['opening', 'revaluation', 'increase'] as const, COLUMN_LABELS.asset),
    { kind: 'heading', text: 'Formulaire 2054-SD : immobilisations, cadre B' },
    table(report.form2054, ['transferOut', 'disposal', 'closing', 'origin'] as const, COLUMN_LABELS.asset),
    ...(report.components2054.some((c) => c.euros !== null)
      ? [{ kind: 'list' as const, items: report.components2054.filter((c) => c.euros !== null).map((c) => `${c.box} Dont composants, ${c.label} : ${eurosText(c.euros ?? 0)}`) }]
      : []),
    { kind: 'heading', text: 'Formulaire 2055-SD : amortissements, cadre A' },
    table(report.form2055, ['opening', 'allowance', 'decrease', 'closing'] as const, COLUMN_LABELS.depreciation),
    { kind: 'heading', text: 'Formulaire 2033-C-SD : cadre I, immobilisations' },
    table(report.form2033c.assets, ['opening', 'increase', 'decrease', 'closing'] as const, COLUMN_LABELS.simplified),
    { kind: 'heading', text: 'Formulaire 2033-C-SD : cadre II, amortissements' },
    table(report.form2033c.depreciation, ['opening', 'allowance', 'decrease', 'closing'] as const, COLUMN_LABELS.depreciation),
    { kind: 'heading', text: 'Plus et moins-values : 2033-C-SD cadre III, 2059-A-SD' },
    ...(report.disposals.rows.length === 0
      ? [{ kind: 'note' as const, text: "Aucune sortie d'immobilisation enregistrée dans l'exercice." }]
      : [
          {
            kind: 'table' as const,
            columns: ['Immobilisation (acquise, sortie)', "Valeur d'origine", 'Amortissements', 'Valeur résiduelle', 'Prix de cession', 'Plus ou moins-value', 'Court terme', 'Long terme'],
            rows: report.disposals.rows.map((r) => [
              `${r.label} (${r.kindLabel}, acquise le ${r.acquisitionDate.split('-').reverse().join('/')}, sortie le ${r.disposalDate.split('-').reverse().join('/')})`,
              eurosText(r.euros.gross),
              eurosText(r.euros.depreciation),
              eurosText(r.euros.residual),
              eurosText(r.euros.price),
              eurosText(r.euros.gain),
              r.euros.shortTerm === null ? 'non déterminé' : eurosText(r.euros.shortTerm),
              r.euros.longTerm === null ? 'non déterminé' : eurosText(r.euros.longTerm),
            ]),
            numeric: [1, 2, 3, 4, 5, 6, 7],
          },
          {
            kind: 'list' as const,
            items: report.disposals.form2033c.map((t) => `${t.box} ${t.label} : ${t.euros === null ? 'non suivi' : eurosText(t.euros)}${t.note ? ` (${t.note})` : ''}`),
          },
        ]),
    ...gains2059A(report),
    { kind: 'heading', text: 'Contrôles' },
    {
      kind: 'list',
      items: report.checks.map((c) => `${c.ok ? 'Concordant' : 'À vérifier'} : ${c.label} (écritures ${eur(c.booksCents)}, autre source ${eur(c.otherCents)})${c.message ? `. ${c.message}` : ''}`),
    },
    ...(report.warnings.length > 0 ? [{ kind: 'list' as const, items: report.warnings }] : []),
    {
      kind: 'note',
      text: "Montants lus dans les écritures validées de l'exercice (à-nouveaux compris, écriture de clôture exclue). Les cadres B (amortissements dérogatoires) et C (charges réparties) du 2055-SD sont sur la page Liasse fiscale ; la colonne « valeur d'origine » des immobilisations réévaluées, les composants, la valeur nette réévaluée, les autres amortissements et les lignes 13 à 20 du 2059-A-SD sont ceux que vous avez saisis. Les plus et moins-values viennent des sorties enregistrées au registre (amortissements jusqu'au jour de la sortie). Formulaires DGFiP n° 2054-SD, 2055-SD, 2033-C-SD et 2059-A-SD, édition 2026.",
    },
  ]
  return {
    header: [company.name, `SIREN ${company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}`],
    title: 'Immobilisations et amortissements',
    subtitle: `Exercice du ${fy.startDate.split('-').reverse().join('/')} au ${fy.endDate.split('-').reverse().join('/')}`,
    blocks,
    footer: `${company.name}, immobilisations ${fy.year}`,
    fileName: `Immobilisations_${fy.year}`,
  }
}

/** A box as a CSV cell: whole euros. */
const amount = (euros: number | null) => (euros === null ? '' : String(euros))

/** One CSV row per form, line and column, with the box code: easy to filter and to copy into the liasse. */
export function fixedAssetCsv(report: FixedAssetReport): string {
  const rows: Array<Array<string | number | null>> = [['Formulaire', 'Ligne', 'Colonne', 'Case', 'Montant', 'Comptes']]
  const push = <C extends string>(form: string, formRows: readonly FormRow<C>[], labels: Record<C, string>) => {
    for (const r of formRows) {
      for (const column of Object.keys(labels) as C[]) {
        rows.push([form, r.label, labels[column], r.codes[column] ?? '', amount(r.boxes[column]), r.accounts.join(' ')])
      }
    }
  }
  push('2054-SD', report.form2054, COLUMN_LABELS.asset)
  push('2055-SD', report.form2055, COLUMN_LABELS.depreciation)
  push('2033-C-SD cadre I', report.form2033c.assets, COLUMN_LABELS.simplified)
  push('2033-C-SD cadre II', report.form2033c.depreciation, COLUMN_LABELS.depreciation)
  for (const r of report.disposals.rows) {
    const line = `${r.label} (sortie le ${r.disposalDate})`
    const columns: Array<[string, number | null]> = [
      ["Valeur d'origine", r.euros.gross],
      ['Amortissements', r.euros.depreciation],
      ['Valeur résiduelle', r.euros.residual],
      ['Prix de cession', r.euros.price],
      ['Plus ou moins-value', r.euros.gain],
      ['Court terme', r.euros.shortTerm],
      ['Long terme', r.euros.longTerm],
      ['Valeur nette réévaluée (2059-A col. 3)', r.euros.revaluedNet],
      ['Autres amortissements (2059-A col. 5)', r.euros.otherDepreciation],
    ]
    for (const [label, euros] of columns) rows.push(['2033-C-SD cadre III, 2059-A-SD', line, label, '', amount(euros), r.assetAccountCode])
  }
  for (const t of report.disposals.form2033c) rows.push(['2033-C-SD cadre III', 'Total', t.label, t.box, amount(t.euros), ''])
  for (const c of report.components2054) if (c.euros !== null) rows.push(['2054-SD', c.label, 'Dont composants', c.box, amount(c.euros), ''])
  const { form2059a, form2059c } = report.disposals
  const otherColumns = (i: (typeof form2059a.otherItems)[number]): Array<[string, number]> => [
    ['Court terme', i.shortTerm],
    ['Long terme 19 %', i.longTerm19],
    ['Long terme 15 % ou 12,80 %', i.longTerm15],
    ['Long terme 0 %', i.longTerm0],
    ['Taxable à 19 %', i.taxableAt19],
  ]
  const typed = form2059a.otherItems.filter((i) => otherColumns(i).some(([, euros]) => euros !== 0))
  for (const i of typed) for (const [label, euros] of otherColumns(i)) if (euros !== 0) rows.push(['2059-A-SD', `Ligne ${i.line}`, label, '', amount(euros), ''])
  if (report.disposals.rows.length > 0 || typed.length > 0) {
    rows.push(['2059-A-SD', 'Cadre A', 'Plus ou moins-value nette à court terme', '', amount(form2059a.cadreA), ''])
    rows.push(['2059-A-SD', 'Cadre B', 'Plus ou moins-value nette à long terme', '', amount(form2059a.cadreB?.total ?? null), ''])
    rows.push(['2059-A-SD', 'Cadre B', 'Dont à 19 %', '', amount(form2059a.cadreB?.at19 ?? null), ''])
    rows.push(['2059-A-SD', 'Cadre B', 'Dont à 15 % ou 12,80 %', '', amount(form2059a.cadreB?.at15 ?? null), ''])
    rows.push(['2059-A-SD', 'Cadre B', 'Dont à 0 %', '', amount(form2059a.cadreB?.at0 ?? null), ''])
    rows.push(['2059-A-SD', 'Cadre C', 'Autres plus-values taxables à 19 %', '', amount(form2059a.cadreC), ''])
  }
  if (form2059c) {
    rows.push(['2059-C-SD cadre I', 'Rappel', "Plus-value de l'exercice à 15 % ou 12,8 %", '', amount(form2059c.yearGain), ''])
    rows.push(['2059-C-SD cadre I', 'Ligne N', "Moins-values nettes de l'exercice", '', amount(form2059c.yearLoss), ''])
  }
  return buildCsv(rows)
}
