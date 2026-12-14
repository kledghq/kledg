import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadPayrollSettings, savePayrollSettings } from '@/lib/payroll/payroll-settings.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { PayrollSettingsBodySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/settings: the establishment declared, the DSN contact, the organisms and the previous headcounts. */
export const GET = companyRoute({ company: payrollCompany(), permission: PAYROLL_READ }, async ({ companyId }) => NextResponse.json(await loadPayrollSettings(companyId), { headers: NO_CACHE_HEADERS }))

/** PUT /api/companies/[id]/payroll/settings: saves them. */
export const PUT = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: PayrollSettingsBodySchema },
  async ({ companyId, body }) => NextResponse.json(await savePayrollSettings(companyId, body)),
)
