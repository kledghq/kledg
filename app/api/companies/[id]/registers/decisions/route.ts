import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { recordDecision } from '@/lib/registers/record-decision.service'
import { DecisionBodySchema } from '@/lib/registers/schemas'

/**
 * POST /api/companies/[id]/registers/decisions { kind, ... }: inscribes a decision at the next number of the register
 * of decisions, its text frozen: the approval of the accounts (fiscalYearId) and a distribution (distributionId) from
 * their pages, the other kinds from what is entered.
 */
export const POST = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE, body: DecisionBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await recordDecision(companyId, body, { userId: user.id }), { status: 201 }),
)
