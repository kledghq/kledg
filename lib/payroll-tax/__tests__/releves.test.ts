/**
 * The tax of each relevé 2501 from the payslips of its period (CGI ann. II art. 142 and 143, BOI-TPS-TS-30 § 140:
 * the limits of the brackets brought to a twelfth or a quarter), the tax of @kledg/law `payrollTaxReleve` checked
 * against the annual tax of `Cgi_231.taxeIndividuelle` divided back, and the annual base of each employee from its payslips and the months entered.
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import { UNIT, cents as centsOf, integer, money } from '@kledg/law/valeurs'
import { monthsOfPeriod, releveAmounts } from '../rules'
import { employeeBasesOf, releveBasesOf, undatedExemptions, type PayslipBases } from '../payslip-bases.service'

const annualTax = (cents: number) => {
  const r = Cgi_231.taxeIndividuelle({ millesimeIn: integer(2026), territoireIn: Cgi_231.Territoire.Metropole(UNIT), remunerationAnnuelleIn: money(cents) })
  if (!r.seuilsConnus) throw new Error('no rule')
  return centsOf(r.taxe)
}

describe('releveAmounts', () => {
  it('computes each monthly relevé employee by employee with the limits divided by twelve, times the rapport', () => {
    const releves = releveAmounts({ year: 2026, frequency: 'monthly', territory: 'mainland', ratioPercent: 50, monthlyBases: [{ '2026-01': 250_000, '2026-02': 250_000 }, { '2026-01': 100_000 }] })
    // No relevé for December (CGI ann. III art. 369, payrollTaxStatementRequired)
    expect(releves.map((r) => r.period)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    // January: (tax of 30 000 € a year + tax of 12 000 € a year) / 12 x 50 %, rounded to the euro
    expect(annualTax(3_000_000)).toBe(274_819)
    expect(annualTax(1_200_000)).toBe(62_777)
    expect(releves[0]).toEqual({ key: '2026-01', period: '2026-01', date: '2026-02-15', baseCents: 350_000, taxCents: 14_100 })
    expect(releves[1]).toMatchObject({ baseCents: 250_000, taxCents: 11_500 })
    expect(releves[2]).toMatchObject({ baseCents: 0, taxCents: 0 })
  })

  it('taxes a pay above 2^31 cents on the twelfths of the limits', () => {
    const [january] = releveAmounts({ year: 2026, frequency: 'monthly', territory: 'mainland', ratioPercent: 100, monthlyBases: [{ '2026-01': 3_000_000_000 }] })
    // 4,25 % of 30 000 000 €, 4,25 % more between 769,08 € and 1 535,25 €, 9,35 % more above
    expect(january).toEqual({ key: '2026-01', period: '2026-01', date: '2026-02-15', baseCents: 3_000_000_000, taxCents: 407_988_900 })
  })

  it('sums the three months of a quarter and divides the limits by four', () => {
    const releves = releveAmounts({ year: 2026, frequency: 'quarterly', territory: 'mainland', ratioPercent: 100, monthlyBases: [{ '2026-01': 250_000, '2026-02': 250_000, '2026-03': 250_000 }] })
    expect(releves.map((r) => r.key)).toEqual(['2026-T1', '2026-T2', '2026-T3'])
    expect(releves[0]).toEqual({ key: '2026-T1', period: '2026-T1', date: '2026-04-15', baseCents: 750_000, taxCents: 68_700 })
    expect(monthsOfPeriod('2026-T2')).toEqual(['2026-04', '2026-05', '2026-06'])
  })

  it('applies the single rate overseas (CGI art. 231, 5) and pays no relevé for an annual payment', () => {
    expect(releveAmounts({ year: 2026, frequency: 'monthly', territory: 'guyane_mayotte', ratioPercent: 100, monthlyBases: [{ '2026-01': 250_000 }] })[0]).toMatchObject({ taxCents: 6_400 })
    expect(releveAmounts({ year: 2026, frequency: 'annual', territory: 'mainland', ratioPercent: 100, monthlyBases: [{ '2026-01': 250_000 }] })).toEqual([])
  })
})

describe('employeeBasesOf', () => {
  const payslips: PayslipBases[] = [
    { employeeId: 'emp1', label: 'Alice Martin', months: { '2026-03': 250_000 }, totalCents: 250_000, grossMonths: [] },
    { employeeId: 'emp2', label: 'Bob Durand', months: { '2026-03': 180_000 }, totalCents: 180_000, grossMonths: [] },
  ]

  it('adds the months outside Kledg of a linked row to the payslips, and takes an unlinked row as entered', () => {
    const bases = employeeBasesOf(
      2026,
      [
        { id: 'r1', label: 'Alice Martin', baseCents: 500_000, employeeId: 'emp1', exemptions: [], sectorId: null },
        { id: 'r2', label: 'Formatrice', baseCents: 3_000_000, employeeId: null, exemptions: [], sectorId: null },
      ],
      payslips,
    )
    expect(bases).toEqual([
      { id: 'r1', label: 'Alice Martin', employeeId: 'emp1', payslipsCents: 250_000, enteredCents: 500_000, exemptCents: 0, totalCents: 750_000, sectorId: null },
      { id: 'r2', label: 'Formatrice', employeeId: null, payslipsCents: 0, enteredCents: 3_000_000, exemptCents: 0, totalCents: 3_000_000, sectorId: null },
      { id: 'payroll:emp2', label: 'Bob Durand', employeeId: 'emp2', payslipsCents: 180_000, enteredCents: 0, exemptCents: 0, totalCents: 180_000, sectorId: null },
    ])
  })

  it('takes the exempt pay off the base (CGI art. 231 bis D and S), never more than the pay', () => {
    const [alice, cfa] = employeeBasesOf(
      2026,
      [
        { id: 'r1', label: 'Alice Martin', baseCents: 0, employeeId: 'emp1', exemptions: [{ kind: 'partial_activity_or_unemployment', payCents: 40_000, month: null }], sectorId: null },
        { id: 'r2', label: 'Enseignant CFA', baseCents: 3_000_000_000, employeeId: null, exemptions: [{ kind: 'cfa_teacher', payCents: 3_000_000_000, month: null }, { kind: 'reserved_capital_increase', payCents: 10_000, month: null }], sectorId: null },
      ],
      payslips,
    )
    expect(alice).toMatchObject({ payslipsCents: 250_000, exemptCents: 40_000, totalCents: 210_000 })
    expect(cfa).toMatchObject({ enteredCents: 3_000_000_000, exemptCents: 3_000_000_000, totalCents: 0 })
  })
})

describe('releveBasesOf', () => {
  it('takes a dated exempt sum off the base of its month for the relevé, an undated one off the 2502 only (CGI ann. II art. 142, art. 231 bis D)', () => {
    const payslips: PayslipBases[] = [{ employeeId: 'emp1', label: 'Alice Martin', months: { '2026-03': 250_000, '2026-04': 3_000_000_000 }, totalCents: 3_000_250_000, grossMonths: [] }]
    const entered = [
      {
        id: 'r1',
        label: 'Alice Martin',
        baseCents: 0,
        employeeId: 'emp1',
        sectorId: null,
        exemptions: [
          { kind: 'partial_activity_or_unemployment' as const, payCents: 40_000, month: '2026-03' },
          { kind: 'cfa_teacher' as const, payCents: 2_999_000_000, month: '2026-04' },
          { kind: 'reserved_capital_increase' as const, payCents: 10_000, month: null },
        ],
      },
    ]
    expect(releveBasesOf(2026, entered, payslips)).toEqual([{ '2026-03': 210_000, '2026-04': 1_000_000 }])
    expect(undatedExemptions(entered)).toBe(true)
    const [march] = releveAmounts({ year: 2026, frequency: 'monthly', territory: 'mainland', ratioPercent: 100, monthlyBases: releveBasesOf(2026, entered, payslips) }).slice(2, 3)
    expect(march).toMatchObject({ period: '2026-03', baseCents: 210_000 })
    // The 2502 takes all the exempt sums off, dated or not
    expect(employeeBasesOf(2026, entered, payslips)[0]).toMatchObject({ exemptCents: 2_999_050_000, totalCents: 1_200_000 })
  })
})
