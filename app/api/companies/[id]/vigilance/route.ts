import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadVigilance } from '@/lib/vigilance/load-vigilance.service'
import { VIGILANCE_READ } from '@/lib/vigilance/permissions'

/**
 * GET /api/companies/[id]/vigilance: the suppliers billed at least the threshold of the obligation of vigilance over
 * twelve months, with their URSSAF attestation and proof of registration, the state of each and the next one due.
 */
export const GET = companyRoute({ company: fromParam(), permission: VIGILANCE_READ }, async ({ companyId }) =>
  NextResponse.json(await loadVigilance(companyId), { headers: NO_CACHE_HEADERS }),
)
