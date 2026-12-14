/**
 * Description of the accounting procedures (C. com. art. R123-172,
 * docs/procedures-comptables.md): GET reads the document Kledg writes from
 * the company's settings and books, with the retention schedule of each
 * fiscal year (C. com. L123-22, LPF L102 B). Rules in lib/accounting-procedures.
 */

import { NextResponse } from 'next/server'
import { companyRoute, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { getAccountingProcedures } from '@/lib/accounting-procedures/get-accounting-procedures.service'
import { PROCEDURES_EXPORT } from '@/lib/accounting-procedures/permissions'

/** GET /api/accounting-procedures?companyId=: whether the document is due, the retention schedule and the document as Markdown. */
export const GET = companyRoute({ company: fromQuery(), permission: PROCEDURES_EXPORT }, async ({ companyId }) => {
  const view = await getAccountingProcedures(companyId)
  return NextResponse.json({ required: view.required, retention: view.retention, title: view.document.title, markdown: renderMarkdown(view.document) }, { headers: NO_CACHE_HEADERS })
})
