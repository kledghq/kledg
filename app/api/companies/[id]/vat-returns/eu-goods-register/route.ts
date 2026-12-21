import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { addEuGoodsMovement, EuGoodsMovementBodySchema, loadEuGoodsRegister } from '@/lib/vat-returns/eu-goods-register.service'
import { VAT_RETURN_READ, VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/** GET /api/companies/[id]/vat-returns/eu-goods-register: the register of goods moved with another member state without a sale (CGI art. 286 quater; CIBS art. L216-42 and L216-43), with what euGoodsRegister says of each movement and the fines. */
export const GET = companyRoute({ company: fromParam(), permission: VAT_RETURN_READ }, async ({ companyId }) => NextResponse.json(await loadEuGoodsRegister(companyId), { headers: NO_CACHE_HEADERS }))

/** POST /api/companies/[id]/vat-returns/eu-goods-register { situation, memberState, movedOn, description, quantity?, valueCents?, counterparty?, closedOn? }: records a movement. */
export const POST = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_WRITE, body: EuGoodsMovementBodySchema },
  async ({ companyId, body, user }) => NextResponse.json(await addEuGoodsMovement(companyId, body, { userId: user.id }), { status: 201 }),
)
