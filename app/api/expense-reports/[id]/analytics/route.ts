import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfExpenseReport } from '@/lib/api/resources'
import { DocumentAnalyticsBodySchema, getDocumentAnalytics, setDocumentAnalytics } from '@/lib/analytics/document-analytics.service'

/** GET /api/expense-reports/[id]/analytics: the analytic tags of an expense report (#197), given to its entry when it is posted. */
export const GET = companyRoute({ company: fromResource(companyOfExpenseReport), permission: { entries: ['read'] } }, async ({ companyId, params }) =>
  NextResponse.json(await getDocumentAnalytics('expense_report', companyId, params.id as string)),
)

/** PUT /api/expense-reports/[id]/analytics { analytics: [{ axisId, tagId | keyId }] }: replaces them while it is not posted (409 after). */
export const PUT = companyRoute(
  { company: fromResource(companyOfExpenseReport), permission: { entries: ['update'] }, body: DocumentAnalyticsBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await setDocumentAnalytics('expense_report', companyId, params.id as string, body.analytics)),
)
