import { z } from 'zod'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'

export const AuditPackQuerySchema = z.object({
  fiscalYearId: z.string({ error: 'L’exercice est requis' }).trim().min(1, 'L’exercice est requis').max(100, 'Exercice inconnu'),
})

export const SealInvoicesBodySchema = z.object({ companyId: z.string().trim().min(1).max(100) })

const inquiryFields = {
  reference: optionalText(200),
  period: optionalText(200),
  /** Excess of distribution stated in the request, cents; null when not stated. */
  amountCents: centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' }).nullable().optional(),
  note: optionalText(2_000),
}

/** POST /api/tax-audit/distribution-inquiries: a request of CGI art. 117 received. */
export const InquiryBodySchema = z.object({
  companyId: z.string().trim().min(1).max(100),
  receivedOn: calendarDay('Date de réception invalide : utilisez le format AAAA-MM-JJ'),
  ...inquiryFields,
})
export type InquiryBody = z.infer<typeof InquiryBodySchema>

/** PATCH .../distribution-inquiries/[id]: the fields given change; answeredOn null: not answered yet. */
export const InquiryUpdateBodySchema = z.object({
  companyId: z.string().trim().min(1).max(100).optional(),
  receivedOn: calendarDay('Date de réception invalide : utilisez le format AAAA-MM-JJ').optional(),
  answeredOn: optionalCalendarDay('Date de réponse invalide : utilisez le format AAAA-MM-JJ'),
  ...inquiryFields,
})
export type InquiryUpdateBody = z.infer<typeof InquiryUpdateBodySchema>
