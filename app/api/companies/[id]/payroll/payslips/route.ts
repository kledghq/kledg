import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportPayslip } from '@/lib/payroll/export-payslip.service'
import { PAYROLL_READ } from '@/lib/payroll/permissions'
import { PayslipQuerySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/payslips?payslipId=: the payslip as a PDF. */
export const GET = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_READ, query: PayslipQuerySchema },
  async ({ companyId, query, user }) => {
    await enforceRateLimit('export', user.id)
    return downloadResponse(await exportPayslip(companyId, query.payslipId), { 'Cache-Control': 'no-store' })
  },
)
