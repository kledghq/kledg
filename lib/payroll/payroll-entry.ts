/**
 * Lines of the payroll entry of a month, from its payslips (docs/paie.md):
 *
 * - debit 6411 "Salaires, appointements": the gross pay less the benefits
 *   in kind (their cost is already in the expense account of the thing
 *   provided: they are in the gross only for the contributions and tax);
 * - debit the charge account of each employer line (6451 URSSAF, 6452
 *   prévoyance, 6453 retraite complémentaire, 6454 assurance chômage, 6331
 *   versement mobilité, 6333 formation and apprentissage), the general
 *   reduction netted on 6451 and 6453;
 * - debit 6414 "Indemnités et avantages divers" for the sums paid outside the
 *   gross (transport passes, the excluded part of an indemnity of rupture,
 *   the intéressement), and 4246 "Réserve spéciale de participation" for the
 *   participation paid out of the reserve;
 * - credit 421 "Personnel, rémunérations dues": the net pay;
 * - credit 425 "Personnel, avances et acomptes": the advance paid during
 *   the month, now deducted;
 * - credit 431 "Sécurité sociale" (everything the URSSAF collects), 437
 *   "Autres organismes sociaux" (AGIRC-ARRCO, prévoyance), 4421
 *   "Prélèvements à la source": employee and employer parts together;
 * - credit 4425 (lib/invoices/non-resident-withholding.ts) instead of 4421
 *   for the withholding of CGI art. 182 A of an employee domiciled abroad,
 *   paid with the 2494-SD like the other withholdings on non-residents.
 *
 * Accounts of the PCG list of accounts (art. 932-1). Pure: it balances by
 * construction (gross = net + employee parts + withholding + benefits in
 * kind + advance), which the test
 * checks in cents.
 */

import type { SettlementLine } from '@/lib/vat-returns/settlement'
import type { Collector, ExemptItem, PayslipLine, WithholdingKind } from './compute-payslip'
import { NON_RESIDENT_WITHHOLDING_ACCOUNT } from '@/lib/invoices/non-resident-withholding'

export interface PayslipTotals {
  grossCents: number
  netPayCents: number
  withholdingCents: number
  benefitsInKindCents: number
  advanceCents: number
  /** The withholding of an employee domiciled abroad (CGI art. 182 A) goes to 4425, like the other withholdings on non-residents, not 4421. Default 'pas'. */
  withholdingKind?: WithholdingKind
  lines: Pick<PayslipLine, 'employeeCents' | 'employerCents' | 'collector' | 'chargeAccount'>[]
  /** Sums paid outside the gross, each on its account (6414, 4246 for the participation). Default none. */
  exemptItems?: Pick<ExemptItem, 'account' | 'amountCents'>[]
}

const LABELS: Record<string, string> = {
  '6411': 'Salaires, appointements',
  '6414': 'Indemnités et avantages divers',
  '4246': 'Réserve spéciale de participation',
  '6451': 'Cotisations à l’Urssaf',
  '6452': 'Cotisations aux mutuelles',
  '6453': 'Cotisations aux caisses de retraites',
  '6454': 'Cotisations à Pôle emploi',
  '6331': 'Versement de transport',
  '6333': 'Contribution unique des employeurs à la formation professionnelle',
  '421': 'Personnel - Rémunérations dues',
  '425': 'Personnel - Avances et acomptes',
  '431': 'Sécurité sociale',
  '437': 'Autres organismes sociaux',
  '4421': 'Prélèvements à la source (Impôt sur le revenu)',
  [NON_RESIDENT_WITHHOLDING_ACCOUNT.root]: NON_RESIDENT_WITHHOLDING_ACCOUNT.label,
}

const PAYABLE: Record<Collector, string> = { urssaf: '431', retraite: '437', prevoyance: '437', sante: '437', etat: '4421' }

/** Debit minus credit by account, then one line per account on its side; empty accounts dropped. */
export function payrollEntryLines(payslips: PayslipTotals[]): SettlementLine[] {
  const net = new Map<string, number>()
  const move = (code: string, cents: number) => net.set(code, (net.get(code) ?? 0) + cents)
  for (const p of payslips) {
    move('6411', p.grossCents - p.benefitsInKindCents)
    move('421', -p.netPayCents)
    for (const item of p.exemptItems ?? []) move(item.account, item.amountCents)
    if (p.advanceCents) move('425', -p.advanceCents)
    if (p.withholdingCents) move(p.withholdingKind === 'non-resident' ? NON_RESIDENT_WITHHOLDING_ACCOUNT.root : PAYABLE.etat, -p.withholdingCents)
    for (const l of p.lines) {
      if (l.employerCents) {
        move(l.chargeAccount, l.employerCents)
        move(PAYABLE[l.collector], -l.employerCents)
      }
      if (l.employeeCents) move(PAYABLE[l.collector], -l.employeeCents)
    }
  }
  const order = (code: string) => (code.startsWith('6') ? 0 : 1)
  return [...net.entries()]
    .filter(([, cents]) => cents !== 0)
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([code, cents]) => ({ code, label: LABELS[code] ?? code, debitCents: cents > 0 ? cents : 0, creditCents: cents < 0 ? -cents : 0 }))
}
