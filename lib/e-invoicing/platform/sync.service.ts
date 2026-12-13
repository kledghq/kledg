/**
 * What Kledg would do with a plateforme agréée connector: import the
 * invoices received (through the same import as a file the user uploads),
 * record the statuses received (once each, by their platform ref), deposit
 * an e-invoice. No connector is wired (platformConnector() is null): the
 * tests run this with the in-memory TestPlatform. Kledg sends nothing for
 * real.
 */

import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { importEInvoice } from '@/lib/invoices/import-e-invoice.service'
import { exportEInvoice } from '../export-e-invoice.service'
import { recordInvoiceStatus } from '../lifecycle.service'
import type { PlatformConnector } from './connector'

export const NO_PLATFORM_MESSAGE = 'Aucune plateforme agréée n’est connectée à Kledg : déposez le fichier sur le site de votre plateforme.'

async function companySiren(companyId: string): Promise<string> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { siren: true } })
  if (!company?.siren) throw new ValidationError('Renseignez le SIREN de l’entreprise.')
  return company.siren
}

/** Deposits the Factur-X of a sale and records the platform's answer as its first status. */
export async function depositSale(companyId: string, invoiceId: string, connector: PlatformConnector | null, options: { now?: Date } = {}) {
  if (!connector) throw new ValidationError(NO_PLATFORM_MESSAGE)
  const siren = await companySiren(companyId)
  const file = await exportEInvoice(companyId, invoiceId, 'factur-x', options)
  const bytes = typeof file.content === 'string' ? new TextEncoder().encode(file.content) : file.content
  const deposited = await connector.depositInvoice({ companySiren: siren, fileName: file.fileName, bytes })
  const day = (options.now ?? new Date()).toISOString().slice(0, 10)
  await recordInvoiceStatus(companyId, invoiceId, { status: deposited.status, occurredOn: day, reason: deposited.status === 'rejetee' ? 'Rejet de la plateforme' : null }, { source: 'platform', platformRef: `deposit:${deposited.platformRef}` })
  return deposited
}

/**
 * Pulls what the platform holds since `since`: the received invoices are
 * imported (a file already imported is found again, not duplicated), the
 * statuses are recorded on the invoice they are about (the deposit ref of a
 * sale, the number of a purchase), once each.
 */
export async function syncPlatform(companyId: string, connector: PlatformConnector | null, since: string): Promise<{ imported: number; statuses: number; skipped: number }> {
  if (!connector) throw new ValidationError(NO_PLATFORM_MESSAGE)
  const siren = await companySiren(companyId)
  let imported = 0
  for (const received of await connector.receivedInvoices({ companySiren: siren, since })) {
    const result = await importEInvoice(companyId, { bytes: received.bytes, fileName: received.fileName }, { source: 'E_INVOICE' })
    if (result.created) imported += 1
  }
  let statuses = 0
  let skipped = 0
  for (const status of await connector.statuses({ companySiren: siren, since })) {
    const already = await prisma.eInvoiceStatusEvent.findFirst({ where: { companyId, platformRef: status.platformRef }, select: { id: true } })
    if (already) {
      skipped += 1
      continue
    }
    // A sale: the deposit's status carries the platform's ref; a purchase: the supplier's number
    const deposit = await prisma.eInvoiceStatusEvent.findFirst({ where: { companyId, platformRef: `deposit:${status.invoicePlatformRef}` }, select: { invoiceId: true } })
    const invoice = deposit
      ? { id: deposit.invoiceId }
      : await prisma.invoice.findFirst({ where: { companyId, direction: 'PURCHASE', number: status.invoicePlatformRef }, select: { id: true } })
    if (!invoice) {
      skipped += 1
      continue
    }
    await recordInvoiceStatus(companyId, invoice.id, { status: status.status, occurredOn: status.occurredOn, reason: status.reason, amountCents: status.amountCents }, { source: 'platform', platformRef: status.platformRef })
    statuses += 1
  }
  return { imported, statuses, skipped }
}
