/**
 * The chart of accounts Kledg seeds (Plan comptable général, règlement ANC
 * n° 2014-03): the list of accounts of PCG art. 1121-1 as @kledg/law holds
 * it (`PCG_ACCOUNT_LIST`, `PCG_CLASSES`, consolidation of 1 January 2026,
 * for fiscal years opened from 1 January 2025), each account attached to
 * the account of the list it subdivides (`pcgAccount`, art. 1131-1), and
 * the class 8 accounts, which the list does not hold (`pcgSpecialAccounts`).
 *
 * Labels are those of the list, as a chart shows them: typographic
 * apostrophes and dashes made plain, the notes of the text that are not
 * part of the label left out ("(même ventilation que celle du compte
 * 211)"), and the accounts the text names inside a note (36, 38, 608, 672,
 * 772) given the name the note says.
 */

import { PCG_ACCOUNT_LIST, PCG_CLASSES, pcgAccount, pcgSpecialAccounts, vatAccountsFor } from '@kledg/law'
import { chartLabel, currentChartDay } from './pcg-labels'

export { chartLabel } from './pcg-labels'

export interface PCGAccount {
  code: string
  label: string
  parentCode?: string
}

/** "COMPTES DE CAPITAUX" as "Comptes de capitaux". */
const classLabel = (text: string) => chartLabel(text.charAt(0) + text.slice(1).toLowerCase())

/** The day the seeded chart is read for: a fiscal year opened today (`currentChartDay`). */
const CHART_DAY = currentChartDay()

function listAccounts(): PCGAccount[] {
  const classes: PCGAccount[] = [...PCG_CLASSES].map(([digit, label]) => ({ code: String(digit), label: classLabel(label) }))
  const accounts = PCG_ACCOUNT_LIST.map(([code, label]): PCGAccount => {
    const account = pcgAccount(code, CHART_DAY)
    const parentCode = account.applicable && account.parent ? account.parent.number : code.charAt(0)
    return { code, label: chartLabel(label), parentCode }
  })
  return [...classes, ...accounts]
}

/**
 * The class 8 accounts of PCG art. 1231-80, 1231-88 and 1231-89 (@kledg/law
 * `pcgSpecialAccounts`): commitments (80), result pending allocation (88),
 * opening and closing balance (890, 891); each attached to the longest of
 * them it starts with.
 */
function specialAccounts(): PCGAccount[] {
  const law = pcgSpecialAccounts(CHART_DAY)
  if (!law.applicable) throw new Error(`No class 8 accounts of the PCG on ${CHART_DAY}`)
  const refs = [...law.commitments, law.resultPendingAllocation, law.openingBalance, law.closingBalance].filter((r): r is NonNullable<typeof r> => r !== null)
  // LAW-MISSING: the label of class 8 ("Comptes spéciaux") and of account 89 ("Bilan"), PCG art. 1111-1 and 1231-89 (pcgSpecialAccounts gives the accounts, not the class nor 89)
  const groups: PCGAccount[] = [
    { code: '8', label: 'Comptes spéciaux' },
    { code: '89', label: 'Bilan', parentCode: '8' },
  ]
  const codes = [...groups.map((g) => g.code), ...refs.map((r) => r.number)]
  const parentOf = (code: string) => codes.filter((c) => c !== code && code.startsWith(c)).sort((a, b) => b.length - a.length)[0]
  return [...groups, ...refs.map((r) => ({ code: r.number, label: chartLabel(r.label), parentCode: parentOf(r.number) }))]
}

const CLASS_8 = specialAccounts()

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
