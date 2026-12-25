/**
 * The data of the annual return 2502-SD of the taxe sur les salaires as a document (PDF) and a CSV: the annual
 * base of each employee, the lines of the form from the computation (@kledg/law `Ts2502_<millésime>_declaration`, through
 * rules.ts), the relevés 2501 of the year and their tax. A worksheet to copy on impots.gouv.fr: Kledg files
 * nothing. Pure.
 */

import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { buildCsv } from '@/lib/reports/csv-safe'
import type { PayrollTaxView } from './load-payroll-tax.service'

const TERRITORY: Record<PayrollTaxView['data']['territory'], string> = {
  mainland: 'Métropole',
  guadeloupe_martinique_reunion: 'Guadeloupe, Martinique, La Réunion',
  guyane_mayotte: 'Guyane, Mayotte',
}

/** The lines of the 2502 as [line, label, cents]; empty without a computation. */
export function payrollTaxLines(view: PayrollTaxView): Array<[string, string, number | string]> {
  const c = view.computation
  if (!c) return []
  const overseas = view.data.territory !== 'mainland'
  const lines: Array<[string, string, number | string]> = [
    [overseas ? (view.data.territory === 'guyane_mayotte' ? 'C' : 'B') : 'A', `Base de la taxe (taux de ${String(c.baseRateHundredths / 100).replace('.', ',')} %)`, c.baseCents],
    ...(overseas
      ? []
      : ([
          ['A1', 'Base du premier taux majoré', c.firstBracketCents],
          ['A2', 'Base du second taux majoré', c.secondBracketCents],
        ] as Array<[string, string, number]>)),
    ['D0', 'Taxe au taux normal', c.taxBaseCents],
    ...(overseas
      ? []
      : ([
          ['D1', 'Taxe au premier taux majoré', c.taxFirstCents],
          ['D2', 'Taxe au second taux majoré', c.taxSecondCents],
        ] as Array<[string, string, number]>)),
    ['', 'Taxe brute', c.grossCents],
    // Several sectors: one column each and one for the common staff, each with its rapport (line 12) and its tax (line 13)
    ...(c.columns
      ? c.columns.flatMap((col): Array<[string, string, number | string]> => [
          ['11', `${col.label} : taxe brute`, col.grossCents],
          ['12', `${col.label} : rapport d’assujettissement (%)`, String(col.ratioPercent).replace('.', ',')],
          ['13', `${col.label} : taxe après le rapport`, col.afterRatioCents],
        ])
      : ([['12', 'Rapport d’assujettissement (%)', String(c.ratioPercent).replace('.', ',')]] as Array<[string, string, string]>)),
    ['13', c.columns ? 'Taxe après le rapport, total des colonnes' : 'Taxe après le rapport', c.afterRatioCents],
    ['14', 'Franchise', c.franchise ? 'oui' : 'non'],
    ['15', 'Décote', c.decoteCents],
    ['16', 'Abattement des associations (CGI, art. 1679 A)', c.abatementCents],
    ['17', 'Taxe nette', c.dueCents],
  ]
  if (c.balance) {
    lines.push(['18', 'Acomptes versés et excédent reporté', c.balance.instalmentsPaidCents], ['20', 'Reste à payer', c.balance.toPayCents], ['21', 'Excédent', c.balance.surplusCents])
    if (c.balance.surplusUse) lines.push(['22', 'Remboursement demandé', c.balance.surplusUse.refundCents], ['22 bis', 'Imputation sur une échéance', c.balance.surplusUse.imputationCents], ['23', 'Report sur le relevé de janvier', c.balance.surplusUse.carryForwardCents])
  }
  return lines
}

const amountText = (v: number | string) => (typeof v === 'number' ? eur(v) : v)

export function payrollTaxDocument(view: PayrollTaxView, company: { name: string; siren: string }): GeneratedDocument {
  const blocks: Block[] = [
    {
      kind: 'paragraph',
      text: `Rémunérations payées en ${view.year}, ${TERRITORY[view.data.territory]}. Rapport d’assujettissement de ${view.ratio.appliedPercent} % (${view.ratio.source === 'books' ? `recettes ${view.year - 1} des comptes` : view.ratio.source === 'entered' ? 'saisi' : 'non déterminé'}).`,
    },
    { kind: 'heading', text: 'Base annuelle de chaque salarié' },
    view.employeeBases.length === 0
      ? { kind: 'note', text: 'Aucune base : ni bulletin calculé par Kledg, ni base saisie.' }
      : {
          kind: 'table',
          columns: ['Salarié', 'Bulletins de Kledg', 'Mois hors de Kledg', 'Base annuelle'],
          rows: view.employeeBases.map((e) => [e.label, eur(e.payslipsCents), eur(e.enteredCents), eur(e.totalCents)]),
          numeric: [1, 2, 3],
        },
    { kind: 'heading', text: 'Déclaration annuelle 2502' },
    view.computation
      ? { kind: 'table', columns: ['Ligne', 'Libellé', 'Montant'], rows: payrollTaxLines(view).map(([line, label, v]) => [line, label, amountText(v)]), numeric: [2] }
      : { kind: 'note', text: view.liability === 'liable' ? `Le barème ${view.year} n’est pas dans Kledg.` : 'La société n’est pas redevable de la taxe sur les salaires pour cette année.' },
    ...(view.releves.length > 0
      ? [
          { kind: 'heading' as const, text: 'Relevés 2501' },
          {
            kind: 'table' as const,
            columns: ['Période', 'Échéance', 'Base des bulletins', 'Taxe'],
            rows: view.releves.map((r) => [r.period, r.date.split('-').reverse().join('/'), eur(r.baseCents), eur(r.taxCents)]),
            numeric: [2, 3],
          },
        ]
      : []),
    ...(view.hints.length > 0 ? [{ kind: 'list' as const, items: view.hints }] : []),
    {
      kind: 'note',
      text: 'Données préparées par Kledg à reporter sur impots.gouv.fr : Kledg ne dépose ni ne paie la déclaration. Bases arrondies à l’euro comme sur le formulaire 2502-SD (CGI, art. 231 ; annexe III, art. 369).',
    },
  ]
  return {
    header: [company.name, `SIREN ${company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}`],
    title: 'Taxe sur les salaires',
    subtitle: `Déclaration annuelle 2502 des rémunérations ${view.year}`,
    blocks,
    footer: `${company.name}, taxe sur les salaires ${view.year}`,
    fileName: `Taxe_sur_les_salaires_${view.year}`,
  }
}

/** One CSV row per base and line of the 2502, then per relevé: amounts in euros with two decimals. */
export function payrollTaxCsv(view: PayrollTaxView): string {
  const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
  const rows: Array<Array<string | number | null>> = [['Rubrique', 'Ligne', 'Libellé', 'Montant']]
  for (const e of view.employeeBases) rows.push(['Base annuelle', '', e.label, money(e.totalCents)])
  for (const [line, label, v] of payrollTaxLines(view)) rows.push(['2502', line, label, typeof v === 'number' ? money(v) : v])
  for (const r of view.releves) rows.push(['2501', r.period, `Échéance ${r.date.split('-').reverse().join('/')}`, money(r.taxCents)])
  return buildCsv(rows)
}
