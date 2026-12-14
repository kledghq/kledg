import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { listPayMonths } from '@/lib/payroll/pay-period.service'
import { PAYROLL_READ } from '@/lib/payroll/permissions'
import { parisIsoDay } from '@/lib/utils/date'

/** GET /api/companies/[id]/payroll/months: the months of the payroll with their status, and the month to work on. */
export const GET = companyRoute({ company: fromParam(), permission: PAYROLL_READ }, async ({ companyId }) =>
  NextResponse.json(await listPayMonths(companyId, parisIsoDay(new Date())), { headers: NO_CACHE_HEADERS }),
)
