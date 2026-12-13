/**
 * French VAT rates by territory and by day (lib/invoices/vat-rates.ts),
 * compared with the law: CGI art. 278, 279, 278-0 bis, 296, 296 bis and 297
 * until 2026-12-31, CIBS art. L213-151 from 2027-01-01 (`vatRates` of
 * @kledg/law, GAPS 23).
 */

import { describe, expect, it } from 'vitest'
import { vatRates, type VatTerritory as LawTerritory } from '@kledg/law'
import { FRENCH_VAT_RATES_BP, isFrenchVatRate } from '../amounts'
import { frenchVatRatesOn, isFrenchVatRateOn, VAT_RATES_HELD_FROM, vatRatesOfTerritory, vatRateTerritoryWarning, vatTerritoryOf, type VatTerritory } from '../vat-rates'

const TERRITORIES: VatTerritory[] = ['mainland', 'corsica', 'overseas']
const DAYS = ['2014-01-01', '2019-07-14', '2023-06-03', '2026-06-01', '2026-12-13', '2026-12-31', '2027-01-01', '2028-02-29']

describe('rates of each territory', () => {
  it.each(TERRITORIES.flatMap((territory) => DAYS.map((day) => [territory, day] as const)))('%s on %s: holds every level of the law', (territory, day) => {
    const law = vatRates({ asOf: day, territory: territory as LawTerritory })
    if (!law.applicable) throw new Error('the law holds rates from 2014')
    const own = vatRatesOfTerritory(territory, day)!
    const levels = [law.normalBp, law.intermediateBp, law.reducedBp, ...(law.superReducedBp !== undefined ? [law.superReducedBp] : []), ...(law.zeroBp !== undefined ? [law.zeroBp] : []), ...(law.particularBp ?? [])]
    for (const level of levels) expect(own).toContain(level)
    // Nothing else, but what the law sets outside its general levels until 2026: 2,1 % article by article
    // (CGI art. 281 quater and following), 0 for exempt operations, and the particular rates of Corsica
    // from 2026-09-01 to 2026-12-31, when LEGI holds no version of CGI art. 297 (they come back in CIBS art. L213-151).
    const outside = territory === 'corsica' ? [210, 0, 1300, 90] : [210, 0]
    for (const rate of own) expect([...levels, ...outside]).toContain(rate)
  })

  it('the normal rate is 20 % in mainland France and Corsica, 8,5 % overseas', () => {
    for (const day of DAYS) {
      expect(vatRatesOfTerritory('mainland', day)![0]).toBe(2000)
      expect(vatRatesOfTerritory('corsica', day)![0]).toBe(2000)
      expect(vatRatesOfTerritory('overseas', day)![0]).toBe(850)
    }
  })

  it('holds nothing before 2014, as the law', () => {
    expect(vatRates({ asOf: '2013-12-31', territory: 'mainland' }).applicable).toBe(false)
    expect(vatRatesOfTerritory('mainland', '2013-12-31')).toBeNull()
    expect(frenchVatRatesOn('2013-12-31')).toBeNull()
    expect(VAT_RATES_HELD_FROM).toBe('2014-01-01')
    // Judged on the first version held
    expect(isFrenchVatRateOn(2000, '2013-12-31')).toBe(true)
    expect(isFrenchVatRateOn(1960, '2013-12-31')).toBe(false)
  })

  it('the one list of the forms is the union of the territories today', () => {
    expect(frenchVatRatesOn('2026-12-13')).toEqual([...FRENCH_VAT_RATES_BP])
    expect(frenchVatRatesOn('2027-01-01')).toEqual([...FRENCH_VAT_RATES_BP])
    for (const rate of [2000, 1300, 850, 105, 90, 0]) expect(isFrenchVatRateOn(rate, '2026-06-01')).toBe(isFrenchVatRate(rate))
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
  })

  it('gives none where French VAT does not apply or the code is not French', () => {
    // Guyane and Mayotte (CGI art. 294, 1), Saint-Pierre-et-Miquelon, Polynésie
    for (const code of ['97300', '97600', '97500', '98700']) expect(vatTerritoryOf(code)).toBeNull()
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
