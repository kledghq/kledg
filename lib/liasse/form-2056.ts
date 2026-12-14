/**
 * Form 2056-SD 2026, "Provisions inscrites au bilan" (régime réel normal,
 * CGI art. 53 A), on plain values (pure; inputs in cents, boxes in whole
 * euros, see provisions.ts). Same reading of
 * the entries as the relevé of the régime simplifié (provisions.ts): the
 * opening entry gives the start, credits are dotations, debits reprises, an
 * entry cancelled by its contre-passation of the same year is left out.
 *
 * Lines, boxes and accounts: liasseTableLines of @kledg/law (PCG art. 1121-1
 * as amended by règlement ANC 2022-06), the most specific account wins: 143
 * hausse des prix, 145 amortissements dérogatoires, 148 autres provisions
 * réglementées; 1511 litiges, 1512 garanties, 1514 amendes et pénalités,
 * 1515 pertes de change, 1521 pensions, 1523 impôts, 1524 renouvellement des
 * immobilisations, 1525 gros entretien, other 15 autres provisions pour
 * risques et charges; 290 and 2932 dépréciations des immobilisations
 * incorporelles, 291, 292 and 2931 corporelles, 2962 titres mis en
 * équivalence, 2961 titres de participation, other 296 and 297 autres
 * immobilisations financières, 39 stocks, 491 comptes clients, 495, 496 and
 * 59 autres dépréciations.
 *
 * Lines no account bears (gisements miniers, provisions pour investissement,
 * prêts d'installation, charges sociales et fiscales sur congés à payer,
 * pertes sur marchés à terme in 2025) are zero when the "autres" line of
 * their group, where Kledg's entries for them would go, is empty, else to
 * fill by hand: Kledg cannot tell them apart.
 *
 * "Dont dotations et reprises" (UE to UK) is read in the income statement:
 * 6815, 6816, 6817 and 7815, 7816, 7817 (exploitation), 6865, 6866 and 7865,
 * 7866 (financières), 6872 to 6876 and 7872 to 7876 (exceptionnelles); the
 * dotations of the relevé (UB) and its reprises (UC) are checked against
 * them.
 *
 * Box codes: form n° 2056-SD 2026 (liasse 2050, impots.gouv.fr), the digit
 * zero printed "Ø" written "0"; notice n° 2032-NOT-SD. The 2056-SD 2025
 * has one more line of provisions for risks, "Provisions pour pertes sur
 * marchés à terme" (4J to 4M), an account of the PCG before règlement ANC
 * 2022-06 (1513) that Kledg's chart has not: like the lines without an
 * account of their own.
 */

import { form2056Provisions, liasseTableLines } from '@kledg/law'
import { amount, cell, lawForm, manual, type LiasseForm, type LiasseRow, liasseDay } from './cells'
import {
  derogatoryLineOf,
  derogatoryPartRow,
  gridRow,
  INCOME_STATEMENT_PROVISION_ACCOUNTS,
  provisionBoxesCents,
  provisionChecks,
  provisionEuros,
  provisionTotals,
  PROVISION_COLUMN_LABELS,
  PROVISION_COLUMNS,
  provisionDefs,
  type ProvisionDef,
  type ProvisionLineDef,
  type ProvisionsInput,
} from './provisions'

/** Form 2056-SD of a millésime: its lines, boxes and accounts (`liasseTableLines`, table '2056'). */
export function provisions2056(millesime: number): readonly ProvisionDef[] {
  return provisionDefs(lawForm(liasseTableLines({ millesime, table: '2056' }), '2056-SD').lines)
}

/**
 * A line no account bears goes with the "autres" line of its group (the
 * amount line whose accounts are a heading with exclusions, or the last
 * amount line before the total): an entry for it would be booked there.
 */
function sharedLineOf(defs: readonly ProvisionDef[], id: string): ProvisionLineDef | null {
  const index = defs.findIndex((d) => d.id === id)
  const end = defs.findIndex((d, i) => i > index && d.kind === 'total')
  const group = defs.slice(0, end).filter((d, i) => i > defs.slice(0, index).findLastIndex((x) => x.kind === 'total'))
  const lines = group.filter((d): d is ProvisionLineDef => d.kind === 'line' && d.prefixes.length > 0)
  return lines.find((d) => d.excluded.length > 0) ?? lines.at(-1) ?? null
}

export function buildForm2056(input: ProvisionsInput, millesime: number): LiasseForm {
  const defs = provisions2056(millesime)
  const totals = provisionTotals(defs, input.movements)
  const law = lawForm(form2056Provisions({ millesime, boxes: provisionBoxesCents(defs, totals) }), '2056-SD')
  const euros = provisionEuros(defs, totals, law.lines, millesime)
  const empty = (id: string) => PROVISION_COLUMNS.every((col) => totals.get(id)![col] === 0)
  const noDerogatory = empty(derogatoryLineOf(defs).id)
  const rows: LiasseRow[] = []
  for (const def of defs) {
    const shared = def.kind === 'line' && def.prefixes.length === 0 ? sharedLineOf(defs, def.id) : null
    if (def.kind === 'of') {
      rows.push(derogatoryPartRow(def, noDerogatory, millesime))
    } else if (shared && !empty(shared.id)) {
      rows.push({
        id: def.id,
        label: def.label,
        cells: PROVISION_COLUMNS.map((col) =>
          manual(def.codes[col], PROVISION_COLUMN_LABELS[col], `Ces provisions n'ont pas de compte propre : la ligne « ${shared.label} » comprend tout le compte. Ventilez-la si la société en a.`),
        ),
      })
    } else if (def.kind === 'line' && def.prefixes.length === 0) {
      rows.push({
        id: def.id,
        label: def.label,
        cells: PROVISION_COLUMNS.map((col) => cell(def.codes[col], PROVISION_COLUMN_LABELS[col], amount(0, liasseDay(millesime)), 'books', { note: shared ? 'Aucun mouvement sur la ligne qui en comprend les comptes.' : 'Aucun compte du plan ne porte ces provisions.' })),
      })
    } else {
      rows.push(gridRow(def, euros.get(def.id)!, totals.get(def.id)!.accounts))
    }
  }

  const is = input.incomeStatement
  // LAW-MISSING: the boxes UE to UK of the renvoi "Dont dotations et reprises" of the 2056-SD, form 2056-SD and notice 2032-NOT-SD (liasseTableLines leaves the renvois out); their accounts are INCOME_STATEMENT_PROVISION_ACCOUNTS (listedAccountFor)
  const SPLIT = [
    { level: 'operating', label: "Dont dotations et reprises d'exploitation", boxes: ['UE', 'UF'] },
    { level: 'financial', label: 'Dont dotations et reprises financières', boxes: ['UG', 'UH'] },
    { level: 'exceptional', label: 'Dont dotations et reprises exceptionnelles', boxes: ['UJ', 'UK'] },
  ] as const
  const split: LiasseRow[] = is
    ? SPLIT.map(({ level, label, boxes: [dotationBox, repriseBox] }) => ({
        id: level,
        label,
        cells: [
          cell(dotationBox, 'Dotations', amount(is[level].dotationsCents, liasseDay(millesime)), 'books', { accounts: [...INCOME_STATEMENT_PROVISION_ACCOUNTS[level].dotations] }),
          cell(repriseBox, 'Reprises', amount(is[level].reprisesCents, liasseDay(millesime)), 'books', { accounts: [...INCOME_STATEMENT_PROVISION_ACCOUNTS[level].reprises] }),
        ],
      }))
    : []
  const { checks, warnings } = provisionChecks(defs, totals, input)
  return {
    id: '2056',
    number: '2056-SD',
    title: 'Provisions inscrites au bilan',
    sections: [
      { id: 'provisions', title: 'Provisions inscrites au bilan', columns: PROVISION_COLUMNS.map((col) => PROVISION_COLUMN_LABELS[col]), rows },
      { id: 'split', title: 'Dont dotations et reprises', columns: ['Dotations', 'Reprises'], rows: split },
      {
        id: 'equity-method',
        title: 'Titres mis en équivalence',
        columns: null,
        rows: [
          {
            id: 'equity-method-10',
            label: "Montant de la dépréciation à la clôture de l'exercice calculé selon les règles prévues à l'article 39-1-5ème du CGI",
            cells: [manual('10', "Montant de la dépréciation à la clôture de l'exercice calculé selon les règles prévues à l'article 39-1-5ème du CGI", 'Seulement pour des titres mis en équivalence.')],
          },
        ],
      },
    ],
    checks,
    warnings,
    required: { value: true, reason: null },
  }
}
