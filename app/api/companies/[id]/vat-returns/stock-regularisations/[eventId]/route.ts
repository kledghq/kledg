import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { deleteStockRegularisation } from '@/lib/vat-returns/stock-regularisations.service'
import { VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/** DELETE /api/companies/[id]/vat-returns/stock-regularisations/[eventId]: deletes an event whose entry is not validated. */
export const DELETE = companyRoute({ company: fromParam(), permission: VAT_RETURN_WRITE }, async ({ companyId, params }) => NextResponse.json(await deleteStockRegularisation(companyId, params.eventId as string)))
