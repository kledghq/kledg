/**
 * Requests of CGI art. 117 (docs/controle-fiscal.md): GET lists them with
 * their thirty days, the presumed distributed amounts per beneficiary and
 * the fine at stake; POST records one received. Rules in lib/tax-audit.
 */

import { NextResponse } from 'next/server'
import { companyRoute, fromBody, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadDistributionInquiries, recordDistributionInquiry } from '@/lib/tax-audit/manage-distribution-inquiries.service'
import { TAX_AUDIT_READ, TAX_AUDIT_WRITE } from '@/lib/tax-audit/permissions'
import { InquiryBodySchema } from '@/lib/tax-audit/schemas'

/** GET /api/tax-audit/distribution-inquiries?companyId= */
export const GET = companyRoute({ company: fromQuery(), permission: TAX_AUDIT_READ }, async ({ companyId }) => {
  return NextResponse.json(await loadDistributionInquiries(companyId), { headers: NO_CACHE_HEADERS })
})

/** POST /api/tax-audit/distribution-inquiries { companyId, receivedOn, reference?, period?, amountCents?, note? } */
export const POST = companyRoute({ company: fromBody(), permission: TAX_AUDIT_WRITE, body: InquiryBodySchema }, async ({ companyId, body, user }) => {
  return NextResponse.json(await recordDistributionInquiry(companyId, body, { userId: user.id }), { status: 201 })
})
