import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadForm2494 } from '@/lib/invoices/form-2494.service'
import { FORM_2494_READ } from '@/lib/invoices/form-2494-permissions'
import { Form2494QuerySchema } from '@/lib/invoices/form-2494-schemas'

/** GET /api/companies/[id]/non-resident-withholding?quarter=yyyy-Tn: the 2494-SD of a quarter (Ras2494_2026_declaration.declaration of @kledg/law), the last quarter ended by default. */
export const GET = companyRoute({ company: fromParam(), permission: FORM_2494_READ, query: Form2494QuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadForm2494(companyId, { quarter: query.quarter }), { headers: NO_CACHE_HEADERS }),
)
