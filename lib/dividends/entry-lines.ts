/**
 * The lines of the dividend entries (docs/dividendes.md), pure:
 * - the payment of a dividend: debit 457 gross, credit 4422 the
 *   prélèvement forfaitaire non libératoire (CGI art. 117 quater), credit
 *   4423 the prélèvements sociaux and the retenue à la source, credit 512
 *   the net paid;
 * - the payment of a 2777-SD: debit 4422 and 4423, credit 512.
 * 457 and 512 from @kledg/law (dividendsPayableAccounts, PCG art. 1214-45;
 * bankBalances, art. 1215-51), the 442 subdivisions from law-missing.ts.
 */

import { bankBalances, dividendsPayableAccounts } from '@kledg/law'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { withholdingAccounts } from './law-missing'
import type { Form2777, PaymentWithholding } from './rules'

const PAYABLE = dividendsPayableAccounts({ from: 'result' }).credit
const BANK = bankBalances([]).account

/** The lines of the entry of a payment. */
export function paymentEntryLines(asOf: string, w: Pick<PaymentWithholding, 'regime' | 'incomeTaxCents' | 'socialCents'>, grossCents: number, netCents: number): SettlementLine[] {
  const accounts = withholdingAccounts(asOf)
  const lines: SettlementLine[] = [{ code: PAYABLE.number, label: PAYABLE.label, debitCents: grossCents, creditCents: 0 }]
  const credit = (account: { number: string; label: string }, cents: number) => {
    if (cents <= 0) return
    const same = lines.find((l) => l.code === account.number)
    if (same) same.creditCents += cents
    else lines.push({ code: account.number, label: account.label, debitCents: 0, creditCents: cents })
  }
  credit(w.regime === 'non-resident' ? accounts.nonResident : accounts.incomeTax, w.incomeTaxCents)
  credit(accounts.socialLevies, w.socialCents)
  credit({ number: BANK.number, label: BANK.label }, netCents)
  return lines
}

/** The lines of the payment of the 2777 of a month, on its due day. */
export function form2777EntryLines(form: Pick<Form2777, 'dueDate' | 'lines' | 'totalCents'>): SettlementLine[] {
  const accounts = withholdingAccounts(form.dueDate)
  const byAccount = new Map<string, SettlementLine>()
  const debit = (account: { number: string; label: string }, cents: number) => {
    if (cents <= 0) return
    const line = byAccount.get(account.number) ?? { code: account.number, label: account.label, debitCents: 0, creditCents: 0 }
    line.debitCents += cents
    byAccount.set(account.number, line)
  }
  for (const line of form.lines) {
    if (line.kind === 'pfnl') debit(accounts.incomeTax, line.amountCents)
    else if (line.kind === 'nonResident') debit(accounts.nonResident, line.amountCents)
    else debit(accounts.socialLevies, line.amountCents)
  }
  return [...byAccount.values(), { code: BANK.number, label: BANK.label, debitCents: 0, creditCents: form.totalCents }]
}
