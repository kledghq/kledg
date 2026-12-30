/**
 * French VAT rates by territory and by day (lib/invoices/vat-rates.ts,
 * which calls `vatRates` of @kledg/law): CGI art. 278, 279, 278-0 bis, 296,
 * 296 bis and 297 until 2026-12-31, CIBS art. L213-151 from 2027-01-01.
 */

import { describe, expect, it } from 'vitest'
import { commonVatRatesBp, frenchVatRatesBp, isFrenchVatRate } from '../amounts'
import { frenchVatRatesOn, isFrenchVatRateOn, VAT_RATES_HELD_FROM, vatRatesOfTerritory, vatRateTerritoryWarning, vatTerritoryOf } from '../vat-rates'

const DAYS = ['2014-01-01', '2019-07-14', '2023-06-03', '2026-06-01', '2026-12-13', '2026-12-31', '2027-01-01', '2028-02-29']

describe('rates of each territory', () => {
  it.each([
    ['mainland', '2026-06-01', [2000, 1000, 550, 210, 0]],
    ['corsica', '2026-06-01', [2000, 1300, 1000, 550, 210, 90, 0]],
    // CGI art. 297 applies until 2026-12-31 (@kledg/law Cibs_l213_151.niveauxTaux, Cibs_l213_167.tauxParticuliers, Cibs_l213_190.tauxParticuliers: LEGI's end on 2026-09-01 was moved to 2027-01-01 by ordonnance n° 2025-1247, art. 49).
    ['corsica', '2026-12-13', [2000, 1300, 1000, 550, 210, 90, 0]],
    ['overseas', '2026-06-01', [850, 210, 175, 105, 0]],
    ['mainland', '2027-01-01', [2000, 1000, 550, 210, 0]],
    ['corsica', '2028-02-29', [2000, 1300, 1000, 550, 210, 90, 0]],
    ['overseas', '2027-01-01', [850, 210, 175, 105, 0]],
  ] as const)('%s on %s: %j', (territory, day, rates) => {
    expect(vatRatesOfTerritory(territory, day)).toEqual(rates)
  })

  it('the normal rate is 20 % in mainland France and Corsica, 8,5 % overseas', () => {
    for (const day of DAYS) {
      expect(vatRatesOfTerritory('mainland', day)![0]).toBe(2000)
      expect(vatRatesOfTerritory('corsica', day)![0]).toBe(2000)
      expect(vatRatesOfTerritory('overseas', day)![0]).toBe(850)
    }
  })

  it('holds nothing before 2014, as the law', () => {
    expect(vatRatesOfTerritory('mainland', '2013-12-31')).toBeNull()
    expect(frenchVatRatesOn('2013-12-31')).toBeNull()
    expect(VAT_RATES_HELD_FROM).toBe('2014-01-01')
    // Judged on the first version held
    expect(isFrenchVatRateOn(2000, '2013-12-31')).toBe(true)
    expect(isFrenchVatRateOn(1960, '2013-12-31')).toBe(false)
  })

  it('the one list of the forms is the union of the territories today', () => {
    const all = [2000, 1300, 1000, 850, 550, 210, 175, 105, 90, 0]
    expect(frenchVatRatesOn('2026-12-13')).toEqual(all)
    expect(frenchVatRatesOn('2027-01-01')).toEqual(all)
    expect(frenchVatRatesBp('2027-01-01')).toEqual(all)
    expect(commonVatRatesBp('2026-06-01')).toEqual([2000, 1000, 550, 210, 0])
    for (const rate of [2000, 1300, 850, 105, 90, 0]) expect(isFrenchVatRate(rate, '2026-06-01')).toBe(true)
    expect(isFrenchVatRate(1960, '2026-06-01')).toBe(false)
    for (const rate of [1960, 700, 1900, 2100]) expect(isFrenchVatRateOn(rate, '2026-06-01')).toBe(false)
  })
})

describe('territory of a company', () => {
  it('reads it from the postal code of the seat', () => {
    expect(vatTerritoryOf('75001')).toBe('mainland')
    expect(vatTerritoryOf('20000')).toBe('corsica')
    expect(vatTerritoryOf('20 200')).toBe('corsica')
    expect(vatTerritoryOf('97110')).toBe('overseas')
    expect(vatTerritoryOf('97200')).toBe('overseas')
    expect(vatTerritoryOf('97400')).toBe('overseas')
    // Monaco is within French VAT (Cibs_l211_7.territoireDeTaxation, Cgi_294.applicabilite of @kledg/law, CGI art. 294 and CIBS art. L112-4-2), at the mainland rates
    expect(vatTerritoryOf('98000', 'FR', '2026-06-01')).toBe('mainland')
    expect(vatTerritoryOf('97110', 'FR', '2027-01-01')).toBe('overseas')
  })

  it('gives none where French VAT does not apply or the code is not French', () => {
    // Guyane and Mayotte (CGI art. 294, 1), Saint-Pierre-et-Miquelon, Polynésie
    for (const code of ['97300', '97600', '97500', '98700']) expect(vatTerritoryOf(code)).toBeNull()
    // Saint-Barthélemy and Saint-Martin share the 971 prefix of Guadeloupe but are outside French VAT (GAPS 147)
    for (const code of ['97133', '97150']) expect(vatTerritoryOf(code)).toBeNull()
    expect(vatTerritoryOf('1000', 'BE')).toBeNull()
    expect(vatTerritoryOf('75001', 'DE')).toBeNull()
    expect(vatTerritoryOf('')).toBeNull()
    expect(vatTerritoryOf(null)).toBeNull()
  })
})

describe('warning on a sale at a rate of another territory', () => {
  it('says nothing for the rates of the seller’s territory', () => {
    expect(vatRateTerritoryWarning({ ratesBp: [2000, 550, 0], territory: 'mainland', day: '2026-06-01' })).toBeNull()
    expect(vatRateTerritoryWarning({ ratesBp: [1300, 90, 2000], territory: 'corsica', day: '2026-06-01' })).toBeNull()
    expect(vatRateTerritoryWarning({ ratesBp: [850, 210, 175, 105], territory: 'overseas', day: '2026-06-01' })).toBeNull()
  })

  it('warns a mainland company billing 8,5 % or a Corsican rate, with the text in force', () => {
    const overseas = vatRateTerritoryWarning({ ratesBp: [850, 2000], territory: 'mainland', day: '2026-06-01' })
    expect(overseas).toContain('8,5 %')
    expect(overseas).toContain('en Guadeloupe, en Martinique et à La Réunion')
    expect(overseas).toContain('CGI art. 278 à 279, 296 et 297')
    const corsica = vatRateTerritoryWarning({ ratesBp: [1300, 90], territory: 'mainland', day: '2027-01-01' })
    expect(corsica).toContain('13 %, 0,9 %')
    expect(corsica).toContain('en Corse')
    expect(corsica).toContain('CIBS art. L213-151')
  })

  it('warns an overseas company billing 20 %', () => {
    expect(vatRateTerritoryWarning({ ratesBp: [2000], territory: 'overseas', day: '2026-06-01' })).toContain('en France métropolitaine ou en Corse')
  })

  it('says nothing without a territory or before the rates held', () => {
    expect(vatRateTerritoryWarning({ ratesBp: [850], territory: null, day: '2026-06-01' })).toBeNull()
    expect(vatRateTerritoryWarning({ ratesBp: [850], territory: 'mainland', day: '2013-06-01' })).toBeNull()
  })
})
