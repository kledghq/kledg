/**
 * The ledger accounts counted as cash: 512 "Banques" and 517 "Autres
 * organismes financiers" (PCG, list of accounts, class 5: a payment
 * provider balance, such as Stripe's on 517100). Not 467, a receivable.
 */
export const CASH_ACCOUNT_PREFIXES = ['512', '517'] as const

export const isCashAccount = (code: string) => CASH_ACCOUNT_PREFIXES.some((prefix) => code.startsWith(prefix))
