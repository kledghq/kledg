import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadPayslip } from '@/lib/payroll/pay-period.service'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportPayslip } from '@/lib/payroll/export-payslip.service'
import { PAYROLL_READ } from '@/lib/payroll/permissions'
import { PayslipQuerySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/payslips?payslipId=&format=pdf|json: the payslip as a PDF (default), or as JSON for its page. */
export const GET = companyRoute(
  { company: fromParam(), permission: PAYROLL_READ, query: PayslipQuerySchema },
  async ({ companyId, query, user }) => {
    if (query.format === 'json') return NextResponse.json(await loadPayslip(companyId, query.payslipId), { headers: NO_CACHE_HEADERS })
    await enforceRateLimit('export', user.id)
    return downloadResponse(await exportPayslip(companyId, query.payslipId), { 'Cache-Control': 'no-store' })
  },
)
