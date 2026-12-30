/**
 * The amounts of the declaration of fees (DAS2, CGI art. 240 and 241) of a
 * calendar year, per beneficiary, from the validated entries
 * (docs/das2.md). Pure and client-safe: amounts in cents, days as
 * yyyy-mm-dd.
 *
 * The declaration counts what was paid in the year (BOI-BIC-DECLA-30-70-20
 * § 160), gross with the VAT (§ 170; @kledg/law Cgi_240.declarationHonoraires), by
 * category (§ 380). The books record invoices on the supplier's account
 * (401 with its auxiliary account) and payments on the same account, so:
 *
 * - a billing is an entry with an expense or fixed asset line (class 6 or
 *   2) and a credit on the supplier's account: its amount is what the
 *   supplier is owed (VAT included), and each category its share of the
 *   entry's expense lines (fee accounts of law-missing.ts by the longest
 *   root; the reimbursed costs, 625, only on an invoice that bills fees);
 * - a payment is a debit of the supplier's account in an entry without
 *   expense line (bank, reconciliation); a credit note (debit in a
 *   billing entry) settles invoices without being a payment;
 * - each payment settles the invoices it is lettered with first, then the
 *   oldest open ones (first in, first out). The part of a payment of the
 *   year that settles an invoice counts, split by the invoice's shares, so
 *   a payment for half an invoice of fees declares half its fees;
 * - the opening balance of the supplier at the start of the window (the
 *   at-nouveaux) is an invoice whose categories Kledg does not know: it is
 *   settled first and declares nothing;
 * - a payment left over once every invoice is settled (an advance, an
 *   invoice not in Kledg) declares nothing and is reported;
 * - fees paid straight from the bank, without a supplier account, have no
 *   beneficiary: they are listed apart for the user to book on a supplier.
 */

import type { FeeNature, FeesAccount } from './law-missing'
import { FEE_NATURES } from './law-missing'

export interface FeesLine {
  accountCode: string
  auxiliary: string | null
  auxiliaryLabel: string | null
  debitCents: number
  creditCents: number
  letteringCode: string | null
}

export interface FeesEntry {
  id: string
  date: string
  fiscalYearId: string
  /** Opening entry (journal AN): kept only at the start of the window. */
  opening: boolean
  description: string | null
  lines: FeesLine[]
}

export type NatureAmounts = Record<FeeNature, number>

export interface CountedPayment {
  entryId: string
  date: string
  /** What the payment paid to the supplier. */
  paidCents: number
  /** Its part declared (settling invoices with fees). */
  declaredCents: number
}

export interface BeneficiaryAmounts {
  /** Auxiliary account of the supplier (FEC CompAuxNum). */
  auxiliary: string
  /** Name read on its lines, when the tiers record has none. */
  lineLabel: string | null
  amounts: NatureAmounts
  totalCents: number
  /** Everything paid to the supplier in the year, fees or not. */
  paidInYearCents: number
  /** Paid in the year beyond the invoices in Kledg: not declared. */
  unsettledCents: number
  payments: CountedPayment[]
}

export interface UnidentifiedFee {
  entryId: string
  date: string
  description: string | null
  amounts: NatureAmounts
  totalCents: number
}

export interface FeesPaid {
  beneficiaries: BeneficiaryAmounts[]
  unidentified: UnidentifiedFee[]
}

const SUPPLIER_ROOT = '401'
const isExpense = (code: string) => code.startsWith('6') || code.startsWith('2')
const isSupplier = (l: FeesLine) => l.accountCode.startsWith(SUPPLIER_ROOT) && !!l.auxiliary?.trim()
const zero = (): NatureAmounts => Object.fromEntries(FEE_NATURES.map((n) => [n, 0])) as NatureAmounts
const MAX_PAYMENTS_SHOWN = 50

/** The category of an expense line: the longest fee root it starts with; the reimbursed costs; or null. */
export function natureOf(code: string, accounts: readonly FeesAccount[], allowanceRoots: readonly string[]): FeeNature | 'allowance-candidate' | null {
  const fee = accounts.filter((a) => code.startsWith(a.number)).sort((a, b) => b.number.length - a.number.length)[0]
  if (fee) return fee.nature
  return allowanceRoots.some((r) => code.startsWith(r)) ? 'allowance-candidate' : null
}

/** The amount of each category on the expense lines of an entry (debit less credit), and the whole expense base. */
function expenseParts(entry: FeesEntry, accounts: readonly FeesAccount[], allowanceRoots: readonly string[]): { parts: NatureAmounts; base: number; fees: number } {
  const parts = zero()
  let base = 0
  let allowances = 0
  for (const l of entry.lines) {
    if (!isExpense(l.accountCode)) continue
    const net = l.debitCents - l.creditCents
    base += net
    const nature = natureOf(l.accountCode, accounts, allowanceRoots)
    if (nature === 'allowance-candidate') allowances += net
    else if (nature) parts[nature] += net
  }
  const fees = FEE_NATURES.reduce((sum, n) => sum + parts[n], 0)
  // The reimbursed costs count only on an invoice that bills fees (CGI art. 240, 1 bis)
  if (fees !== 0) parts.allowances += allowances
  return { parts, base, fees }
}

interface Billing {
  date: string
  order: number
  amount: number
  left: number
  /** Share of the amount by category (0 to 1). */
  shares: NatureAmounts
  lettering: Set<string>
}

interface Settlement {
  entryId: string
  date: string
  order: number
  amount: number
  left: number
  cash: boolean
  lettering: string | null
}

interface SupplierBook {
  label: string | null
  billings: Billing[]
  settlements: Settlement[]
}

const letteringKey = (entry: FeesEntry, code: string | null) => (code ? `${entry.fiscalYearId}:${code}` : null)

/**
 * The fees paid in `year` per beneficiary. `entries`: the validated
 * entries of the window (from the start of the exercice before the year,
 * at most), in any order; only the opening entries dated on `windowStart`
 * are read (the later ones restate what the window holds).
 */
export function feesPaid(input: { year: number; windowStart: string; entries: FeesEntry[]; accounts: readonly FeesAccount[]; allowanceRoots: readonly string[] }): FeesPaid {
  const from = `${input.year}-01-01`
  const to = `${input.year}-12-31`
  const inYear = (date: string) => date >= from && date <= to
  const books = new Map<string, SupplierBook>()
  const unidentified: UnidentifiedFee[] = []
  const bookOf = (aux: string, label: string | null) => {
    let book = books.get(aux)
    if (!book) {
      book = { label, billings: [], settlements: [] }
      books.set(aux, book)
    }
    if (!book.label && label) book.label = label
    return book
  }
  const sorted = [...input.entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  let order = 0

  for (const entry of sorted) {
    order++
    if (entry.opening && entry.date !== input.windowStart) continue
    // Net position of each supplier in the entry, and the lettering of its lines
    const suppliers = new Map<string, { net: number; label: string | null; lettering: Set<string> }>()
    for (const l of entry.lines) {
      if (!isSupplier(l)) continue
      const aux = (l.auxiliary as string).trim()
      const s = suppliers.get(aux) ?? { net: 0, label: l.auxiliaryLabel?.trim() || null, lettering: new Set<string>() }
      s.net += l.creditCents - l.debitCents
      const key = letteringKey(entry, l.letteringCode)
      if (key) s.lettering.add(key)
      suppliers.set(aux, s)
    }
    const billing = !entry.opening && entry.lines.some((l) => isExpense(l.accountCode))
    const { parts, base, fees } = billing ? expenseParts(entry, input.accounts, input.allowanceRoots) : { parts: zero(), base: 0, fees: 0 }

    if (billing && suppliers.size === 0) {
      // Fees paid without a supplier account (bank line straight to 6226): no beneficiary
      if (fees !== 0 && inYear(entry.date) && entry.lines.some((l) => l.accountCode.startsWith('5'))) {
        const amounts = zero()
        for (const n of FEE_NATURES) amounts[n] = parts[n]
        unidentified.push({ entryId: entry.id, date: entry.date, description: entry.description, amounts, totalCents: FEE_NATURES.reduce((s, n) => s + amounts[n], 0) })
      }
      continue
    }

    for (const [aux, s] of suppliers) {
      if (s.net === 0) continue
      const book = bookOf(aux, s.label)
      if (s.net > 0) {
        // Owed to the supplier: an invoice (shares of its expense lines), the opening balance or a refund (no share)
        const shares = zero()
        if (billing && base > 0) for (const n of FEE_NATURES) shares[n] = parts[n] / base
        book.billings.push({ date: entry.date, order, amount: s.net, left: s.net, shares, lettering: s.lettering })
      } else {
        // Paid to the supplier: a payment, or a credit note (in a billing entry) or an opening debit, settling without cash
        const lettering = [...s.lettering][0] ?? null
        book.settlements.push({ entryId: entry.id, date: entry.date, order, amount: -s.net, left: -s.net, cash: !billing && !entry.opening, lettering })
      }
    }
  }

  const beneficiaries: BeneficiaryAmounts[] = []
  for (const [aux, book] of books) {
    const raw = zero()
    const declaredBy = new Map<Settlement, number>()
    const apply = (s: Settlement, b: Billing, amount: number) => {
      s.left -= amount
      b.left -= amount
      if (!s.cash || !inYear(s.date)) return
      let declared = 0
      for (const n of FEE_NATURES) {
        raw[n] += amount * b.shares[n]
        declared += amount * b.shares[n]
      }
      declaredBy.set(s, (declaredBy.get(s) ?? 0) + declared)
    }
    const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order
    book.billings.sort(byOrder)
    book.settlements.sort(byOrder)
    // Lettered together first (same exercice, same lettering code)
    for (const s of book.settlements) {
      if (!s.lettering) continue
      for (const b of book.billings) {
        if (s.left <= 0) break
        if (b.left > 0 && b.lettering.has(s.lettering)) apply(s, b, Math.min(s.left, b.left))
      }
    }
    // Then the oldest open invoices
    for (const s of book.settlements) {
      for (const b of book.billings) {
        if (s.left <= 0) break
        if (b.left > 0) apply(s, b, Math.min(s.left, b.left))
      }
    }
    const amounts = zero()
    for (const n of FEE_NATURES) amounts[n] = Math.round(raw[n])
    const totalCents = FEE_NATURES.reduce((s, n) => s + amounts[n], 0)
    const yearPayments = book.settlements.filter((s) => s.cash && inYear(s.date))
    if (totalCents === 0 && yearPayments.length === 0) continue
    // Only suppliers that billed fees at some point are beneficiaries
    if (!book.billings.some((b) => FEE_NATURES.some((n) => b.shares[n] !== 0))) continue
    beneficiaries.push({
      auxiliary: aux,
      lineLabel: book.label,
      amounts,
      totalCents,
      paidInYearCents: yearPayments.reduce((sum, s) => sum + s.amount, 0),
      unsettledCents: yearPayments.reduce((sum, s) => sum + Math.max(0, s.left), 0),
      payments: yearPayments.slice(0, MAX_PAYMENTS_SHOWN).map((s) => ({ entryId: s.entryId, date: s.date, paidCents: s.amount, declaredCents: Math.round(declaredBy.get(s) ?? 0) })),
    })
  }
  beneficiaries.sort((a, b) => b.totalCents - a.totalCents || a.auxiliary.localeCompare(b.auxiliary))
  unidentified.sort((a, b) => a.date.localeCompare(b.date))
  return { beneficiaries, unidentified }
}
