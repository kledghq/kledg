/**
 * VAT citations dated on 1 January 2027 (lib/invoices/vat-citations.ts,
 * GAPS 38): the articles the rules of @kledg/law cite on each side of that
 * day (ordonnance 2025-1247, art. 9 and 49).
 */

import { describe, expect, it } from 'vitest'
import { CIBS_VAT_FROM, vatCitation, vatCitationBoth, type VatCitationKey } from '../vat-citations'

const EXPECTED: Record<VatCitationKey, [string, string]> = {
  servicePlace: ['CGI art. 259, 1°', 'CIBS art. L211-92'],
  customerLiable: ['CGI art. 283, 2', 'CIBS art. L215-5'],
  reverseChargedServiceDue: ['CGI art. 269, 2, b bis', 'CIBS art. L214-7'],
  goodsDue: ['CGI art. 269, 2, a', 'CIBS art. L214-2'],
  intraEuAcquisitionDue: ['CGI art. 269, 2, d', 'CIBS art. L214-3'],
  deductionBirth: ['CGI art. 271, I, 2', 'CIBS art. L222-2 et L224-2'],
  cancelledSale: ['CGI art. 272, 1', 'CIBS art. L214-12'],
  irrecoverableReceivable: ['CGI art. 272, 1', 'CIBS art. L214-14'],
  distanceSalesThreshold: ['CGI art. 258 A et 259 D', 'CIBS art. L232-16 et L232-18'],
  pressRate: ['CGI art. 298 septies', 'CIBS art. L213-212'],
}

describe('VAT citations on each side of 2027-01-01', () => {
  it.each(Object.keys(EXPECTED) as VatCitationKey[])('%s', (key) => {
    const [cgi, cibs] = EXPECTED[key]
    expect(vatCitation(key, '2026-12-31')).toBe(cgi)
    expect(vatCitation(key, '2027-01-01')).toBe(cibs)
    expect(vatCitation(key, '2031-06-15')).toBe(cibs)
  })

  it('switches on 1 January 2027 and names both texts without a day', () => {
    expect(CIBS_VAT_FROM).toBe('2027-01-01')
    expect(vatCitation('customerLiable', '2021-03-10')).toBe('CGI art. 283, 2')
    expect(vatCitationBoth('customerLiable')).toBe('CGI art. 283, 2 jusqu’au 31 décembre 2026, CIBS art. L215-5 ensuite')
    expect(vatCitationBoth('distanceSalesThreshold')).toBe('CGI art. 258 A et 259 D jusqu’au 31 décembre 2026, CIBS art. L232-16 et L232-18 ensuite')
  })

  it('says which text it cites for a day the law holds no rule for', () => {
    // @kledg/law holds the distance sales rules from 2015 on: an older day gets the text of 31 December 2026, said so
    expect(vatCitation('distanceSalesThreshold', '2010-01-01')).toBe('CGI art. 258 A et 259 D, dans sa rédaction du 31/12/2026')
    expect(vatCitation('servicePlace', '2010-01-01')).toBe('CGI art. 259, 1°')
  })
})
