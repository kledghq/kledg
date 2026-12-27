/**
 * Amortissements (PCG art. 214-1, 214-4, 214-11 à 214-14)
 *
 * Un actif immobilisé dont la durée d'utilisation est limitée fait l'objet
 * d'un amortissement (art. 214-1) : la répartition de son montant amortissable
 * (valeur brute moins valeur résiduelle, art. 214-4) selon un plan (art.
 * 214-13), à compter du début de consommation des avantages économiques (art.
 * 214-12).
 *
 * This module only checks the terms of a plan. The plan itself (prorata
 * temporis from the start date, in cents, linear or declining) is computed
 * by lib/fixed-assets/depreciation-plan.ts: the calculators that stood here
 * counted whole years of 365 days without prorata and were removed. The
 * depreciable amount of art. 214-4 is the Catala rule of @kledg/law
 * (`Pcg_214_4.montantAmortissable`).
 */

import * as Pcg_214_1 from '@kledg/law/Pcg_214_1'
import * as Pcg_214_4 from '@kledg/law/Pcg_214_4'
import { cents, integer, money } from '@kledg/law/valeurs'

export type DepreciationMethod = 'linear' | 'declining' | 'units-of-production'

export interface DepreciationPlan {
  id: string
  assetId: string
  method: DepreciationMethod
  usefulLife: number // Durée d'utilisation en années (Art. 214-1)
  usefulLifeUnlimited: boolean // Durée d'utilisation non limitée (Art. 214-1)
  residualValue: number // Valeur résiduelle (Art. 214-4), en euros
  acquisitionCost: number // En euros
  startDate: Date
  endDate?: Date
}

/**
 * Valide un plan d'amortissement (Art. 214-1 : durée d'utilisation ; art. 214-4 : valeur résiduelle ; art. 214-13 : mode)
 */
export function validateDepreciationPlan(plan: DepreciationPlan): {
  valid: boolean
  errors: string[]
  warnings: string[]
} {
  const errors: string[] = []
  const warnings: string[] = []
  
  // Vérifier la durée d'utilisation
  if (!plan.usefulLifeUnlimited) {
    if (!plan.usefulLife || plan.usefulLife <= 0) {
      errors.push('La durée d\'utilisation doit être positive (Art. 214-1)')
    }
    
    if (plan.usefulLife > 100) {
      warnings.push('La durée d\'utilisation semble très longue, vérifier sa pertinence')
    }
  }
  
  // Vérifier la valeur résiduelle
  if (plan.residualValue < 0) {
    errors.push('La valeur résiduelle ne peut pas être négative')
  }
  
  // Art. 214-4: nothing left to depreciate once the residual value is taken off
  if (plan.residualValue >= 0 && cents(Pcg_214_4.montantAmortissable({
    valeurBruteIn: money(Math.round(plan.acquisitionCost * 100), 'grossCents'),
    valeurResiduelleIn: money(Math.round(plan.residualValue * 100), 'residualCents'),
    residuelleSignificativeEtMesurableIn: true,
  }).montant) <= 0) {
    errors.push('La valeur résiduelle ne peut pas être supérieure ou égale au coût d\'acquisition')
  }
  
  // Vérifier la méthode
  const validMethods: DepreciationMethod[] = ['linear', 'declining', 'units-of-production']
  if (!validMethods.includes(plan.method)) {
    errors.push(`Méthode d'amortissement non valide: ${plan.method}`)
  }
  
  // Vérifier les dates
  if (plan.endDate && plan.endDate <= plan.startDate) {
    errors.push('La date de fin doit être postérieure à la date de début')
  }
  
  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}

/**
 * Détermine si une immobilisation a une durée d'utilisation limitée (Art. 214-1)
 */
export function hasLimitedUsefulLife(asset: {
  type: string
  expectedLifespan?: number
  indefiniteUse?: boolean
}): boolean {
  // Depreciated when a criterion limits its life (Pcg_214_1.dureeDUtilisation of @kledg/law, PCG art. 214-1); the lifespan is in years
  const limited = !asset.indefiniteUse && asset.expectedLifespan !== undefined && asset.expectedLifespan > 0
  return Pcg_214_1.dureeDUtilisation({ dureesSelonLesCriteresIn: limited ? [integer(Math.max(1, Math.round((asset.expectedLifespan as number) * 12)), 'criteriaMonths[0]')] : [] }).amorti
}
