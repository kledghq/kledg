/**
 * Évaluation des Actifs à l'Entrée (Art. 213-1 à 213-9)
 * 
 * Les immobilisations corporelles ou incorporelles et les stocks doivent être
 * évalués initialement à leur coût.
 *
 * Art. 213-1 knows four ways an asset enters the books: acquired for a price
 * (acquisition cost), produced (production cost), received free of charge and
 * exchanged (market value; art. 213-3 for the exchange). A contribution in
 * kind is not one of them: art. 213-2 gives it the values of the traité
 * d'apport, and treats isolated assets contributed as exchanges (art. 213-3).
 */

import { acquisitionCost, assetEntryValue, type AssetEntryValue } from '@kledg/law'
import { fromCents, toCents } from '@/lib/utils/money'

/** The four entry modes of PCG art. 213-1 (the `AssetEntryMode` of @kledg/law). */
type EntryMode = 'purchase' | 'production' | 'gift' | 'exchange'

/** An entry mode of art. 213-1, or a contribution in kind (art. 213-2). */
export type AcquisitionType = EntryMode | 'contribution'

/**
 * Entry value basis of an asset entered this way, from @kledg/law
 * assetEntryValue (art. 213-1, 213-2); null for an exchange, whose basis
 * depends on facts Kledg does not hold (commercial substance, reliable
 * market value: art. 213-3).
 */
function entryValueOf(type: AcquisitionType): AssetEntryValue | null {
  if (type === 'exchange') return null
  // LAW-MISSING (Kledg data, not the law): a contribution is read without `isolatedAssets` (art. 213-2 values isolated assets
  // as an exchange, art. 213-3); Kledg asks neither that nor the facts of an exchange (commercial substance, reliable market
  // value, carrying amount of the asset given), which assetEntryValue takes to give the basis, the cost and the article
  const law = assetEntryValue({ mode: type })
  if (!law.applicable) throw new Error(`PCG art. 213-1 gives no entry value for ${type}`)
  return law
}

/** Article of the PCG that gives the entry value of an asset entered this way (the sources of assetEntryValue; art. 213-3 for an exchange). */
export function acquisitionArticle(type: AcquisitionType): '213-1' | '213-2' | '213-3' {
  const law = entryValueOf(type)
  // LAW-MISSING: assetEntryValue needs the facts of an exchange to answer (art. 213-3), Kledg does not hold them
  if (!law) return '213-3'
  const article = law.sources.map((source) => /art\. (213-[123])\b/.exec(source.label)?.[1]).find(Boolean)
  if (article !== '213-1' && article !== '213-2' && article !== '213-3') throw new Error(`No article of PCG 213-1 to 213-3 in the sources of assetEntryValue for ${type}`)
  return article
}

/** What the entry value is called, by the basis assetEntryValue gives. */
const VALUE_REQUIRED: Record<AssetEntryValue['basis'], string> = {
  acquisitionCost: 'Le prix d\'achat doit être positif pour un actif acquis à titre onéreux',
  productionCost: 'Le coût de production doit être positif',
  marketValue: 'La valeur vénale doit être positive pour un actif acquis à titre gratuit',
  contributionTreatyValues: 'La valeur du traité d\'apport doit être positive',
  carryingAmountOfAssetGiven: 'La valeur comptable de l\'actif remis doit être positive',
}

export interface AssetAcquisition {
  id: string
  assetId: string
  acquisitionType: AcquisitionType
  purchasePrice: number
  additionalCosts: number // Droits de mutation, honoraires, commissions, frais d'actes
  borrowingCosts?: number // Coûts d'emprunt (Art. 213-9)
  dismantlingCosts?: number // Coûts de démantèlement (Art. 213-8)
  trainingCosts?: number // Frais de formation (optionnel, Art. 213-8)
  totalCost: number
}

/**
 * Calcule le coût d'acquisition d'une immobilisation corporelle (Art. 213-8,
 * acquisitionCost of @kledg/law). Amounts in euros; the additional costs
 * (droits de mutation, honoraires, commissions, frais d'actes) and the
 * training costs are attached to the cost, the reference method.
 */
export function calculateAcquisitionCost(acquisition: AssetAcquisition): number {
  const cents = (euros: number | undefined) => toCents(euros ?? 0) ?? 0
  const cost = acquisitionCost({
    purchasePriceCents: cents(acquisition.purchasePrice),
    acquisitionFeesCents: cents(acquisition.additionalCosts),
    acquisitionFeesCapitalised: true,
    dismantlingCents: cents(acquisition.dismantlingCosts),
    borrowingCostsCents: cents(acquisition.borrowingCosts),
    trainingCents: cents(acquisition.trainingCosts),
    trainingCapitalised: true,
  })
  return fromCents(cost.costCents)
}

/**
 * Valide la valeur d'entrée selon le mode d'entrée (Art. 213-1 ; apport en nature : art. 213-2 ; échange : art. 213-3)
 */
export function validateAcquisitionCost(
  acquisition: AssetAcquisition
): {
  valid: boolean
  errors: string[]
  warnings: string[]
} {
  const errors: string[] = []
  const warnings: string[] = []
  
  // The value the entry basis asks (assetEntryValue of @kledg/law: art. 213-1, 213-2), an exchange apart (art. 213-3)
  const law = entryValueOf(acquisition.acquisitionType)
  if (acquisition.purchasePrice <= 0) {
    errors.push(law ? VALUE_REQUIRED[law.basis] : 'La valeur vénale doit être positive pour un actif acquis par échange')
  }
  if (law?.basis === 'marketValue') {
    warnings.push('Vérifier que la valeur vénale correspond au prix qui aurait été acquitté dans des conditions normales de marché')
  }
  if (!law) warnings.push('Vérifier que l\'échange a une substance commerciale (Art. 213-3)')

  // Vérifier que le coût total est cohérent
  const calculatedCost = calculateAcquisitionCost(acquisition)
  if (Math.abs(calculatedCost - acquisition.totalCost) > 0.01) {
    errors.push(
      `Incohérence dans le calcul du coût: calculé ${calculatedCost}, saisi ${acquisition.totalCost}`
    )
  }
  
  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}
