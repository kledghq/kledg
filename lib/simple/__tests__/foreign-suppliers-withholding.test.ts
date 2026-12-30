/**
 * The warning simple mode gives on a payment to a foreign supplier it knows
 * (foreign-suppliers.ts): the withholding at source of CGI art. 182 B it
 * would bear without a treaty, from Cgi_182_b.retenue, Cgi_1671_a.versement of
 * @kledg/law (a licence is a royalty, advertising a service; 10 % off the
 * base of a company of the Union; nothing under the threshold of 1671 A).
 */

import { describe, expect, it } from 'vitest'
import { foreignSupplierOf, foreignSupplierWithholding } from '../foreign-suppliers'

const pay = (label: string, amountCents: number, side: 'debit' | 'credit' = 'debit') => ({ label, counterpartyName: null, side, day: '2026-05-12', amountCents })

describe('foreignSupplierWithholding', () => {
  it('warns of the withholding on a software licence of a company of the Union, with the treaty caveat', () => {
    expect(foreignSupplierOf({ label: 'MICROSOFT*365 BUSINESS', counterpartyName: null })).toMatchObject({ templateId: 'microsoft', accountCode: '6511', inEu: true })
    const note = foreignSupplierWithholding(pay('MICROSOFT*365 BUSINESS', 10_000))
    expect(note).toMatch(/25 % de 100,00 € de redevances de logiciel \(base 90,00 € après l’abattement de 10 %\), soit 22,50 €/)
    expect(note).toMatch(/2494-SD au plus tard le 15\/07\/2026/)
    expect(note).toMatch(/convention fiscale/)
  })

  it('reads advertising as a service used in France, above 2^31 cents', () => {
    expect(foreignSupplierWithholding(pay('GOOGLE*ADS5612345', 3_000_000_000))).toMatch(/de prestations utilisées en France .*soit 6 750 000,00 €/)
  })

  it('is silent under the monthly threshold, on money in, and on another payee', () => {
    expect(foreignSupplierWithholding(pay('MICROSOFT*365 BUSINESS', 2_000))).toBeNull()
    expect(foreignSupplierWithholding(pay('MICROSOFT*365 BUSINESS', 10_000, 'credit'))).toBeNull()
    expect(foreignSupplierWithholding(pay('CB BOULANGERIE', 10_000))).toBeNull()
  })
})
