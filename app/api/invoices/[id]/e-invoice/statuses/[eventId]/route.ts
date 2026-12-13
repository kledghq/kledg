import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfInvoice } from '@/lib/api/resources'
import { deleteInvoiceStatus } from '@/lib/e-invoicing/lifecycle.service'
import { E_INVOICE_STATUS_WRITE } from '@/lib/e-invoicing/permissions'

/** DELETE /api/invoices/[id]/e-invoice/statuses/[eventId]: deletes a status typed by the user (a platform's status stays). */
export const DELETE = companyRoute({ company: fromResource(companyOfInvoice), permission: E_INVOICE_STATUS_WRITE }, async ({ companyId, params }) => {
  await deleteInvoiceStatus(companyId, params.id as string, params.eventId as string)
  return new NextResponse(null, { status: 204 })
})
