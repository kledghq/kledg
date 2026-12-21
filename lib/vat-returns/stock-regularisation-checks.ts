/**
 * The checks of a VAT return on the events on stock and services of its
 * period (stock-regularisations.ts, with what @kledg/law says of each,
 * stockRegularisationOf in compute.ts). Pure.
 * - a regularisation due whose entry is not validated: its VAT is not on
 *   lines 15 or 21 (CA12 18 or 25) yet, which read the books (warning);
 * - from 2027, goods held on cessation: a deemed supply to declare on the
 *   rate lines, its tax not computed by Kledg (warning);
 * - an event on a day @kledg/law holds no rule for (info).
 */

import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import type { VatCheck } from './checks'
import type { VatForm } from './periods'
import type { StockRegularisationResult } from './stock-regularisations'

export function stockRegularisationChecks(form: VatForm, events: readonly StockRegularisationResult[]): VatCheck[] {
  const out: VatCheck[] = []
  const toBook = events.filter((e) => (e.repaymentCents > 0 || e.additionalDeductionCents > 0) && e.entry?.status !== 'validated')
  if (toBook.length > 0) {
    out.push({
      id: 'stock-regularisation',
      severity: 'warning',
      title: `${toBook.length > 1 ? `${toBook.length} régularisations` : 'Une régularisation'} de TVA sur stocks à comptabiliser`,
      detail: 'La déclaration lit la TVA reversée et la TVA à déduire dans les écritures validées. Préparez l’écriture de chaque régularisation dans les régularisations sur stocks et services, vérifiez-la, puis validez-la.',
      items: toBook.map((e) => {
        const line = form === 'CA3' ? e.ca3Line : e.ca12Line
        const amount = e.repaymentCents > 0 ? `${formatCentsFr(e.repaymentCents)} à reverser` : `${formatCentsFr(e.additionalDeductionCents)} à déduire`
        return `${formatIsoDateFr(e.eventOn)}, ${e.description}\u00a0: ${amount}${line ? `, ligne ${line}` : ''}${e.entry ? ` (brouillon ${e.entry.number})` : ''}`
      }),
    })
  }
  const deemed = events.filter((e) => e.deemedSupply)
  if (deemed.length > 0) {
    out.push({
      id: 'stock-regularisation',
      severity: 'warning',
      title: 'Biens détenus à la cessation\u00a0: une livraison à soi-même à déclarer',
      detail: deemed[0].explanation,
      items: deemed.map((e) => `${formatIsoDateFr(e.eventOn)}, ${e.description} (TVA déduite\u00a0: ${formatCentsFr(e.vatCents)})`),
    })
  }
  const unknown = events.filter((e) => !e.held)
  if (unknown.length > 0) {
    out.push({ id: 'stock-regularisation', severity: 'info', title: 'Régularisation sans règle connue', detail: unknown[0].explanation, items: unknown.map((e) => `${formatIsoDateFr(e.eventOn)}, ${e.description}`) })
  }
  return out
}
