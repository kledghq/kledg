/**
 * An in-memory plateforme agréée for the tests: it keeps what it is given
 * and answers what the test seeded. Never used outside tests; no network.
 */

import type { DepositedInvoice, EReportingDeposit, PlatformConnector, PlatformStatus, ReceivedInvoice } from './connector'
import type { LifecycleStatus } from '../law-missing'

export class TestPlatform implements PlatformConnector {
  readonly name = 'Plateforme de test'
  readonly deposited: Array<{ companySiren: string; fileName: string; bytes: Uint8Array; platformRef: string }> = []
  readonly sentStatuses: Array<{ invoicePlatformRef: string; status: LifecycleStatus; occurredOn: string; amountCents: number | null }> = []
  readonly eReporting: Array<{ companySiren: string; deposit: EReportingDeposit }> = []
  inbox: ReceivedInvoice[] = []
  pendingStatuses: PlatformStatus[] = []
  /** The platform refuses the next deposit (rejetée), with this reason. */
  rejectNext: string | null = null
  private seq = 0

  private ref(prefix: string): string {
    this.seq += 1
    return `${prefix}-${String(this.seq).padStart(4, '0')}`
  }

  async depositInvoice(input: { companySiren: string; fileName: string; bytes: Uint8Array }): Promise<DepositedInvoice> {
    const platformRef = this.ref('INV')
    this.deposited.push({ ...input, platformRef })
    if (this.rejectNext) {
      this.pendingStatuses.push({ platformRef: this.ref('ST'), invoicePlatformRef: platformRef, status: 'rejetee', occurredOn: new Date().toISOString().slice(0, 10), reason: this.rejectNext, amountCents: null })
      this.rejectNext = null
      return { platformRef, status: 'rejetee' }
    }
    return { platformRef, status: 'deposee' }
  }

  async receivedInvoices(input: { companySiren: string; since: string }): Promise<ReceivedInvoice[]> {
    return this.inbox.filter((i) => i.receivedOn >= input.since)
  }

  async statuses(input: { companySiren: string; since: string }): Promise<PlatformStatus[]> {
    return this.pendingStatuses.filter((s) => s.occurredOn >= input.since)
  }

  async sendStatus(input: { companySiren: string; invoicePlatformRef: string; status: LifecycleStatus; occurredOn: string; reason: string | null; amountCents: number | null }): Promise<{ platformRef: string }> {
    this.sentStatuses.push({ invoicePlatformRef: input.invoicePlatformRef, status: input.status, occurredOn: input.occurredOn, amountCents: input.amountCents })
    return { platformRef: this.ref('ST') }
  }

  async depositEReporting(input: { companySiren: string; deposit: EReportingDeposit }): Promise<{ platformRef: string }> {
    this.eReporting.push(input)
    return { platformRef: this.ref('ER') }
  }
}
