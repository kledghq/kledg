/**
 * The amount of the VAT return a deadline of the calendar asks for, for
 * the simple home's "TVA à payer" (docs/mode-simple.md): the return of the
 * deadline's period computed like the worksheet (buildVatReturn), only
 * when its checks pass (no draft, every bank line reconciled, every rate
 * identified). Otherwise null, and the home keeps its estimate from the
 * balances of the comptes 445.
 *
 * An acompte of the réel simplifié (July, December) is the share of line 57
 * of the previous year's CA12: 55 % in July, 40 % in December (CGI art.
 * 287, 3; BOI-TVA-DECLA-20-20-30-10), less the credit of line 52 set
 * against it (line 03 of the 3514): from the line 57 typed or kept with the
 * CA12 recorded as filed (instalments.service.ts), else from the CA12
 * worksheet of the previous year.
 */

import { ValidationError } from '@/lib/accounting/errors'
import { buildVatReturn } from './load-vat-return.service'
import { periodKeyOfDeadline } from './period-keys'
import { loadVatInstalments } from './instalments.service'
import { periodOfKey } from './periods'

export interface VatAmountForDeadline {
  /** Positive: to pay; negative: a credit. */
  amountCents: number
  /** "septembre 2026", "année 2025". */
  periodLabel: string
}

export async function vatReturnForDeadline(companyId: string, deadline: { id: string; ruleId: string }, now?: Date): Promise<VatAmountForDeadline | null> {
  const key = periodKeyOfDeadline(deadline)
  if (!key) return null
  // The month of the acompte ends the deadline id ("tva-acompte:2026-07"): April and October too before 2015
  const month = Number(deadline.id.slice(-2))
  if (deadline.ruleId === 'tva-acompte' && /^\d{4}$/.test(key)) {
    // Line 57 typed or kept with the CA12 recorded as filed: line 03 of the 3514, after the credit and a reduction
    const known = await loadVatInstalments(companyId, Number(key) + 1)
    const notice = known.notices.find((n) => n.month === month)
    if (known.previousVatEuros !== null) return { amountCents: (notice?.line03 ?? 0) * 100, periodLabel: periodOfKey(key)?.label ?? key }
  }
  let built
  try {
    built = await buildVatReturn(companyId, key, now)
  } catch (error) {
    // A period outside the company's returns (a first year without a previous CA12): no figure.
    if (error instanceof ValidationError) return null
    throw error
  }
  const { view } = built
  const computation = view.computation
  if (view.status !== 'ready' || !computation || !view.reliable || !view.period) return null
  if (deadline.ruleId === 'tva-acompte') {
    const acomptes = computation.acomptes
    if (!acomptes) return null
    // The month of the acompte ends the deadline id ("tva-acompte:2026-07"): April and October too before 2015
    // Line 03 of the 3514: the instalment less the credit of line 52 set against it
    const notice = acomptes.notices3514.find((n) => n.month === month)
    return { amountCents: (notice?.line03 ?? 0) * 100, periodLabel: view.period.label }
  }
  const result = computation.result
  return { amountCents: result.kind === 'credit' ? -result.creditEuros * 100 : result.dueEuros * 100, periodLabel: view.period.label }
}
