import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { createWorkAccident, deleteWorkAccident, listWorkAccidents, updateWorkAccident } from '@/lib/payroll/work-accidents.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { UpdateWorkAccidentBodySchema, WorkAccidentBodySchema, WorkAccidentQuerySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/accidents: the work accidents, with the deadline of their declaration to the CPAM. */
export const GET = companyRoute(
  { company: fromParam(), permission: PAYROLL_READ },
  async ({ companyId }) => NextResponse.json(await listWorkAccidents(companyId), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/companies/[id]/payroll/accidents { contractId, occurredOn, knownOn, ... }: records a work accident. */
export const POST = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: WorkAccidentBodySchema },
  async ({ companyId, body }) => NextResponse.json(await createWorkAccident(companyId, body), { status: 201 }),
)

/** PATCH /api/companies/[id]/payroll/accidents { accidentId, declaredOn, ... }: changes a work accident, its declaration for instance. */
export const PATCH = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: UpdateWorkAccidentBodySchema },
  async ({ companyId, body }) => NextResponse.json(await updateWorkAccident(companyId, body)),
)

/** DELETE /api/companies/[id]/payroll/accidents?accidentId=...: deletes a work accident not declared yet. */
export const DELETE = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, query: WorkAccidentQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await deleteWorkAccident(companyId, query.accidentId)),
)
