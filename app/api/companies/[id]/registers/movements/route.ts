import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { recordShareMovement } from '@/lib/registers/record-share-movement.service'
import { MovementBodySchema } from '@/lib/registers/schemas'

/**
 * POST /api/companies/[id]/registers/movements { kind, date, fromShareholderId?, toShareholderId?, shares,
 * shareCategory?, firstShareNumber?, lastShareNumber?, amountCents?, orderDate?, pledgee?, releasesId?, decisionId?,
 * note? }: inscribes a movement at the next number; the capital table and the share capital follow the register.
 */
export const POST = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE, body: MovementBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await recordShareMovement(companyId, body, { userId: user.id }), { status: 201 }),
)
