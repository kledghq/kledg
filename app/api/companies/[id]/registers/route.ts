import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadRegisters } from '@/lib/registers/load-registers.service'
import { REGISTERS_READ } from '@/lib/registers/permissions'

/**
 * GET /api/companies/[id]/registers: the register of the movements of registered shares with the account of each
 * holder, the beneficial owners derived from it with their history and the deadline of each change, the register
 * of decisions with the approvals and distributions still to inscribe, and the consistency warnings.
 */
export const GET = companyRoute({ company: fromParam(), permission: REGISTERS_READ }, async ({ companyId }) =>
  NextResponse.json(await loadRegisters(companyId), { headers: NO_CACHE_HEADERS }),
)
