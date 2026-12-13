import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfInvoice } from '@/lib/api/resources'
import {
  cancelInvoiceWriteOff,
  previewInvoiceWriteOff,
  writeOffInvoice,
  WriteOffInvoiceBodySchema,
  WriteOffPreviewQuerySchema,
} from '@/lib/invoices/write-off-invoice.service'

/**
 * GET /api/invoices/[id]/write-off?date=&event=&invoiceCorrected=: what
 * writing off the unpaid part of a sales invoice would book (the loss, the
 * VAT taken back, the mention of the duplicate), without writing anything.
 */
export const GET = companyRoute(
  { company: fromResource(companyOfInvoice), permission: { entries: ['read'] }, query: WriteOffPreviewQuerySchema },
  async ({ companyId, params, query }) =>
    NextResponse.json(await previewInvoiceWriteOff(companyId, params.id as string, { date: query.date, event: query.event, invoiceCorrected: query.invoiceCorrected === 'true', exceptional: query.exceptional === 'true' })),
)

/**
 * POST /api/invoices/[id]/write-off: books the write-off as a draft entry
 * (OD journal): loss on 6541 or 6544, collected VAT taken back (CGI art.
 * 272, 1; CIBS art. L214-14 from 2027), credit of the customer's account
 * (lib/invoices/write-off-invoice.service.ts).
 */
export const POST = companyRoute(
  { company: fromResource(companyOfInvoice), permission: { entries: ['create'] }, body: WriteOffInvoiceBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await writeOffInvoice(companyId, params.id as string, body), { status: 201 }),
)

/** DELETE /api/invoices/[id]/write-off: deletes the draft entry of the write-off (409 once validated). */
export const DELETE = companyRoute(
  { company: fromResource(companyOfInvoice), permission: { entries: ['delete'] } },
  async ({ companyId, params }) => NextResponse.json(await cancelInvoiceWriteOff(companyId, params.id as string)),
)
