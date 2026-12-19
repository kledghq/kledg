import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { deleteEuGoodsMovement } from '@/lib/vat-returns/eu-goods-register.service'
import { VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/** DELETE /api/companies/[id]/vat-returns/eu-goods-register/[movementId]: deletes a movement of the register. */
export const DELETE = companyRoute({ company: fromParam(), permission: VAT_RETURN_WRITE }, async ({ companyId, params }) => NextResponse.json(await deleteEuGoodsMovement(companyId, params.movementId as string)))
