import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { REGISTERS_READ } from '@/lib/registers/permissions'
import { loadSmeStatements } from '@/lib/registers/sme-statements.service'

/** GET /api/companies/[id]/registers/sme-statements: the cash subscriptions of natural persons and their état individuel IR-PME (CGI ann. III art. 46 AI bis), conditions pre-filled. */
export const GET = companyRoute({ company: fromParam(), permission: REGISTERS_READ }, async ({ companyId }) => NextResponse.json(await loadSmeStatements(companyId), { headers: NO_CACHE_HEADERS }))
