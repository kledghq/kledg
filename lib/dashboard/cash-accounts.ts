import { BANK_ACCOUNT_ROOT } from '@/lib/banking/ledger-code'

/**
 * The ledger accounts counted as cash: 512 "Banques" and 517 "Autres
 * organismes financiers" (PCG, list of accounts, class 5: a payment
 * provider balance, such as Stripe's on 517100). Not 467, a receivable.
 */
export const CASH_ACCOUNT_PREFIXES = [BANK_ACCOUNT_ROOT, '517'] as const

/** 512 or one of its subdivisions (bankBalances, PCG art. 1215-51), or a 517 balance. */
export const isCashAccount = (code: string) => CASH_ACCOUNT_PREFIXES.some((prefix) => code.startsWith(prefix))
