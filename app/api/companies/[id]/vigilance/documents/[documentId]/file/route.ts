import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { fileResponseHeaders } from '@/lib/api/files'
import { readVigilanceDocumentFile } from '@/lib/vigilance/manage-vigilance.service'
import { VIGILANCE_READ } from '@/lib/vigilance/permissions'

/** GET /api/companies/[id]/vigilance/documents/[documentId]/file: the file of a document, read from the storage of the instance. */
export const GET = companyRoute({ company: fromParam(), permission: VIGILANCE_READ }, async ({ companyId, params }) => {
  const file = await readVigilanceDocumentFile(companyId, params.documentId as string)
  return new NextResponse(new Uint8Array(file.body), { headers: fileResponseHeaders(file.contentType, file.fileName) })
})
