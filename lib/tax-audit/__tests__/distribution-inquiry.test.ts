/**
 * The answer to a request of CGI art. 117: the sums presumed distributed
 * (CGI 111, a) per beneficiary from the associés current accounts (455) in
 * debit, the thirty days to answer (CGI 117) and the fine at stake if the
 * beneficiaries are not named (CGI 1759, 100 %). Fictitious figures.
 */

import { describe, expect, it } from 'vitest'
import { dueOnOf, holderOfAccount, inquiryFigures, inquiryStatus, type InquiryHolder } from '../distribution-inquiry'

const claire: InquiryHolder = { id: 'h-claire', name: 'Claire Martin', address: '12 rue des Lilas, 69003 Lyon', kind: 'natural' }
const paul: InquiryHolder = { id: 'h-paul', name: 'Paul Durand', address: null, kind: 'natural' }

describe('article 117 request', () => {
  it('counts thirty calendar days from the day the request was received', () => {
    expect(dueOnOf('2026-09-01')).toBe('2026-10-01')
    expect(inquiryStatus({ dueOn: '2026-10-01', answeredOn: null, today: '2026-10-01' })).toBe('open')
    expect(inquiryStatus({ dueOn: '2026-10-01', answeredOn: null, today: '2026-10-02' })).toBe('late')
    expect(inquiryStatus({ dueOn: '2026-10-01', answeredOn: '2026-10-05', today: '2026-12-14' })).toBe('answered')
  })

  it('attributes an account to the associé its label names, else to the associé unique', () => {
    expect(holderOfAccount('Compte courant Claire Martin', [claire, paul])).toBe(claire)
    expect(holderOfAccount('C/C M. DURAND', [claire, paul])).toBe(paul)
    expect(holderOfAccount('Associés, comptes courants', [claire, paul])).toBeNull()
    expect(holderOfAccount('Associé, compte courant', [claire])).toBe(claire)
  })

  it('names the associé with the largest debit balance of each account, and leaves the rest of the stated excess to attribute', () => {
    // 455100 in debit of 2 500 € at the 2025 closing, 4 000 € on the day of receipt in 2026 (the same advance grown, not new sums)
    const figures = inquiryFigures({
      dueOn: '2026-10-01',
      answeredOn: null,
      today: '2026-10-15',
      statedCents: 600_000,
      holders: [claire],
      closings: [
        { year: 2025, asOf: '2025-12-31', code: '455100', label: 'Associé, compte courant', debitCents: 250_000 },
        { year: 2026, asOf: '2026-09-01', code: '455100', label: 'Associé, compte courant', debitCents: 400_000 },
        { year: 2026, asOf: '2026-09-01', code: '455200', label: 'Associé, compte bloqué', debitCents: -100_000 },
      ],
    })
    expect(figures.status).toBe('late')
    expect(figures.beneficiaries[0]).toMatchObject({ holderId: 'h-claire', name: 'Claire Martin', address: '12 rue des Lilas, 69003 Lyon', amountCents: 400_000 })
    expect(figures.beneficiaries[0].details.map((d) => d.year)).toEqual([2025, 2026])
    expect(figures.attributedCents).toBe(400_000)
    // 6 000 € stated by the administration, 4 000 € explained by the current account: 2 000 € to attribute
    expect(figures.beneficiaries[1]).toMatchObject({ holderId: null, amountCents: 200_000 })
    expect(figures.unattributedCents).toBe(200_000)
    // CGI 1759: 100 % of the 6 000 € if no beneficiary is named
    expect(figures).toMatchObject({ fineRateBp: 10_000, fineAtStakeCents: 600_000 })
  })

  it('leaves an account no associé matches to attribute, with the account named', () => {
    const figures = inquiryFigures({
      dueOn: '2026-10-01',
      answeredOn: '2026-09-20',
      today: '2026-12-14',
      statedCents: null,
      holders: [claire, paul],
      closings: [{ year: 2026, asOf: '2026-09-01', code: '455000', label: 'Associés, comptes courants', debitCents: 150_000 }],
    })
    expect(figures.status).toBe('answered')
    expect(figures.beneficiaries).toEqual([expect.objectContaining({ holderId: null, name: 'À attribuer (compte 455000 Associés, comptes courants)', amountCents: 150_000 })])
    expect(figures).toMatchObject({ attributedCents: 0, unattributedCents: 150_000, fineAtStakeCents: 150_000 })
  })
})
