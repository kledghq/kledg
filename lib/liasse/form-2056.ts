/**
 * Form 2056-SD 2026, "Provisions inscrites au bilan" (régime réel normal,
 * CGI art. 53 A), on plain values (pure; inputs in cents, boxes in whole
 * euros, see provisions.ts). Same reading of
 * the entries as the relevé of the régime simplifié (provisions.ts): the
 * opening entry gives the start, credits are dotations, debits reprises, an
 * entry cancelled by its contre-passation of the same year is left out.
 *
 * Lines, boxes and accounts: `lignesDuTableau` of the 2056 module (PCG art. 1121-1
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
 * "Dont dotations et reprises" (UE to UK) is read in the income statement,
 * on the lines and accounts of `lignesDuTableau` (the three "dont" lines of
 * TOTAL GÉNÉRAL with two boxes, allowances then reversals): 6815, 6816, 6817
 * and 7815, 7816, 7817 (exploitation), 6865, 6866 and 7865, 7866
 * (financières), 6872 to 6876 and 7872 to 7876 (exceptionnelles); an
 * allowance is a charge (class 6, its debit balance), a reversal a product
 * (class 7, its credit balance), PCG art. 1121-1. The dotations of the relevé
 * (UB) and its reprises (UC) are checked against the income statement.
 *
 * Box codes: form n° 2056-SD 2026 (liasse 2050, impots.gouv.fr), the digit
 * zero printed "Ø" written "0"; notice n° 2032-NOT-SD. The 2056-SD 2025
 * has one more line of provisions for risks, "Provisions pour pertes sur
 * marchés à terme" (4J to 4M), an account of the PCG before règlement ANC
 * 2022-06 (1513) that Kledg's chart has not: like the lines without an
 * account of their own.
 */

import * as F2056_2025 from '@kledg/law/F2050_2025_2056'
import * as F2056_2026 from '@kledg/law/F2050_2026_2056'
import { money } from '@kledg/law/valeurs'
import { liasseLineOf, type LiasseLine } from './table-lines'
import { amount, cell, lawEuros, lawModule, manual, type LiasseForm, type LiasseRow, liasseDay } from './cells'
import {
  derogatoryLineOf,
  derogatoryPartRow,
  gridRow,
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

// LAW-IN-KLEDG: the millésimes of the 2056-SD held (2025 and 2026), each to its module
const F2056 = { 2025: { lignesDuTableau: F2056_2025.lignesDuTableau, provisionsInscritesAuBilan: F2056_2025.provisionsInscritesAuBilan }, 2026: { lignesDuTableau: F2056_2026.lignesDuTableau, provisionsInscritesAuBilan: F2056_2026.provisionsInscritesAuBilan } }

/**
 * The "Dont dotations et reprises" lines of the 2056-SD (UE to UK): the "dont"
 * lines of TOTAL GÉNÉRAL whose two boxes are the allowances and the reversals
 * (`lignesDuTableau` of the 2056 module).
 */
const isSplitLine = (l: LiasseLine) => l.role === 'of' && l.boxes.length === 2

function lines2056(millesime: number): LiasseLine[] {
  return lawModule(F2056, millesime, '2056-SD')
    .lignesDuTableau({})
    .lignes.map((l) => liasseLineOf('2056', l))
}

/** Form 2056-SD of a millésime: its lines, boxes and accounts (`lignesDuTableau` of the 2056 module), without the "dont dotations et reprises" lines. */
export function provisions2056(millesime: number): readonly ProvisionDef[] {
  return provisionDefs(lines2056(millesime).filter((l) => !isSplitLine(l)))
}

/**
 * The amounts at the end of each line and the totals of the 2056-SD, in
 * whole euros by box (`provisionsInscritesAuBilan` of the 2056 module), from
 * the boxes of the lines in cents. The three groups the scope takes
 * (réglementées, risques et charges, dépréciations) are the lines of TOTAL
 * I, II and III of `defs`, in the order of the form.
 */
function provisionsBoxes(defs: readonly ProvisionDef[], boxes: Readonly<Record<string, number>>, millesime: number): Record<string, number> {
  const groupOf = (id: string) => {
    const total = defs.find((d) => d.kind === 'total' && d.id === id)
    if (!total || total.kind !== 'total') throw new Error(`The 2056 module gives no line ${id} of the 2056-SD ${millesime}`)
    return { total, lines: total.of.map((of) => defs.find((d): d is ProvisionLineDef => d.kind === 'line' && d.id === of)!) }
  }
  const [regulated, risks, impairment] = ['TotalI', 'TotalII', 'TotalIII'].map(groupOf)
  const column = (g: typeof regulated, col: 'opening' | 'increase' | 'decrease') => g.lines.map((l) => money(boxes[l.codes[col]] ?? 0, `2056-SD ${l.codes[col]}`))
  const zero = money(0)
  const r = lawModule(F2056, millesime, '2056-SD').provisionsInscritesAuBilan({
    reglementeesDebutIn: column(regulated, 'opening'),
    reglementeesDotationsIn: column(regulated, 'increase'),
    reglementeesReprisesIn: column(regulated, 'decrease'),
    ligneD3In: zero,
    ligneD4In: zero,
    ligneD5In: zero,
    risquesDebutIn: column(risks, 'opening'),
    risquesDotationsIn: column(risks, 'increase'),
    risquesReprisesIn: column(risks, 'decrease'),
    depreciationsDebutIn: column(impairment, 'opening'),
    depreciationsDotationsIn: column(impairment, 'increase'),
    depreciationsReprisesIn: column(impairment, 'decrease'),
    ligneUeIn: zero,
    ligneUgIn: zero,
    ligneUjIn: zero,
    ligneUfIn: zero,
    ligneUhIn: zero,
    ligneUkIn: zero,
  })
  const out: Record<string, number> = {}
  const group = (g: typeof regulated, t: typeof r.reglementees) => {
    g.lines.forEach((l, i) => (out[l.codes.closing] = lawEuros(t.fin[i] ?? money(0))))
    out[g.total.codes.opening] = lawEuros(t.totalDebut)
    out[g.total.codes.increase] = lawEuros(t.totalDotations)
    out[g.total.codes.decrease] = lawEuros(t.totalReprises)
    out[g.total.codes.closing] = lawEuros(t.totalFin)
  }
  group(regulated, r.reglementees)
  group(risks, r.risques)
  group(impairment, r.depreciations)
  const grand = groupOf('TotalGeneral').total.codes
  out[grand.opening] = lawEuros(r.ligne7c)
  out[grand.increase] = lawEuros(r.ligneUb)
  out[grand.decrease] = lawEuros(r.ligneUc)
  out[grand.closing] = lawEuros(r.ligneUd)
  const part = defs.find((d) => d.kind === 'of')
  if (part) out[part.codes.closing] = lawEuros(r.ligneD6)
  return out
}

export interface Form2056Input extends ProvisionsInput {
  /** Balances of the income statement accounts of the year; null: the split UE to UK is not computed. */
  statementAccounts: ReadonlyArray<{ code: string; debitCents: number; creditCents: number }> | null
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

export function buildForm2056(input: Form2056Input, millesime: number): LiasseForm {
  const defs = provisions2056(millesime)
  const totals = provisionTotals(defs, input.movements)
  const law = provisionsBoxes(defs, provisionBoxesCents(defs, totals), millesime)
  const euros = provisionEuros(defs, totals, law, millesime)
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

  // Dont dotations et reprises (UE to UK): each line's allowance accounts (class 6, debit balance) and reversal accounts (class 7, credit balance)
  const statement = input.statementAccounts
  const sumOf = (prefixes: readonly string[], sign: 1 | -1) =>
    (statement ?? []).filter((a) => prefixes.some((p) => a.code.startsWith(p))).reduce((s, a) => s + sign * (a.debitCents - a.creditCents), 0)
  const split: LiasseRow[] = statement
    ? lines2056(millesime)
        .filter(isSplitLine)
        .map((l) => {
          const allowances = l.accounts.filter((a) => a.startsWith('6'))
          const reversals = l.accounts.filter((a) => a.startsWith('7'))
          const [dotationBox, repriseBox] = l.boxes as [string, string]
          return {
            id: l.line,
            label: l.label,
            cells: [
              cell(dotationBox, 'Dotations', amount(sumOf(allowances, 1), liasseDay(millesime)), 'books', { accounts: allowances }),
              cell(repriseBox, 'Reprises', amount(sumOf(reversals, -1), liasseDay(millesime)), 'books', { accounts: reversals }),
            ],
          }
        })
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
