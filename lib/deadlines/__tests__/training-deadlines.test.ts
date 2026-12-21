/**
 * Deadlines of training organisations and of the taxe sur les salaires in
 * the calendar: the BPF of each fiscal year before 30 April of the year
 * after its closing (Code du travail R6352-23), the relevés 2501 and the
 * declaration 2502 of the years whose tax is due (CGI art. 231; ann. III
 * art. 369; BOI-TPS-TS-40).
 */

import { describe, expect, it } from 'vitest'
import { computeDeadlines, type DeadlineInput } from '../engine'
import { DEFAULT_DEADLINE_SETTINGS } from '../settings'

const base: DeadlineInput = {
  company: { legalType: 'SAS', vatRegime: null, isVatExempt: true, corporateTaxRegime: null, foundationDate: null, regimeHistory: [] },
  fiscalYears: [{ id: 'fy25', startDate: '2025-01-01', endDate: '2025-12-31' }],
  settings: DEFAULT_DEADLINE_SETTINGS,
  from: '2026-01-01',
  to: '2027-01-31',
}

const of = (input: DeadlineInput, category: string) => computeDeadlines(input).filter((d) => d.category === category)

describe('bilan pédagogique et financier', () => {
  it('is listed only for a training organisation, before 30 April, with the 2026 extension', () => {
    expect(of(base, 'formation')).toEqual([])
    const [bpf] = of({ ...base, trainingOrganisation: true }, 'formation')
    expect(bpf).toMatchObject({ id: 'bpf:2025-12-31', date: '2026-04-29', extendedDate: '2026-05-31', form: 'BPF (cerfa 10443)', label: 'Bilan pédagogique et financier de l\'exercice clos le 31/12/2025' })
  })
})

describe('taxe sur les salaires', () => {
  it('lists the quarterly relevés and the 2502 of a liable year, nothing for a year not due', () => {
    const quarterly = of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'quarterly' }, 2025: { liable: false, frequency: 'annual' } } }, 'salaires')
    expect(quarterly.map((d) => [d.id, d.date])).toEqual([
      ['ts-releve:2026-T1', '2026-04-15'],
      ['ts-releve:2026-T2', '2026-07-15'],
      ['ts-releve:2026-T3', '2026-10-15'],
      ['ts-2502:2026', '2027-01-15'],
    ])
    expect(quarterly[3].extendedDate).toBe('2027-01-31')
  })

  it('lists nothing for a year whose computed tax is nil (CGI ann. III art. 369, 5)', () => {
    // Franchise of 1 200 € or abattement of the associations: no relevé, no 2502
    expect(of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'annual', dueCents: 0, known: true, annualTaxCents: 100_000 } } }, 'salaires')).toEqual([])
    // Not computed yet (no bases entered): the 2502 stays listed
    expect(of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'annual', dueCents: 0, known: false } } }, 'salaires').map((d) => d.id)).toEqual(['ts-2502:2026'])
    expect(of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'annual', dueCents: 150_000, known: true, annualTaxCents: 150_000 } } }, 'salaires').map((d) => d.id)).toEqual(['ts-2502:2026'])
  })

  // GAPS 102. CGI ann. III art. 369, 4, b and c (LEGIARTI000026848794): sixty days after a transfer or an end of
  // business, six months after the death of the employer, 15 January of the following year at the latest.
  it('dates the 2502 sixty days after a transfer or an end of business, six months after a death, without the admitted extension', () => {
    const ended = of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'quarterly', event: { kind: 'transfer_or_end', date: '2026-03-10' } } } }, 'salaires')
    expect(ended.map((d) => [d.id, d.date])).toEqual([
      // 10 March 2026 + 60 days = 9 May 2026; the first quarter ends after the end of business: its tax goes with the 2502, no relevé (payrollTaxStatementRequired)
      ['ts-2502:2026', '2026-05-09'],
    ])
    const declaration = ended[0]
    expect(declaration.extendedDate ?? null).toBeNull()
    expect(declaration.note).toMatch(/soixante jours .*art\. 369, 4, b/)
    const death = of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'annual', event: { kind: 'death', date: '2026-02-10' } } } }, 'salaires')
    expect(death.map((d) => [d.id, d.date])).toEqual([['ts-2502:2026', '2026-08-10']])
    expect(death[0].note).toMatch(/six mois .*art\. 369, 4, c/)
  })

  it('lists eleven monthly relevés, none for December', () => {
    const monthly = of({ ...base, payrollTax: { 2026: { liable: true, frequency: 'monthly' } } }, 'salaires')
    expect(monthly.filter((d) => d.ruleId === 'ts-releve')).toHaveLength(11)
    expect(monthly.find((d) => d.id === 'ts-releve:2026-11')?.date).toBe('2026-12-15')
  })
})
