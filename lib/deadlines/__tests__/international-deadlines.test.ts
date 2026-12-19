/**
 * The returns dated outside the calendar's own rules (DeadlineInput.lawDated):
 * statements and withholdings of equity gains (CGI ann. III art. 38
 * septdecies; CGI art. 182 A ter and 1671 A), 2257-SD (CGI art. 223
 * quinquies B) and 2083-SD (CGI art. 242 sexies), and the 2494-SD of the pay
 * of a non-resident (CGI art. 182 A), with @kledg/law 0.33.0.
 */

import { describe, expect, it } from 'vitest'
import { computeDeadlines, type DeadlineCompany } from '../engine'
import { DEFAULT_DEADLINE_SETTINGS } from '../settings'
import { RULES } from '../rules'
import { equityDeadlines } from '@/lib/payroll/equity-gains'
import { internationalDeadlines, InternationalFactsSchema } from '@/lib/corporate-tax/international'

const company: DeadlineCompany = { legalType: 'SASU', vatRegime: 'normal', isVatExempt: false, corporateTaxRegime: 'normal', foundationDate: '2020-01-06', regimeHistory: [] }
const run = (extra: object) =>
  computeDeadlines({ company, fiscalYears: [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' }], settings: DEFAULT_DEADLINE_SETTINGS, from: '2026-01-01', to: '2027-12-31', ...extra })

describe('lawDated deadlines', () => {
  const equity = equityDeadlines([
    { id: 'g', employeeId: 'e', beneficiaryName: 'Ana Silva', plan: 'bspce', grantedOn: null, acquiredOn: '2026-05-12', soldOn: '2026-05-20', gainCents: 3_000_000_000, nonResident: true, threeYearsInCompany: true, inDsn: true, accountKeptElsewhere: false },
  ])
  const international = internationalDeadlines(InternationalFactsSchema.parse({ overseasInvestments: [{ label: 'Navire', scheme: '217 undecies' }] }), { startDate: '2026-01-01', closingDate: '2026-12-31', turnoverCents: 20_000_000_000, grossAssetsCents: 0 })

  it('shows each one in its category with its form', () => {
    const deadlines = run({ lawDated: [...equity, ...international] })
    const of = (id: string) => deadlines.find((d) => d.ruleId === id)
    expect(of('retenue-2494-bis')).toMatchObject({ legalDate: '2026-07-15', form: '2494-BIS-SD', category: 'paie' })
    expect(of('retenue-2494-bis')?.note).toMatch(/3\s840\s000(,00)?\s€/)
    expect(of('etats-gains-actions')).toMatchObject({ legalDate: '2027-03-01', category: 'paie' })
    expect(of('prix-transfert-2257')).toMatchObject({ legalDate: '2027-11-04', form: '2257-SD', category: 'is' })
    expect(of('investissement-outre-mer')).toMatchObject({ legalDate: '2027-05-04', form: '2083-SD', category: 'is' })
  })

  it('shows none without facts', () => {
    const ids = run({}).map((d) => d.ruleId)
    for (const id of ['retenue-2494-bis', 'etats-gains-actions', 'prix-transfert-2257', 'investissement-outre-mer']) expect(ids).not.toContain(id)
  })

  it('dates the 2494-SD of the pay of a non-resident after the quarter', () => {
    const deadlines = run({ nonResidentWithholdings: [{ day: '2026-03-31', beneficiaryId: 'employee:e1', cents: 27_057 }] })
    expect(deadlines.find((d) => d.ruleId === 'retenue-2494')?.legalDate).toBe('2026-04-15')
  })

  it('cites the texts of @kledg/law in the rules', () => {
    expect(RULES['retenue-2494'].summary).toContain('182 A')
    expect(RULES['retenue-2494-bis'].sources.length).toBeGreaterThan(0)
    expect(RULES['etats-gains-actions'].summary).toContain('1er mars')
    expect(RULES['prix-transfert-2257'].sources.length).toBeGreaterThan(0)
    expect(RULES['investissement-outre-mer'].sources.length).toBeGreaterThan(0)
  })
})
