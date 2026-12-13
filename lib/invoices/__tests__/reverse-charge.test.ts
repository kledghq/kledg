/**
 * Purchases whose VAT the buyer owes (lib/invoices/reverse-charge.ts),
 * compared with @kledg/law: who is liable (vatLiablePerson, CGI art. 283)
 * and when the VAT of an intra-Community acquisition is due
 * (intraEuVatDueDate, CGI art. 269, 2, d; CIBS art. L214-3 from 2027).
 * GAPS 36 and 45.
 */

import { describe, expect, it } from 'vitest'
import { intraEuVatDueDate, vatLiablePerson, type VatLiableOperation } from '@kledg/law'
import {
  fifteenthOfNextMonth,
  intraEuAcquisitionVatDueDay,
  reverseChargeCitation,
  reverseChargeNote,
  reverseChargeOfCategories,
  reverseChargeVatCents,
} from '../reverse-charge'

describe('due day of the VAT of an intra-Community acquisition (GAPS 36)', () => {
  const cases: Array<{ supplyDay: string; invoiceDay?: string | null; depositInvoice?: boolean }> = [
    { supplyDay: '2026-03-20' },
    { supplyDay: '2026-03-20', invoiceDay: '2026-04-02' },
    { supplyDay: '2026-03-20', invoiceDay: '2026-04-15' },
    { supplyDay: '2026-03-20', invoiceDay: '2026-04-16' },
    { supplyDay: '2026-03-20', invoiceDay: '2026-03-10' },
    { supplyDay: '2026-03-20', invoiceDay: '2026-03-10', depositInvoice: true },
    { supplyDay: '2026-12-31', invoiceDay: '2027-01-20' },
    { supplyDay: '2026-12-05' },
    { supplyDay: '2027-01-31', invoiceDay: '2027-02-03' },
    { supplyDay: '2027-11-30', invoiceDay: null },
    { supplyDay: '2028-02-29', invoiceDay: '2028-03-15' },
  ]
  it.each(cases)('is the day the law gives: %o', (input) => {
    const law = intraEuVatDueDate({ supplyDate: input.supplyDay, invoiceDate: input.invoiceDay, depositInvoice: input.depositInvoice })
    if (!law.applicable) throw new Error('no rule in force')
    expect(intraEuAcquisitionVatDueDay(input)).toBe(law.dueDate)
    expect(fifteenthOfNextMonth(input.supplyDay)).toBe(law.fifteenthOfNextMonth)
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
  const liable = (asOf: string, operation: VatLiableOperation, supplierEstablishedInFrance: boolean) =>
    vatLiablePerson({ asOf, operation, supplierEstablishedInFrance, customerTaxable: true, customerIdentifiedInFrance: true, customerEstablishedInFrance: true })
  /** Labels of the sources of a rule in force. */
  const labels = (rule: ReturnType<typeof liable>): string[] => (rule.applicable ? rule.sources.map((s) => s.label) : [])

  it('the acquirer of an intra-Community acquisition, until 2026 under CGI art. 283, 2 bis', () => {
    const law = liable('2026-06-01', 'intra_eu_acquisition', false)
    expect(law).toMatchObject({ applicable: true, liable: 'customer' })
    expect(labels(law).map((l) => l.replace('CGI, art.', 'CGI art.'))).toContain(reverseChargeCitation('INTRA_EU_ACQUISITION', '2026-06-01'))
    // @kledg/law 0.5.0 holds no article for 2027: Kledg cites none
    expect(liable('2027-06-01', 'intra_eu_acquisition', false).applicable).toBe(false)
    expect(reverseChargeCitation('INTRA_EU_ACQUISITION', '2027-06-01')).toBeNull()
  })

  it('the customer of a service of a supplier not established in France', () => {
    for (const [asOf, article] of [
      ['2026-12-31', 'CGI art. 283, 2'],
      ['2027-01-01', 'CIBS art. L215-5'],
    ] as const) {
      const law = liable(asOf, 'service_b2b', false)
      expect(law).toMatchObject({ applicable: true, liable: 'customer', reverseCharge: true })
      expect(labels(law).map((l) => l.replace(', art.', ' art.'))).toContain(article)
      expect(reverseChargeCitation('FOREIGN_SERVICES', asOf)).toBe(article)
    }
  })

  it('the customer of the domestic operations of CGI art. 283, 2 sexies to 2 decies until 2026', () => {
    for (const [operation, paragraph] of [
      ['waste', '2 sexies'],
      ['emission_allowances', '2 septies'],
      ['telecoms', '2 octies'],
      ['construction_subcontracting', '2 nonies'],
      ['anti_fraud_order', '2 decies'],
    ] as const) {
      const law = liable('2026-06-01', operation, true)
      expect(law).toMatchObject({ applicable: true, liable: 'customer' })
      expect(labels(law)).toContain(`CGI, art. 283, ${paragraph}`)
    }
    expect(reverseChargeCitation('DOMESTIC', '2026-06-01')).toBe('CGI art. 283, 2 quinquies à 2 decies')
    // 2027: the law package holds construction subcontracting only
    const construction = liable('2027-06-01', 'construction_subcontracting', true)
    expect(construction).toMatchObject({ applicable: true, liable: 'customer' })
    expect(labels(construction)).toContain('CIBS, art. L231-38')
    expect(reverseChargeCitation('DOMESTIC', '2027-06-01')).toContain('CIBS art. L231-38')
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
