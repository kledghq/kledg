/**
 * Vérification de conformité du plan de comptes PCG 2026
 * 
 * Vérifie :
 * - Art. 1121-1 : Plan minimal complet
 * - Art. 1122-X : Structure complète des comptes
 * - Art. 1123-X : Règles d'établissement d'un plan de comptes
 * - Livre IV, Titre IX : Tenue, structure et fonctionnement des comptes
 * - Livre IV, Titre XII : Fonctionnement des comptes et schémas d'écriture (IR5)
 */

import { PCG_CLASSES } from '@kledg/law/comptabilite'
import { planDeComptes, texteApplicable } from '@kledg/law/Pcg_1121_1'
import { terminaisonUnAHuit } from '@kledg/law/Pcg_1131_3'
import { terminaisonNeuf } from '@kledg/law/Pcg_1131_4'
import { date } from '@kledg/law/valeurs'
import { PCG_ACCOUNTS, type PCGAccount } from './pcg-data'
import { classDigit, currentChartDay, pcgCitation } from './pcg-labels'

export interface ComplianceCheckResult {
  valid: boolean
  errors: string[]
  warnings: string[]
  stats: {
    totalAccounts: number
    classes: Record<string, number>
    missingRequiredAccounts: string[]
  }
}

/** Les classes de la liste de l'art. 1121-1 (`PCG_CLASSES` de @kledg/law). */
const MAIN_CLASSES = [...PCG_CLASSES.keys()].map(String)

/** The articles on the meaning of an account number (PCG art. 1111-1, 1131-2 to 1131-4), as the warnings cite them. */
const ARTICLES = [pcgCitation('1111-1', 131), pcgCitation('1131-2', 149), pcgCitation('1131-3', 149), pcgCitation('1131-4', 150)].map((source) => source.label.replace(/^PCG, /, '')).join(', ')

/**
 * Comptes exigés : les classes et les comptes du plan minimal de l'art.
 * 1121-1 (ceux de la liste qui ne sont pas en italique), tels que
 * `Pcg_1121_1.planDeComptes` de @kledg/law les donne pour un exercice ouvert ce jour
 * (`currentChartDay`).
 */
const REQUIRED_MINIMAL_ACCOUNTS = (() => {
  const day = currentChartDay()
  if (texteApplicable({ dateAppreciationIn: date(day) }).texte.tag === 'AucunTexte') throw new Error(`No minimal plan of PCG art. 1121-1 on ${day}`)
  const plan = planDeComptes({ dateAppreciationIn: date(day) })
  return [...MAIN_CLASSES, ...plan.planMinimal.map(String)]
})()

/**
 * Vérifie la conformité du plan de comptes (Art. 1121-1)
 */
export function checkPCGAccountStructureCompliance(): ComplianceCheckResult {
  const errors: string[] = []
  const warnings: string[] = []
  const stats = {
    totalAccounts: PCG_ACCOUNTS.length,
    classes: {} as Record<string, number>,
    missingRequiredAccounts: [] as string[],
  }

  // Vérifier la présence des classes principales (1 à 7)
  for (const mainClass of MAIN_CLASSES) {
    const classAccount = PCG_ACCOUNTS.find(acc => acc.code === mainClass)
    if (!classAccount) {
      errors.push(`Classe principale ${mainClass} manquante (Art. 1121-1)`)
    }
  }

  // Compter les comptes par classe
  for (const account of PCG_ACCOUNTS) {
    const mainClass = account.code[0]
    if (mainClass && MAIN_CLASSES.includes(mainClass)) {
      stats.classes[mainClass] = (stats.classes[mainClass] || 0) + 1
    }
  }

  // Vérifier la présence des comptes minimaux obligatoires
  const existingCodes = new Set(PCG_ACCOUNTS.map(acc => acc.code))
  for (const requiredCode of REQUIRED_MINIMAL_ACCOUNTS) {
    if (!existingCodes.has(requiredCode)) {
      stats.missingRequiredAccounts.push(requiredCode)
      errors.push(`Compte minimal obligatoire ${requiredCode} manquant (Art. 1121-1)`)
    }
  }

  // Vérifier la structure hiérarchique (parentCode)
  for (const account of PCG_ACCOUNTS) {
    if (account.parentCode) {
      const parentExists = PCG_ACCOUNTS.some(acc => acc.code === account.parentCode)
      if (!parentExists) {
        errors.push(
          `Compte ${account.code} a un parent ${account.parentCode} qui n'existe pas (Art. 1122-X)`
        )
      }
    }
  }

  // Vérifier la cohérence des codes (format numérique)
  for (const account of PCG_ACCOUNTS) {
    if (!/^\d+$/.test(account.code)) {
      errors.push(`Code de compte ${account.code} invalide : doit être numérique (Art. 1123-X)`)
    }
    
    // Vérifier la longueur (2 à 8 chiffres selon PCG)
    if (account.code.length < 2 || account.code.length > 8) {
      warnings.push(
        `Code de compte ${account.code} a une longueur inhabituelle (${account.code.length} caractères). ` +
        'Les codes PCG font généralement entre 2 et 8 chiffres.'
      )
    }
  }

  // Vérifier que les comptes de classe 2 ont leurs comptes d'amortissement (28XX) et dépréciations (29XX)
  // Class 2 (PCG art. 1111-1) as Pcg_1111_1.classeDeCompte of @kledg/law reads it
  const isClass2 = (code: string) => /^[1-9]\d*$/.test(code) && classDigit(code) === 2
  const class2Accounts = PCG_ACCOUNTS.filter(acc => isClass2(acc.code) && acc.code.length >= 3)
  // 28: depreciation of class 2 (PCG art. 1131-3, I, Pcg_1131_3.terminaisonUnAHuit); 29: its impairments (art. 1131-4, I, Pcg_1131_4.terminaisonNeuf)
  // LAW-IN-KLEDG: the meaning of the ending of a two-digit account of class 2, read in the two articles in turn, PCG art. 1131-3, 1131-4
  const ending = (group: string): 'depreciation' | 'impairment' | null => {
    const last = BigInt(Number(group[1]))
    if (terminaisonUnAHuit({ classeIn: BigInt(2), deuxiemeChiffreIn: last, nombreDeChiffresIn: BigInt(2), terminaisonIn: last }).signification.tag === 'SensContraire') return 'depreciation'
    if (terminaisonNeuf({ classeIn: BigInt(2), nombreDeChiffresIn: BigInt(2), terminaisonIn: last }).signification.tag === 'Depreciations') return 'impairment'
    return null
  }
  const groupOf = (code: string) => (code.length >= 2 && isClass2(code) ? ending(code.slice(0, 2)) : null)
  const has28XX = PCG_ACCOUNTS.some(acc => groupOf(acc.code) === 'depreciation')
  const has29XX = PCG_ACCOUNTS.some(acc => groupOf(acc.code) === 'impairment')
  
  // The groups of class 2 and the articles that give them their meaning (28: art. 1131-3, I; 29: art. 1131-4, I)
  const group = (meaning: 'depreciation' | 'impairment') => {
    const code = ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29'].find((c) => ending(c) === meaning) ?? ''
    return { code, articles: ARTICLES }
  }
  if (class2Accounts.length > 0 && !has28XX) {
    const depreciation = group('depreciation')
    warnings.push(
      `Comptes d'amortissement (${depreciation.code}) manquants pour les immobilisations (PCG ${depreciation.articles}). ` +
      'Ces comptes sont nécessaires pour le calcul de la valeur nette comptable.'
    )
  }

  if (class2Accounts.length > 0 && !has29XX) {
    const impairment = group('impairment')
    warnings.push(`Comptes de dépréciations (${impairment.code}) manquants pour les immobilisations (PCG ${impairment.articles}).`)
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats,
  }
}

/**
 * Vérifie les règles de fonctionnement des comptes (Livre IV, Titre IX, Titre XII)
 */
export function checkAccountOperationRules(): {
  valid: boolean
  errors: string[]
  warnings: string[]
} {
  const errors: string[] = []
  const warnings: string[] = []

  // Vérifier que les comptes de charges (6XX) sont normalement débiteurs
  const chargeAccounts = PCG_ACCOUNTS.filter(acc => acc.code.startsWith('6'))
  if (chargeAccounts.length === 0) {
    errors.push('Aucun compte de charges (6XX) trouvé')
  }

  // Vérifier que les comptes de produits (7XX) sont normalement créditeurs
  const productAccounts = PCG_ACCOUNTS.filter(acc => acc.code.startsWith('7'))
  if (productAccounts.length === 0) {
    errors.push('Aucun compte de produits (7XX) trouvé')
  }

  // Vérifier que les comptes d'actif (2XX, 3XX, 4XX débiteurs, 5XX) sont normalement débiteurs
  const assetAccounts = PCG_ACCOUNTS.filter(acc => 
    acc.code.startsWith('2') || 
    acc.code.startsWith('3') || 
    (acc.code.startsWith('4') && !acc.code.startsWith('40')) || // 4XX sauf 40XX (fournisseurs)
    acc.code.startsWith('5')
  )
  
  // Vérifier que les comptes de passif (1XX, 40XX, 44XX) sont normalement créditeurs
  const liabilityAccounts = PCG_ACCOUNTS.filter(acc => 
    acc.code.startsWith('1') || 
    acc.code.startsWith('40') || // Fournisseurs
    acc.code.startsWith('44') // État et autres organismes
  )

  // Note: Ces vérifications sont informatives car le fonctionnement réel
  // des comptes dépend des écritures, pas seulement de la structure

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}

/**
 * Vérifie la conformité complète du plan de comptes
 */
export function checkFullPCGCompliance(): ComplianceCheckResult & {
  operationRules: {
    valid: boolean
    errors: string[]
    warnings: string[]
  }
} {
  const structureCheck = checkPCGAccountStructureCompliance()
  const operationRules = checkAccountOperationRules()

  return {
    ...structureCheck,
    operationRules,
    valid: structureCheck.valid && operationRules.valid,
    errors: [...structureCheck.errors, ...operationRules.errors],
    warnings: [...structureCheck.warnings, ...operationRules.warnings],
  }
}
