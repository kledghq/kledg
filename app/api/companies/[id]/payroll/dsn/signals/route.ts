import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportSignal } from '@/lib/payroll/dsn/dsn-events.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { ExportSignalQuerySchema } from '@/lib/payroll/schemas'

/**
 * GET /api/companies/[id]/payroll/dsn/signals?kind=work_stoppage&id=...: a signalement d'évènement (work stoppage,
 * early return, end of a contract) to check and file on net-entreprises; exported again, it replaces the last one
 * sent; cancel=true withdraws the signalement of an end of contract.
 */
export const GET = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, query: ExportSignalQuerySchema },
  async ({ companyId, query, user }) => {
    await enforceRateLimit('export', user.id)
    const { file, warnings } = await exportSignal(companyId, query)
    return downloadResponse(file, { 'Cache-Control': 'no-store', 'X-Dsn-Warnings': encodeURIComponent(JSON.stringify(warnings)) })
  },
)
