import { z } from 'zod'

export const AuditPackQuerySchema = z.object({
  fiscalYearId: z.string({ error: 'L’exercice est requis' }).trim().min(1, 'L’exercice est requis').max(100, 'Exercice inconnu'),
})

export const SealInvoicesBodySchema = z.object({ companyId: z.string().trim().min(1).max(100) })
