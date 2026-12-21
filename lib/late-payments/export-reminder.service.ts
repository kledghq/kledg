/**
 * The reminder of a customer invoice paid late or still unpaid (documents.ts),
 * as a PDF to print or a Markdown file to edit. The invoice must be one of
 * the late invoices of a business customer of the company: 404 when the
 * company has no such sales invoice, 400 when it is not late or the
 * customer is not a business.
 * Kledg never sends it.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { writeAuditLog } from '@/lib/audit'
import { toCents } from '@/lib/utils/money'
import { addressLine } from '@/lib/company-changes/rules'
import { liquidationMention } from '@/lib/legal-mentions/mentions'
import { reminderDocument } from './documents'
import { loadLatePayments } from './load-late-payments.service'

export async function exportLatePaymentReminder(companyId: string, invoiceId: string, format: 'pdf' | 'md' = 'pdf', options: { now?: Date } = {}): Promise<GeneratedFile> {
  const view = await loadLatePayments(companyId, options)
  const invoice = view.customers.find((c) => c.invoiceId === invoiceId)
  if (!invoice) {
    const exists = await prisma.invoice.findFirst({ where: { id: invoiceId, companyId, direction: 'SALE' }, select: { id: true } })
    if (!exists) throw new NotFoundError('Facture introuvable')
    throw new ValidationError('Cette facture n’est pas une facture d’un client professionnel en retard de paiement : pas de pénalités à réclamer.')
  }
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true, legalType: true, siren: true, rcsCity: true, shareCapital: true, liquidationStartedOn: true, headquartersAddress: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } },
  })
  if (!company) throw new NotFoundError('Société non trouvée')
  const doc = reminderDocument(
    invoice,
    { name: company.name, legalType: company.legalType ?? null, capitalCents: toCents(company.shareCapital), address: addressLine(company.headquartersAddress), siren: company.siren, rcsCity: company.rcsCity, liquidation: liquidationMention(company.liquidationStartedOn, view.asOf), agreedRateBp: view.agreedRateBp },
    view.asOf,
  )
  await writeAuditLog('info', `Late payment reminder exported (${invoiceId})`, { action: 'EXPORT_LATE_PAYMENT_REMINDER', companyId, metadata: { invoiceId, format } })
  if (format === 'md') return { content: renderMarkdown(doc), fileName: `${doc.fileName}.md`, contentType: 'text/markdown; charset=utf-8' }
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
