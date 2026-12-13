import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { cancelLastShareMovement } from '@/lib/registers/record-share-movement.service'

/** DELETE /api/companies/[id]/registers/movements/[movementId]: cancels the last inscription of the register (an input error). */
export const DELETE = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE }, async ({ companyId, params }) =>
  NextResponse.json(await cancelLastShareMovement(companyId, params.movementId as string)),
)
