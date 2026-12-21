/**
 * Draft-level tool (kledg:write) of the page Contrôle fiscal
 * (docs/controle-fiscal.md): record_distribution_inquiry records a request
 * of CGI art. 117 received (POST /api/tax-audit/distribution-inquiries),
 * changes it or records the day the answer was sent (PATCH .../[id]),
 * or removes it (DELETE .../[id]), with entries:create like the routes.
 * It never sends the answer: the draft letter is export_report
 * (article_117_answer).
 */

import { z } from 'zod'
import { ValidationError } from '@/lib/accounting/errors'
import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { deleteDistributionInquiry, recordDistributionInquiry, updateDistributionInquiry } from '@/lib/tax-audit/manage-distribution-inquiries.service'
import { TAX_AUDIT_WRITE } from '@/lib/tax-audit/permissions'
import { InquiryBodySchema, InquiryUpdateBodySchema } from '@/lib/tax-audit/schemas'
import { draftTool, type RegisterDraftTool } from './define'

const Fields = InquiryUpdateBodySchema.omit({ companyId: true })

const inquiryTool = draftTool({
  name: 'record_distribution_inquiry',
  title: 'Enregistrer une demande de l’article 117',
  summary:
    'Records a request of the tax administration to name the beneficiaries of an excess of distribution (CGI art. 117): without inquiryId, a new request (receivedOn required: the day it was received, which starts the thirty days to answer; reference, period, amount of the excess stated, note); with inquiryId, the fields given change, answeredOn records the day the answer was sent (null: not answered); remove true deletes the request. Returns the request with its due day, status, beneficiaries from the associés current accounts (455) and the fine at stake (CGI 1759). Only once the user says the request was received or the answer sent.',
  never: 'sends the answer or anything to the administration, or changes the books.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: {
    inquiryId: z.string().min(1).max(64).optional().describe('The request to change or remove, from get_distribution_inquiries; absent: a new request.'),
    remove: z.boolean().optional().describe('true: delete the request (with inquiryId).'),
    ...assistantShape(Fields),
  },
  permission: TAX_AUDIT_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, inquiryId, remove, ...fields } = args
    const reviewUrl = kledgPageUrl(companyId, 'controle-fiscal')
    if (remove) {
      if (!inquiryId) throw new ValidationError('Indiquez la demande à supprimer (inquiryId).')
      return { changes: await deleteDistributionInquiry(companyId, inquiryId), reviewUrl, message: 'Demande supprimée.' }
    }
    if (inquiryId) {
      const result = await updateDistributionInquiry(companyId, inquiryId, routeBody(Fields, fields))
      return { changes: forAssistant(result), reviewUrl, message: result.answeredOn ? `Réponse notée le ${result.answeredOn}.` : 'Demande mise à jour.' }
    }
    const result = await recordDistributionInquiry(companyId, routeBody(InquiryBodySchema, { ...fields, companyId }), { userId: ctx.access.user.id })
    return { changes: forAssistant(result), reviewUrl, message: `Demande enregistrée : réponse à envoyer au plus tard le ${result.dueOn}.` }
  },
  audit: (args) => ({ inquiryId: args.inquiryId ?? null, remove: args.remove ?? false }),
})

export function registerTaxAuditDraftTools(register: RegisterDraftTool) {
  register(inquiryTool)
}
