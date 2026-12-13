/**
 * What Kledg needs from a plateforme agréée (CGI art. 289 bis, 290 B; ann.
 * II art. 242 nonies E): deposit an e-invoice, fetch the invoices received
 * and the statuses of the life cycle, deposit the e-reporting data.
 *
 * No real platform is wired: Kledg is not a platform and sends nothing for
 * real. The only implementation is the test double (test-double.ts), used
 * by the tests. A connector for the platform a company contracts with is
 * the user's decision and would implement this interface; until then
 * `platformConnector()` returns null in every environment and the user
 * deposits the files Kledg prepares on the platform's own site.
 */

import type { LifecycleStatus } from '../law-missing'

export interface DepositedInvoice {
  /** Id of the invoice at the platform. */
  platformRef: string
  status: LifecycleStatus
}

export interface ReceivedInvoice {
  platformRef: string
  /** The file as received (Factur-X, CII or UBL), imported by importEInvoice. */
  fileName: string
  bytes: Uint8Array
  receivedOn: string
}

export interface PlatformStatus {
  /** Id of the status message: recorded once (EInvoiceStatusEvent.platformRef). */
  platformRef: string
  /** The invoice it is about: the platform's ref given at deposit, or the seller's number for a received one. */
  invoicePlatformRef: string
  status: LifecycleStatus
  occurredOn: string
  reason: string | null
  amountCents: number | null
}

export interface EReportingDeposit {
  kind: 'transactions' | 'payments'
  periodStart: string
  periodEnd: string
  payload: unknown
}

export interface PlatformConnector {
  readonly name: string
  depositInvoice(input: { companySiren: string; fileName: string; bytes: Uint8Array }): Promise<DepositedInvoice>
  receivedInvoices(input: { companySiren: string; since: string }): Promise<ReceivedInvoice[]>
  statuses(input: { companySiren: string; since: string }): Promise<PlatformStatus[]>
  sendStatus(input: { companySiren: string; invoicePlatformRef: string; status: LifecycleStatus; occurredOn: string; reason: string | null; amountCents: number | null }): Promise<{ platformRef: string }>
  depositEReporting(input: { companySiren: string; deposit: EReportingDeposit }): Promise<{ platformRef: string }>
}

/** The connector of a company: none is wired, Kledg sends nothing. Tests pass their double explicitly. */
export function platformConnector(): PlatformConnector | null {
  return null
}
