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

import { Base, ModeEntree, valeurEntree } from '@kledg/law/Pcg_213_1'
import { apportEnNature } from '@kledg/law/Pcg_213_2'
import { actifEchange, type ActifEchangeIn } from '@kledg/law/Pcg_213_3'
import { coutAcquisition } from '@kledg/law/Pcg_213_8'
import { cents as centsOf, money, UNIT } from '@kledg/law/valeurs'
import { formatCentsFr, fromCents, toCents } from '@/lib/utils/money'

/** The four entry modes of PCG art. 213-1 (the `ModeEntree` of Pcg_213_1). */
type EntryMode = 'purchase' | 'production' | 'gift' | 'exchange'

/** An entry mode of art. 213-1, or a contribution in kind (art. 213-2). */
export type AcquisitionType = EntryMode | 'contribution'

/**
 * The facts of an exchange that decide the entry value (PCG art. 213-3,
 * `Pcg_213_3.actifEchange`), amounts in euros. Kledg does not store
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

/** How an asset entered the books, with what the entry value needs beside the mode. */
export interface EntryFacts {
  /** Contribution in kind: isolated assets of the contribution treaty, valued as an exchange (art. 213-2). */
  isolatedAssets?: boolean
  exchange?: ExchangeFactsInput
}

const cents = (euros: number | undefined) => toCents(euros ?? 0) ?? 0

const lawExchange = (facts: ExchangeFactsInput): ActifEchangeIn => ({
  substanceCommercialeIn: facts.commercialSubstance,
  valeurVenaleFiableIn: facts.marketValueReliable,
  valeurVenaleIn: money(cents(facts.marketValue), 'exchange.marketValueCents'),
  valeurComptableDeLActifCedeIn: money(cents(facts.carryingAmountGiven), 'exchange.carryingAmountGivenCents'),
})

/** The mode is valued as an exchange (art. 213-3): an exchange, or isolated assets contributed (art. 213-2). */
const valuedAsExchange = (type: AcquisitionType, facts: EntryFacts) => type === 'exchange' || (type === 'contribution' && facts.isolatedAssets === true)

/** The basis of an entry value: those of art. 213-1, the treaty of art. 213-2, the carrying amount given of art. 213-3. */
type EntryBasis = 'acquisitionCost' | 'productionCost' | 'marketValue' | 'contributionTreatyValues' | 'carryingAmountOfAssetGiven'

interface EntryValue {
  basis: EntryBasis
  /** The cost when the article gives it from the facts (an exchange); null otherwise. */
  costCents: number | null
  /** The article that gives it, the most specific one. */
  article: '213-1' | '213-2' | '213-3'
}

const ENTRY_MODES: Record<EntryMode, ModeEntree> = {
  purchase: ModeEntree.AcquisTitreOnereux(UNIT),
  production: ModeEntree.ProduitParLEntite(UNIT),
  gift: ModeEntree.AcquisTitreGratuit(UNIT),
  exchange: ModeEntree.AcquisParVoieDEchange(UNIT),
}
const ENTRY_BASES: Record<Base['tag'], EntryBasis> = { CoutAcquisition: 'acquisitionCost', CoutProduction: 'productionCost', ValeurVenale: 'marketValue' }

/**
 * The entry value of an asset entered this way (`Pcg_213_1.valeurEntree`,
 * `Pcg_213_2.apportEnNature`, `Pcg_213_3.actifEchange`), an exchange read
 * with `exchange`.
 */
function entryValue(type: AcquisitionType, isolatedAssets: boolean, exchange: ActifEchangeIn): EntryValue {
  // LAW-IN-KLEDG: a contribution in kind under art. 213-2, an exchange (or isolated assets contributed) under art. 213-3, the other modes under art. 213-1, PCG art. 213-1 to 213-3
  const exchanged = (): EntryValue => {
    const r = actifEchange(exchange)
    return { basis: r.base.tag === 'ValeurVenale' ? 'marketValue' : 'carryingAmountOfAssetGiven', costCents: centsOf(r.cout), article: '213-3' }
  }
  if (type === 'contribution') {
    if (apportEnNature({ actifsIsolesIn: isolatedAssets }).evaluation.tag === 'ValeursDuTraiteDApport') return { basis: 'contributionTreatyValues', costCents: null, article: '213-2' }
    return exchanged()
  }
  const base = valeurEntree({ modeIn: ENTRY_MODES[type], constammentRenouveleeIn: false })
  if (!base.applicable) throw new Error(`PCG art. 213-1 gives no entry value for ${type}`)
  return type === 'exchange' ? exchanged() : { basis: ENTRY_BASES[base.base.tag], costCents: null, article: '213-1' }
}

/**
 * Entry value of an asset entered this way (art. 213-1 to 213-3): its
 * basis and, for an exchange, its cost. Null for an exchange whose facts
 * are not given: the basis then depends on facts Kledg does not hold
 * (commercial substance, reliable market value, carrying amount of the
 * asset given).
 */
function entryValueOf(type: AcquisitionType, facts: EntryFacts = {}): EntryValue | null {
  if (valuedAsExchange(type, facts) && !facts.exchange) return null
  return entryValue(type, facts.isolatedAssets ?? false, lawExchange(facts.exchange ?? ANY_EXCHANGE))
}

/** Facts that only let the entry value name its article (the article does not depend on them). */
const ANY_EXCHANGE: ExchangeFactsInput = { commercialSubstance: true, marketValueReliable: true, marketValue: 0, carryingAmountGiven: 0 }

/**
 * Article of the PCG that gives the entry value of an asset entered this
 * way, the most specific one (213-3 for an exchange and for isolated assets
 * contributed).
 */
export function acquisitionArticle(type: AcquisitionType, facts: EntryFacts = {}): '213-1' | '213-2' | '213-3' {
  return entryValue(type, facts.isolatedAssets ?? false, lawExchange(ANY_EXCHANGE)).article
}

/** What the entry value is called, by the basis assetEntryValue gives; a market value by the mode it comes from. */
function valueRequired(basis: EntryBasis, type: AcquisitionType): string {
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
const EXCHANGE_BASIS: Partial<Record<EntryBasis, string>> = {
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
 * Pcg_213_8.coutAcquisition of @kledg/law). Amounts in euros; the additional costs
 * (droits de mutation, honoraires, commissions, frais d'actes) and the
 * training costs are attached to the cost, the reference method.
 */
export function calculateAcquisitionCost(acquisition: AssetAcquisition): number {
  const cost = coutAcquisition({
    prixAchatIn: money(cents(acquisition.purchasePrice), 'purchasePriceCents'),
    droitsEtTaxesNonRecuperablesIn: money(0),
    remisesRabaisEscomptesIn: money(0),
    coutsDirectementAttribuablesIn: money(0),
    fraisDeFormationIn: money(cents(acquisition.trainingCosts), 'trainingCents'),
    formationRattacheeIn: true,
    fraisDAcquisitionIn: money(cents(acquisition.additionalCosts), 'acquisitionFeesCents'),
    fraisDAcquisitionRattachesIn: true,
    coutsDeDemantelementIn: money(cents(acquisition.dismantlingCosts), 'dismantlingCents'),
    coutsDEmpruntRattachesIn: money(cents(acquisition.borrowingCosts), 'borrowingCostsCents'),
  })
  return fromCents(centsOf(cost.cout))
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
  
  // The value the entry basis asks (Pcg_213_1.valeurEntree, Pcg_213_2.apportEnNature, Pcg_213_3.actifEchange: art. 213-1 to 213-3); an exchange needs its facts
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
