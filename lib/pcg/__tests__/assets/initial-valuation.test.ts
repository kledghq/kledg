/**
 * Initial valuation of assets (lib/pcg/assets/initial-valuation.ts): an asset
 * enters the balance sheet at its cost (PCG art. 213-1); the acquisition cost
 * of a tangible asset is the purchase price plus the costs directly
 * attributable to it, dismantling costs included (PCG art. 213-8), borrowing
 * costs when capitalised (PCG art. 213-9); assets acquired free of charge or
 * by exchange enter at their market value (PCG art. 213-1, exchange 213-3).
 */

import { describe, expect, it } from 'vitest'
import * as Pcg_213_1 from '@kledg/law/Pcg_213_1'
import { UNIT } from '@kledg/law/valeurs'
import { acquisitionArticle, calculateAcquisitionCost, validateAcquisitionCost, type AssetAcquisition } from '../../assets/initial-valuation'

const acquisition = (over: Partial<AssetAcquisition> = {}): AssetAcquisition => ({
  id: 'acq-1',
  assetId: 'asset-1',
  acquisitionType: 'purchase',
  purchasePrice: 20000,
  additionalCosts: 1500,
  totalCost: 21500,
  ...over,
})

describe('calculateAcquisitionCost (PCG art. 213-8)', () => {
  it('adds the directly attributable costs to the purchase price', () => {
    expect(calculateAcquisitionCost(acquisition())).toBe(21500)
  })

  it('adds dismantling, capitalised borrowing and training costs when present', () => {
    expect(calculateAcquisitionCost(acquisition({ dismantlingCosts: 3000, borrowingCosts: 400, trainingCosts: 100 }))).toBe(25000)
    expect(calculateAcquisitionCost(acquisition({ dismantlingCosts: 0, borrowingCosts: undefined }))).toBe(21500)
  })
})

describe('entry modes (PCG art. 213-1 to 213-3, https://www.anc.gouv.fr, PCG au 1er janvier 2026, page 16)', () => {
  it('holds the four modes of art. 213-1 with the basis @kledg/law gives them', () => {
    expect(
      ([['purchase', Pcg_213_1.ModeEntree.AcquisTitreOnereux], ['production', Pcg_213_1.ModeEntree.ProduitParLEntite], ['gift', Pcg_213_1.ModeEntree.AcquisTitreGratuit], ['exchange', Pcg_213_1.ModeEntree.AcquisParVoieDEchange]] as const).map(([mode, entry]) => [
        mode,
        Pcg_213_1.valeurEntree({ modeIn: entry(UNIT), constammentRenouveleeIn: false }).base.tag,
        acquisitionArticle(mode),
      ]),
    ).toEqual([
      ['purchase', 'CoutAcquisition', '213-1'],
      ['production', 'CoutProduction', '213-1'],
      ['gift', 'ValeurVenale', '213-1'],
      ['exchange', 'ValeurVenale', '213-3'],
    ])
  })

  it('reads a contribution in kind under art. 213-2, not as a case of art. 213-1', () => {
    expect(acquisitionArticle('contribution')).toBe('213-2')
  })
})

describe('an exchange with its facts (PCG art. 213-3, assetEntryValue)', () => {
  // Art. 213-3: "le coût d'acquisition d'un actif reçu en échange est évalué à sa valeur vénale, à moins que
  // l'échange n'ait pas de substance commerciale ou que la juste valeur ne puisse être évaluée de façon fiable;
  // dans ce cas, le coût est égal à la valeur comptable de l'actif cédé" (PCG au 1er janvier 2026, page 16).
  const exchange = (commercialSubstance: boolean, marketValueReliable: boolean) => ({ commercialSubstance, marketValueReliable, marketValue: 20000, carryingAmountGiven: 12000 })

  it('enters at the market value received when the exchange has commercial substance and a reliable value', () => {
    expect(validateAcquisitionCost(acquisition({ acquisitionType: 'exchange', exchange: exchange(true, true) }))).toEqual({ valid: true, errors: [], warnings: [] })
  })

  it('enters at the carrying amount given without commercial substance or without a reliable market value', () => {
    for (const facts of [exchange(false, true), exchange(true, false)]) {
      expect(validateAcquisitionCost(acquisition({ acquisitionType: 'exchange', exchange: facts })).errors).toEqual([
        "Un actif évalué comme un échange entre à 12 000,00 € (valeur comptable de l'actif remis, Art. 213-3), saisi 20 000,00 €",
      ])
    }
    const atCarrying = acquisition({ acquisitionType: 'exchange', purchasePrice: 12000, additionalCosts: 0, totalCost: 12000, exchange: exchange(false, true) })
    expect(validateAcquisitionCost(atCarrying).valid).toBe(true)
  })

  it('values isolated assets contributed as an exchange (art. 213-2), under art. 213-3', () => {
    expect(acquisitionArticle('contribution', { isolatedAssets: true })).toBe('213-3')
    expect(validateAcquisitionCost(acquisition({ acquisitionType: 'contribution', isolatedAssets: true })).warnings).toHaveLength(1)
    expect(validateAcquisitionCost(acquisition({ acquisitionType: 'contribution', isolatedAssets: true, exchange: exchange(true, true) })).valid).toBe(true)
    expect(validateAcquisitionCost(acquisition({ acquisitionType: 'contribution', isolatedAssets: true, purchasePrice: 0, additionalCosts: 0, totalCost: 0 })).errors).toEqual([
      "La valeur d'entrée doit être positive pour un actif apporté isolément",
    ])
  })
})

describe('validateAcquisitionCost (PCG art. 213-1 to 213-3)', () => {
  it('accepts a consistent purchase', () => {
    expect(validateAcquisitionCost(acquisition())).toEqual({ valid: true, errors: [], warnings: [] })
  })

  it('refuses a purchase price that is not positive', () => {
    expect(validateAcquisitionCost(acquisition({ purchasePrice: 0, additionalCosts: 0, totalCost: 0 }))).toEqual({
      valid: false,
      errors: ["Le prix d'achat doit être positif pour un actif acquis à titre onéreux"],
      warnings: [],
    })
  })

  it.each([
    ['production', 'Le coût de production doit être positif'],
    ['gift', 'La valeur vénale doit être positive pour un actif acquis à titre gratuit'],
    ['exchange', "La valeur d'entrée doit être positive pour un actif acquis par échange"],
    ['contribution', "La valeur du traité d'apport doit être positive"],
  ] as const)('refuses a %s without value', (acquisitionType, error) => {
    const result = validateAcquisitionCost(acquisition({ acquisitionType, purchasePrice: -1, additionalCosts: 0, totalCost: -1 }))
    expect(result.valid).toBe(false)
    expect(result.errors).toEqual([error])
  })

  it('asks to check the market value of a gift and the commercial substance of an exchange (PCG art. 213-3)', () => {
    expect(validateAcquisitionCost(acquisition({ acquisitionType: 'gift' })).warnings).toEqual([
      'Vérifier que la valeur vénale correspond au prix qui aurait été acquitté dans des conditions normales de marché',
    ])
    expect(validateAcquisitionCost(acquisition({ acquisitionType: 'exchange' })).warnings).toEqual([
      "Vérifier que l'échange a une substance commerciale et que la valeur vénale est mesurée de façon fiable\u00a0: à défaut, l'actif reçu entre à la valeur comptable de l'actif remis (Art. 213-3)",
    ])
  })

  it('refuses a total that differs from the computed cost by more than a cent', () => {
    expect(validateAcquisitionCost(acquisition({ totalCost: 21000 }))).toEqual({
      valid: false,
      errors: ['Incohérence dans le calcul du coût: calculé 21500, saisi 21000'],
      warnings: [],
    })
  })
})
