import { NextResponse } from 'next/server'
import { companyRoute, fromBody } from '@/lib/api/route'
import { TagLinesBodySchema, tagLines } from '@/lib/analytics/lines-to-tag.service'

/** POST { companyId, axisId, lineIds, tagId | keyId }: tags the lines, entry by entry; refused entries are listed. */
export const POST = companyRoute(
  { company: fromBody(), permission: { entries: ['update'] }, body: TagLinesBodySchema },
  async ({ companyId, body }) => NextResponse.json(await tagLines(companyId, body)),
)
