import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { createEquityGain, deleteEquityGain, listEquityGains, updateEquityGain } from '@/lib/payroll/equity-gains.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { EquityGainBodySchema, EquityGainQuerySchema, UpdateEquityGainBodySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/equity-gains: the exercises and acquisitions of stock options, free shares and BSPCE, with the statement and the withholding each calls for. */
export const GET = companyRoute(
  { company: fromParam(), permission: PAYROLL_READ },
  async ({ companyId }) => NextResponse.json(await listEquityGains(companyId), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/companies/[id]/payroll/equity-gains { beneficiaryName, plan, grantedOn, acquiredOn, soldOn, gainCents, nonResident, ... }: records one. */
export const POST = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: EquityGainBodySchema },
  async ({ companyId, body }) => NextResponse.json(await createEquityGain(companyId, body), { status: 201 }),
)

/** PATCH /api/companies/[id]/payroll/equity-gains { equityGainId, ... }: changes one (the sale and the gain, for instance). */
export const PATCH = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: UpdateEquityGainBodySchema },
  async ({ companyId, body }) => NextResponse.json(await updateEquityGain(companyId, body)),
)

/** DELETE /api/companies/[id]/payroll/equity-gains?equityGainId=...: deletes one. */
export const DELETE = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, query: EquityGainQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await deleteEquityGain(companyId, query.equityGainId)),
)
