/**
 * The double-entry check of an entry (PCG art. 1031-1): debits equal
 * credits, on two lines at least. The rule is `entryIsBalanced` of
 * @kledg/law, which takes amounts as JavaScript numbers, up to 2^53 cents.
 * Lines of Decimal(15, 2) can add up past it: such an entry is not checked
 * (`tooLarge`, a product limit Kledg refuses), its sums are only shown.
 * Pure: usable on the client.
 */

import { entryIsBalanced } from '@kledg/law'

export interface EntryBalanceLine {
  debitCents: number
  creditCents: number
}

export interface EntryBalanceCheck {
  /** Two lines at least ("les différents comptes affectés"). */
  atLeastTwoLines: boolean
  /** Sums of the sides, exact (BigInt) for the messages. */
  totalDebitCents: bigint
  totalCreditCents: bigint
  /** Debits equal credits to the cent (whatever the number of lines); false when `tooLarge`. */
  sidesEqual: boolean
  /** A line or a side past 2^53 cents: the law cannot read it, the entry is refused as too large. */
  tooLarge: boolean
}

const SAFE = BigInt(Number.MAX_SAFE_INTEGER)
/** A line without amount: added to read "debits equal credits" from `balanced` whatever the number of lines. */
const EMPTY_LINE: EntryBalanceLine = { debitCents: 0, creditCents: 0 }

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
    // With one more empty line, `balanced` is "debits equal credits with some amount" and `noAmount` the all-zero entry
    const sides = entryIsBalanced([...lines, EMPTY_LINE])
    return { atLeastTwoLines: law.atLeastTwoLines, totalDebitCents: debit, totalCreditCents: credit, sidesEqual: sides.balanced || sides.noAmount, tooLarge: false }
  }
  // The number of lines is still the law's: each amount read by its sign only
  const count = entryIsBalanced(lines.map((l) => ({ debitCents: Math.sign(l.debitCents), creditCents: Math.sign(l.creditCents) })))
  return { atLeastTwoLines: count.atLeastTwoLines, totalDebitCents: debit, totalCreditCents: credit, sidesEqual: false, tooLarge: true }
}
