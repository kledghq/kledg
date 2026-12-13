/**
 * Draft-level tools (kledg:write) of the e-invoicing reform
 * (docs/facturation-electronique.md):
 * - save_e_invoicing_settings: PUT /api/companies/[id]/e-invoicing;
 * - record_e_invoice_status: POST /api/invoices/[id]/e-invoice/statuses
 *   (action record) and DELETE .../statuses/[eventId] (action delete, a
 *   status typed by the user only).
 * Neither deposits an invoice nor sends a status to a platform: Kledg is
 * not a plateforme agréée.
 */

import { z } from 'zod'
import { ValidationError } from '@/lib/accounting/errors'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant, routeBody } from '@/lib/mcp/euros'
import { saveEInvoicingSettings, SaveEInvoicingSettingsBodySchema } from '@/lib/e-invoicing/load-e-invoicing.service'
import { deleteInvoiceStatus, recordInvoiceStatus, RecordStatusBodySchema } from '@/lib/e-invoicing/lifecycle.service'
import { LIFECYCLE_STATUSES } from '@/lib/e-invoicing/law-missing'
import { E_INVOICE_STATUS_WRITE, E_INVOICING_SETTINGS } from '@/lib/e-invoicing/permissions'
import { draftTool, type RegisterDraftTool } from './define'

const settingsTool = draftTool({
  name: 'save_e_invoicing_settings',
  title: 'Paramètres de la facturation électronique',
  summary:
    'Saves what Kledg cannot read in the books for the e-invoicing reform: headcount (average headcount of the reference fiscal year, null when unknown), category (micro, pme, eti or ge to impose one, null for the one Kledg computes), singleTaxableMember (member of an assujetti unique, CGI art. 256 C: issues from the first date), platformName (the plateforme agréée the company contracted with, for the record). Every field is replaced.',
  never: 'connects to a platform or sends anything.',
  amounts: 'none',
  input: SaveEInvoicingSettingsBodySchema.shape,
  permission: E_INVOICING_SETTINGS,
  destructive: false,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const saved = await saveEInvoicingSettings(companyId, routeBody(SaveEInvoicingSettingsBodySchema, body))
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'facturation-electronique'), message: 'Paramètres de la facturation électronique enregistrés.' }
  },
  audit: (args) => ({ category: args.category ?? null, headcount: args.headcount ?? null }),
})

const statusTool = draftTool({
  name: 'record_e_invoice_status',
  title: 'Enregistrer un statut de facture électronique',
  summary: `Records a life cycle status of an invoice as the user read it on the plateforme agréée (action record: invoiceId, status one of ${LIFECYCLE_STATUSES.join(', ')}, occurredOn yyyy-mm-dd, reason for rejetee, refusee, en_litige, suspendue and approuvee_partiellement, amount only for encaissee), or deletes one the user recorded (action delete, eventId from get_e_invoice). A purchase does not take the seller's statuses (encaissee, completee, paiement_transmis is the buyer's).`,
  never: 'sends the status to a platform, or deletes a status received from the platform.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: {
    action: z.enum(['record', 'delete']),
    invoiceId: z.string().min(1).max(100).describe('The invoice, from list_invoices.'),
    eventId: z.string().max(64).optional().describe('delete: the status, from get_e_invoice.'),
    status: z.enum(LIFECYCLE_STATUSES).optional(),
    occurredOn: z.string().max(10).optional(),
    reason: z.string().max(500).nullable().optional(),
    amount: z.number().positive().nullable().optional().describe('encaissee: the amount received, in euros.'),
  },
  permission: E_INVOICE_STATUS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, action, invoiceId, eventId, amount, ...rest } = args
    if (action === 'delete') {
      if (!eventId) throw new ValidationError('Indiquez le statut à supprimer (eventId)')
      const deleted = await deleteInvoiceStatus(companyId, invoiceId, eventId)
      return { changes: deleted, reviewUrl: kledgPageUrl(companyId, 'facturation-electronique'), message: 'Statut supprimé.' }
    }
    const body = routeBody(RecordStatusBodySchema, { ...rest, amountCents: amount === undefined || amount === null ? amount : Math.round(amount * 100) })
    const saved = await recordInvoiceStatus(companyId, invoiceId, body, { userId: ctx.access.user.id })
    return { changes: forAssistant(saved), reviewUrl: kledgPageUrl(companyId, 'facturation-electronique'), message: `Statut « ${saved.label} » enregistré.` }
  },
  audit: (args, result) => ({ action: args.action, invoiceId: args.invoiceId, eventId: (result.changes as { id?: string | null }).id ?? null }),
})

export function registerEInvoicingDraftTools(register: RegisterDraftTool) {
  register(settingsTool)
  register(statusTool)
}
