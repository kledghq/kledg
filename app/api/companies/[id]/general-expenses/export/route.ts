import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportGeneralExpenses } from '@/lib/general-expenses/export-general-expenses.service'
import { GENERAL_EXPENSES_EXPORT } from '@/lib/general-expenses/permissions'
import { GeneralExpensesQuerySchema } from '@/lib/general-expenses/schemas'

/** GET /api/companies/[id]/general-expenses/export?fiscalYearId=: the relevé des frais généraux (2067-SD) as a PDF worksheet. */
export const GET = companyRoute({ company: fromParam(), permission: GENERAL_EXPENSES_EXPORT, query: GeneralExpensesQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportGeneralExpenses(companyId, query))
})
