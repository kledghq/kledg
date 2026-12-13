import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { openShareRegister } from '@/lib/registers/record-share-movement.service'
import { OpenRegisterBodySchema } from '@/lib/registers/schemas'

/** POST /api/companies/[id]/registers/open { date, note? }: opens the register with one opening movement per holder of the capital table. */
export const POST = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE, body: OpenRegisterBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await openShareRegister(companyId, body, { userId: user.id }), { status: 201 }),
)
