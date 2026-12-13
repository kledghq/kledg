/**
 * VAT citations dated on 1 January 2027 (lib/invoices/vat-citations.ts,
 * GAPS 38): each pair is the article @kledg/law cites for the rule on each
 * side of that day (ordonnance 2025-1247, art. 9 and 49).
 */

import { describe, expect, it } from 'vitest'
import { distanceSalePlace, distanceSalesThreshold, intraEuVatDueDate, servicePlace, vatDeductionDue, vatDeductionRule, vatDueRule, vatLiablePerson, vatRecoveryOnUnpaidSale, type Dated } from '@kledg/law'
import { CIBS_VAT_FROM, VAT_CITATIONS, vatCitation, vatCitationBoth, type VatCitationKey } from '../vat-citations'

const BEFORE = '2026-12-31'
const FROM = '2027-01-01'

/** Articles a rule of the law cites, written as Kledg writes them ("CGI art. 283, 2"). */
function labels(result: Dated<unknown>): string[] {
  if (!result.applicable) throw new Error(`no rule on ${result.asOf}`)
  return result.sources.map((s) => s.label.replace(/^(CGI|CIBS), /, '$1 '))
}

/** Articles named by a citation: "CIBS art. L222-2 et L224-2" gives both. */
function articles(citation: string): string[] {
  const [code, rest] = [citation.slice(0, citation.indexOf(' art. ')), citation.slice(citation.indexOf(' art. ') + 6)]
  return rest.split(' et ').map((article) => `${code} art. ${article}`)
}

const LAW: Record<VatCitationKey, (asOf: string) => string[]> = {
  servicePlace: (asOf) => labels(servicePlace({ asOf, customerTaxable: true, seat: 'france' })),
  customerLiable: (asOf) => labels(vatLiablePerson({ asOf, operation: 'service_b2b', supplierEstablishedInFrance: false, customerTaxable: true, customerIdentifiedInFrance: true })),
  reverseChargedServiceDue: (asOf) => labels(vatDueRule({ asOf, operation: 'reverse_charged_services' })),
  goodsDue: (asOf) => labels(vatDueRule({ asOf, operation: 'goods' })),
  intraEuAcquisitionDue: (asOf) => labels(intraEuVatDueDate({ supplyDate: asOf })),
  // L224-2 has no rule before 2027: the invoice is then a condition of the deduction, not of its date
  deductionBirth: (asOf) => [...labels(vatDeductionRule({ asOf, operation: 'services' })), ...(asOf >= FROM ? labels(vatDeductionDue({ asOf, vatDue: true, documentHeld: true })) : [])],
  cancelledSale: (asOf) => labels(vatRecoveryOnUnpaidSale({ asOf, event: 'cancelled', invoiceCorrected: true, vatCents: 100 })),
  irrecoverableReceivable: (asOf) => labels(vatRecoveryOnUnpaidSale({ asOf, event: 'irrecoverable', invoiceCorrected: true, vatCents: 100 })),
  distanceSalesThreshold: (asOf) => [
    ...labels(distanceSalesThreshold({ asOf, previousYearCents: 0, currentYearCents: 0 })),
    ...labels(distanceSalePlace({ asOf, previousYearCents: 0, currentYearCents: 0, direction: 'from_france' })),
  ],
  // Compared with the text itself in the rules library tests (the law package has no function for the press rate)
  pressRate: (asOf) => (asOf >= FROM ? ['CIBS art. L213-212'] : ['CGI art. 298 septies']),
}

describe('VAT citations on each side of 2027-01-01', () => {
  it.each(Object.keys(VAT_CITATIONS) as VatCitationKey[])('%s: the articles the law cites', (key) => {
    for (const [day, citation] of [[BEFORE, VAT_CITATIONS[key].cgi], [FROM, VAT_CITATIONS[key].cibs]] as const) {
      const law = LAW[key](day)
      // The law cites "CGI art. 272, 1" where Kledg writes the same; a "D" or a paragraph is part of the article
      for (const article of articles(citation)) expect(law.some((label) => label === article || label.startsWith(`${article},`))).toBe(true)
      expect(vatCitation(key, day)).toBe(citation)
    }
  })

  it('switches on 1 January 2027', () => {
    expect(CIBS_VAT_FROM).toBe('2027-01-01')
    expect(vatCitation('customerLiable', '2026-12-31')).toBe('CGI art. 283, 2')
    expect(vatCitation('customerLiable', '2027-01-01')).toBe('CIBS art. L215-5')
    expect(vatCitationBoth('customerLiable')).toBe('CGI art. 283, 2 jusqu’au 31 décembre 2026, CIBS art. L215-5 ensuite')
  })
})
