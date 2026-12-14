/** Query of the routes of the description of the accounting procedures. Pure (zod only). */

import { z } from 'zod'

/** ?format= of GET /api/accounting-procedures/export. */
export const ProceduresExportQuerySchema = z.object({
  format: z.enum(['pdf', 'md'], { error: 'Format attendu : pdf ou md' }).optional().default('pdf'),
})
