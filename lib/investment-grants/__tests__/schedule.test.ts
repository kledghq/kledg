/**
 * Transfer of investment grants to the result (lib/investment-grants/schedule.ts).
 *
 * Sources: PCG art. 312-1 (same rhythm as the depreciation of the financed
 * asset; inalienability period; tenths without such a clause); CGI art. 42
 * septies, 1 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046868472:
 * same spreading for tax, except the tenths, added "au bénéfice des dix
 * années suivant celle de l'attribution de la subvention"; the balance taken
 * into the result when the asset is sold); chart of accounts 139 and 747
 * (ANC 2022-06).
 */

import { describe, expect, it } from 'vitest'
import { buildDepreciationPlan } from '@/lib/fixed-assets/depreciation-plan'
import { cumulativeDepreciationCents } from '@/lib/fixed-assets/cumulative-depreciation'
import { cumulativeTransferCents, taxCumulativeTransferCents, taxTransferGapCents, transferDueCents, transferLines, grantAccountLabel, GRANT_ACCOUNT_CODES, type GrantTerms, type ScheduleYear } from '../schedule'
import { PCG_ACCOUNTS } from '@/lib/accounting/pcg-data'

const fy = (year: number): ScheduleYear => ({ year, startDate: `${year}-01-01`, endDate: `${year}-12-31` })
const utc = (day: string) => new Date(`${day}T00:00:00Z`)

describe('grant financing a depreciable asset (PCG art. 312-1)', () => {
  it('follows the depreciation: 30 000 € on an asset of 100 000 € over 5 years gives 6 000 € a year', () => {
    const terms: GrantTerms = { amountCents: 3_000_000, spreading: 'ASSET', grantedOn: '2026-01-15', durationYears: null }
    const shares = [2026, 2027, 2028, 2029, 2030].map((year, i) => {
      const asset = { depreciable: true, baseCents: 10_000_000, depreciatedCents: 2_000_000 * (i + 1), disposed: false }
      const before = i === 0 ? 0 : cumulativeTransferCents(terms, fy(year - 1), { grantYear: 2026, asset: { ...asset, depreciatedCents: 2_000_000 * i } })
      return transferDueCents(terms, fy(year), { grantYear: 2026, asset }, before)
    })
    expect(shares).toEqual([600_000, 600_000, 600_000, 600_000, 600_000])
  })

  it('follows the prorata temporis of the first year', () => {
    // Asset of 50 000 € in service on 1 July 2026, 5 years: 2026 depreciation 10 000 x 184 / 365 = 5 041,10 €
    const plan = buildDepreciationPlan({
      acquisitionValue: '50000',
      amortizableAmount: null,
      depreciationMethod: 'linear',
      depreciationRate: null,
      depreciationDuration: 5,
      decliningCoefficient: null,
      depreciationStartDate: utc('2026-07-01'),
    })
    const years = [2026, 2027].map((y) => ({ id: `fy${y}`, startDate: utc(`${y}-01-01`), endDate: utc(`${y}-12-31`) }))
    const depreciated = cumulativeDepreciationCents({ plan, fiscalYears: years, recordedByFiscalYear: new Map(), until: utc('2026-12-31') })
    expect(depreciated).toBe(504_110)
    // A grant of 20 000 € (40 % of the base): 2 016,44 € the first year
    const terms: GrantTerms = { amountCents: 2_000_000, spreading: 'ASSET', grantedOn: '2026-06-01', durationYears: null }
    expect(cumulativeTransferCents(terms, fy(2026), { grantYear: 2026, asset: { depreciable: true, baseCents: 5_000_000, depreciatedCents: depreciated, disposed: false } })).toBe(201_644)
  })

  it('takes the balance into the result of the year the asset is sold (CGI art. 42 septies)', () => {
    const terms: GrantTerms = { amountCents: 3_000_000, spreading: 'ASSET', grantedOn: '2026-01-15', durationYears: null }
    const sold = { depreciable: true, baseCents: 10_000_000, depreciatedCents: 5_000_000, disposed: true }
    expect(cumulativeTransferCents(terms, fy(2028), { grantYear: 2026, asset: sold })).toBe(3_000_000)
    expect(transferDueCents(terms, fy(2028), { grantYear: 2026, asset: sold }, 1_200_000)).toBe(1_800_000)
  })

  it('adds back the grant at the rhythm of the depreciation, and the rest in the year of the sale (investmentGrantShare, CGI art. 42 septies)', () => {
    const terms: GrantTerms = { amountCents: 3_000_000, spreading: 'ASSET', grantedOn: '2026-01-15', durationYears: null }
    const held = { depreciable: true, baseCents: 10_000_000, depreciatedCents: 3_333_333, disposed: false }
    expect(taxCumulativeTransferCents(terms, fy(2027), { grantYear: 2026, asset: held })).toBe(1_000_000)
    expect(taxTransferGapCents(terms, fy(2027), fy(2026), { grantYear: 2026, asset: held })).toBe(0)
    const sold = { ...held, disposed: true }
    expect(taxCumulativeTransferCents(terms, fy(2028), { grantYear: 2026, asset: sold, disposalYear: 2028 })).toBe(3_000_000)
    expect(taxCumulativeTransferCents(terms, fy(2026), { grantYear: 2026, asset: null })).toBe(0)
    const linear: GrantTerms = { amountCents: 1_200_000, spreading: 'LINEAR', grantedOn: '2026-01-01', durationYears: 4 }
    expect([2026, 2029, 2030].map((y) => taxCumulativeTransferCents(linear, fy(y), { grantYear: 2026 }))).toEqual([300_000, 1_200_000, 1_200_000])
  })

  it('transfers nothing before the grant, nor without the asset', () => {
    const terms: GrantTerms = { amountCents: 3_000_000, spreading: 'ASSET', grantedOn: '2027-02-01', durationYears: null }
    const asset = { depreciable: true, baseCents: 10_000_000, depreciatedCents: 2_000_000, disposed: false }
    expect(cumulativeTransferCents(terms, fy(2026), { grantYear: 2027, asset })).toBe(0)
    expect(cumulativeTransferCents({ ...terms, grantedOn: '2026-02-01' }, fy(2026), { grantYear: 2026, asset: null })).toBe(0)
  })
})

describe('grant financing a non-depreciable asset (PCG art. 312-1)', () => {
  it('spreads over the inalienability period, the shares adding up to the grant', () => {
    // 1 000 € inalienable 3 years: 333,33 €, 333,34 €, 333,33 €
    const terms: GrantTerms = { amountCents: 100_000, spreading: 'INALIENABILITY', grantedOn: '2026-03-01', durationYears: 3 }
    const cumulative = [2026, 2027, 2028, 2029].map((y) => cumulativeTransferCents(terms, fy(y), { grantYear: 2026 }))
    expect(cumulative).toEqual([33_333, 66_667, 100_000, 100_000])
    expect(transferDueCents(terms, fy(2027), { grantYear: 2026 }, 33_333)).toBe(33_334)
  })

  it('transfers a tenth a year without inalienability clause', () => {
    const terms: GrantTerms = { amountCents: 1_000_000, spreading: 'TENTHS', grantedOn: '2026-09-30', durationYears: null }
    expect(cumulativeTransferCents(terms, fy(2026), { grantYear: 2026 })).toBe(100_000)
    expect(cumulativeTransferCents(terms, fy(2030), { grantYear: 2026 })).toBe(500_000)
    expect(cumulativeTransferCents(terms, fy(2035), { grantYear: 2026 })).toBe(1_000_000)
    expect(cumulativeTransferCents(terms, fy(2040), { grantYear: 2026 })).toBe(1_000_000)
  })
})

describe('tax spreading of the tenths (CGI art. 42 septies, 1)', () => {
  const terms: GrantTerms = { amountCents: 1_000_000, spreading: 'TENTHS', grantedOn: '2026-09-30', durationYears: null }
  const context = { grantYear: 2026 }

  it('starts the year after the grant: nothing in the grant year, the whole grant after ten more years', () => {
    expect(taxCumulativeTransferCents(terms, fy(2026), context)).toBe(0)
    expect(taxCumulativeTransferCents(terms, fy(2027), context)).toBe(100_000)
    expect(taxCumulativeTransferCents(terms, fy(2035), context)).toBe(900_000)
    expect(taxCumulativeTransferCents(terms, fy(2036), context)).toBe(1_000_000)
    expect(taxCumulativeTransferCents(terms, fy(2040), context)).toBe(1_000_000)
  })

  it('gives the gap with the books: a tenth to deduct in the grant year, a tenth to add back in the eleventh', () => {
    const gaps = [2026, 2027, 2035, 2036, 2037].map((y) => taxTransferGapCents(terms, fy(y), y === 2026 ? null : fy(y - 1), context))
    expect(gaps).toEqual([-100_000, 0, 0, 100_000, 0])
    // Inalienability: thirds in the books (investmentGrantTransfer) and for tax (investmentGrantShare), each rounding its
    // own shares to the cent: a cent apart in the second year, back together in the third
    const inalienable: GrantTerms = { amountCents: 100_000, spreading: 'INALIENABILITY', grantedOn: '2026-03-01', durationYears: 3 }
    expect([2026, 2027, 2028].map((y) => taxTransferGapCents(inalienable, fy(y), y === 2026 ? null : fy(y - 1), context))).toEqual([0, -1, 1])
    expect(taxCumulativeTransferCents(inalienable, fy(2028), context)).toBe(100_000)
  })

  it('adds back a tenth a year from the year after the grant, above 2^31 cents too (CGI art. 42 septies, 1)', () => {
    // Each tenth rounded to the cent, the last one taking the balance
    const big = { ...terms, amountCents: 7_000_000_000_01 }
    expect([2026, 2027, 2028, 2035, 2036, 2037].map((y) => taxCumulativeTransferCents(big, fy(y), context))).toEqual([
      0, 70_000_000_000, 140_000_000_000, 630_000_000_000, 7_000_000_000_01, 7_000_000_000_01,
    ])
    const odd = { ...terms, amountCents: 999_999 }
    expect([2027, 2028, 2035, 2036].map((y) => taxCumulativeTransferCents(odd, fy(y), context))).toEqual([100_000, 200_000, 900_000, 999_999])
  })

  it('taxes the part not yet added back in the exercice of the sale (CGI art. 42 septies, fifth paragraph)', () => {
    // Land sold in 2029: three tenths added back (2027 to 2029 counts the sale year), the balance with them
    const land = { depreciable: false, baseCents: 0, depreciatedCents: 0, disposed: true, disposedOn: '2029-06-30' }
    const sold = { grantYear: 2026, asset: land, disposalYear: 2029 }
    expect(taxCumulativeTransferCents(terms, fy(2028), { grantYear: 2026 })).toBe(200_000)
    expect(taxCumulativeTransferCents(terms, fy(2029), sold)).toBe(1_000_000)
    expect(taxCumulativeTransferCents(terms, fy(2031), sold)).toBe(1_000_000)
    // The books take the balance too, above 2^31 cents as well; the gap of the year of the sale is the tenth the books took in the grant year
    const big = { ...terms, amountCents: 7_000_000_000_01 }
    expect(cumulativeTransferCents(big, fy(2029), sold)).toBe(7_000_000_000_01)
    expect(taxCumulativeTransferCents(big, fy(2029), sold)).toBe(7_000_000_000_01)
    expect(taxTransferGapCents(terms, fy(2029), fy(2028), sold)).toBe(100_000)
  })

  it('takes the balance of an inalienable grant into the result when the asset leaves the books', () => {
    const inalienable: GrantTerms = { amountCents: 900_000, spreading: 'INALIENABILITY', grantedOn: '2026-03-01', durationYears: 9 }
    const asset = { depreciable: false, baseCents: 0, depreciatedCents: 0, disposed: true, disposedOn: '2027-05-01' }
    expect(cumulativeTransferCents(inalienable, fy(2027), { grantYear: 2026, asset, disposalYear: 2027 })).toBe(900_000)
    expect(taxCumulativeTransferCents(inalienable, fy(2027), { grantYear: 2026, asset, disposalYear: 2027 })).toBe(900_000)
  })
})

describe('grant spread linearly (asset not followed in Kledg)', () => {
  it('spreads like a linear depreciation of the grant from the day it is awarded', () => {
    const terms: GrantTerms = { amountCents: 1_200_000, spreading: 'LINEAR', grantedOn: '2026-01-01', durationYears: 4 }
    expect([2026, 2027, 2028, 2029, 2030].map((y) => cumulativeTransferCents(terms, fy(y), { grantYear: 2026 }))).toEqual([300_000, 600_000, 900_000, 1_200_000, 1_200_000])
  })

  it('never takes back a share booked too early', () => {
    const terms: GrantTerms = { amountCents: 1_200_000, spreading: 'LINEAR', grantedOn: '2026-01-01', durationYears: 4 }
    expect(transferDueCents(terms, fy(2026), { grantYear: 2026 }, 500_000)).toBe(0)
  })
})

describe('transfer entry', () => {
  it('debits 139 and credits 747, accounts of the 2025 chart with their labels in the list of the PCG', () => {
    const chart = new Map(PCG_ACCOUNTS.map((a) => [a.code, a.label]))
    for (const code of Object.values(GRANT_ACCOUNT_CODES)) expect(chart.has(code)).toBe(true)
    expect(grantAccountLabel('139', '2026-01-01')).toBe('Subventions d\'investissement inscrites au compte de résultat')
    expect(grantAccountLabel('747', '2026-01-01')).toBe('Quote-part des subventions d’investissement virée au résultat de l’exercice')
    // A subdivision takes the label of its account; before the list Kledg holds, the number
    expect(grantAccountLabel('1391', '2026-01-01')).toBe(grantAccountLabel('139', '2026-01-01'))
    expect(grantAccountLabel('777', '2024-01-01')).toBe('Compte 777')
    const accounts = { transfer: { code: '139', label: 'T' }, income: { code: '747', label: 'I' } }
    expect(transferLines(600_000, accounts)).toEqual([
      { code: '139', label: 'T', debitCents: 600_000, creditCents: 0 },
      { code: '747', label: 'I', debitCents: 0, creditCents: 600_000 },
    ])
    expect(transferLines(0, accounts)).toEqual([])
  })
})
