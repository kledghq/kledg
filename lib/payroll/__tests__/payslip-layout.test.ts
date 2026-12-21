/**
 * The contributions of a payslip laid out as the simplified model of C. trav. art. R3243-2 (arrêté du 25 février
 * 2016): headings in their order, rows that add up to the totals of the payslip, a base and a summed rate when the
 * lines of a row share one base, the CET split between the two tranches.
 */

import { describe, expect, it } from 'vitest'
import { computePayslip, type PayslipInput } from '../compute-payslip'
import { payslipLayout } from '../payslip-layout'

const EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const NON_CADRE: PayslipInput['contract'] = { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null }
const CADRE: PayslipInput['contract'] = { kind: 'permanent', executive: true, startDate: '2024-01-15', endDate: null, monthlyGrossCents: 600_000, workingTimeShare: 1, withholdingRateBp: 1_000 }

const sum = (rows: ReturnType<typeof payslipLayout>, side: 'employeeCents' | 'employerCents') => rows.reduce((s, r) => s + r[side], 0)

describe('payslipLayout', () => {
  const cadre = computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER })
  const rows = payslipLayout(cadre.lines)
  const row = (key: string) => {
    const found = rows.find((r) => r.key === key)
    if (!found) throw new Error(`no row ${key}`)
    return found
  }

  it('orders the headings of the model', () => {
    expect(rows.filter((r) => r.level === 'heading').map((r) => r.label)).toEqual([
      'Santé',
      'Accidents du travail - Maladies professionnelles',
      'Retraite',
      'Famille - Sécurité sociale',
      'Assurance chômage',
      'Apec',
      'Autres charges dues par l’employeur',
      'CSG non imposable à l’impôt sur le revenu',
      'CSG/CRDS imposable à l’impôt sur le revenu',
    ])
    expect(rows.filter((r) => r.level === 'line').map((r) => r.label)).toEqual([
      'Sécurité sociale - Maladie Maternité Invalidité Décès',
      'Complémentaire Incapacité Invalidité Décès',
      'Sécurité sociale plafonnée',
      'Sécurité sociale déplafonnée',
      'Complémentaire Tranche 1',
      'Complémentaire Tranche 2',
    ])
  })

  it('adds up to the totals of the payslip, each computed line once', () => {
    expect(sum(rows, 'employeeCents')).toBe(cadre.employeeContributionsCents)
    expect(sum(rows, 'employerCents')).toBe(cadre.employerContributionsCents)
    const keys = rows.flatMap((r) => r.details.map((l) => l.key))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('splits the CET between the tranches, each row at the sum of its rates', () => {
    const t1 = row('retraite-t1')
    const t2 = row('retraite-t2')
    expect(t1.baseCents).toBe(400_500)
    expect(t2.baseCents).toBe(199_500)
    // Tranche 1: 3,15 + 0,86 + 0,14 employee, 4,72 + 1,29 + 0,21 employer.
    expect([t1.employeeRateBp, t1.employerRateBp]).toEqual([415, 622])
    const cet = cadre.lines.find((l) => l.key === 'cet')
    const part = (r: typeof t1, key: string) => r.details.find((l) => l.key === key)?.employeeCents ?? Number.NaN
    expect(part(t1, 'cet-t1') + part(t2, 'cet-t2')).toBe(cet?.employeeCents)
    expect(t2.employerRateBp).toBe(1295 + 162 + 21)
  })

  it('puts Apec on its own row after Assurance chômage, and the employer’s other contributions on one line without base nor rate', () => {
    expect(row('chomage').details.map((l) => l.key)).toEqual(['chomage', 'ags'])
    expect(row('apec')).toMatchObject({ level: 'heading', baseCents: 600_000, employeeRateBp: 2.4, employerRateBp: 3.6 })
    const other = row('autres-charges')
    expect(other).toMatchObject({ baseCents: null, employeeRateBp: null, employerRateBp: null, employeeCents: 0 })
    expect(other.details.map((l) => l.key)).toEqual(expect.arrayContaining(['fnal', 'csa', 'dialogue-social', 'formation', 'taxe-apprentissage']))
  })

  it('reads the CSG and CRDS as the model splits them', () => {
    expect(row('csg-non-imposable').employeeRateBp).toBe(680)
    expect(row('csg-imposable').employeeRateBp).toBe(240 + 50)
  })

  it('leaves out Apec for a non-cadre, and the reductions on their own row', () => {
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER })
    const r = payslipLayout(p.lines)
    const chomage = r.find((x) => x.key === 'chomage')
    expect(chomage).toMatchObject({ level: 'heading', baseCents: 250_000 })
    expect(r.some((x) => x.key === 'apec')).toBe(false)
    expect(r.at(-1)?.key).toBe('allegements')
    expect(r.at(-1)?.employerCents).toBeLessThan(0)
    expect(sum(r, 'employerCents')).toBe(p.employerContributionsCents)
  })
})
