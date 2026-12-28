/**
 * Purchases whose VAT the buyer owes (lib/invoices/reverse-charge.ts),
 * which calls @kledg/law: who is liable (Cibs_l215_5.redevable, Cibs_l231_38.redevable, Cgi_283.redevable, CGI art. 283)
 * and when the VAT of an intra-Community acquisition is due
 * (Cibs_l214_3.exigibiliteIntraEuropeenne, Cgi_269.exigibiliteIntracommunautaire, CGI art. 269, 2, d; CIBS art. L214-3 from 2027).
 * GAPS 36 and 45.
 */

import { describe, expect, it } from 'vitest'
import {
  euCustomerOwesServiceVat,
  intraEuAcquisitionVatDueDay,
  reverseChargeCitation,
  reverseChargeNote,
  reverseChargeOfCategories,
  reverseChargeVatCents,
  nonEstablishedSupplierRule,
  selfAssessedVatDueDay,
} from '../reverse-charge'
import { selfAssessedKindOf } from '../self-assessed-accounts'

describe('due day of the VAT of an intra-Community acquisition (GAPS 36)', () => {
  it.each([
    [{ supplyDay: '2026-03-20' }, '2026-04-15'],
    [{ supplyDay: '2026-03-20', invoiceDay: '2026-04-02' }, '2026-04-02'],
    [{ supplyDay: '2026-03-20', invoiceDay: '2026-04-15' }, '2026-04-15'],
    [{ supplyDay: '2026-03-20', invoiceDay: '2026-04-16' }, '2026-04-15'],
    [{ supplyDay: '2026-03-20', invoiceDay: '2026-03-10' }, '2026-03-10'],
    [{ supplyDay: '2026-03-20', invoiceDay: '2026-03-10', depositInvoice: true }, '2026-04-15'],
    [{ supplyDay: '2026-12-31', invoiceDay: '2027-01-20' }, '2027-01-15'],
    [{ supplyDay: '2026-12-05' }, '2027-01-15'],
    [{ supplyDay: '2027-01-31', invoiceDay: '2027-02-03' }, '2027-02-03'],
    [{ supplyDay: '2027-11-30', invoiceDay: null }, '2027-12-15'],
    [{ supplyDay: '2028-02-29', invoiceDay: '2028-03-15' }, '2028-03-15'],
  ] as const)('%o is due on %s', (input, due) => {
    expect(intraEuAcquisitionVatDueDay(input)).toBe(due)
  })

  it('is unknown on a day the law holds no rule for', () => {
    expect(intraEuAcquisitionVatDueDay({ supplyDay: '2010-01-05' })).toBeNull()
  })

  it('is the 15th of the next month, or the invoice when earlier and not a deposit invoice', () => {
    expect(intraEuAcquisitionVatDueDay({ supplyDay: '2026-03-20' })).toBe('2026-04-15')
    expect(intraEuAcquisitionVatDueDay({ supplyDay: '2026-03-20', invoiceDay: '2026-04-02' })).toBe('2026-04-02')
    expect(intraEuAcquisitionVatDueDay({ supplyDay: '2026-03-20', invoiceDay: '2026-05-02' })).toBe('2026-04-15')
    expect(intraEuAcquisitionVatDueDay({ supplyDay: '2026-03-20', invoiceDay: '2026-03-10', depositInvoice: true })).toBe('2026-04-15')
    expect(intraEuAcquisitionVatDueDay({ supplyDay: '2026-12-31' })).toBe('2027-01-15')
  })
})

describe('who owes the VAT (CGI art. 283; GAPS 45)', () => {
  it('cites the article that makes the buyer liable, on the day', () => {
    expect(reverseChargeCitation('INTRA_EU_ACQUISITION', '2026-06-01')).toBe('CGI art. 283, 2 bis')
    // @kledg/law 0.5.0 holds no article for 2027: Kledg cites none
    expect(reverseChargeCitation('INTRA_EU_ACQUISITION', '2027-06-01')).toBeNull()
    expect(reverseChargeCitation('FOREIGN_SERVICES', '2026-12-31')).toBe('CGI art. 283, 2')
    expect(reverseChargeCitation('FOREIGN_SERVICES', '2027-01-01')).toBe('CIBS art. L215-5')
    // The articles of vatLiablePerson for each domestic case, grouped
    expect(reverseChargeCitation('DOMESTIC', '2026-06-01')).toBe('CGI art. 283, 2 quinquies, 2 sexies, 2 septies, 2 octies, 2 nonies, 2 decies')
    // From 2027 (Ordonnance_2025_1247_49.autoliquidationInterne): CIBS art. L251-24 (gas and electricity), L215-8 (waste), L215-10 (electronic communications), L231-38 (subcontracted works), L215-12 (anti-fraud arrêté); 283, 2 septies stays in the CGI
    expect(reverseChargeCitation('DOMESTIC', '2027-06-01')).toBe('CIBS art. L251-24\u00a0; CIBS art. L215-8\u00a0; CGI art. 283, 2 septies\u00a0; CIBS art. L215-10\u00a0; CIBS art. L231-38\u00a0; CIBS art. L215-12')
  })
})

describe('the note of a reverse charged invoice', () => {
  it('gives the VAT, the accounts and the text in force', () => {
    const acquisition = reverseChargeNote({ kind: 'INTRA_EU_ACQUISITION', rateBp: 2000, totalExclTaxCents: 100000, day: '2026-03-17' })
    expect(acquisition).toContain('CGI art. 283, 2 bis')
    expect(acquisition).toContain('200,00')
    expect(acquisition).toContain('4452')
    expect(acquisition).toContain('le 15 du mois qui suit la livraison')
    expect(acquisition).toContain('CGI art. 269, 2, d')
    expect(reverseChargeNote({ kind: 'INTRA_EU_ACQUISITION', rateBp: 2000, totalExclTaxCents: 100000, day: '2027-03-17' })).toContain('CIBS art. L214-3')
    const services = reverseChargeNote({ kind: 'FOREIGN_SERVICES', rateBp: 2000, totalExclTaxCents: 100000, day: '2027-03-17' })
    expect(services).toContain('CIBS art. L215-5')
    expect(services).toContain('CIBS art. L214-7')
    expect(reverseChargeNote({ kind: 'DOMESTIC', rateBp: 2000, totalExclTaxCents: 100000, day: '2026-03-17' })).toContain('ligne A2')
  })

  it('computes the VAT above 2^31 cents', () => {
    // 30 000 000,00 excluding tax at 20 %: 6 000 000,00
    expect(reverseChargeVatCents(3_000_000_000, 2000)).toBe(600_000_000)
    expect(reverseChargeVatCents(30_000_000_001, 550)).toBe(1_650_000_000)
  })
})

describe('reverse charge of an e-invoice, from its VAT categories', () => {
  const set = (...categories: string[]) => new Set(categories)
  it('K is an intra-Community acquisition; AE a foreign service, or a domestic reverse charge from a French seller', () => {
    expect(reverseChargeOfCategories(set('K'), 'DE')).toBe('INTRA_EU_ACQUISITION')
    expect(reverseChargeOfCategories(set('AE'), 'IE')).toBe('FOREIGN_SERVICES')
    expect(reverseChargeOfCategories(set('AE'), 'fr')).toBe('DOMESTIC')
  })
  it('leaves the rest to the user: no category, both, another one next to it, or a seller of unknown country', () => {
    expect(reverseChargeOfCategories(set('S'), 'FR')).toBeNull()
    expect(reverseChargeOfCategories(set('K', 'AE'), 'DE')).toBeNull()
    expect(reverseChargeOfCategories(set('AE', 'S'), 'FR')).toBeNull()
    expect(reverseChargeOfCategories(set('AE'), null)).toBeNull()
  })
})

describe('customer of another member state owing the VAT of a service (CGI art. 259-0 and 259, 1°)', () => {
  it('reads a VAT number of another member state as a customer treated as taxable, the service then located at its seat', () => {
    expect(euCustomerOwesServiceVat({ vatNumber: 'DE123456789' }, '2026-03-10')).toBe(true)
    expect(euCustomerOwesServiceVat({ vatNumber: 'EL123456789' }, '2026-03-10')).toBe(true)
    // From 2027 (CIBS L211-72 to L211-74, not in @kledg/law 0.27.0): the VAT number still reads as a taxable customer
    expect(euCustomerOwesServiceVat({ vatNumber: 'BE0123456789' }, '2027-03-10')).toBe(true)
  })

  it('is false for a French customer, a customer outside the Union or one without a VAT number', () => {
    expect(euCustomerOwesServiceVat({ vatNumber: 'FR40303265045' }, '2026-03-10')).toBe(false)
    expect(euCustomerOwesServiceVat({ vatNumber: 'CHE123456789' }, '2026-03-10')).toBe(false)
    expect(euCustomerOwesServiceVat({ vatNumber: null, country: 'DE' }, '2026-03-10')).toBe(false)
  })
})

describe('goods located in France bought from a taxable person not established in France (CGI art. 283, 1, second paragraph)', () => {
  it('makes the buyer liable, by CGI art. 283, 1 until 2026 and CIBS art. L215-5 from 2027 (vatLiablePerson)', () => {
    expect(nonEstablishedSupplierRule('2026-06-30')).toEqual({ buyerLiable: true, citation: 'CGI art. 283, 1' })
    expect(nonEstablishedSupplierRule('2027-06-30')).toEqual({ buyerLiable: true, citation: 'CIBS art. L215-5 et CIBS art. L215-4' })
    expect(reverseChargeCitation('NON_ESTABLISHED_SUPPLIER', '2026-06-30')).toBe('CGI art. 283, 1')
  })

  it('is due on the delivery (vatDueRule, goods), booked on 44576 and declared on line B4', () => {
    expect(selfAssessedVatDueDay({ kind: 'NON_ESTABLISHED_SUPPLIER', invoiceDay: '2026-04-05', supplyDay: '2026-03-20' })).toBe('2026-03-20')
    expect(selfAssessedVatDueDay({ kind: 'NON_ESTABLISHED_SUPPLIER', invoiceDay: '2026-04-05', supplyDay: null })).toBeNull()
    expect(selfAssessedKindOf('NON_ESTABLISHED_SUPPLIER', { vatNumber: 'DE123456789' }, '2026-04-05')).toBe('art2831')
    const note = reverseChargeNote({ kind: 'NON_ESTABLISHED_SUPPLIER', rateBp: 2000, totalExclTaxCents: 3_000_000_000, day: '2026-04-05' })
    expect(note).toMatch(/6.000.000,00.€ à 20.%/)
    expect(note).toContain('au compte 44576')
    expect(note).toContain('ligne B4')
  })
})
