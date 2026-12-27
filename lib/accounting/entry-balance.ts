/**
 * The double-entry check of an entry (PCG art. 1031-1): debits equal
 * credits, on two lines at least. The rule is `Pcg_1031_1.ecriture` of
 * @kledg/law, read from amounts as JavaScript numbers, up to 2^53 cents.
 * Lines of Decimal(15, 2) can add up past it: such an entry is not checked
 * (`tooLarge`, a product limit Kledg refuses), its sums are only shown.
 * Pure: usable on the client.
 */

import * as Pcg_1031_1 from '@kledg/law/Pcg_1031_1'
import { money } from '@kledg/law/valeurs'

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

/** The entry as `Pcg_1031_1.ecriture` reads it (PCG art. 1031-1). */
const ecritureOf = (lines: EntryBalanceLine[]) =>
  Pcg_1031_1.ecriture({ lignesIn: lines.map((l, i) => ({ debit: money(l.debitCents, `lines[${i}].debitCents`), credit: money(l.creditCents, `lines[${i}].creditCents`) })) })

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
    const law = ecritureOf(lines)
    // With one more empty line, `equilibree` is "debits equal credits with some amount" and `sansMontant` the all-zero entry
    const sides = ecritureOf([...lines, EMPTY_LINE])
    return { atLeastTwoLines: law.auMoinsDeuxLignes, totalDebitCents: debit, totalCreditCents: credit, sidesEqual: sides.equilibree || sides.sansMontant, tooLarge: false }
  }
  // The number of lines is still the law's: each amount read by its sign only
  const count = ecritureOf(lines.map((l) => ({ debitCents: Math.sign(l.debitCents), creditCents: Math.sign(l.creditCents) })))
  return { atLeastTwoLines: count.auMoinsDeuxLignes, totalDebitCents: debit, totalCreditCents: credit, sidesEqual: false, tooLarge: true }
}
