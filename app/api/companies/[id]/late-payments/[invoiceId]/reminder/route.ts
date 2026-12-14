import { z } from 'zod'
import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { exportLatePaymentReminder } from '@/lib/late-payments/export-reminder.service'
import { LATE_PAYMENTS_EXPORT } from '@/lib/late-payments/permissions'
import { enforceRateLimit } from '@/lib/rate-limit'

const Query = z.object({ format: z.enum(['pdf', 'md']).optional().default('pdf') })

/** GET /api/companies/[id]/late-payments/[invoiceId]/reminder?format=pdf|md: the reminder of a customer invoice paid late, with its penalties and indemnity. */
export const GET = companyRoute({ company: fromParam(), permission: LATE_PAYMENTS_EXPORT, query: Query }, async ({ companyId, params, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportLatePaymentReminder(companyId, params.invoiceId as string, query.format))
})
