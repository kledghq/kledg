/**
 * Pay of an employee or a président not domiciled in France (CGI art. 182 A)
 * and the stock options, free shares and BSPCE of a beneficiary (CGI art.
 * 182 A ter; CGI ann. III art. 38 septdecies), with the figures of
 * @kledg/law 0.33.0: 10 % deduction for professional expenses (CGI art. 83,
 * 3°); 182 A monthly tariff of 2026 from 1 440 € (0 %) to 4 176 € (12 %),
 * 20 % above; yearly tariff of the second half of 2026 from 17 275 € to
 * 50 112 €; BSPCE at 12,8 % (30 % under three years); quarterly 2494-SD and
 * 2494-BIS-SD due the 15th of the month after the quarter (CGI art. 1671 A).
 */

import { describe, expect, it } from 'vitest'
import { computePayslip, type PayslipInput } from '../compute-payslip'
import { payrollEntryLines } from '../payroll-entry'
import type { PayslipView } from '../pay-period.service'
import { writeDsn, type DsnInput } from '../dsn/write-dsn'
import { dsnBlocks, parseDsnRubrics } from '../dsn/format'
import { taxDomicileAbroad } from '../tax-domicile'
import { equityDeadlines, equityGainObligations, equityGainSummary, type EquityGainFacts } from '../equity-gains'

const EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const CONTRACT: PayslipInput['contract'] = { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 500_000, workingTimeShare: 1, withholdingRateBp: 520 }

describe('taxDomicileAbroad', () => {
  it('is false in France and the overseas départements, true elsewhere', () => {
    expect(taxDomicileAbroad(null)).toBe(false)
    expect(taxDomicileAbroad('FR')).toBe(false)
    expect(taxDomicileAbroad('RE')).toBe(false)
    expect(taxDomicileAbroad('BE')).toBe(true)
  })
})

describe('computePayslip, employee domiciled abroad (CGI art. 182 A)', () => {
  const resident = computePayslip({ month: '2026-03', contract: CONTRACT, employer: EMPLOYER })
  const abroad = computePayslip({ month: '2026-03', contract: CONTRACT, employer: EMPLOYER, taxDomicileAbroad: true })

  it('withholds the 182 A tariff instead of the PAS, on the taxable pay after the 10 % deduction', () => {
    expect(resident.withholdingKind).toBe('pas')
    expect(abroad.withholdingKind).toBe('non-resident')
    expect(abroad.taxableCents).toBe(resident.taxableCents)
    // Base: taxable less 10 %, between 1 440 € and 4 176 €: 12 % above 1 440 €
    const base = abroad.taxableCents - Math.round(abroad.taxableCents / 10)
    expect(base).toBeGreaterThan(144_000)
    expect(base).toBeLessThan(417_600)
    expect(Math.abs(abroad.withholdingCents - Math.round(((base - 144_000) * 12) / 100))).toBeLessThanOrEqual(1)
    expect(abroad.withholdingCents).not.toBe(resident.withholdingCents)
    expect(abroad.netPayCents).toBe(abroad.netBeforeTaxCents - abroad.withholdingCents)
  })

  it('dates the payment of the 2494-SD after the quarter of the pay', () => {
    expect(abroad.withholdingDueDate).toBe('2026-04-15')
    expect(resident.withholdingDueDate).toBeNull()
  })

  it('posts the withholding to 4425, never to 4421', () => {
    const lines = payrollEntryLines([{ ...abroad, withholdingKind: abroad.withholdingKind }])
    const amount = (code: string) => lines.filter((l) => l.code === code).reduce((s, l) => s + l.creditCents - l.debitCents, 0)
    expect(amount('4425')).toBe(abroad.withholdingCents)
    expect(amount('4421')).toBe(0)
  })

  it('leaves it out of the PAS of the DSN, with a warning', () => {
    const view: PayslipView = { ...abroad, source: 'kledg', id: 'payslip-1', employeeId: 'employee-1', contractId: 'contract-1', employeeName: 'Ana Silva', paymentDate: '2026-03-28' }
    const address = { street: '12 rue de la Paix', postalCode: '75002', city: 'Paris' }
    const input: DsnInput = {
      month: '2026-03',
      test: true,
      orderNumber: 1,
      createdOn: '2026-04-02',
      employer: {
        siren: '123456789',
        name: 'Atelier SAS',
        activityCode: '62.01Z',
        headOffice: address,
        establishment: { siret: '12345678900012', activityCode: '6201Z', address },
        contact: { name: 'Jeanne Dupont', email: 'paie@example.com', phone: '01 00 00 00 00' },
        urssafId: '78861779300013',
        pensionId: '77568850400040',
        paymentIban: 'FR7630006000011234567890189',
        accidentRiskCode: '722ZE',
        accidentRateBp: 75,
      },
      payslips: [
        {
          employee: { firstName: 'Ana', lastName: 'Silva', usageName: null, jobTitle: 'Développeuse', employeeNumber: 'S001', nir: '2850399123456', birthDate: '1985-03-12', birthPlace: 'Lisboa', birthDepartment: '99', birthCountry: 'PT', addressLine: 'Rua Augusta 1', postalCode: '75002', city: 'Paris' },
          contract: { id: 'contract-1', kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, workingTimeShare: 1, contractNumber: '00001', conventionalStatus: null, pcsEse: '478a', idcc: '1486', endReason: null, fixedTermReason: null, withholdingRateId: null },
          payslip: view,
        },
      ],
    }
    const out = writeDsn(input)
    const pay = dsnBlocks(parseDsnRubrics(out.content)).find((b) => b.id === 'S21.G00.50')
    expect(pay?.values['009']).toBe('0.00')
    expect(out.warnings.some((w) => w.includes('182 A') && w.includes('2494-SD'))).toBe(true)
  })
})

const gain = (over: Partial<EquityGainFacts>): EquityGainFacts => ({
  id: 'g1',
  employeeId: 'e1',
  beneficiaryName: 'Ana Silva',
  plan: 'bspce',
  grantedOn: null,
  acquiredOn: '2026-05-12',
  soldOn: null,
  gainCents: null,
  nonResident: false,
  threeYearsInCompany: true,
  inDsn: true,
  accountKeptElsewhere: false,
  ...over,
})

describe('equityGainObligations (CGI art. 182 A ter; CGI ann. III art. 38 septdecies)', () => {
  it('dates the individual statement 1 March of the next year, with a duplicate when the DSN does not carry it', () => {
    const o = equityGainObligations(gain({ plan: 'free_shares', grantedOn: '2024-05-12', inDsn: false }))
    expect(o.statement).toMatchObject({ due: true, dueDate: '2027-03-01', duplicateToTaxOffice: true })
    expect(o.withholding).toBeNull()
    expect(equityGainSummary(gain({ plan: 'free_shares' }), o)[0]).toContain('1er mars 2027')
  })

  it('withholds 12,8 % on a BSPCE gain of a non-resident above 2^31 cents, final, due after the quarter of the sale', () => {
    const g = gain({ nonResident: true, soldOn: '2026-05-20', gainCents: 3_000_000_000 })
    const o = equityGainObligations(g)
    expect(o.withholding).toMatchObject({ byCompany: true, ratePercent: 12.8, withholdingCents: 384_000_000, final: true, dueDate: '2026-07-15', form: '2494-BIS-SD' })
    const deadlines = equityDeadlines([g])
    expect(deadlines.find((d) => d.ruleId === 'retenue-2494-bis')).toMatchObject({ legalDate: '2026-07-15', form: '2494-BIS-SD' })
    expect(deadlines.find((d) => d.ruleId === 'etats-gains-actions')?.legalDate).toBe('2027-03-01')
  })

  it('applies the 182 A tariff on the gains of the year with the company, earlier gains included', () => {
    const first = gain({ id: 'a', plan: 'stock_options', grantedOn: '2023-01-10', nonResident: true, soldOn: '2026-05-12', gainCents: 5_000_000 })
    const second = gain({ id: 'b', plan: 'stock_options', grantedOn: '2023-01-10', nonResident: true, soldOn: '2026-08-12', gainCents: 5_000_000 })
    expect(equityGainObligations(first, [first, second]).withholding?.withholdingCents).toBe(392_700)
    expect(equityGainObligations(second, [first, second]).withholding).toMatchObject({ atTariff: true, withholdingCents: 999_104, dueDate: '2026-10-15' })
  })

  it('leaves the withholding to the account keeper when the shares are kept elsewhere: no deadline', () => {
    const g = gain({ nonResident: true, soldOn: '2026-05-20', gainCents: 1_000_000, accountKeptElsewhere: true })
    expect(equityGainObligations(g).withholding?.byCompany).toBe(false)
    expect(equityDeadlines([g]).some((d) => d.ruleId === 'retenue-2494-bis')).toBe(false)
  })

  it('asks for the gain when a non-resident sold without one typed', () => {
    expect(equityGainObligations(gain({ nonResident: true, soldOn: '2026-05-20' })).notices[0]).toContain('182 A ter')
  })
})
