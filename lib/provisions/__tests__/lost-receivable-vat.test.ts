/**
 * VAT taken back on a cancelled or irrecoverable sale
 * (lib/provisions/rules.ts lostReceivableVat, GAPS 37), compared with
 * vatRecoveryOnUnpaidSale of @kledg/law: CGI art. 272, 1 until 2026-12-31
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031817248),
 * CIBS art. L214-12 and L214-14 from 2027-01-01
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525629,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525625).
 */

import { describe, expect, it } from 'vitest'
import { vatRecoveryOnUnpaidSale } from '@kledg/law'
import { lostReceivableVat, type LostReceivableEvent } from '../rules'

const EVENTS: LostReceivableEvent[] = ['unpaid', 'cancelled', 'irrecoverable', 'court_ordered_liquidation']
const DAYS = ['2016-01-01', '2026-06-01', '2026-12-31', '2027-01-01', '2028-07-01']

describe('VAT of a lost receivable', () => {
  it.each(DAYS.flatMap((asOf) => EVENTS.flatMap((event) => [true, false].map((invoiceCorrected) => [asOf, event, invoiceCorrected] as const))))(
    'on %s, %s, invoice corrected %s: same answer as the law',
    (asOf, event, invoiceCorrected) => {
      // Above 2^31 cents
      const vatCents = 3_000_000_011
      const law = vatRecoveryOnUnpaidSale({ asOf, event, invoiceCorrected, vatCents })
      if (!law.applicable) throw new Error('272, 1 is held on these days')
      const own = lostReceivableVat({ asOf, event, invoiceCorrected, vatCents })
      expect(own.recoverable).toBe(law.recoverable)
      expect(own.recoverableCents).toBe(law.recoverableCents)
      // Same article as the law cites ("CGI, art. 272, 1" there)
      expect(law.sources.map((s) => s.label.replace(',', ''))).toContain(own.source)
    },
  )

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
