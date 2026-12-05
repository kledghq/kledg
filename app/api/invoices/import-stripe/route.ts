import { NextResponse } from 'next/server'
import { companyRoute, fromBody } from '@/lib/api/route'
import { ImportStripeBodySchema, importStripeInvoices } from '@/lib/invoices/import-stripe-invoices.service'

/**
 * POST /api/invoices/import-stripe { companyId, since? }
 * Imports Stripe invoices and their customers (read only, idempotent by
 * Stripe id), then books their Stripe payments against them. Rate limited
 * like every bank API call.
 */
export const POST = companyRoute(
  { company: fromBody(), permission: { entries: ['create'] }, body: ImportStripeBodySchema },
  async ({ companyId, body, authorize }) => {
    authorize({ banking: ['read'] })
    return NextResponse.json(await importStripeInvoices(companyId, { since: body.since }))
  },
)
