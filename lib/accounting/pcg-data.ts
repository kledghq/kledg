/**
 * The chart of accounts Kledg seeds (Plan comptable général, règlement ANC
 * n° 2014-03): the list of accounts of PCG art. 1121-1 as @kledg/law holds
 * it (`PCG_ACCOUNT_LIST`, `PCG_CLASSES`, consolidation of 1 January 2026,
 * for fiscal years opened from 1 January 2025), each account attached to
 * the account of the list it subdivides (`pcgAccount`, art. 1131-1), and
 * the class 8 accounts, which the list does not hold.
 *
 * Labels are those of the list, as a chart shows them: typographic
 * apostrophes and dashes made plain, the notes of the text that are not
 * part of the label left out ("(même ventilation que celle du compte
 * 211)"), and the accounts the text names inside a note (36, 38, 608, 672,
 * 772) given the name the note says.
 */

import { PCG_ACCOUNT_LIST, PCG_CLASSES, pcgAccount, vatAccountsFor } from '@kledg/law'
import { chartLabel, PCG_LIST_FROM } from './pcg-labels'

export { chartLabel } from './pcg-labels'

export interface PCGAccount {
  code: string
  label: string
  parentCode?: string
}

/** "COMPTES DE CAPITAUX" as "Comptes de capitaux". */
const classLabel = (text: string) => chartLabel(text.charAt(0) + text.slice(1).toLowerCase())

function listAccounts(): PCGAccount[] {
  const classes: PCGAccount[] = [...PCG_CLASSES].map(([digit, label]) => ({ code: String(digit), label: classLabel(label) }))
  const accounts = PCG_ACCOUNT_LIST.map(([code, label]): PCGAccount => {
    const account = pcgAccount(code, PCG_LIST_FROM)
    const parentCode = account.applicable && account.parent ? account.parent.number : code.charAt(0)
    return { code, label: chartLabel(label), parentCode }
  })
  return [...classes, ...accounts]
}

// LAW-MISSING: the class 8 accounts (80 engagements, 88 résultat en instance d'affectation, 89 bilan), PCG art. 1231-80, 1231-88 and 1231-89
const CLASS_8: PCGAccount[] = [
  { code: '8', label: 'Comptes spéciaux' },
  { code: '80', label: 'Engagements hors bilan', parentCode: '8' },
  { code: '801', label: 'Engagements donnés par l\'entité', parentCode: '80' },
  { code: '8011', label: 'Avals, cautions, garanties', parentCode: '801' },
  { code: '8014', label: 'Effets circulant sous l\'endos de l\'entité', parentCode: '801' },
  { code: '8016', label: 'Redevances crédit-bail restant à courir', parentCode: '801' },
  { code: '80161', label: 'Crédit-bail mobilier', parentCode: '8016' },
  { code: '80165', label: 'Crédit-bail immobilier', parentCode: '8016' },
  { code: '8018', label: 'Autres engagements donnés', parentCode: '801' },
  { code: '802', label: 'Engagements reçus par l\'entité', parentCode: '80' },
  { code: '8021', label: 'Avals, cautions, garanties reçues', parentCode: '802' },
  { code: '8024', label: 'Créances escomptées non échues', parentCode: '802' },
  { code: '8026', label: 'Engagements reçus pour utilisation en crédit-bail', parentCode: '802' },
  { code: '80261', label: 'Crédit-bail mobilier reçu', parentCode: '8026' },
  { code: '80265', label: 'Crédit-bail immobilier reçu', parentCode: '8026' },
  { code: '8028', label: 'Autres engagements reçus', parentCode: '802' },
  { code: '809', label: 'Contrepartie des engagements', parentCode: '80' },
  { code: '8091', label: 'Contrepartie de 801 (engagements donnés)', parentCode: '809' },
  { code: '8092', label: 'Contrepartie de 802 (engagements reçus)', parentCode: '809' },
  { code: '88', label: 'Résultats en instance d\'affectation', parentCode: '8' },
  { code: '89', label: 'Bilan', parentCode: '8' },
  { code: '890', label: 'Bilan d\'ouverture', parentCode: '89' },
  { code: '891', label: 'Bilan de clôture', parentCode: '89' },
]

/** The accounts Kledg seeds: the list of PCG art. 1121-1 (@kledg/law) and class 8. */
export const PCG_ACCOUNTS: PCGAccount[] = [...listAccounts(), ...CLASS_8]

/**
 * Detailed accounts (more than 4 digits) that Kledg posts to itself, so every
 * chart has them even without the optional accounts: deductible VAT on fixed
 * assets and on other goods and services, collected VAT (invoices and expense
 * reports, lib/invoices/posting-plan.ts, lib/expense-reports): 44562, 44566
 * and 44571, the subdivisions `vatAccountsFor` of @kledg/law names (PCG art.
 * 1214-44 and list of accounts).
 */
export const KLEDG_POSTING_ACCOUNTS: readonly string[] = (['deductibleFixedAssets', 'deductibleGoodsAndServices', 'collected'] as const).map(
  (kind) => vatAccountsFor(kind).subdivision?.number as string,
)

/** Class 8 and accounts of more than 4 digits are optional in a chart, except KLEDG_POSTING_ACCOUNTS. */
export function isOptionalPcgAccount(code: string): boolean {
  if (KLEDG_POSTING_ACCOUNTS.includes(code)) return false
  return code.startsWith('8') || code.length > 4
}
