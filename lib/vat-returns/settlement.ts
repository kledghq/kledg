/**
 * The settlement entry of a VAT return ("écriture de liquidation"), on plain
 * values: it clears the VAT accounts of the period and books what the
 * return declares, PCG art. 1214-44 (4455 "Taxes sur le chiffre d'affaires à
 * décaisser", 44567 "Crédit de TVA à reporter"):
 * - debit of the collected VAT (4457x except 44574) and of the
 *   self-assessed VAT (4452 and the sub-accounts of 4457 of
 *   lib/invoices/self-assessed-accounts.ts) of the period, credit of the deductible VAT
 *   (44562, 44566, 44563) of the period, each account by its own net
 *   movement, so the period's accounts end at zero;
 * - credit of 44567 by the credit carried forward the return uses (CA3
 *   line 22, CA12 line 24), and, on a CA12, credit of 44581 by the
 *   acomptes paid (line 30);
 * - the result: credit of 44551 "TVA à décaisser" by the amount due on the
 *   form (CA3 line 28, CA12 line 33), or debit of 44567 by the credit to
 *   carry (CA3 line 27, CA12 line 35);
 * - on a CA3 whose credit is partly or wholly refunded (#173): debit of
 *   44583 "Remboursement de taxes sur le chiffre d'affaires demandé" (PCG
 *   art. 1214-44 and list of accounts art. 1121-1) by the refund requested on
 *   form 3519 (line 26), only the rest (line 27 = line 25 - line 26, notice
 *   3310-NOT-CA3-SD n° 50449#29) on 44567: a credit whose refund is
 *   requested can no longer be carried (CGI ann. II art. 242-0 E,
 *   BOI-TVA-DED-50-20-10 § 80). The refund received later clears 44583;
 * - the form rounds every line to the euro: the difference with the books
 *   goes to 658 "Pénalités et autres charges" or 758 "Indemnités et autres
 *   produits" (PCG 2025 accounts of other operating charges and income).
 * Other lines the user types or fills by hand (taxes assimilées, energy
 * excise, regularisations of earlier returns) are not in the VAT accounts
 * of the period and not in this entry: the amount due is the VAT before
 * the excise credit imputed (CA3 line TD, CA12 line 33), and the credit a
 * group member transfers to the head of its group (CA3 line AA, CGI art.
 * 1693 ter) stays on 44567 until the user books it on the group's account. Pure; settle-vat-return.service.ts books it as a draft.
 */

import type { VatPeriod } from './periods'
import { isCollectedCode, isDeductibleFixedAssetsCode, isDeductibleOtherCode, VAT_RETURN_ACCOUNTS } from './classify'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { UNIT } from '@kledg/law/valeurs'
import { pickRootAccount } from '@/lib/accounting/root-account'
import { chartAccount, listed, listedAccount, listedOrNull, type ChartAccountRef } from '@/lib/accounting/pcg-labels'
import { FORMER_SELF_ASSESSED_ACCOUNTS, isSelfAssessedDueCode, SELF_ASSESSED_DUE_ACCOUNTS } from '@/lib/invoices/self-assessed-accounts'

export interface SettlementLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
}

export interface SettlementInput {
  period: Pick<VatPeriod, 'id' | 'form' | 'label'>
  /** Net movements of the period by account code (debit minus credit), settlement entries left out. */
  periodNetByCode: Map<string, number>
  /** Credit carried forward the return uses, and the 44567 account it sits on. */
  creditCarried: { cents: number; code: string }
  /** CA12: acomptes paid (debits of 44581) and their account. */
  acomptes: { cents: number; code: string } | null
  /** What the form declares, whole euros: due (CA3 28, CA12 33) or credit (CA3 27, CA12 35). */
  dueEuros: number
  creditEuros: number
  /** CA3 line 26: refund of the credit requested on form 3519, whole euros (0 when none). */
  refundEuros?: number
}

/** The subdivision of the list `Pcg_1214_44.compteDeTaxe` names (PCG art. 1214-44 and art. 1121-1), else its account. */
const vatSubdivision = (taxe: Pcg_1214_44.Taxe['tag']): ChartAccountRef => {
  const r = Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe[taxe](UNIT) })
  return chartAccount(listedOrNull(r.subdivision) ?? listed(r.compte))
}
/** The account `Pcg_1214_44.compteDeTaxe` names for a VAT movement (4457, 4456). */
const vatRoot = (taxe: Pcg_1214_44.Taxe['tag']): ChartAccountRef => chartAccount(listed(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe[taxe](UNIT) }).compte))

const SETTLEMENT_ACCOUNTS = {
  toPay: vatSubdivision('ADecaisser'),
  credit: vatSubdivision('CreditAReporter'),
  refund: vatSubdivision('RemboursementDemande'),
  acomptes: vatSubdivision('AcomptesRegimeSimplifie'),
  transferred: vatSubdivision('TransfereeParDAutresEntites'),
  // The rounding of the return to the euro: Kledg's choice of account, labels from the list of PCG art. 1121-1
  roundingCharge: listedAccount('658'),
  roundingIncome: listedAccount('758'),
} as const

/** Labels of the settled accounts, longest root first: those of the list of PCG art. 1121-1 from @kledg/law, Kledg's for the subdivisions it opens. */
const LABELS: Array<[string, string]> = [
  [VAT_RETURN_ACCOUNTS.pendingCollected, 'TVA collectée en attente d’encaissement'],
  ...Object.values(SELF_ASSESSED_DUE_ACCOUNTS).map((a): [string, string] => [a.code, a.label]),
  // Kledg's subdivisions of 4452 for the VAT it self-assesses (PCG art. 1131-1): neither list names them, before 2025 (Pcg2019_932_1.compteDuPlan) nor after
  [FORMER_SELF_ASSESSED_ACCOUNTS.domestic, 'TVA due, autoliquidation en France'],
  [FORMER_SELF_ASSESSED_ACCOUNTS.imports, 'TVA autoliquidée, importations'],
  [FORMER_SELF_ASSESSED_ACCOUNTS.art2831, 'TVA autoliquidée, achats auprès d’un assujetti non établi en France'],
  ...[
    vatSubdivision('Collectee'),
    vatRoot('Collectee'),
    vatSubdivision('DeductibleSurImmobilisations'),
    SETTLEMENT_ACCOUNTS.transferred,
    vatSubdivision('DeductibleSurAutresBiensEtServices'),
    vatRoot('DeductibleSurAutresBiensEtServices'),
  ].map((a): [string, string] => [a.code, a.label]),
]

const labelOf = (code: string) => LABELS.find(([root]) => code.startsWith(root))?.[1] ?? `Compte ${code}`

/**
 * Accounts the settlement clears by their period movement: 4457 except pending VAT, taxes assimilées and the
 * VAT due in another member state (44579, declared on the one-stop shop return, never on the CA3 or CA12),
 * self-assessed VAT due, 44562, 44563, 44566 and 4456 (classify.ts, from @kledg/law).
 */
const isSettledCode = (code: string) =>
  isCollectedCode(code) ||
  isSelfAssessedDueCode(code) ||
  isDeductibleFixedAssetsCode(code) ||
  code.startsWith(SETTLEMENT_ACCOUNTS.transferred.code) ||
  isDeductibleOtherCode(code)

/** "TVA-CA3-2026-09", "TVA-CA12-2026": the reference that makes the preparation idempotent. */
export function settlementReference(period: Pick<VatPeriod, 'id' | 'form'>): string {
  return `TVA-${period.form}-${period.id}`
}

export function settlementDescription(period: Pick<VatPeriod, 'form' | 'label'>): string {
  return `Liquidation de la TVA, ${period.form} ${period.label}`
}

export function planSettlement(input: SettlementInput): SettlementLine[] {
  const lines: SettlementLine[] = []
  const codes = [...input.periodNetByCode.keys()].filter(isSettledCode).sort()
  for (const code of codes) {
    const net = input.periodNetByCode.get(code) ?? 0
    if (net === 0) continue
    // A credit balance is cleared by a debit and the other way round.
    lines.push(net < 0 ? { code, label: labelOf(code), debitCents: -net, creditCents: 0 } : { code, label: labelOf(code), debitCents: 0, creditCents: net })
  }
  if (input.creditCarried.cents > 0) {
    lines.push({ code: input.creditCarried.code, label: SETTLEMENT_ACCOUNTS.credit.label, debitCents: 0, creditCents: input.creditCarried.cents })
  }
  if (input.acomptes && input.acomptes.cents > 0) {
    lines.push({ code: input.acomptes.code, label: SETTLEMENT_ACCOUNTS.acomptes.label, debitCents: 0, creditCents: input.acomptes.cents })
  }

  if (input.dueEuros > 0) {
    lines.push({ ...SETTLEMENT_ACCOUNTS.toPay, debitCents: 0, creditCents: input.dueEuros * 100 })
  } else {
    if (input.creditEuros > 0) {
      lines.push({ code: input.creditCarried.code, label: SETTLEMENT_ACCOUNTS.credit.label, debitCents: input.creditEuros * 100, creditCents: 0 })
    }
    if ((input.refundEuros ?? 0) > 0) {
      lines.push({ ...SETTLEMENT_ACCOUNTS.refund, debitCents: (input.refundEuros ?? 0) * 100, creditCents: 0 })
    }
  }
  // What remains is the rounding of the form to the euro.
  const difference = lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
  if (difference > 0) lines.push({ ...SETTLEMENT_ACCOUNTS.roundingIncome, debitCents: 0, creditCents: difference })
  else if (difference < 0) lines.push({ ...SETTLEMENT_ACCOUNTS.roundingCharge, debitCents: -difference, creditCents: 0 })
  return netByAccount(lines)
}

/** One line per account: the credit used and the credit carried on 44567 net into one movement; zero lines dropped. */
export function netByAccount(lines: SettlementLine[]): SettlementLine[] {
  const out: SettlementLine[] = []
  for (const line of lines) {
    const same = out.find((l) => l.code === line.code)
    if (!same) {
      out.push({ ...line })
      continue
    }
    const net = same.debitCents - same.creditCents + line.debitCents - line.creditCents
    same.debitCents = Math.max(net, 0)
    same.creditCents = Math.max(-net, 0)
  }
  return out.filter((l) => l.debitCents !== 0 || l.creditCents !== 0)
}

/** Accounts the plan names by their PCG root; the chart of a fiscal year may hold them as 445510, 445670... */
export const SETTLEMENT_ROOTS: readonly string[] = Object.values(SETTLEMENT_ACCOUNTS).map((a) => a.code)

/**
 * The account of the chart to use for a root, by the rule every module
 * shares (pickRootAccount, lib/accounting/root-account.ts); the root when
 * the chart has none (the service creates it).
 */
export function resolveRootCode(root: string, chart: readonly string[]): string {
  return pickRootAccount(root, chart.map((code) => ({ code })))?.code ?? root
}

/** Same lines, whatever their order: a draft that already says this is kept. */
export function sameLines(a: SettlementLine[], b: Array<Pick<SettlementLine, 'code' | 'debitCents' | 'creditCents'>>): boolean {
  const key = (l: Pick<SettlementLine, 'code' | 'debitCents' | 'creditCents'>) => `${l.code}|${l.debitCents}|${l.creditCents}`
  const left = a.map(key).sort()
  const right = b.map(key).sort()
  return left.length === right.length && left.every((k, i) => k === right[i])
}
