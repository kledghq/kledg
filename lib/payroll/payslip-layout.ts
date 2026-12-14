/**
 * The contributions of a payslip as the simplified model lays them out (C. trav. art. R3243-2; arrêté du
 * 25 février 2016 fixant les libellés, l'ordre et le regroupement des informations figurant sur le bulletin de
 * paie, JORF du 26 février 2016): grouped by risk, in a fixed order and with fixed
 * labels; the lines of the employer's own contributions on a single line; the CSG split between the part that is
 * not taxable and the CSG and CRDS that are; the reductions on their own line, then the total. A row adds up the
 * computed lines it groups (PayslipLine): base and rate are shown when its lines share one base, the rate being
 * their sum. The computed lines stay attached to each row (details), with their rule and its sources, for the
 * page to show on demand. Used by the payslip PDF (lib/pdf/templates/payslip-pdf.tsx) and the payroll page.
 *
 * The CET (contribution d'équilibre technique) is computed on tranches 1 and 2 together: its amount is split
 * between the two tranche rows, tranche 1 at its rate and tranche 2 the rest, so each row keeps a single base.
 * APEC is under "Assurance chômage", as in the model for cadres of the arrêté.
 */

import type { PayslipLine } from './compute-payslip'

export interface PayslipLayoutRow {
  key: string
  label: string
  /** A heading of the model, or a line under the heading before it. */
  level: 'heading' | 'line'
  /** Base and rates when the lines of the row share one base (rates in basis points, their sum); else null. */
  baseCents: number | null
  employeeRateBp: number | null
  employerRateBp: number | null
  employeeCents: number
  employerCents: number
  /** The computed lines the row adds up (amounts as split, for the CET). */
  details: PayslipLine[]
}

interface Group {
  key: string
  label: string
  /** Keys of the computed lines, or the lines under the heading. */
  keys?: string[]
  lines?: Array<{ key: string; label: string; keys: string[] }>
  /** A single amount, without base nor rate (the employer's other contributions, the reductions). */
  amountOnly?: boolean
}

const OTHER_EMPLOYER = 'autres-contributions'

/** The model, in its order (arrêté du 25 février 2016, annexe). */
const MODEL: Group[] = [
  {
    key: 'sante',
    label: 'Santé',
    lines: [
      { key: 'sante-ss', label: 'Sécurité sociale - Maladie Maternité Invalidité Décès', keys: ['maladie'] },
      { key: 'sante-complementaire', label: 'Complémentaire Incapacité Invalidité Décès', keys: ['prevoyance-cadres'] },
    ],
  },
  { key: 'atmp', label: 'Accidents du travail - Maladies professionnelles', keys: ['atmp'] },
  {
    key: 'retraite',
    label: 'Retraite',
    lines: [
      { key: 'retraite-plafonnee', label: 'Sécurité sociale plafonnée', keys: ['vieillesse-plafonnee'] },
      { key: 'retraite-deplafonnee', label: 'Sécurité sociale déplafonnée', keys: ['vieillesse-deplafonnee'] },
      { key: 'retraite-t1', label: 'Complémentaire Tranche 1', keys: ['agirc-arrco-t1', 'ceg-t1', 'cet-t1'] },
      { key: 'retraite-t2', label: 'Complémentaire Tranche 2', keys: ['agirc-arrco-t2', 'ceg-t2', 'cet-t2'] },
    ],
  },
  { key: 'famille', label: 'Famille - Sécurité sociale', keys: ['allocations-familiales'] },
  {
    key: 'chomage',
    label: 'Assurance chômage',
    lines: [
      { key: 'chomage-chomage', label: 'Chômage', keys: ['chomage', 'ags'] },
      { key: 'chomage-apec', label: 'APEC', keys: ['apec'] },
    ],
  },
  {
    key: OTHER_EMPLOYER,
    label: 'Autres contributions dues par l’employeur',
    keys: ['fnal', 'csa', 'dialogue-social', 'formation', 'taxe-apprentissage', 'cpf-cdd', 'versement-mobilite', 'forfait-social'],
    amountOnly: true,
  },
  { key: 'conventionnelles', label: 'Cotisations statutaires ou prévues par la convention collective', keys: [] },
  { key: 'csg-non-imposable', label: 'CSG non imposable à l’impôt sur le revenu', keys: ['csg-deductible'] },
  { key: 'csg-imposable', label: 'CSG/CRDS imposable à l’impôt sur le revenu', keys: ['csg-non-deductible', 'crds'] },
  {
    key: 'allegements',
    label: 'Exonérations, écrêtements et allègements de cotisations',
    keys: ['reduction-generale-urssaf', 'reduction-generale-retraite', 'deduction-patronale-hs', 'reduction-salariale-hs'],
    amountOnly: true,
  },
]

const round3 = (bp: number) => Math.round(bp * 1000) / 1000

/** The CET split between the two tranches: tranche 1 at its rate on the tranche 1 base, tranche 2 the rest. */
function splitTechnicalContribution(lines: PayslipLine[]): PayslipLine[] {
  const cet = lines.find((l) => l.key === 'cet')
  const t1 = lines.find((l) => l.key === 'agirc-arrco-t1')
  const t2 = lines.find((l) => l.key === 'agirc-arrco-t2')
  if (!cet) return lines
  if (!t1 || !t2 || t1.baseCents === null || t2.baseCents === null) return lines.map((l) => (l === cet ? { ...l, key: 'cet-t1' } : l))
  const share = (rateBp: number | null, total: number) => (rateBp === null ? Math.round((total * (t1.baseCents as number)) / ((t1.baseCents as number) + (t2.baseCents as number))) : Math.round(((t1.baseCents as number) * rateBp) / 10_000))
  const employeeT1 = share(cet.employeeRateBp, cet.employeeCents)
  const employerT1 = share(cet.employerRateBp, cet.employerCents)
  const onT1: PayslipLine = { ...cet, key: 'cet-t1', baseCents: t1.baseCents, employeeCents: employeeT1, employerCents: employerT1 }
  const onT2: PayslipLine = { ...cet, key: 'cet-t2', baseCents: t2.baseCents, employeeCents: cet.employeeCents - employeeT1, employerCents: cet.employerCents - employerT1 }
  return lines.flatMap((l) => (l === cet ? [onT1, onT2] : [l]))
}

function rowOf(key: string, label: string, level: PayslipLayoutRow['level'], details: PayslipLine[], amountOnly: boolean): PayslipLayoutRow {
  const employeeCents = details.reduce((s, l) => s + l.employeeCents, 0)
  const employerCents = details.reduce((s, l) => s + l.employerCents, 0)
  const bases = new Set(details.map((l) => l.baseCents))
  const base = !amountOnly && bases.size === 1 ? [...bases][0] : null
  // A rate per side: the sum of the rates of the lines that bear an amount on that side, when each has one.
  const rate = (side: 'employee' | 'employer') => {
    if (base === null || base === undefined) return null
    const bearing = details.filter((l) => (side === 'employee' ? l.employeeCents : l.employerCents) !== 0)
    if (!bearing.length) return null
    const rates = bearing.map((l) => (side === 'employee' ? l.employeeRateBp : l.employerRateBp))
    return rates.some((r) => r === null) ? null : round3(rates.reduce<number>((s, r) => s + (r as number), 0))
  }
  return { key, label, level, baseCents: base ?? null, employeeRateBp: rate('employee'), employerRateBp: rate('employer'), employeeCents, employerCents, details }
}

/**
 * The rows of the contributions part, in the order of the model; a heading or a line without any computed line is
 * left out. A computed line the model does not place goes to the employer's other contributions.
 */
export function payslipLayout(lines: PayslipLine[]): PayslipLayoutRow[] {
  const all = splitTechnicalContribution(lines)
  const placed = new Set(MODEL.flatMap((g) => [...(g.keys ?? []), ...(g.lines ?? []).flatMap((l) => l.keys)]))
  const unplaced = all.filter((l) => !placed.has(l.key))
  const pick = (keys: string[]) => all.filter((l) => keys.includes(l.key))
  const rows: PayslipLayoutRow[] = []
  for (const group of MODEL) {
    if (group.lines) {
      const sub = group.lines.map((l) => ({ ...l, details: pick(l.keys) })).filter((l) => l.details.length)
      if (!sub.length) continue
      // A heading with a single line of its own reads as one row (the model for non-cadres: Assurance chômage).
      if (sub.length === 1 && group.key === 'chomage') {
        rows.push(rowOf(group.key, group.label, 'heading', sub[0].details, false))
        continue
      }
      rows.push({ key: group.key, label: group.label, level: 'heading', baseCents: null, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: 0, details: [] })
      for (const l of sub) rows.push(rowOf(l.key, l.label, 'line', l.details, false))
      continue
    }
    const details = [...pick(group.keys ?? []), ...(group.key === OTHER_EMPLOYER ? unplaced : [])]
    if (details.length) rows.push(rowOf(group.key, group.label, 'heading', details, group.amountOnly === true))
  }
  return rows
}
