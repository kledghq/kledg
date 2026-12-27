/**
 * Tests pour les Amortissements (PCG art. 214-1, 214-4, 214-13)
 */

import { describe, it, expect } from 'vitest'
import {
  validateDepreciationPlan,
  hasLimitedUsefulLife,
} from '../../assets/depreciation'
import type { DepreciationPlan } from '../../assets/depreciation'
import * as Pcg_214_4 from '@kledg/law/Pcg_214_4'
import { cents, money } from '@kledg/law/valeurs'

describe('Amortissements (PCG art. 214-1, 214-4, 214-13)', () => {
  describe('validateDepreciationPlan', () => {
    it('devrait valider un plan d\'amortissement valide', () => {
      const plan: DepreciationPlan = {
        id: '1',
        assetId: 'asset-1',
        method: 'linear',
        usefulLife: 5,
        usefulLifeUnlimited: false,
        residualValue: 0,
        acquisitionCost: 10000,
        startDate: new Date('2024-01-01'),
      }
      
      const result = validateDepreciationPlan(plan)
      
      expect(result.valid).toBe(true)
    })
    
    it('devrait rejeter une valeur résiduelle supérieure au coût d\'acquisition', () => {
      const plan: DepreciationPlan = {
        id: '1',
        assetId: 'asset-1',
        method: 'linear',
        usefulLife: 5,
        usefulLifeUnlimited: false,
        residualValue: 15000,
        acquisitionCost: 10000,
        startDate: new Date('2024-01-01'),
      }
      
      const result = validateDepreciationPlan(plan)
      
      expect(result.valid).toBe(false)
      expect(result.errors.some(e => e.includes('valeur résiduelle'))).toBe(true)
    })
  })
  
  // PCG art. 214-1 (durée d'utilisation limitée) and 214-4 (montant amortissable):
  // https://www.anc.gouv.fr, PCG au 1er janvier 2026, pages 22 and 23
  it('cites art. 214-1 for the useful life and matches the depreciable amount of art. 214-4', () => {
    const plan: DepreciationPlan = {
      id: '1',
      assetId: 'asset-1',
      method: 'linear',
      usefulLife: 0,
      usefulLifeUnlimited: false,
      residualValue: 2000,
      acquisitionCost: 10000,
      startDate: new Date('2024-01-01'),
    }
    expect(validateDepreciationPlan(plan).errors).toEqual(["La durée d'utilisation doit être positive (Art. 214-1)"])
    // The residual value reduces the depreciable amount only below the gross value
    expect(cents(Pcg_214_4.montantAmortissable({ valeurBruteIn: money(10_000_00), valeurResiduelleIn: money(2_000_00), residuelleSignificativeEtMesurableIn: true }).montant)).toBe(8_000_00)
    expect(cents(Pcg_214_4.montantAmortissable({ valeurBruteIn: money(40_000_000_000_00), valeurResiduelleIn: money(1), residuelleSignificativeEtMesurableIn: true }).montant)).toBe(3_999_999_999_999)
  })

  describe('hasLimitedUsefulLife', () => {
    it('devrait identifier une durée d\'utilisation limitée', () => {
      expect(hasLimitedUsefulLife({
        type: 'tangible',
        expectedLifespan: 5,
        indefiniteUse: false,
      })).toBe(true)
    })
    
    it('devrait identifier une durée d\'utilisation non limitée', () => {
      expect(hasLimitedUsefulLife({
        type: 'tangible',
        indefiniteUse: true,
      })).toBe(false)
    })
  })
})
