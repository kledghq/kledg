/**
 * Life cycle of an e-invoice (CGI ann. II art. 242 nonies E, 6°): who may
 * record which status, and the "encaissée" status Kledg derives from the
 * books. Pure.
 *
 * Statuses come from the plateforme agréée (the connector, or the user who
 * types what the platform shows); Kledg never transmits one itself. For a
 * sale of services whose VAT is due on receipt (CGI art. 269, 2, c, without
 * the option for debits), the seller must make the "encaissée" status
 * known with each receipt (art. 290 A; 242 nonies P): Kledg derives it from
 * the payments matched with the invoice, so the user, or the connector,
 * passes it to the platform.
 */

import { allocateCents } from '@/lib/invoices/amounts'
import { STATUS_SPECS as SPECS, type LifecycleStatus, type LifecycleStatusSpec } from './law-missing'

/** Every status the platforms exchange (the mandatory ones and who sets them: lifecycleStatuses, from Cgian4_41_septies_g.statutsDeTraitement, Cgian4_41_septies_g.auteurDuStatut of @kledg/law). */
export const STATUS_SPECS: ReadonlyMap<LifecycleStatus, LifecycleStatusSpec> = new Map(SPECS.map((s) => [s.status, s]))

export function statusLabel(status: string): string {
  return STATUS_SPECS.get(status as LifecycleStatus)?.label ?? status
}

/** Statuses that need a reason (a rejection, a refusal, a dispute, a suspension). */
export const STATUSES_WITH_REASON: ReadonlySet<LifecycleStatus> = new Set(['rejetee', 'refusee', 'en_litige', 'suspendue', 'approuvee_partiellement'])

/**
 * Why a status cannot be recorded on an invoice of this direction, in
 * French; null when it can. A sale takes the platform's statuses, the
 * buyer's (received from the customer's platform) and the seller's own; a
 * purchase takes the platform's and the buyer's (the company is the buyer),
 * never "encaissée" nor "complétée", which the seller sets.
 */
export function statusRefusal(input: { direction: 'SALE' | 'PURCHASE'; status: LifecycleStatus; reason: string | null; amountCents: number | null }): string | null {
  const spec = STATUS_SPECS.get(input.status)
  if (!spec) return 'Statut inconnu.'
  if (input.direction === 'PURCHASE' && spec.setBy === 'seller') return `Le statut « ${spec.label} » est posé par le fournisseur, pas sur une facture d’achat.`
  if (STATUSES_WITH_REASON.has(input.status) && !input.reason?.trim()) return `Indiquez le motif du statut « ${spec.label} ».`
  if (input.status === 'encaissee' && (input.amountCents === null || input.amountCents <= 0)) return 'Indiquez le montant encaissé.'
  if (input.status !== 'encaissee' && input.amountCents !== null) return 'Seul le statut « Encaissée » porte un montant.'
  return null
}

export interface ReceiptInput {
  /** Payments matched with the invoice: the day of their entry and their amount (TTC). */
  payments: Array<{ paidOn: string; amountCents: number }>
  lines: Array<{ nature: 'GOODS' | 'SERVICES'; vatRateBp: number; totalExclTaxCents: number }>
  breakdown: Array<{ vatRateBp: number; baseCents: number; vatCents: number }>
  totalInclTaxCents: number
  /** The seller opted for debits: no receipt to transmit. */
  debitsOption: boolean
}

export interface DerivedReceipt {
  paidOn: string
  /** The part of the payment that pays services (TTC), by VAT rate. */
  byRate: Array<{ vatRateBp: number; amountCents: number }>
  amountCents: number
}

/**
 * The receipts of the services of an invoice, by rate (242 nonies P, I, 3°
 * and 4°): each payment is split over the invoice in proportion of the
 * amounts with VAT of its services at each rate and of its goods, the
 * goods part dropped (their VAT is due on delivery). Nothing with the
 * option for debits, nor for an invoice without services, nor at 0 %
 * (no VAT due on receipt: exempt, or due by the customer).
 */
export function derivedReceipts(input: ReceiptInput): DerivedReceipt[] {
  if (input.debitsOption || input.totalInclTaxCents <= 0) return []
  const parts: Array<{ vatRateBp: number | null; ttcCents: number }> = []
  for (const row of input.breakdown) {
    const services = input.lines.filter((l) => l.nature === 'SERVICES' && l.vatRateBp === row.vatRateBp).reduce((s, l) => s + l.totalExclTaxCents, 0)
    const share = row.baseCents > 0 ? Math.round((row.vatCents * services) / row.baseCents) : 0
    if (row.vatRateBp > 0 && services > 0) parts.push({ vatRateBp: row.vatRateBp, ttcCents: services + share })
  }
  if (parts.length === 0) return []
  const servicesTtc = parts.reduce((s, p) => s + p.ttcCents, 0)
  parts.push({ vatRateBp: null, ttcCents: Math.max(0, input.totalInclTaxCents - servicesTtc) })
  return input.payments
    .filter((p) => p.amountCents > 0)
    .map((p) => {
      const split = allocateCents(p.amountCents, parts.map((x) => x.ttcCents))
      const byRate = parts.flatMap((x, i) => (x.vatRateBp !== null && split[i] > 0 ? [{ vatRateBp: x.vatRateBp, amountCents: split[i] }] : []))
      return { paidOn: p.paidOn, byRate, amountCents: byRate.reduce((s, r) => s + r.amountCents, 0) }
    })
    .filter((r) => r.amountCents > 0)
}
