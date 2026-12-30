/**
 * VAT of another member state paid on a purchase, claimed back from that
 * state (CGI art. 289 D; Directive 2008/9/CE art. 10, 15, 16 and 17, the
 * rules of the state of refund; CGI ann. II art. 242-0 R, T and U only
 * govern the claims made to France): the claim of a
 * year per state of refund and the note of an invoice, from
 * the modules of @kledg/law.
 */

import { describe, expect, it } from 'vitest'
import { euVatRefundClaimOn, euVatRefundYear, FOREIGN_VAT_ACCOUNT, foreignVatCountriesOn, foreignVatNote, isEuVatRate, isForeignVatCountry, type ForeignVatInvoice } from '../foreign-vat'

const invoice = (over: Partial<ForeignVatInvoice>): ForeignVatInvoice => ({ id: 'i', number: 'H-1', supplier: 'Hotel', day: '2026-05-12', country: 'DE', baseCents: 20_000, vatCents: 1_400, creditNote: false, ...over })

describe('foreign VAT', () => {
  it('takes the other member states and their rates', () => {
    expect(isForeignVatCountry('DE', '2026-06-01', 'SERVICES')).toBe(true)
    expect(isForeignVatCountry('FR', '2026-06-01', 'GOODS')).toBe(false)
    expect(isForeignVatCountry('US', '2026-06-01', 'GOODS')).toBe(false)
    // Directive 2008/9/CE applies to Northern Ireland for goods (Protocol on Ireland and Northern Ireland art. 8 and 13)
    expect(isForeignVatCountry('XI', '2026-06-01', 'GOODS')).toBe(true)
    expect(isForeignVatCountry('XI', '2026-06-01', 'SERVICES')).toBe(false)
    expect(foreignVatCountriesOn('2026-06-01', 'GOODS')).toContain('XI')
    expect(foreignVatCountriesOn('2026-06-01', 'SERVICES')).not.toContain('XI')
    expect(foreignVatCountriesOn('2020-12-31', 'GOODS')).toContain('GB')
    expect(isEuVatRate(2700)).toBe(true)
    expect(isEuVatRate(2800)).toBe(false)
    expect(FOREIGN_VAT_ACCOUNT.root).toBe('4671')
  })

  it('builds one claim per state of refund, with the minimum and the copies of the law', () => {
    const claim = euVatRefundYear(2026, [
      invoice({ id: 'a', country: 'DE', baseCents: 300_000_000_000, vatCents: 57_000_000_000 }),
      invoice({ id: 'b', country: 'DE', vatCents: 1_000, creditNote: true }),
      invoice({ id: 'c', country: 'IT', baseCents: 10_000, vatCents: 2_200 }),
      invoice({ id: 'd', country: 'ES', day: '2025-12-30' }),
    ])
    const law = euVatRefundClaimOn({ asOf: '2026-12-31', periodStart: '2026-01-01', vatCents: 2_200 })
    expect(law).not.toBeNull()
    expect(claim).toMatchObject({ year: 2026, canClaim: true, lastDay: '2027-09-30', vatCents: 57_000_000_000 - 1_000 + 2_200 })
    expect(claim!.countries.map((c) => c.country)).toEqual(['DE', 'IT'])
    expect(claim!.countries[0]).toMatchObject({ vatCents: 56_999_999_000, minimumReached: true })
    expect(claim!.countries[0].invoices[0].copyRequired).toBe(true)
    expect(claim!.countries[1]).toMatchObject({ vatCents: 2_200, minimumReached: false, minimumCents: law ? law.minimumCents : 0 })
    expect(claim!.countries[1].invoices[0].copyRequired).toBe(false)
    expect(claim!.sources.map((s) => s.label)).toContain('CGI, art. 289 D')
    // The state of refund applies the directive (art. 15: 30 September of the next year), not CGI ann. II art. 242-0 R
    expect(claim!.sources.map((s) => s.label)).toContain('Directive 2008/9/CE, art. 10, 15, 16 et 17')
  })

  it('says nothing of a year the law has no rules for', () => {
    expect(euVatRefundYear(2010, [invoice({ day: '2010-05-01' })])).toBeNull()
  })

  it('says where the VAT is booked and when to claim it', () => {
    const note = foreignVatNote({ country: 'DE', day: '2026-05-12', baseCents: 20_000, vatCents: 1_400 })
    expect(note).toContain('TVA de DE')
    expect(note).toContain('au compte 4671')
    expect(note).toContain('30/09/2027')
    expect(note).not.toContain('Joignez la copie')
    expect(foreignVatNote({ country: 'DE', day: '2026-05-12', baseCents: 30_000, vatCents: 1_400, fuel: true })).toContain('Joignez la copie')
  })
})
