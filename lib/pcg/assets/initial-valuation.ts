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

import { acquisitionCost, assetEntryValue, type AssetEntryValue, type ExchangeFacts } from '@kledg/law'
import { formatCentsFr, fromCents, toCents } from '@/lib/utils/money'

/** The four entry modes of PCG art. 213-1 (the `AssetEntryMode` of @kledg/law). */
type EntryMode = 'purchase' | 'production' | 'gift' | 'exchange'

/** An entry mode of art. 213-1, or a contribution in kind (art. 213-2). */
export type AcquisitionType = EntryMode | 'contribution'

/**
 * The facts of an exchange that decide the entry value (PCG art. 213-3,
 * `ExchangeFacts` of @kledg/law), amounts in euros. Kledg does not store
 * them: the caller gives them with the asset.
 */
export interface ExchangeFactsInput {
  /** The exchange changes the future cash flows, or its analysis confirms its commercial substance. */
  commercialSubstance: boolean
  /** The market value of the asset received or given can be measured reliably. */
  marketValueReliable: boolean
  /** Market value of the asset received, euros. */
  marketValue: number
  /** Carrying amount of the asset given, euros. */
  carryingAmountGiven: number
}

/** How an asset entered the books, with what assetEntryValue needs beside the mode. */
export interface EntryFacts {
  /** Contribution in kind: isolated assets of the contribution treaty, valued as an exchange (art. 213-2). */
  isolatedAssets?: boolean
  exchange?: ExchangeFactsInput
}

const cents = (euros: number | undefined) => toCents(euros ?? 0) ?? 0

const lawExchange = (facts: ExchangeFactsInput): ExchangeFacts => ({
  commercialSubstance: facts.commercialSubstance,
  marketValueReliable: facts.marketValueReliable,
  marketValueCents: cents(facts.marketValue),
  carryingAmountGivenCents: cents(facts.carryingAmountGiven),
})

/** The mode is valued as an exchange (art. 213-3): an exchange, or isolated assets contributed (art. 213-2). */
const valuedAsExchange = (type: AcquisitionType, facts: EntryFacts) => type === 'exchange' || (type === 'contribution' && facts.isolatedAssets === true)

/**
 * Entry value of an asset entered this way, from @kledg/law
 * assetEntryValue (art. 213-1 to 213-3): its basis and, for an exchange,
 * its cost. Null for an exchange whose facts are not given: the basis then
 * depends on facts Kledg does not hold (commercial substance, reliable
 * market value, carrying amount of the asset given).
 */
function entryValueOf(type: AcquisitionType, facts: EntryFacts = {}): AssetEntryValue | null {
  if (valuedAsExchange(type, facts) && !facts.exchange) return null
  const law = assetEntryValue({ mode: type, isolatedAssets: facts.isolatedAssets, exchange: facts.exchange ? lawExchange(facts.exchange) : undefined })
  if (!law.applicable) throw new Error(`PCG art. 213-1 gives no entry value for ${type}`)
  return law
}

/** Facts that only let assetEntryValue name its articles (its sources do not depend on them). */
const ANY_EXCHANGE: ExchangeFacts = { commercialSubstance: true, marketValueReliable: true, marketValueCents: 0, carryingAmountGivenCents: 0 }

/**
 * Article of the PCG that gives the entry value of an asset entered this
 * way: the last of the sources of assetEntryValue, the most specific one
 * (213-3 for an exchange and for isolated assets contributed).
 */
export function acquisitionArticle(type: AcquisitionType, facts: EntryFacts = {}): '213-1' | '213-2' | '213-3' {
  const law = assetEntryValue({ mode: type, isolatedAssets: facts.isolatedAssets, exchange: ANY_EXCHANGE })
  const articles = law.sources.map((source) => /art\. (213-[123])\b/.exec(source.label)?.[1]).filter(Boolean)
  const article = articles[articles.length - 1]
  if (article !== '213-1' && article !== '213-2' && article !== '213-3') throw new Error(`No article of PCG 213-1 to 213-3 in the sources of assetEntryValue for ${type}`)
  return article
}

/** What the entry value is called, by the basis assetEntryValue gives; a market value by the mode it comes from. */
function valueRequired(basis: AssetEntryValue['basis'], type: AcquisitionType): string {
  switch (basis) {
    case 'acquisitionCost':
      return 'Le prix d\'achat doit être positif pour un actif acquis à titre onéreux'
    case 'productionCost':
      return 'Le coût de production doit être positif'
    case 'marketValue':
      return type === 'gift' ? 'La valeur vénale doit être positive pour un actif acquis à titre gratuit' : 'La valeur vénale doit être positive pour un actif acquis par échange'
    case 'contributionTreatyValues':
      return 'La valeur du traité d\'apport doit être positive'
    case 'carryingAmountOfAssetGiven':
      return 'La valeur comptable de l\'actif remis doit être positive'
  }
}

/** The basis of an exchange as the error names it. */
const EXCHANGE_BASIS: Partial<Record<AssetEntryValue['basis'], string>> = {
  marketValue: 'valeur vénale de l\'actif reçu',
  carryingAmountOfAssetGiven: 'valeur comptable de l\'actif remis',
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
  /** Contribution in kind of isolated assets (art. 213-2), and the facts of an exchange (art. 213-3). */
  isolatedAssets?: boolean
  exchange?: ExchangeFactsInput
}

/**
 * Calcule le coût d'acquisition d'une immobilisation corporelle (Art. 213-8,
 * acquisitionCost of @kledg/law). Amounts in euros; the additional costs
 * (droits de mutation, honoraires, commissions, frais d'actes) and the
 * training costs are attached to the cost, the reference method.
 */
export function calculateAcquisitionCost(acquisition: AssetAcquisition): number {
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
  
  // The value the entry basis asks (assetEntryValue of @kledg/law: art. 213-1 to 213-3); an exchange needs its facts
  const facts: EntryFacts = { isolatedAssets: acquisition.isolatedAssets, exchange: acquisition.exchange }
  const law = entryValueOf(acquisition.acquisitionType, facts)
  if (acquisition.purchasePrice <= 0) {
    errors.push(law ? valueRequired(law.basis, acquisition.acquisitionType) : `La valeur d'entrée doit être positive pour un actif ${acquisition.acquisitionType === 'exchange' ? 'acquis par échange' : 'apporté isolément'}`)
  } else if (law?.costCents != null && cents(acquisition.purchasePrice) !== law.costCents) {
    // An exchange whose facts are given: the value is the one art. 213-3 gives (market value or carrying amount given)
    errors.push(`Un actif évalué comme un échange entre à ${formatCentsFr(law.costCents)} (${EXCHANGE_BASIS[law.basis] ?? law.basis}, Art. 213-3), saisi ${formatCentsFr(cents(acquisition.purchasePrice))}`)
  }
  if (law?.basis === 'marketValue' && acquisition.acquisitionType === 'gift') {
    warnings.push('Vérifier que la valeur vénale correspond au prix qui aurait été acquitté dans des conditions normales de marché')
  }
  if (!law) warnings.push('Vérifier que l\'échange a une substance commerciale et que la valeur vénale est mesurée de façon fiable : à défaut, l\'actif reçu entre à la valeur comptable de l\'actif remis (Art. 213-3)')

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
