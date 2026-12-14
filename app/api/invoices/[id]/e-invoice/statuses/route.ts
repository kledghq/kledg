import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { companyOfInvoice } from '@/lib/api/resources'
import { listInvoiceStatuses, recordInvoiceStatus, RecordStatusBodySchema } from '@/lib/e-invoicing/lifecycle.service'
import { E_INVOICE_STATUS_READ, E_INVOICE_STATUS_WRITE } from '@/lib/e-invoicing/permissions'

/** GET /api/invoices/[id]/e-invoice/statuses: the life cycle statuses of the invoice, recorded and derived from its receipts (encaissée). */
export const GET = companyRoute({ company: fromResource(companyOfInvoice), permission: E_INVOICE_STATUS_READ }, async ({ companyId, params }) =>
  NextResponse.json(await listInvoiceStatuses(companyId, params.id as string), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/invoices/[id]/e-invoice/statuses { status, occurredOn, reason?, amountCents? }: records a status read on the plateforme agréée. */
export const POST = companyRoute(
  { company: fromResource(companyOfInvoice), permission: E_INVOICE_STATUS_WRITE, body: RecordStatusBodySchema },
  async ({ companyId, params, body, user }) => NextResponse.json(await recordInvoiceStatus(companyId, params.id as string, body, { userId: user.id }), { status: 201 }),
)
