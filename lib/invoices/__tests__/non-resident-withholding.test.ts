/**
 * Withholding at source on a purchase from a supplier with no establishment
 * in France (non-resident-withholding.ts): CGI art. 182 B (25 %, 15 % for
 * sports, base less 10 % for an EU or EEA company), 182 A bis (15 % after a
 * 10 % allowance), the threshold and due date of 1671 A (2494-SD by the
 * 15th of the month after the quarter). Amounts from @kledg/law.
 */

import { describe, expect, it } from 'vitest'
import { feeKindOfLine, NON_RESIDENT_WITHHOLDING_ACCOUNT, purchaseWithholdingOf, supplierCountryOf, type PurchaseWithholdingInput } from '../non-resident-withholding'

const services = (cents: number) => ({ totalExclTaxCents: cents, accountCode: '6226', nature: 'SERVICES' as const })
const licence = (cents: number) => ({ totalExclTaxCents: cents, accountCode: '6511', nature: 'SERVICES' as const })
const input = (over: Partial<PurchaseWithholdingInput> = {}): PurchaseWithholdingInput => ({
  day: '2026-05-12',
  direction: 'PURCHASE',
  typeCode: '380',
  supplier: { country: 'US', choice: null },
  lines: [services(100_000)],
  ...over,
})
const due = (w: ReturnType<typeof purchaseWithholdingOf>) => {
  if (w?.status !== 'due') throw new Error(`expected a withholding, got ${JSON.stringify(w)}`)
  return w
}

describe('purchaseWithholdingOf', () => {
  it('withholds 25 % on a service used in France, due with the 2494-SD by the 15th of the month after the quarter', () => {
    const w = due(purchaseWithholdingOf(input()))
    expect(w).toMatchObject({ booked: false, withholdingCents: 25_000, dueCents: 25_000, withheld: true, dueDate: '2026-07-15', byTransfer: true })
    expect(w.parts).toEqual([{ kind: 'services', grossCents: 100_000, basisCents: 100_000, ratePercent: 25, withholdingCents: 25_000, final: false, law: expect.objectContaining({ inScope: true, withholdingCents: 25_000 }) }])
    expect(w.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 182 B', 'CGI, art. 1671 A', 'PCG, art. 1121-1']))
    expect(w.account).toEqual(NON_RESIDENT_WITHHOLDING_ACCOUNT)
    expect(w.account.root).toBe('4425')
  })

  it('takes 10 % off the base of a company of the Union, and splits royalties from services, above 2^31 cents', () => {
    const w = due(purchaseWithholdingOf(input({ supplier: { country: 'IE', choice: 'withhold' }, lines: [licence(3_000_000_000), services(1_000_000_000)] })))
    expect(w.booked).toBe(true)
    expect(w.parts.map((p) => [p.kind, p.basisCents, p.withholdingCents])).toEqual([
      ['royalties', 2_700_000_000, 675_000_000],
      ['services', 900_000_000, 225_000_000],
    ])
    expect(w.withholdingCents).toBe(900_000_000)
    expect(w.note).toMatch(/abattement de 10 %/)
  })

  it('takes 10 % off for a company of the EEA bound to France by a convention of assistance (Cgi_182_b.etatDuSiege), not for one of another State', () => {
    const basis = (country: string) => due(purchaseWithholdingOf(input({ supplier: { country, choice: 'withhold' } }))).parts[0].basisCents
    // Iceland, Liechtenstein, Norway: EEA States outside the Union with a convention (BOI-RSA-GEO-10-10 § 90)
    for (const country of ['IS', 'LI', 'NO']) expect(basis(country), country).toBe(90_000)
    // Greece by the prefix of its VAT number, a member state
    expect(due(purchaseWithholdingOf(input({ supplier: { vatNumber: 'EL094014201', choice: 'withhold' } }))).parts[0].basisCents).toBe(90_000)
    // Switzerland is not in the EEA, the United Kingdom left the Union
    for (const country of ['CH', 'GB']) expect(basis(country), country).toBe(100_000)
  })

  it('withholds 15 % after a 10 % allowance on an artist (CGI art. 182 A bis), 15 % on a sportsman (182 B, d)', () => {
    const artist = due(purchaseWithholdingOf(input({ supplier: { country: 'GB', choice: 'artist' } })))
    expect(artist.parts).toEqual([{ kind: 'artist', grossCents: 100_000, basisCents: 90_000, ratePercent: 15, withholdingCents: 13_500, final: false, law: expect.objectContaining({ inScope: true }) }])
    expect(artist.note).toMatch(/CGI, art. 182 A bis/)
    const sports = due(purchaseWithholdingOf(input({ supplier: { country: 'US', choice: 'sports' } })))
    expect(sports.parts[0]).toMatchObject({ kind: 'sports', ratePercent: 15, withholdingCents: 15_000 })
  })

  it('withholds 75 %, final, from a supplier the record puts in a non-cooperative State (CGI art. 182 B, III; 182 A bis, VI), above 2^31 cents', () => {
    // No 10 % allowance there, even for a company of the Union
    const fee = due(purchaseWithholdingOf(input({ supplier: { country: 'IE', choice: 'withhold', nonCooperativeState: true }, lines: [services(3_000_000_001)] })))
    expect(fee.parts).toEqual([{ kind: 'services', grossCents: 3_000_000_001, basisCents: 3_000_000_001, ratePercent: 75, withholdingCents: 2_250_000_001, final: true, law: expect.objectContaining({ inScope: true, final: true }) }])
    expect(fee.note).toMatch(/Taux de 75\u00a0%\u00a0: la fiche du fournisseur/)
    expect(fee.note).not.toMatch(/abattement/)
    const artist = due(purchaseWithholdingOf(input({ supplier: { country: 'US', choice: 'artist', nonCooperativeState: true } })))
    // 182 A bis, VI: 75 % of the base after the 10 % allowance of its II
    expect(artist.parts[0]).toMatchObject({ kind: 'artist', basisCents: 90_000, ratePercent: 75, withholdingCents: 67_500, final: true })
  })

  it('follows what the user says of one purchase: withhold books it even under a treaty record, none sets it aside', () => {
    expect(purchaseWithholdingOf(input({ supplier: { country: 'US', choice: 'treaty' } }))).toBeNull()
    const forced = due(purchaseWithholdingOf(input({ supplier: { country: 'US', choice: 'treaty' }, invoiceChoice: 'withhold' })))
    expect(forced).toMatchObject({ booked: true, invoiceChoice: 'withhold', withholdingCents: 25_000 })
    const unsaid = due(purchaseWithholdingOf(input({ invoiceChoice: 'withhold' })))
    expect(unsaid.booked).toBe(true)
    expect(purchaseWithholdingOf(input({ supplier: { country: 'US', choice: 'withhold' }, invoiceChoice: 'none' }))).toBeNull()
  })

  it('withholds nothing when the month’s withholding for the supplier does not exceed the threshold of 1671 A', () => {
    const small = due(purchaseWithholdingOf(input({ lines: [services(2_000)] })))
    expect(small).toMatchObject({ withholdingCents: 500, withheld: false, dueCents: 0, dueDate: null })
    expect(small.note).toMatch(/ne dépasse pas 8 €/)
    // With the other invoices of the month, the threshold is passed
    expect(due(purchaseWithholdingOf(input({ lines: [services(2_000)], otherMonthWithholdingCents: 500 })))).toMatchObject({ withheld: true, dueCents: 500 })
  })

  it('is silent on a sale, a credit note, goods, a supplier in France or in a department of France, and when a treaty sets it aside', () => {
    expect(purchaseWithholdingOf(input({ direction: 'SALE' }))).toBeNull()
    expect(purchaseWithholdingOf(input({ typeCode: '381' }))).toBeNull()
    expect(purchaseWithholdingOf(input({ lines: [{ totalExclTaxCents: 100_000, accountCode: '607', nature: 'GOODS' }] }))).toBeNull()
    expect(purchaseWithholdingOf(input({ supplier: { country: 'FR', choice: null } }))).toBeNull()
    expect(purchaseWithholdingOf(input({ supplier: { country: 'RE', choice: null } }))).toBeNull()
    expect(purchaseWithholdingOf(input({ supplier: { country: null, vatNumber: null, choice: null } }))).toBeNull()
    expect(purchaseWithholdingOf(input({ supplier: { country: 'US', choice: 'treaty' } }))).toBeNull()
  })

  it('says so when @kledg/law holds no rule on the day (182 B before 2022-05-07)', () => {
    const w = purchaseWithholdingOf(input({ day: '2022-03-01' }))
    expect(w).toMatchObject({ status: 'not-held', country: 'US' })
    expect(w?.note).toMatch(/ne connaît pas la règle/)
  })
})

describe('supplier and line', () => {
  it('reads the country from the address, else from the VAT number', () => {
    expect(supplierCountryOf({ country: 'de' })).toBe('DE')
    expect(supplierCountryOf({ country: null, vatNumber: 'IE6388047V' })).toBe('IE')
    expect(supplierCountryOf({ country: null, vatNumber: 'EL094014201' })).toBe('GR')
    expect(supplierCountryOf({ country: null, vatNumber: null })).toBeNull()
  })

  it('sorts a line: royalties on 651 and 205, nothing on goods, a service otherwise', () => {
    expect(feeKindOfLine({ accountCode: '6511', nature: 'SERVICES' })).toBe('royalties')
    expect(feeKindOfLine({ accountCode: '2051', nature: 'GOODS' })).toBe('royalties')
    expect(feeKindOfLine({ accountCode: '607', nature: 'GOODS' })).toBe('other')
    expect(feeKindOfLine({ accountCode: '6226', nature: 'SERVICES' })).toBe('services')
  })
})
