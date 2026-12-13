import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { cancelLastDecision } from '@/lib/registers/record-decision.service'

/** DELETE /api/companies/[id]/registers/decisions/[decisionId]: cancels the last entry of the register of decisions (an input error). */
export const DELETE = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE }, async ({ companyId, params }) =>
  NextResponse.json(await cancelLastDecision(companyId, params.decisionId as string)),
)
