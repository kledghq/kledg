/**
 * Tax audit and retention (docs/controle-fiscal.md): GET reads where the
 * invoices are stored (LPF L102 C), the check of their integrity (LPF
 * L102 B bis), the retention schedule and the fiscal years that can be
 * packed. Rules in lib/tax-audit.
 */

import { NextResponse } from 'next/server'
import { companyRoute, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { getTaxAudit } from '@/lib/tax-audit/get-tax-audit.service'
import { TAX_AUDIT_READ } from '@/lib/tax-audit/permissions'

/** GET /api/tax-audit?companyId= */
export const GET = companyRoute({ company: fromQuery(), permission: TAX_AUDIT_READ }, async ({ companyId }) => {
  return NextResponse.json(await getTaxAudit(companyId), { headers: NO_CACHE_HEADERS })
})
