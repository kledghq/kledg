import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import * as Pcg_1215_51 from '@kledg/law/Pcg_1215_51'
import { optional } from '@kledg/law/valeurs'
import { subdivisionIn } from '@/lib/accounting/pcg-labels'

/** 512 Banques, the account whose subdivisions hold the bank accounts (PCG art. 1215-51). */
export const BANK_ACCOUNT_ROOT = String(Pcg_1215_51.soldesBancaires({ soldesIn: [] }).compte)

/** Whether an account is a subdivision of 512 opened for a bank account (5121, 512000...; not 512 itself), PCG art. 1215-51 (@kledg/law Pcg_1215_51.compteBancaire, read with the first digits of the number). */
export const isBankLedgerAccount = (code: string): boolean =>
  /^\d+$/.test(code) && Pcg_1215_51.compteBancaire({ debutsDuNumeroIn: Array.from({ length: code.length - 1 }, (_, i) => BigInt(code.slice(0, code.length - 1 - i))) }).subdivisionDe512

/** First day of the list of accounts of PCG art. 1121-1 that Kledg reads (the list is dated; ANC 2022-06). */
const PCG_LIST_DAY = '2025-01-01'

/**
 * Subdivision of 512 for accounts in a foreign currency: "Comptes en devises"
 * in the list of PCG art. 1121-1 (5124), checked by @kledg/law (Pcg_1131_1.compteDivisionnaire).
 */
const FOREIGN_CURRENCY_ACCOUNT = (() => {
  const account = Pcg_1131_1.compteDivisionnaire(subdivisionIn('5124', PCG_LIST_DAY))
  if (!account.applicable || !account.dansLaListe || String(optional(account.compteSubdivise)) !== BANK_ACCOUNT_ROOT) throw new Error('PCG art. 1121-1 has no 5124 under 512')
  return '5124'
})()

/**
 * The 512 account a bank account receives when a sync creates it, so a
 * company with one fitting bank ledger account never sees "Non associé":
 * - a euro account gets the company's default bank account
 *   (defaultBankAccountCode) when it exists, else its only detailed 512
 *   account that is not a currency account (PCG: 5121 "Comptes en euros",
 *   5124 "Comptes en devises"; the parent 512 holds no entry);
 * - an account in another currency gets the only 5124 account;
 * - else null: with several candidates the choice stays explicit, on the
 *   Banque page.
 * Pure; `codes` are the 512 accounts of the company's current fiscal year.
 */
export function pickLedgerCodeForBankAccount(codes: string[], defaultCode: string | null, currency: string): string | null {
  const detailed = codes.filter((code) => code.length > BANK_ACCOUNT_ROOT.length)
  if (currency.toUpperCase() !== 'EUR') {
    const foreign = detailed.filter((code) => code.startsWith(FOREIGN_CURRENCY_ACCOUNT))
    return foreign.length === 1 ? foreign[0] : null
  }
  if (defaultCode && codes.includes(defaultCode)) return defaultCode
  const euro = detailed.filter((code) => !code.startsWith(FOREIGN_CURRENCY_ACCOUNT))
  return euro.length === 1 ? euro[0] : null
}
