import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfInvoice } from '@/lib/api/resources'
import { DocumentAnalyticsBodySchema, getDocumentAnalytics, setDocumentAnalytics } from '@/lib/analytics/document-analytics.service'

/** GET /api/invoices/[id]/analytics: the analytic tags of an invoice (#197), given to its entry when it is posted. */
export const GET = companyRoute({ company: fromResource(companyOfInvoice), permission: { entries: ['read'] } }, async ({ companyId, params }) =>
  NextResponse.json(await getDocumentAnalytics('invoice', companyId, params.id as string)),
)

/** PUT /api/invoices/[id]/analytics { analytics: [{ axisId, tagId | keyId }] }: replaces them while it is not posted (409 after). */
export const PUT = companyRoute(
  { company: fromResource(companyOfInvoice), permission: { entries: ['update'] }, body: DocumentAnalyticsBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await setDocumentAnalytics('invoice', companyId, params.id as string, body.analytics)),
)
