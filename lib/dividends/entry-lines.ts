/**
 * The lines of the dividend entries (docs/dividendes.md), pure:
 * - the payment of a dividend: debit 457 gross, credit 4422 the
 *   prélèvement forfaitaire non libératoire (CGI art. 117 quater), credit
 *   4423 the prélèvements sociaux and the retenue à la source, credit 512
 *   the net paid;
 * - the payment of a 2777-SD: debit 4422 and 4423, credit 512 with the
 *   total of the form in whole euros, the rounding to 658 or 758.
 * 457 and 512 from @kledg/law (Pcg_1214_45.dividendesAPayer, PCG art. 1214-45;
 * Pcg_1215_51.soldesBancaires, art. 1215-51), the 442 subdivisions from law-missing.ts.
 */

import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import * as Pcg_1215_51 from '@kledg/law/Pcg_1215_51'
import { UNIT } from '@kledg/law/valeurs'
import { listed } from '@/lib/accounting/pcg-labels'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { withholdingAccounts } from './law-missing'
import type { Form2777, PaymentWithholding } from './rules'

const PAYABLE = listed(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)
const BANK = listed(Pcg_1215_51.soldesBancaires({ soldesIn: [] }).compte)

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

/**
 * The lines of the payment of the 2777 of a month, on its due day: 4422 and
 * 4423 debited with what the payments withheld (cents), the bank credited
 * with the total of the form (whole euros), the difference to 658 or 758.
 */
export function form2777EntryLines(form: Pick<Form2777, 'dueDate' | 'withheld' | 'totalCents'>): SettlementLine[] {
  const accounts = withholdingAccounts(form.dueDate)
  const byAccount = new Map<string, SettlementLine>()
  const add = (account: { number: string; label: string }, debitCents: number, creditCents: number) => {
    if (debitCents <= 0 && creditCents <= 0) return
    const line = byAccount.get(account.number) ?? { code: account.number, label: account.label, debitCents: 0, creditCents: 0 }
    line.debitCents += Math.max(debitCents, 0)
    line.creditCents += Math.max(creditCents, 0)
    byAccount.set(account.number, line)
  }
  add(accounts.incomeTax, form.withheld.incomeTaxCents, 0)
  add(accounts.socialLevies, form.withheld.socialCents, 0)
  add(accounts.nonResident, form.withheld.nonResidentCents, 0)
  // The form is in whole euros: what it rounds off is a charge or an income of the month
  const difference = form.withheld.incomeTaxCents + form.withheld.socialCents + form.withheld.nonResidentCents - form.totalCents
  if (difference > 0) add(accounts.roundingIncome, 0, difference)
  else if (difference < 0) add(accounts.roundingCharge, -difference, 0)
  return [...byAccount.values(), { code: BANK.number, label: BANK.label, debitCents: 0, creditCents: form.totalCents }]
}
