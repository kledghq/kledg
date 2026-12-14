import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { createWorkStoppage, deleteWorkStoppage, listDsnEvents, updateWorkStoppage } from '@/lib/payroll/dsn/dsn-events.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { UpdateWorkStoppageBodySchema, WorkStoppageBodySchema, WorkStoppageQuerySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/stoppages: the work stoppages and the ended contracts, with the signalements sent for each. */
export const GET = companyRoute(
  { company: fromParam(), permission: PAYROLL_READ },
  async ({ companyId }) => NextResponse.json(await listDsnEvents(companyId), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/companies/[id]/payroll/stoppages { contractId, reason, lastWorkedDay, expectedEndDate, knownOn, ... }: records a work stoppage. */
export const POST = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: WorkStoppageBodySchema },
  async ({ companyId, body }) => NextResponse.json(await createWorkStoppage(companyId, body), { status: 201 }),
)

/** PATCH /api/companies/[id]/payroll/stoppages { stoppageId, returnDate, ... }: changes a work stoppage, its return to work for instance. */
export const PATCH = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: UpdateWorkStoppageBodySchema },
  async ({ companyId, body }) => NextResponse.json(await updateWorkStoppage(companyId, body)),
)

/** DELETE /api/companies/[id]/payroll/stoppages?stoppageId=...: deletes a work stoppage not signalled yet. */
export const DELETE = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, query: WorkStoppageQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await deleteWorkStoppage(companyId, query.stoppageId)),
)
