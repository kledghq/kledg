/**
 * The double-entry check of an entry (PCG art. 1031-1): debits equal
 * credits, on two lines at least. The rule is `entryIsBalanced` of
 * @kledg/law. The law takes amounts as JavaScript numbers, up to 2^53 cents;
 * lines of Decimal(15, 2) can add up past it, and then the exact sums
 * compare the sides (the same rule, read in BigInt). Pure: usable on the
 * client.
 */

import { entryIsBalanced } from '@kledg/law'

export interface EntryBalanceLine {
  debitCents: number
  creditCents: number
}

export interface EntryBalanceCheck {
  /** Two lines at least ("les différents comptes affectés"). */
  atLeastTwoLines: boolean
  totalDebitCents: bigint
  totalCreditCents: bigint
  /** Debits equal credits to the cent (whatever the number of lines). */
  sidesEqual: boolean
}

const SAFE = BigInt(Number.MAX_SAFE_INTEGER)

export function entryBalance(lines: EntryBalanceLine[]): EntryBalanceCheck {
  let debit = BigInt(0)
  let credit = BigInt(0)
  for (const line of lines) {
    debit += BigInt(line.debitCents)
    credit += BigInt(line.creditCents)
  }
  const safeLines = lines.every((l) => Math.abs(l.debitCents) <= Number.MAX_SAFE_INTEGER && Math.abs(l.creditCents) <= Number.MAX_SAFE_INTEGER)
  const abs = (n: bigint) => (n < BigInt(0) ? -n : n)
  if (safeLines && abs(debit) <= SAFE && abs(credit) <= SAFE) {
    const law = entryIsBalanced(lines)
    return {
      atLeastTwoLines: law.atLeastTwoLines,
      totalDebitCents: BigInt(law.totalDebitCents),
      totalCreditCents: BigInt(law.totalCreditCents),
      sidesEqual: law.totalDebitCents === law.totalCreditCents,
    }
  }
  return { atLeastTwoLines: lines.length >= 2, totalDebitCents: debit, totalCreditCents: credit, sidesEqual: debit === credit }
}
