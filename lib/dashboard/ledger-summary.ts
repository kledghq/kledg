/**
 * Indicators of the dashboard computed from the account totals of a fiscal
 * year, in cents. Pure: the same totals feed the income statement and the
 * balance sheet (lib/reports/statements/load.ts, closing entries excluded),
 * so the indicators match them to the cent.
 *
 * Accounts are matched by the prefix of their number (PCG, art. 1121-1: the
 * first digit is the class, the following digits subdivide it).
 */

import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import * as Pcg_1214_40 from '@kledg/law/Pcg_1214_40'
import * as Pcg_1214_41 from '@kledg/law/Pcg_1214_41'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { optional, UNIT } from '@kledg/law/valeurs'
import type { AccountTotals } from '@/lib/reports/statements/allocation'
import { lawAccountCodes } from '@/lib/reports/statements/law-placement'
import { accountClassIn, classAccounts, classDigit, currentChartDay, listedAccount, subdivisionIn } from '@/lib/accounting/pcg-labels'
import { cashAccountPrefixes } from './cash-accounts'

/** Debit minus credit of the accounts whose number starts with one of `prefixes`. */
function debitBalance(accounts: readonly AccountTotals[], prefixes: readonly string[]): number {
  let cents = 0
  for (const a of accounts) {
    if (prefixes.some((p) => a.code.startsWith(p))) cents += a.debitCents - a.creditCents
  }
  return cents
}

const creditBalance = (accounts: readonly AccountTotals[], prefixes: readonly string[]) => -debitBalance(accounts, prefixes)

/** Debit minus credit of the income statement accounts of a class (PCG art. 1111-1: class 6 charges, class 7 produits; @kledg/law Pcg_1111_1.classeDeCompte). */
function classDebitBalance(accounts: readonly AccountTotals[], accountClass: 6 | 7): number {
  let cents = 0
  for (const a of accounts) {
    if (classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(a.code))) === 'Gestion' && classDigit(a.code) === accountClass) cents += a.debitCents - a.creditCents
  }
  return cents
}

function hasMovement(accounts: readonly AccountTotals[], prefixes: readonly string[]): boolean {
  return accounts.some((a) => prefixes.some((p) => a.code.startsWith(p)) && (a.debitCents !== 0 || a.creditCents !== 0))
}

/**
 * Charges by post, class 6 subdivisions 60 to 65 (the posts the dashboard
 * shows, a Kledg choice; PCG, list of accounts:
 * 60 Achats, 61 Services extérieurs, 62 Autres services extérieurs, 63
 * Impôts, taxes et versements assimilés, 64 Charges de personnel, 65 Autres
 * charges de gestion courante), labels from @kledg/law Pcg_1121_1.compteDuPlan through
 * listedAccount, the list in force for a fiscal year opened today.
 */
export const EXPENSE_POSTS: ReadonlyArray<{ code: string; label: string }> = ['60', '61', '62', '63', '64', '65'].map((code) => listedAccount(code))

/** 70 (ventes, PCG art. 1214-41), 411 clients and 401 fournisseurs (art. 1214-40, 1214-41), from @kledg/law. */
const SALES_INVOICE = Pcg_1214_41.factureDeVente({})
const SALES_ACCOUNT = String(SALES_INVOICE.compteDesVentes)
const CUSTOMER_ACCOUNT = String(SALES_INVOICE.compteClient)
const SUPPLIER_ACCOUNT = String(Pcg_1214_40.factureDAchat({ natureIn: Pcg_1214_40.NatureDeLAchat.BiensOuServices(UNIT) }).compteFournisseur)
/** 445 État, taxes sur le chiffre d'affaires: the account above 4455, 4456 and 4457 (PCG art. 1214-44). */
const TURNOVER_TAX_ACCOUNT = (() => {
  const parent = Pcg_1131_1.compteDivisionnaire(subdivisionIn(String(Pcg_1214_44.liquidation({}).compteDeLaTaxeAVerser), currentChartDay()))
  const above = parent.applicable ? optional(parent.compteSubdivise) : null
  if (above === null) throw new Error('PCG art. 1121-1 has no account above 4455')
  return String(above)
})()

/**
 * Marge commerciale as the cerfa 2052 (compte de résultat, régime réel
 * normal) defines it: ventes de marchandises (line FC) minus the cost of the
 * goods sold (line FS achats de marchandises, line FT variation de stock de
 * marchandises). The accounts of those postes are those the income statement
 * layout takes from @kledg/law (Pcg_821_2.posteDuCompte, PCG art. 821-2,
 * through lawAccountCodes): 707 and 7097; 607 and 6037. 608 and 609, which
 * the table names on every purchase line, go as the layout puts them: 6087
 * and 6097 with the marchandises (Kledg choice, default-pcg-config-complete-2026).
 */
const MERCHANDISE_SALES = lawAccountCodes('income-statement', 'complete', { postes: ['VentesDeMarchandises'], except: ['708', '7098'] })
const MERCHANDISE_COST = [...lawAccountCodes('income-statement', 'complete', { postes: ['AchatsDeMarchandises', 'VariationDeStocksDeMarchandises'], except: ['608', '609'] }), '6087', '6097']

export interface LedgerSummary {
  /** Class 7, credit minus debit (PCG art. 821-1: produits). */
  produitsCents: number
  /** Class 6, debit minus credit (PCG art. 821-1: charges). */
  chargesCents: number
  /** Produits minus charges: the result of the income statement. */
  resultatCents: number
  /** Comptes 70 only (ventes de produits fabriqués, prestations de services, marchandises), credit minus debit. */
  chiffreAffairesCents: number
  /** Null when the fiscal year has no merchandise sale or purchase. */
  marge: { ventesCents: number; coutCents: number; margeCents: number } | null
  /**
   * Comptes 445 (État, taxes sur le chiffre d'affaires, PCG art. 1214-44:
   * 4455 à décaisser, 4456 déductible, 4457 collectée), credit minus debit:
   * positive is VAT to pay (TVA collectée above TVA déductible), negative a
   * credit. An estimate: it reads the ledger, not the return. Null without
   * any 445 movement (companies under the franchise en base).
   */
  tvaCents: number | null
  /** Comptes 411 (clients), debit minus credit. */
  creancesClientsCents: number
  /** Comptes 401 (fournisseurs), credit minus debit. */
  dettesFournisseursCents: number
  /** Cash accounts 512 (banks) and 517 (payment providers), debit minus credit. */
  banqueCents: number
  /** Posts 60 to 65 by amount, largest first, and the rest of class 6 (66 to 69). */
  chargesParPoste: Array<{ code: string; label: string; cents: number }>
  autresChargesCents: number
}

/** `fiscalYearStart` (yyyy-mm-dd): the first day of the fiscal year, the day the list of accounts is read on (today by default). */
export function summarizeLedger(accounts: readonly AccountTotals[], fiscalYearStart?: string): LedgerSummary {
  const produitsCents = -classDebitBalance(accounts, 7)
  const chargesCents = classDebitBalance(accounts, 6)
  const ventesCents = creditBalance(accounts, MERCHANDISE_SALES)
  const coutCents = debitBalance(accounts, MERCHANDISE_COST)
  const hasMerchandise = hasMovement(accounts, [...MERCHANDISE_SALES, ...MERCHANDISE_COST])
  const chargesParPoste = EXPENSE_POSTS.map((post) => ({ ...post, cents: debitBalance(accounts, [post.code]) })).sort(
    (a, b) => b.cents - a.cents || a.code.localeCompare(b.code),
  )
  const postsCents = chargesParPoste.reduce((sum, post) => sum + post.cents, 0)
  return {
    produitsCents,
    chargesCents,
    resultatCents: produitsCents - chargesCents,
    chiffreAffairesCents: creditBalance(accounts, [SALES_ACCOUNT]),
    marge: hasMerchandise ? { ventesCents, coutCents, margeCents: ventesCents - coutCents } : null,
    tvaCents: hasMovement(accounts, [TURNOVER_TAX_ACCOUNT]) ? creditBalance(accounts, [TURNOVER_TAX_ACCOUNT]) : null,
    creancesClientsCents: debitBalance(accounts, [CUSTOMER_ACCOUNT]),
    dettesFournisseursCents: creditBalance(accounts, [SUPPLIER_ACCOUNT]),
    banqueCents: debitBalance(accounts, cashAccountPrefixes(fiscalYearStart)),
    chargesParPoste,
    autresChargesCents: chargesCents - postsCents,
  }
}
