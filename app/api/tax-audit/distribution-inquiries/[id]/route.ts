import { NextResponse } from 'next/server'
import { companyRoute, fromQuery } from '@/lib/api/route'
import { deleteDistributionInquiry, updateDistributionInquiry } from '@/lib/tax-audit/manage-distribution-inquiries.service'
import { TAX_AUDIT_WRITE } from '@/lib/tax-audit/permissions'
import { InquiryUpdateBodySchema } from '@/lib/tax-audit/schemas'

/** PATCH /api/tax-audit/distribution-inquiries/[id]?companyId= { answeredOn?, receivedOn?, reference?, period?, amountCents?, note? } */
export const PATCH = companyRoute({ company: fromQuery(), permission: TAX_AUDIT_WRITE, body: InquiryUpdateBodySchema }, async ({ companyId, params, body }) => {
  return NextResponse.json(await updateDistributionInquiry(companyId, params.id as string, body))
})

/** DELETE /api/tax-audit/distribution-inquiries/[id]?companyId= */
export const DELETE = companyRoute({ company: fromQuery(), permission: TAX_AUDIT_WRITE }, async ({ companyId, params }) => {
  await deleteDistributionInquiry(companyId, params.id as string)
  return new NextResponse(null, { status: 204 })
})
