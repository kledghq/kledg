/**
 * The registers as PDF files (lib/registers/documents.ts, rendered like the
 * approval documents with a page number on every page), from the same view
 * as the page: the movements register, the accounts of the holders, the
 * ordre de mouvement of one transfer, the beneficial owners information
 * document, the register of decisions.
 */

import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { beneficialOwnersDocument, decisionsRegister, holderAccounts, movementsRegister, transferOrder } from './documents'
import { loadRegisters } from './load-registers.service'
import { RegistersExportQuerySchema, type RegistersExportQuery } from './schemas'

export async function exportRegisters(companyId: string, input: RegistersExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const query = RegistersExportQuerySchema.parse(input)
  const view = await loadRegisters(companyId, options)
  const doc =
    query.document === 'movements'
      ? movementsRegister(view)
      : query.document === 'accounts'
        ? holderAccounts(view)
        : query.document === 'beneficial-owners'
          ? beneficialOwnersDocument(view)
          : query.document === 'decisions'
            ? decisionsRegister(view)
            : transferOrder(view, query.movementId as string)
  if (!doc) throw new NotFoundError('Mouvement introuvable ou sans ordre de mouvement (cession, donation ou succession)')
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
