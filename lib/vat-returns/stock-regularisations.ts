/**
 * Events on goods other than fixed assets (stock, overheads) and on
 * services whose VAT was deducted, as the user records them
 * (vat_stock_regularisations): the goods disappeared, came to serve an
 * operation not taxed, goods in stock not deducted came to serve taxed
 * operations, or goods remain when the economic activities stop. The VAT to
 * pay back or to deduct, its exemption, its deadline, its line and the
 * regime (CGI until 2026, CIBS from 2027) come from
 * Cibs_l211_45.consommationFinale, Cibs_l221_17.disparition, Cibs_l224_8.complementOuMinoration of @kledg/law, called by
 * stockRegularisationOf (compute.ts). Pure and client-safe: the kinds, the
 * causes and their French wording.
 *
 * The regularisation is booked by a draft entry the user validates
 * (stock-regularisations.service.ts): VAT to pay back credits 44566 (CA3
 * line 15, CA12 line 18, read from the books by classify.ts), VAT to deduct
 * debits it under the reference STOCK_REGULARISATION_REFERENCE_PREFIX (CA3
 * line 21, CA12 line 25).
 */

import type { TextSource } from '@/lib/law/text-source'

/** The events of CGI ann. II art. 207, III, 1 (CIBS art. L221-17 and L224-8 from 2027) on goods other than fixed assets. */
type NonFixedAssetEvent = 'disappearance' | 'untaxedUse' | 'taxableUse' | 'cessation'
/** Why goods disappeared; `breakage` is a destruction. */
type DisappearanceCause = 'destruction' | 'breakage' | 'theft' | 'loss' | 'unknown'

export const STOCK_REGULARISATION_KINDS = ['disappearance', 'untaxedUse', 'taxableUse', 'cessation'] as const satisfies readonly NonFixedAssetEvent[]
export type StockRegularisationKind = (typeof STOCK_REGULARISATION_KINDS)[number]

export const DISAPPEARANCE_CAUSES = ['destruction', 'breakage', 'theft', 'loss', 'unknown'] as const satisfies readonly DisappearanceCause[]
export type StockDisappearanceCause = (typeof DISAPPEARANCE_CAUSES)[number]

export const STOCK_REGULARISATION_LABELS: Record<StockRegularisationKind, string> = {
  disappearance: 'Biens disparus (destruction, casse, vol, perte, disparition inexpliquée)',
  untaxedUse: 'Biens ou services utilisés pour une opération non taxée (prélèvement privé, cadeau, opération exonérée)',
  taxableUse: 'Biens en stock non déduits utilisés pour des opérations taxées',
  cessation: 'Biens détenus à la cessation de l’activité',
}

export const DISAPPEARANCE_CAUSE_LABELS: Record<StockDisappearanceCause, string> = {
  destruction: 'Destruction',
  breakage: 'Casse',
  theft: 'Vol',
  loss: 'Perte',
  unknown: 'Disparition inexpliquée',
}

/** Reference of the draft entry of an event; the prefix tells classify.ts a deduction goes on CA3 line 21 (CA12 line 25). Not "TVA-", the prefix of the settlements. */
export const STOCK_REGULARISATION_REFERENCE_PREFIX = 'REGUL-STOCK-'
export const stockRegularisationReference = (id: string) => `${STOCK_REGULARISATION_REFERENCE_PREFIX}${id}`

/** An event as recorded, in cents. */
export interface StockRegularisationEvent {
  id: string
  eventOn: string
  kind: StockRegularisationKind
  cause: StockDisappearanceCause | null
  proven: boolean
  proof: string | null
  usedOrSoldBefore: boolean
  lossInTheBusiness: boolean
  deductiblePercent: number | null
  /** VAT deducted on the goods or services; for taxableUse, the VAT borne and not deducted. */
  vatCents: number
  description: string
}

/** What @kledg/law says of an event (stockRegularisationOf, compute.ts), with the draft entry that books it. */
export interface StockRegularisationResult extends StockRegularisationEvent {
  /** False when @kledg/law holds no rule for the event on its day (goods left on cessation before 2027). */
  held: boolean
  regime: 'cgi' | 'cibs' | null
  due: boolean
  exempt: boolean
  repaymentCents: number
  additionalDeductionCents: number
  /** From 2027, goods held on cessation: a deemed supply to declare (CIBS art. L211-45, 2°), its tax not computed. */
  deemedSupply: boolean
  /** Until 2026: last day to pay the VAT back. */
  deadline: string | null
  /** From 2027: the day the reduction or the complement becomes chargeable. */
  chargeableOn: string | null
  /** The line of the CA3 and of the CA12 (15 or 21, 18 or 25), null when nothing is due. */
  ca3Line: string | null
  ca12Line: string | null
  /** What the user sees, in French. */
  explanation: string
  sources: TextSource[]
  /** The draft entry of the event, by its reference; null when none was prepared. */
  entry: { id: string; number: string; status: 'draft' | 'validated' } | null
}
