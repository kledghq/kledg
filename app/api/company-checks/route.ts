import { NextResponse } from 'next/server'
import { companyRoute, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadCompanyChecks } from '@/lib/company-checks/load-company-checks.service'
import { COMPANY_CHECKS_READ } from '@/lib/company-checks/permissions'

/** GET /api/company-checks?companyId=: standing checks of the company (bank account, C. com. L123-24; associé current account in debit, CGI 111 a, C. com. L227-12). */
export const GET = companyRoute({ company: fromQuery(), permission: COMPANY_CHECKS_READ }, async ({ companyId }) => {
  return NextResponse.json(await loadCompanyChecks(companyId), { headers: NO_CACHE_HEADERS })
})
