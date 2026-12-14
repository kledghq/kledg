import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { deleteVigilanceDocument } from '@/lib/vigilance/manage-vigilance.service'
import { VIGILANCE_WRITE } from '@/lib/vigilance/permissions'

/** DELETE /api/companies/[id]/vigilance/documents/[documentId]: removes a document, and its file when nothing else uses it. */
export const DELETE = companyRoute({ company: fromParam(), permission: VIGILANCE_WRITE }, async ({ companyId, params }) => {
  await deleteVigilanceDocument(companyId, params.documentId as string)
  return new NextResponse(null, { status: 204 })
})
