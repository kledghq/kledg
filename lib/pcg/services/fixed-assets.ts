/**
 * Service pour la gestion des immobilisations avec validations PCG intégrées
 * 
 * Implémente les règles PCG 2026 Art. 211-6, 213-1 à 213-9, 214-1 à 214-19
 */

import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import * as Pcg_214_4 from '@kledg/law/Pcg_214_4'
import { cents, money, optional, UNIT } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { toCents } from '@/lib/utils/money'
import { logger } from '@/lib/logger'
import { acquisitionArticle, validateAcquisitionCost, type AcquisitionType, type ExchangeFactsInput } from '../assets/initial-valuation'
import { validateDepreciationPlan } from '../assets/depreciation'
import { ValidationError } from '@/lib/accounting/errors'
import { decliningCoefficientWarning, planDurationYears } from '@/lib/fixed-assets/depreciation-plan'
import { calendarDayOf, toIsoDateUtc } from '@/lib/utils/date'

export interface PCGWarning {
  code: string
  message: string
  severity: 'info' | 'warning' | 'error'
  article?: string
}

export interface ServiceResult<T> {
  data: T
  warnings: PCGWarning[]
}

export interface CreateFixedAssetData {
  companyId: string
  label: string
  comment?: string
  acquisitionDate: Date
  acquisitionValue: number
  amortizableAmount?: number
  disposalDate?: Date
  depreciationRate?: number
  depreciationDuration?: number
  depreciationMethod: 'linear' | 'declining'
  decliningCoefficient?: number
  depreciationStartDate: Date
  assetAccountId: string
  depreciationAccountId: string
  expenseAccountId: string
  isFullyPaid?: boolean
  /**
   * How the asset entered the books, which decides the article its entry
   * value is checked under:
   * - `purchase`: acquired for a price, acquisition cost (PCG art. 213-1);
   * - `production`: produced by the entity, production cost (art. 213-1);
   * - `gift`: received free of charge, market value (art. 213-1);
   * - `exchange`: market value, unless the exchange has no commercial
   *   substance (art. 213-3);
   * - `contribution`: contribution in kind, value of the traité d'apport
   *   (art. 213-2).
   * Optional: the asset register (model FixedAsset) holds no entry mode, so
   * a caller that does not know it leaves the argument out and the asset is
   * checked as a `purchase`. A caller that knows it passes it, and the
   * warnings then cite the article of that mode.
   */
  acquisitionType?: AcquisitionType
  /**
   * The facts PCG art. 213-3 values an exchange by (commercial substance,
   * reliable market value, market value received, carrying amount given),
   * for an `exchange` and for isolated assets contributed
   * (`isolatedAssets`, art. 213-2). Absent: the value entered is checked
   * as positive only, with a reminder of art. 213-3.
   */
  isolatedAssets?: boolean
  exchange?: ExchangeFactsInput
}

/**
 * Créer une immobilisation avec validation PCG
 */
export async function createFixedAssetWithPCGValidation(
  data: CreateFixedAssetData,
  client: Pick<typeof prisma, 'account'> = prisma,
): Promise<ServiceResult<{ id: string; warnings: PCGWarning[] }>> {
  const warnings: PCGWarning[] = []

  // Valider la valeur d'entrée selon le mode d'entrée (Art. 213-1 à 213-3)
  const acquisitionType: AcquisitionType = data.acquisitionType ?? 'purchase'
  const entryArticle = acquisitionArticle(acquisitionType, { isolatedAssets: data.isolatedAssets })
  const costValidation = validateAcquisitionCost({
    id: 'temp',
    assetId: 'temp',
    acquisitionType,
    purchasePrice: data.acquisitionValue,
    additionalCosts: 0, // À améliorer si on a les coûts additionnels
    totalCost: data.acquisitionValue,
    isolatedAssets: data.isolatedAssets,
    exchange: data.exchange,
  })

  if (!costValidation.valid) {
    throw new ValidationError(`Validation coût d'acquisition échouée : ${costValidation.errors.join(', ')}`)
  }

  costValidation.warnings.forEach(w => {
    warnings.push({
      code: `PCG-${entryArticle}`,
      message: w,
      severity: 'warning',
      article: entryArticle,
    })
  })

  // Vérifier la cohérence entre montant amortissable et valeur d'acquisition
  const amortizableAmount = data.amortizableAmount || data.acquisitionValue
  // At most the gross value: Pcg_214_4.montantAmortissable of @kledg/law with no residual value (PCG art. 214-4)
  const grossCents = toCents(data.acquisitionValue) ?? 0
  const ceiling = cents(Pcg_214_4.montantAmortissable({ valeurBruteIn: money(grossCents, 'grossCents'), valeurResiduelleIn: money(0), residuelleSignificativeEtMesurableIn: false }).montant)
  if ((toCents(amortizableAmount) ?? 0) > ceiling) {
    warnings.push({
      code: 'PCG-214-4',
      message: `Le montant amortissable (${amortizableAmount}) est supérieur à la valeur d'acquisition (${data.acquisitionValue}). Vérifier la cohérence (Art. 214-4).`,
      severity: 'warning',
      article: '214-4',
    })
  }

  // Valider le plan d'amortissement selon Art. 214-1
  if (data.depreciationRate || data.depreciationDuration) {
    // Construire un plan d'amortissement temporaire pour la validation
    const tempPlan = {
      id: 'temp',
      assetId: 'temp',
      method: data.depreciationMethod as 'linear' | 'declining' | 'units-of-production',
      usefulLife: data.depreciationDuration || 0,
      usefulLifeUnlimited: !data.depreciationDuration,
      residualValue: Math.max(0, data.acquisitionValue - amortizableAmount),
      acquisitionCost: data.acquisitionValue,
      startDate: data.depreciationStartDate,
    }
    
    const depreciationValidation = validateDepreciationPlan(tempPlan)

    if (!depreciationValidation.valid) {
      throw new ValidationError(`Validation plan d'amortissement échouée : ${depreciationValidation.errors.join(', ')}`)
    }

    depreciationValidation.warnings.forEach(w => {
      warnings.push({
        code: 'PCG-214-1',
        message: w,
        severity: 'warning',
        article: '214-1',
      })
    })
  }

  // Declining method: without a coefficient the plan applies the legal one of the duration; another one is flagged (CGI art. 39 A, 1)
  if (data.depreciationMethod === 'declining') {
    const message = decliningCoefficientWarning(planDurationYears(data.depreciationDuration, data.depreciationRate), data.decliningCoefficient, calendarDayOf(data.acquisitionDate) ?? toIsoDateUtc(data.acquisitionDate))
    if (message) warnings.push({ code: 'CGI-39-A', message, severity: 'warning', article: 'CGI 39 A' })
  }

  // Avertissement si date de début d'amortissement avant date d'acquisition
  if (data.depreciationStartDate < data.acquisitionDate) {
    warnings.push({
      code: 'PCG-214-1',
      message: 'La date de début d\'amortissement est antérieure à la date d\'acquisition. Vérifier la cohérence (Art. 214-1).',
      severity: 'warning',
      article: '214-1',
    })
  }

  // Vérifier que les comptes sont corrects
  const assetAccount = await client.account.findUnique({
    where: { id: data.assetAccountId },
    select: { code: true, label: true },
  })

  if (assetAccount && !assetAccount.code.startsWith('2')) {
    warnings.push({
      code: 'PCG-211-6',
      message: `Le compte d'actif sélectionné (${assetAccount.code}) ne commence pas par 2. Vérifier qu'il s'agit bien d'un compte d'immobilisation (Art. 211-6).`,
      severity: 'warning',
      article: '211-6',
    })
  }

  const depreciationAccount = await client.account.findUnique({
    where: { id: data.depreciationAccountId },
    select: { code: true, label: true },
  })

  // Depreciation of a fixed asset: credit 28, debit 681 (Pcg_1221_68.dotation of @kledg/law, PCG art. 1212-28, 1221-68)
  const allowance = Pcg_1221_68.dotation({ elementIn: Pcg_1221_68.Element.Amortissement(UNIT), rubriqueIn: Pcg_1212_28.Rubrique.Exploitation(UNIT) })
  const credited = optional(allowance.compteCredite)
  if (credited === null) throw new Error('@kledg/law gives no depreciation account')
  const depreciationRoot = String(credited)
  if (depreciationAccount && !depreciationAccount.code.startsWith(depreciationRoot)) {
    warnings.push({
      code: 'PCG-214-1',
      message: `Le compte d'amortissement sélectionné (${depreciationAccount.code}) ne commence pas par ${depreciationRoot}. Vérifier qu'il s'agit bien d'un compte d'amortissement (Art. 214-1).`,
      severity: 'warning',
      article: '214-1',
    })
  }

  const expenseAccount = await client.account.findUnique({
    where: { id: data.expenseAccountId },
    select: { code: true, label: true },
  })

  if (expenseAccount && !expenseAccount.code.startsWith(String(allowance.compteDebite))) {
    warnings.push({
      code: 'PCG-214-1',
      message: `Le compte de charge d'amortissement sélectionné (${expenseAccount.code}) ne commence pas par ${String(allowance.compteDebite)}. Vérifier qu'il s'agit bien d'un compte de dotation aux amortissements (Art. 214-1).`,
      severity: 'warning',
      article: '214-1',
    })
  }

  // Créer l'immobilisation (la création réelle se fait dans la route API)
  // On retourne juste les avertissements pour que la route API les utilise

  logger.info(`Immobilisation validée avec ${warnings.length} avertissement(s) PCG`, {
    companyId: data.companyId,
    label: data.label,
    acquisitionValue: data.acquisitionValue,
  })

  return {
    data: {
      id: 'temp-id', // L'ID réel sera créé par la route API
      warnings,
    },
    warnings,
  }
}

/**
 * Valider une immobilisation avant création (pour utilisation dans route API)
 */
export async function validateFixedAssetBeforeCreation(
  data: CreateFixedAssetData,
  client: Pick<typeof prisma, 'account'> = prisma,
): Promise<{ valid: boolean; warnings: PCGWarning[]; errors: string[] }> {
  const errors: string[] = []
  const warnings: PCGWarning[] = []

  try {
    const result = await createFixedAssetWithPCGValidation(data, client)
    return {
      valid: true,
      warnings: result.warnings,
      errors: [],
    }
  } catch (error) {
    return {
      valid: false,
      warnings: [],
      errors: [error instanceof Error ? error.message : 'Erreur de validation'],
    }
  }
}
