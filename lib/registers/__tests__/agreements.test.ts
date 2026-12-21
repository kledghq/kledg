/**
 * The agreements of a SASU with its président and associé unique found in
 * the books (C. com. L227-10, al. 4; L227-11; L227-12 and L225-43): the
 * current account 455, its interest 6615, purchases from a supplier named
 * as the président, the mentions of the register that cover them, a debit
 * current account. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { namesMatch, reviewAgreements } from '../agreements'

const fiscalYear = { startDate: '2026-01-01', endDate: '2026-12-31' }
const parties = [
  { name: 'Claire Martin', role: 'president' as const, naturalPerson: true },
  { name: 'Claire Martin', role: 'sole-associate' as const, naturalPerson: true },
]
const line = (date: string, accountCode: string, debitCents: number, creditCents: number) => ({ date, accountCode, debitCents, creditCents })

describe('reviewAgreements', () => {
  it('finds the current account, its interest and the purchases from the président', () => {
    const r = reviewAgreements({
      soleAssociate: true,
      fiscalYear,
      parties,
      lines: [line('2026-02-01', '455000', 0, 500_000), line('2026-12-31', '661500', 12_000, 0), line('2025-12-01', '455000', 0, 99_999)],
      purchases: [
        { tiersName: 'MARTIN Claire', date: '2026-03-01', totalInclTaxCents: 60_000 },
        { tiersName: 'Martin Claire', date: '2026-04-01', totalInclTaxCents: 60_000 },
      ],
      decisions: [],
    })
    expect(r.mentionInRegister).toBe(true)
    expect(r.candidates.map((c) => [c.kind, c.amountCents, c.firstDate, c.coveredBy])).toEqual([
      ['current-account', 500_000, '2026-02-01', null],
      ['current-account-interest', 12_000, '2026-12-31', null],
      ['related-supplier', 60_000, '2026-03-01', null],
      ['related-supplier', 60_000, '2026-04-01', null],
    ])
    expect(r.candidates[0].draft).toMatchObject({ kind: 'regulated-agreement', counterparty: 'Claire Martin', relation: 'sole-associate', agreementDate: '2026-02-01', amountCents: 500_000 })
    expect(r.forbiddenLoan).toBeNull()
    expect(r.sources.map((s) => s.label)).toContain('C. com., art. L227-10')
  })

  it('takes a mention of the register of the exercice as covering the agreement', () => {
    const r = reviewAgreements({
      soleAssociate: true,
      fiscalYear,
      parties,
      lines: [line('2026-02-01', '455000', 0, 500_000)],
      purchases: [],
      decisions: [{ number: 4, decidedOn: '2026-02-01', counterparty: 'Claire Martin', description: 'Avance en compte courant sans intérêts' }],
    })
    expect(r.candidates[0]).toMatchObject({ coveredBy: 4, draft: null })
  })

  it('flags a debit current account of the président natural person (L227-12)', () => {
    const r = reviewAgreements({
      soleAssociate: true,
      fiscalYear,
      parties,
      lines: [line('2026-01-10', '455000', 0, 100_000), line('2026-03-15', '455000', 250_000, 0), line('2026-06-30', '455000', 0, 100_000)],
      purchases: [],
      decisions: [],
    })
    expect(r.forbiddenLoan).toEqual({ from: '2026-03-15', maxDebitCents: 150_000, closingDebitCents: 50_000, counterparty: 'Claire Martin' })
    expect(r.notes.at(-1)).toContain('L227-12')
  })

  it('does not flag a président that is a legal person', () => {
    const r = reviewAgreements({
      soleAssociate: true,
      fiscalYear,
      parties: [
        { name: 'Holding Martin', role: 'president', naturalPerson: false },
        { name: 'Holding Martin', role: 'sole-associate', naturalPerson: false },
      ],
      lines: [line('2026-03-15', '455000', 250_000, 0)],
      purchases: [],
      decisions: [],
    })
    expect(r.forbiddenLoan).toBeNull()
  })

  it('matches names in any order, without accents or case', () => {
    expect(namesMatch('MARTIN Clàire', 'Claire Martin')).toBe(true)
    expect(namesMatch('Martin Conseil', 'Claire Martin')).toBe(false)
  })
})
