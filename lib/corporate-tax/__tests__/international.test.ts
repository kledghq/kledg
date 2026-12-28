/**
 * International obligations of the IS page (lib/corporate-tax/international.ts)
 * with the figures of @kledg/law 0.33.0: 2257-SD at 50 M€ of turnover or gross
 * assets, six months after the result return (CGI art. 223 quinquies B);
 * documentation at 150 M€ for exercices opened from 2024 (LPF art. L13 AA),
 * thirty days after a formal notice; fine of 50 000 € at least, 0,5 % of the
 * transactions at most (CGI art. 1735 ter); CFC of CGI art. 209 B; 2083-SD of
 * CGI art. 242 sexies with the result return.
 */

import { describe, expect, it } from 'vitest'
import { corporateTaxChecks } from '../checks'
import { grossAssetsCents, internationalChecks, internationalDeadlines, InternationalFactsSchema, parseInternationalFacts, type InternationalContext } from '../international'

const CTX: InternationalContext = { startDate: '2026-01-01', closingDate: '2026-12-31', turnoverCents: 100_000_000, grossAssetsCents: 50_000_000 }
const LARGE: InternationalContext = { ...CTX, turnoverCents: 20_000_000_000 }

describe('grossAssetsCents', () => {
  it('sums the debit balances of classes 2 to 5 before depreciation and impairment', () => {
    const accounts = [
      { code: '2183', debitCents: 1_000_000, creditCents: 0 },
      { code: '28183', debitCents: 0, creditCents: 400_000 },
      { code: '411000', debitCents: 300_000, creditCents: 100_000 },
      { code: '491', debitCents: 0, creditCents: 50_000 },
      { code: '512', debitCents: 5_000_000_000, creditCents: 0 },
      { code: '401', debitCents: 0, creditCents: 900_000 },
      { code: '706', debitCents: 0, creditCents: 9_000_000 },
    ]
    expect(grossAssetsCents(accounts)).toBe(1_000_000 + 200_000 + 5_000_000_000)
  })
})

describe('internationalChecks', () => {
  it('shows nothing when no condition is met', () => {
    expect(internationalChecks({}, CTX)).toEqual([])
    expect(internationalChecks({ foreignRelatedTransactions: true }, CTX)).toEqual([])
  })

  it('says a credit of CGI art. 244 quater W put into service in another exercice is not counted on this one (CGI art. 199 ter U, 220 Z quater)', () => {
    const checks = internationalChecks({ overseasInvestments: [{ label: 'Navire', scheme: '244 quater W', creditBaseCents: 10_000_000, inServiceOn: '2025-11-15' }] }, CTX)
    expect(checks.find((c) => c.title.includes('autre exercice'))?.detail).toMatch(/220 Z quater/)
    expect(internationalChecks({ overseasInvestments: [{ label: 'Navire', scheme: '244 quater W', creditBaseCents: 10_000_000, inServiceOn: '2026-06-01' }] }, CTX).some((c) => c.title.includes('autre exercice'))).toBe(false)
  })

  it('asks the 2257-SD of a company of 200 M€ with its due day', () => {
    const checks = internationalChecks({}, LARGE)
    const ret = checks.find((c) => c.id === 'transfer-pricing-return')
    expect(ret?.detail).toContain('2257-SD')
    expect(ret?.detail).toContain('4 novembre 2027')
  })

  it('asks the 2257-SD of a small company held by a large entity', () => {
    expect(internationalChecks({ heldByLargeEntity: true }, CTX).some((c) => c.id === 'transfer-pricing-return')).toBe(true)
  })

  it('asks the documentation above 150 M€, with the thirty days of a notice and the fine on transactions above 2^31 cents', () => {
    const doc = internationalChecks({ foreignRelatedTransactions: true, relatedTransactionsCents: 40_000_000_000, formalNoticeOn: '2027-03-01' }, LARGE).find((c) => c.id === 'transfer-pricing-documentation')
    expect(doc?.items?.join(' ')).toContain('31 mars 2027')
    expect(doc?.items?.join(' ')).toMatch(/50\s000\s€ au moins et de 2\s000\s000\s€ au plus/)
  })

  it('taxes the profit of an entity under a privileged regime in the share held, with the full statement', () => {
    const facts = InternationalFactsSchema.parse({ foreignEntities: [{ name: 'Holding Ltd', form: 'entity', closingOn: '2026-12-31', holdingPercent: 80, notTaxed: true, localTaxCents: 0, frenchTaxCents: 2_500_000, profitCents: 10_000_000 }] })
    const cfc = internationalChecks(facts, CTX).find((c) => c.id === 'controlled-foreign')
    expect(cfc?.severity).toBe('warning')
    expect(cfc?.items?.join(' ')).toMatch(/80\s000\s€/)
    expect(cfc?.items?.join(' ')).toContain('102 Z')
  })

  it('keeps the reduced statement of an EU entity outside 209 B, and nothing for an entity held 20 %', () => {
    const eu = internationalChecks(InternationalFactsSchema.parse({ foreignEntities: [{ name: 'EU SA', form: 'entity', closingOn: '2026-12-31', holdingPercent: 80, notTaxed: true, inEu: true, localTaxCents: 0, frenchTaxCents: 2_500_000, profitCents: 10_000_000 }] }), CTX)
    expect(eu[0]).toMatchObject({ id: 'controlled-foreign', severity: 'info' })
    const minor = internationalChecks(InternationalFactsSchema.parse({ foreignEntities: [{ name: 'Minor', form: 'entity', closingOn: '2026-12-31', holdingPercent: 20, localTaxCents: 2_000_000, frenchTaxCents: 2_500_000, profitCents: 10_000_000 }] }), CTX)
    expect(minor).toEqual([])
  })

  it('asks the 2083-SD of an overseas investment with the lessee', () => {
    const facts = InternationalFactsSchema.parse({ overseasInvestments: [{ label: 'Navire', scheme: '217 undecies', leased: true }, { label: 'Autre', scheme: 'other' }] })
    const checks = internationalChecks(facts, CTX)
    expect(checks).toHaveLength(1)
    expect(checks[0].detail).toContain('4 mai 2027')
    expect(checks[0].detail).toContain('locataire')
  })

  it('goes into the checks of the IS page', () => {
    const checks = corporateTaxChecks({
      closingDate: '2026-12-31',
      drafts: { count: 0, numbers: [] },
      unreconciled: { count: 0, totalCents: 0 },
      yearInProgress: false,
      unanswered: [],
      deficitsKnown: true,
      otherDividendsCents: 0,
      unreachableSubsidiaries: 0,
      receptionsCents: 0,
      foreignTaxCents: 0,
      taxGroupCents: 0,
      acomptes: { recordedCents: 0, bookedCents: 0 },
      international: { facts: {}, context: LARGE },
    } as Parameters<typeof corporateTaxChecks>[0])
    expect(checks.some((c) => c.id === 'transfer-pricing-return')).toBe(true)
  })
})

describe('internationalDeadlines', () => {
  it('dates the 2257-SD and one 2083-SD for the exercice', () => {
    const facts = InternationalFactsSchema.parse({ overseasInvestments: [{ label: 'Navire', scheme: '217 undecies' }, { label: 'Hôtel', scheme: '217 duodecies' }] })
    const deadlines = internationalDeadlines(facts, LARGE)
    expect(deadlines.map((d) => [d.ruleId, d.legalDate])).toEqual([
      ['prix-transfert-2257', '2027-11-04'],
      ['investissement-outre-mer', '2027-05-04'],
    ])
    expect(deadlines[1].note).toContain('Navire, Hôtel')
  })

  it('leaves the 2257-SD of a tax group member to its parent', () => {
    expect(internationalDeadlines({ taxGroupMember: true, groupHasLargeEntity: true }, CTX)).toEqual([])
  })
})

describe('parseInternationalFacts', () => {
  it('reads nothing from an invalid shape', () => {
    expect(parseInternationalFacts({ foreignEntities: 'x' })).toEqual({})
    expect(parseInternationalFacts(null)).toEqual({})
  })
})
