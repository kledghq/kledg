/**
 * The e-invoice of a sales invoice, as a file: Factur-X (PDF/A-3 with its
 * CII XML), CII D16B or UBL 2.1, all at the EN 16931 profile. Refused, with
 * the rules broken, when the document fails a blocking check
 * (validateOutbound): an e-invoice a platform would reject is never given.
 *
 * Kledg prepares the file: the user deposits it on the plateforme agréée
 * it contracted with. Nothing is sent.
 */

import { z } from 'zod'
import { ValidationError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { writeCii } from './cii'
import { writeUbl } from './ubl'
import { renderFacturX } from './facturx-pdf'
import { blockingIssues, validateOutbound, type ValidationIssue } from './validate'
import { loadOutboundInvoice } from './load-document.service'
import type { OutboundInvoice } from './document'

export const E_INVOICE_FORMATS = ['factur-x', 'cii', 'ubl'] as const
export type EInvoiceFormat = (typeof E_INVOICE_FORMATS)[number]

export const EInvoiceExportQuerySchema = z.object({
  format: z.enum(E_INVOICE_FORMATS, { error: 'Format inconnu : factur-x, cii ou ubl' }).default('factur-x'),
})

const XML_CONTENT_TYPE = 'application/xml'

/** The checks of an invoice, without producing a file: what a platform would reject, and the warnings. */
export async function checkEInvoice(companyId: string, invoiceId: string): Promise<{ document: OutboundInvoice; issues: ValidationIssue[]; ready: boolean }> {
  const { document } = await loadOutboundInvoice(companyId, invoiceId)
  const issues = validateOutbound(document)
  return { document, issues, ready: blockingIssues(issues).length === 0 }
}

export async function exportEInvoice(companyId: string, invoiceId: string, format: EInvoiceFormat, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const { document, issues } = await checkEInvoice(companyId, invoiceId)
  const blocking = blockingIssues(issues)
  if (blocking.length > 0) {
    throw new ValidationError(`La facture ne peut pas être émise en facture électronique : ${blocking.map((i) => i.message).join(' ; ')}`).withDetails({ issues: blocking })
  }
  const base = `facture-${fileNamePart(document.number)}`
  if (format === 'ubl') return { content: writeUbl(document), fileName: `${base}-ubl.xml`, contentType: XML_CONTENT_TYPE }
  const cii = writeCii(document)
  if (format === 'cii') return { content: cii, fileName: `${base}-cii.xml`, contentType: XML_CONTENT_TYPE }
  const pdf = await renderFacturX(document, cii, options)
  return { content: new Uint8Array(pdf), fileName: `${base}-facturx.pdf`, contentType: PDF_CONTENT_TYPE }
}
