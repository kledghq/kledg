import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { DIVIDENDS_WRITE } from '@/lib/dividends/permissions'
import { prepare2777Entry } from '@/lib/dividends/prepare-2777-entry.service'
import { Form2777EntryBodySchema } from '@/lib/dividends/schemas'

/**
 * POST /api/companies/[id]/dividends/2777-entry { month: 'YYYY-MM' }: prepares the payment of the 2777-SD of the
 * month (4422, 4423 / 512) as a DRAFT, never validated. Idempotent: a matching draft is kept, a stale one
 * replaced, a validated entry left alone.
 */
export const POST = companyRoute({ company: fromParam(), permission: DIVIDENDS_WRITE, body: Form2777EntryBodySchema }, async ({ companyId, body }) => {
  const result = await prepare2777Entry(companyId, body)
  return NextResponse.json(result, { status: result.status === 'created' || result.status === 'replaced' ? 201 : 200 })
})
