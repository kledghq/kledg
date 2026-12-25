/**
 * VAT taken back on a cancelled or irrecoverable sale
 * (lib/provisions/rules.ts lostReceivableVat, GAPS 37, which calls
 * Cibs_l214_12.minorationAbsenceRealisation, Cibs_l214_14.minorationIrrecouvrabilite, Cgi_272.recuperationTaxe of @kledg/law): CGI art. 272, 1 until 2026-12-31
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031817248),
 * CIBS art. L214-12 and L214-14 from 2027-01-01
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525629,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525625).
 */

import { describe, expect, it } from 'vitest'
import { lostReceivableVat } from '../rules'

// Above 2^31 cents
const VAT = 3_000_000_011

describe('VAT of a lost receivable', () => {
  it.each([
    // [asOf, event, invoiceCorrected, recoverable, source]
    ['2016-01-01', 'cancelled', true, true, 'CGI art. 272, 1'],
    ['2016-01-01', 'cancelled', false, false, 'CGI art. 272, 1'],
    ['2026-06-01', 'irrecoverable', true, true, 'CGI art. 272, 1'],
    ['2026-12-31', 'court_ordered_liquidation', true, true, 'CGI art. 272, 1'],
    ['2026-12-31', 'unpaid', true, false, 'CGI art. 272, 1'],
    ['2027-01-01', 'cancelled', false, true, 'CIBS art. L214-12'],
    ['2027-01-01', 'irrecoverable', false, true, 'CIBS art. L214-14'],
    ['2028-07-01', 'unpaid', true, false, 'CIBS art. L214-14'],
    ['2028-07-01', 'court_ordered_liquidation', false, false, 'CGI art. 272, 1'],
    ['2028-07-01', 'court_ordered_liquidation', true, true, 'CGI art. 272, 1'],
  ] as const)('on %s, %s, invoice corrected %s: recoverable %s under %s', (asOf, event, invoiceCorrected, recoverable, source) => {
    const own = lostReceivableVat({ asOf, event, invoiceCorrected, vatCents: VAT })
    expect(own).toMatchObject({ recoverable, recoverableCents: recoverable ? VAT : 0, source })
  })

  it('gives nothing back for a late payment', () => {
    expect(lostReceivableVat({ asOf: '2026-06-01', event: 'unpaid', invoiceCorrected: true, vatCents: 2000 })).toMatchObject({ recoverable: false, recoverableCents: 0 })
  })

  it('asks for the corrected invoice until 2026, and still for a liquidation judiciaire from 2027', () => {
    expect(lostReceivableVat({ asOf: '2026-12-31', event: 'irrecoverable', invoiceCorrected: false, vatCents: 2000 })).toMatchObject({ recoverable: false, source: 'CGI art. 272, 1' })
    expect(lostReceivableVat({ asOf: '2026-12-31', event: 'irrecoverable', invoiceCorrected: false, vatCents: 2000 }).reason).toContain('Facture demeurée impayée')
    expect(lostReceivableVat({ asOf: '2027-01-01', event: 'irrecoverable', invoiceCorrected: false, vatCents: 2000 })).toMatchObject({ recoverable: true, recoverableCents: 2000, source: 'CIBS art. L214-14' })
    expect(lostReceivableVat({ asOf: '2027-01-01', event: 'cancelled', invoiceCorrected: false, vatCents: 2000 })).toMatchObject({ recoverable: true, source: 'CIBS art. L214-12' })
    expect(lostReceivableVat({ asOf: '2027-01-01', event: 'court_ordered_liquidation', invoiceCorrected: false, vatCents: 2000 })).toMatchObject({ recoverable: false, source: 'CGI art. 272, 1' })
    expect(lostReceivableVat({ asOf: '2027-01-01', event: 'court_ordered_liquidation', invoiceCorrected: true, vatCents: 2000 })).toMatchObject({ recoverable: true, recoverableCents: 2000 })
  })
})
