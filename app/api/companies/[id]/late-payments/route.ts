import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { loadLatePayments } from '@/lib/late-payments/load-late-payments.service'
import { LATE_PAYMENTS_READ } from '@/lib/late-payments/permissions'

/** GET /api/companies/[id]/late-payments: customer invoices paid late or unpaid with their penalties and indemnity, supplier invoices paid late or beyond the cap. */
export const GET = companyRoute({ company: fromParam(), permission: LATE_PAYMENTS_READ }, async ({ companyId }) => NextResponse.json(await loadLatePayments(companyId)))
