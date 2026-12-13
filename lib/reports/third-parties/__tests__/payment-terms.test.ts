/**
 * Payment terms and due dates (lib/reports/third-parties/payment-terms.ts),
 * Code de commerce art. L441-10, I: 30 days by default (al. 1), at most 60
 * days from the invoice date or 45 days end of month when agreed (al. 2 and
 * 3) as the general rule; longer terms are legal in the cases of L441-11 II
 * (sectors) and L441-12 (exports), so they are recorded with a warning.
 * Run under several timezones: due dates are calendar days.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { sectorPaymentDueDate } from '@kledg/law'
import {
  capPaymentTerms,
  daysBetween,
  DEFAULT_PAYMENT_TERMS,
  describePaymentTerms,
  dueDateOf,
  MAX_END_OF_MONTH_DAYS,
  MAX_PAYMENT_DAYS,
  MAX_TERMS_DAYS,
  paymentTermsErrors,
  paymentTermsWarnings,
  sectorMaxDueDate,
  sectorsWithShorterCap,
  PAYMENT_SECTOR_CHOICES,
  paymentSectorOf,
  sectorTermsWarning,
  shorterSectorCapsNotice,
} from '../payment-terms'

const ORIGINAL_TZ = process.env.TZ

afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ
  else process.env.TZ = ORIGINAL_TZ
})

describe.each(['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])('payment terms (TZ=%s)', (tz) => {
  // Node applies a change of process.env.TZ immediately.
  beforeEach(() => {
    process.env.TZ = tz
  })

  it('defaults to 30 days, the legal term when nothing is agreed (L441-10, I, al. 1)', () => {
    expect(DEFAULT_PAYMENT_TERMS).toEqual({ days: 30, endOfMonth: false })
    expect(dueDateOf('2026-01-15', DEFAULT_PAYMENT_TERMS)).toBe('2026-02-14')
    expect(dueDateOf('2026-12-15', DEFAULT_PAYMENT_TERMS)).toBe('2027-01-14')
  })

  it('counts calendar days across month ends and leap years', () => {
    expect(dueDateOf('2026-01-31', { days: 30, endOfMonth: false })).toBe('2026-03-02')
    expect(dueDateOf('2028-01-31', { days: 30, endOfMonth: false })).toBe('2028-03-01')
    expect(dueDateOf('2026-03-31', { days: 0, endOfMonth: false })).toBe('2026-03-31')
  })

  it('computes terms beyond the general cap of 60 days as agreed (L441-11 II 10°: 95 days for toys; L441-12: 90 days for exports)', () => {
    expect(MAX_PAYMENT_DAYS).toBe(60)
    expect(dueDateOf('2026-01-01', { days: 90, endOfMonth: false })).toBe('2026-04-01')
    expect(dueDateOf('2026-01-01', { days: 95, endOfMonth: false })).toBe('2026-04-06')
    expect(capPaymentTerms({ days: 90, endOfMonth: false })).toEqual({ days: 90, endOfMonth: false })
    // A bound on typing errors only
    expect(MAX_TERMS_DAYS).toBe(365)
    expect(capPaymentTerms({ days: 1000, endOfMonth: false })).toEqual({ days: 365, endOfMonth: false })
  })

  it('computes "45 jours fin de mois" as 45 days then the end of that month, capped at 45 days', () => {
    expect(MAX_END_OF_MONTH_DAYS).toBe(45)
    // 10 January + 45 days = 24 February, end of month 28 February (2026 is not a leap year)
    expect(dueDateOf('2026-01-10', { days: 45, endOfMonth: true })).toBe('2026-02-28')
    expect(dueDateOf('2028-01-10', { days: 45, endOfMonth: true })).toBe('2028-02-29')
    // 31 January + 45 days = 17 March: end of March
    expect(dueDateOf('2026-01-31', { days: 45, endOfMonth: true })).toBe('2026-03-31')
    // L441-11 II 6° b: 110 days end of month for agricultural equipment
    expect(dueDateOf('2026-01-10', { days: 110, endOfMonth: true })).toBe('2026-04-30')
    // 30 days end of month, across the year end
    expect(dueDateOf('2026-12-05', { days: 30, endOfMonth: true })).toBe('2027-01-31')
  })

  it('warns above the general caps with the legal derogations, and refuses only what is not a term', () => {
    expect(paymentTermsErrors({ days: 60, endOfMonth: false })).toEqual([])
    expect(paymentTermsWarnings({ days: 60, endOfMonth: false })).toEqual([])
    expect(paymentTermsWarnings({ days: 45, endOfMonth: true })).toEqual([])
    expect(paymentTermsErrors({ days: 95, endOfMonth: false })).toEqual([])
    const warning = paymentTermsWarnings({ days: 95, endOfMonth: false })[0]
    expect(warning).toContain('60 jours après la date de la facture (Code de commerce, art. L441-10)')
    expect(warning).toContain('art. L441-11')
    expect(warning).toContain('art. L441-12')
    expect(warning).toContain('loi étrangère')
    expect(paymentTermsWarnings({ days: 46, endOfMonth: true })[0]).toContain('45 jours fin de mois')
    expect(paymentTermsErrors({ days: 366, endOfMonth: false })[0]).toContain('365 jours')
    expect(paymentTermsErrors({ days: -1, endOfMonth: false })).toHaveLength(1)
    expect(paymentTermsErrors({ days: 1.5, endOfMonth: false })).toHaveLength(1)
    expect(paymentTermsErrors({ days: Number.NaN, endOfMonth: false })).toHaveLength(1)
  })

  it('describes the terms in French', () => {
    expect(describePaymentTerms({ days: 30, endOfMonth: false })).toBe('30 jours')
    expect(describePaymentTerms({ days: 45, endOfMonth: true })).toBe('45 jours fin de mois')
    expect(describePaymentTerms({ days: 1, endOfMonth: false })).toBe('1 jour')
  })

  it('counts days between two calendar days', () => {
    expect(daysBetween('2026-02-14', '2026-02-14')).toBe(0)
    expect(daysBetween('2026-02-14', '2026-03-16')).toBe(30)
    expect(daysBetween('2026-03-29', '2026-03-30')).toBe(1) // daylight saving change in Europe and the US
    expect(daysBetween('2026-03-16', '2026-02-14')).toBe(-30)
  })
})

/**
 * GAPS 62. Code de commerce art. L441-11, II, 1° to 5°
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048639492,
 * from 2027-01-01 LEGIARTI000053151438). payment-terms.ts keeps the caps
 * local (client components import it): compared with `sectorPaymentDueDate`.
 */
describe('shorter sector caps (L441-11, II)', () => {
  it('computes the cap of each sector from the delivery or the invoice', () => {
    // 1° a: thirty days after the delivery; 1° b: after the end of the décade of delivery for a periodic invoice
    expect(sectorMaxDueDate('perishableFood', '2026-03-12', { deliveryDay: '2026-03-05' })).toBe('2026-04-04')
    expect(sectorMaxDueDate('perishableFood', '2026-03-31', { deliveryDay: '2026-03-05', periodic: true })).toBe('2026-04-09')
    expect(sectorMaxDueDate('perishableFood', '2026-03-31', { deliveryDay: '2026-03-21', periodic: true })).toBe('2026-04-30')
    // 2°: twenty days after the delivery
    expect(sectorMaxDueDate('livestockAndFreshMeat', '2026-03-12', { deliveryDay: '2026-03-05' })).toBe('2026-03-25')
    // 3°: thirty days after the end of the month of delivery
    expect(sectorMaxDueDate('spirits', '2026-02-10', { deliveryDay: '2026-02-03' })).toBe('2026-03-30')
    // 4°: sixty days after the invoice date, after the delivery when the buyer draws up the invoice
    expect(sectorMaxDueDate('nonPerishableFarmProducts', '2026-03-12')).toBe('2026-05-11')
    expect(sectorMaxDueDate('nonPerishableFarmProducts', '2026-03-12', { deliveryDay: '2026-03-02', issuedByBuyer: true })).toBe('2026-05-01')
    // 5°: thirty days after the invoice date
    expect(sectorMaxDueDate('transport', '2026-12-15')).toBe('2027-01-14')
    // Before 2021-11-01 the 1° counted from the décade in every case: not computed
    expect(sectorMaxDueDate('perishableFood', '2021-10-31')).toBeNull()
  })

  it('gives the cap of the Catala rule (sectorPaymentDueDate) for every sector, invoice day and delivery lag', () => {
    let compared = 0
    const days = ['2021-11-01', '2023-12-31', '2024-01-01', '2024-02-09', '2024-02-10', '2024-02-11', '2024-02-20', '2024-02-21', '2024-02-29', '2025-01-31', '2026-12-13', '2026-12-31', '2027-01-01', '2027-06-30']
    for (const sector of PAYMENT_SECTOR_CHOICES) {
      for (const asOf of days) {
        for (const lag of [0, 1, 9, 11, 25, 40]) {
          for (const periodic of [false, true]) {
            for (const issuedByBuyer of [false, true]) {
              const deliveryDate = new Date(Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)) - 1, Number(asOf.slice(8)) - lag)).toISOString().slice(0, 10)
              const law = sectorPaymentDueDate({ asOf, sector, deliveryDate, periodic, issuedByBuyer })
              if (!law.applicable) throw new Error(`no rule on ${asOf}`)
              expect(law.sectorNamed).toBe(true)
              expect(law.expressAgreementRequired).toBe(false)
              expect(sectorMaxDueDate(sector, asOf, { deliveryDay: deliveryDate, periodic, issuedByBuyer }), `${sector} ${asOf} -${lag} ${periodic} ${issuedByBuyer}`).toBe(law.maxDueDate)
              compared++
            }
          }
        }
      }
    }
    expect(compared).toBe(5 * days.length * 6 * 2 * 2)
  })

  it('names the sectors whose cap the terms can exceed', () => {
    expect(sectorsWithShorterCap({ days: 20, endOfMonth: false })).toEqual([])
    // The default 30 days: only the twenty days of livestock are shorter
    expect(sectorsWithShorterCap({ days: 30, endOfMonth: false })).toEqual(['livestockAndFreshMeat'])
    expect(sectorsWithShorterCap({ days: 31, endOfMonth: false })).toEqual(['livestockAndFreshMeat', 'perishableFood', 'spirits', 'transport'])
    // "Fin de mois" on an invoice of the 1st: the 31st is thirty days later, within 30 days but above 20
    expect(sectorsWithShorterCap({ days: 0, endOfMonth: true })).toEqual(['livestockAndFreshMeat'])
    // 45 days end of month reaches 75 days after an invoice of the 16th: beyond the 60 days of 4° too
    expect(sectorsWithShorterCap({ days: 45, endOfMonth: true })).toEqual(['livestockAndFreshMeat', 'perishableFood', 'spirits', 'transport', 'nonPerishableFarmProducts'])
    expect(sectorsWithShorterCap({ days: 60, endOfMonth: false })).toEqual(['livestockAndFreshMeat', 'perishableFood', 'spirits', 'transport'])
    expect(sectorsWithShorterCap({ days: -1, endOfMonth: false })).toEqual([])
    expect(shorterSectorCapsNotice({ days: 15, endOfMonth: false })).toBeNull()
    expect(shorterSectorCapsNotice({ days: 30, endOfMonth: false })).toBe(
      'Délais plus courts imposés à certains secteurs, que ce délai peut dépasser (Code de commerce, art. L441-11, II)\u00a0: 20 jours après la livraison pour le bétail sur pied et les viandes fraîches.'
    )
    expect(shorterSectorCapsNotice({ days: 45, endOfMonth: false })).toMatch(/viandes fraîches\u00a0; 30 jours après la livraison pour les produits alimentaires périssables\u00a0; 30 jours après la fin du mois de livraison pour les alcools\u00a0; 30 jours après la date de la facture pour le transport/)
  })

  it('checks the terms typed against the sector recorded', () => {
    expect(sectorTermsWarning('transport', { days: 30, endOfMonth: false })).toBeNull()
    expect(sectorTermsWarning('transport', { days: 31, endOfMonth: false })).toBe(
      'Ce délai dépasse le délai maximal du secteur\u00a0: 30 jours après la date de la facture pour le transport routier de marchandises, la location de véhicules et les intermédiaires de transport (Code de commerce, art. L441-11, II).'
    )
    // Counted from the delivery: the warning says Kledg takes the invoice day
    expect(sectorTermsWarning('livestockAndFreshMeat', { days: 30, endOfMonth: false })).toMatch(/bétail sur pied.*comme si la livraison avait lieu le jour de la facture/)
    expect(sectorTermsWarning('spirits', { days: 30, endOfMonth: false })).toBeNull()
    expect(sectorTermsWarning('nonPerishableFarmProducts', { days: 60, endOfMonth: false })).toBeNull()
    expect(sectorTermsWarning('nonPerishableFarmProducts', { days: 45, endOfMonth: true })).toMatch(/60 jours après la date de la facture/)
    expect(sectorTermsWarning('transport', { days: -1, endOfMonth: false })).toBeNull()
  })

  it('reads a stored sector, anything else as none', () => {
    expect(paymentSectorOf('spirits')).toBe('spirits')
    expect(paymentSectorOf('toys')).toBeNull()
    expect(paymentSectorOf(null)).toBeNull()
  })
})
