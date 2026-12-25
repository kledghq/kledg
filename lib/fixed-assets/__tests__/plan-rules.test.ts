/**
 * Legal checks of a depreciation plan (lib/fixed-assets/plan-rules.ts):
 * - declining method: CGI ann. II art. 22
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006293688),
 *   "sont exclus du bénéfice de l'amortissement dégressif les biens qui
 *   étaient déjà usagés au moment de leur acquisition par l'entreprise
 *   ainsi que ceux dont la durée normale d'utilisation est inférieure à
 *   trois ans";
 * - development costs (5 years at most without a reliable life) and
 *   goodwill (10 years): PCG art. 214-3;
 * - depreciable amount, gross value less residual value: PCG art. 214-4.
 */

import { describe, expect, it } from 'vitest'
import { amortissementDegressifOuvert } from '@kledg/law/Cgian2_22'
import { montantAmortissable } from '@kledg/law/Pcg_214_4'
import { cents, date, decimal, money } from '@kledg/law/valeurs'
import { decliningCategoryWarning, decliningRefusal, depreciableAmountRefusal, usefulLifeWarnings } from '../plan-rules'

describe('decliningRefusal (CGI ann. II art. 22)', () => {
  const ok = { asOf: '2026-03-01', durationYears: 5, acquiredUsed: false, assetAccountCode: '2154' }

  it('allows new equipment used three years or more', () => {
    expect(decliningRefusal(ok)).toBeNull()
    expect(decliningRefusal({ ...ok, durationYears: 3 })).toBeNull()
    expect(decliningRefusal({ ...ok, assetAccountCode: '2183' })).toBeNull()
  })

  it('refuses an asset already used when acquired', () => {
    expect(decliningRefusal({ ...ok, acquiredUsed: true })).toContain('déjà usagé')
    // Also for an acquisition before the oldest version @kledg/law holds
    expect(decliningRefusal({ ...ok, asOf: '1990-01-01', acquiredUsed: true })).toContain('déjà usagé')
  })

  it('refuses a normal duration of use under three years', () => {
    expect(decliningRefusal({ ...ok, durationYears: 2 })).toContain('3 ans')
  })

  it('refuses accounts that are no equipment: intangible assets, land, financial assets', () => {
    for (const code of ['205', '2031', '211', '2121', '261', '2751']) expect(decliningRefusal({ ...ok, assetAccountCode: code })).toContain(`compte ${code}`)
    for (const code of ['2131', '2154', '2182', '2183', '2184']) expect(decliningRefusal({ ...ok, assetAccountCode: code })).toBeNull()
  })

  it('agrees with Cgian2_22.amortissementDegressifOuvert on the two exclusions of the text', () => {
    for (const acquiredUsed of [true, false]) {
      for (const durationYears of [1, 2, 3, 4, 10]) {
        const law = amortissementDegressifOuvert({ dateAppreciationIn: date(ok.asOf), categorieEnumereeIn: true, bienUsageALAcquisitionIn: acquiredUsed, dureeNormaleIn: decimal(durationYears) })
        expect(decliningRefusal({ ...ok, acquiredUsed, durationYears }) === null).toBe(law.ouvert)
      }
    }
  })

  it('reminds that the listed categories are the company\'s judgment', () => {
    expect(decliningCategoryWarning('declining', '2182')).toContain('article 22')
    expect(decliningCategoryWarning('linear', '2182')).toBeNull()
  })
})

describe('usefulLifeWarnings (PCG art. 214-3)', () => {
  it('warns on development costs beyond five years, or without a plan', () => {
    expect(usefulLifeWarnings({ assetAccountCode: '203', method: 'linear', durationYears: 5 })).toEqual([])
    expect(usefulLifeWarnings({ assetAccountCode: '2031', method: 'linear', durationYears: 8 })[0]).toContain('au-delà de 5 ans')
    expect(usefulLifeWarnings({ assetAccountCode: '203', method: 'none', durationYears: null })[0]).toContain('5 ans au plus')
  })

  it('warns on a depreciated goodwill: presumed without limit, ten years without a reliable life', () => {
    expect(usefulLifeWarnings({ assetAccountCode: '207', method: 'none', durationYears: null })).toEqual([])
    expect(usefulLifeWarnings({ assetAccountCode: '207', method: 'linear', durationYears: 10 })[0]).toContain('présumé')
    expect(usefulLifeWarnings({ assetAccountCode: '207', method: 'linear', durationYears: 15 })[0]).toContain('10 ans')
  })

  it('says nothing of the other assets', () => {
    expect(usefulLifeWarnings({ assetAccountCode: '2183', method: 'linear', durationYears: 30 })).toEqual([])
  })
})

describe('depreciableAmountRefusal (PCG art. 214-4)', () => {
  it('accepts a depreciable amount up to the gross value, refuses one above', () => {
    expect(depreciableAmountRefusal(3_000_000, null)).toBeNull()
    expect(depreciableAmountRefusal(3_000_000, 2_400_000)).toBeNull()
    expect(depreciableAmountRefusal(3_000_000, 3_000_000)).toBeNull()
    expect(depreciableAmountRefusal(3_000_000, 3_000_001)).toContain('214-4')
    // Above 2^31 cents
    expect(depreciableAmountRefusal(5_000_000_000_00, 4_999_999_999_99)).toBeNull()
    expect(depreciableAmountRefusal(5_000_000_000_00, 5_000_000_000_01)).toContain('214-4')
  })

  it('reads the depreciable amount as @kledg/law: gross value less a significant and measurable residual value', () => {
    // 30 000 € with a residual value of 6 000 €: 24 000 € to depreciate, entered as the depreciable amount
    const law = cents(montantAmortissable({ valeurBruteIn: money(3_000_000), valeurResiduelleIn: money(600_000), residuelleSignificativeEtMesurableIn: true }).montant)
    expect(law).toBe(2_400_000)
    expect(depreciableAmountRefusal(3_000_000, law)).toBeNull()
  })
})
