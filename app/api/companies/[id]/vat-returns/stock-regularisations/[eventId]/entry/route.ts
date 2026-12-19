import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { prepareStockRegularisationEntry } from '@/lib/vat-returns/stock-regularisations.service'
import { VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/** POST /api/companies/[id]/vat-returns/stock-regularisations/[eventId]/entry: prepares the draft entry of the regularisation of an event (never validated). */
export const POST = companyRoute({ company: fromParam(), permission: VAT_RETURN_WRITE }, async ({ companyId, params }) => NextResponse.json(await prepareStockRegularisationEntry(companyId, params.eventId as string)))
