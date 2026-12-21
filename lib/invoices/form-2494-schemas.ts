import { z } from 'zod'
import { QUARTER_KEY_PATTERN } from './form-2494'

export const Form2494QuerySchema = z.object({
  quarter: z.string().regex(QUARTER_KEY_PATTERN, 'Trimestre invalide\u00a0: aaaa-Tn attendu.').optional(),
})
export const Form2494ExportQuerySchema = z.object({
  quarter: z.string({ error: 'Indiquez le trimestre (aaaa-Tn)' }).regex(QUARTER_KEY_PATTERN, 'Trimestre invalide\u00a0: aaaa-Tn attendu.'),
  format: z.enum(['pdf', 'csv'], { error: 'Format attendu\u00a0: pdf ou csv' }).default('pdf'),
})
export type Form2494ExportQuery = z.infer<typeof Form2494ExportQuerySchema>
