import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { DECLARATIONS_READ } from '@/lib/declarations/permissions'
import { loadLateObligations } from '@/lib/late-obligations/load-late-obligations.service'

/**
 * GET /api/companies/[id]/late-obligations: the deadlines of the calendar
 * missed or met late, each with its risk today and later, the next step of
 * the administration, the actions and the letter drafts (lib/late-obligations).
 * Reading only: Kledg never files, pays or sends.
 */
export const GET = companyRoute({ company: fromParam(), permission: DECLARATIONS_READ }, async ({ companyId }) =>
  NextResponse.json(await loadLateObligations(companyId), { headers: NO_CACHE_HEADERS }),
)
