import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { loadCompanyChange } from '@/lib/company-changes/load-company-changes.service'
import { CHANGES_READ, CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { cancelCompanyChange, recordChangeFormalities } from '@/lib/company-changes/record-company-change.service'
import { FormalitiesBodySchema } from '@/lib/company-changes/schemas'

/** GET /api/companies/[id]/company-changes/[changeId]: one change with its notice, documents and deadline. */
export const GET = companyRoute({ company: fromParam(), permission: CHANGES_READ }, async ({ companyId, params }) => NextResponse.json(await loadCompanyChange(companyId, params.changeId as string)))

/** PATCH /api/companies/[id]/company-changes/[changeId] { noticePublishedOn?, noticeMedium?, filedOn? }: records the legal notice and the filing. */
export const PATCH = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: FormalitiesBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await recordChangeFormalities(companyId, params.changeId as string, body)),
)

/** DELETE /api/companies/[id]/company-changes/[changeId]: cancels a change recorded by error, with its decision (the last of the register). */
export const DELETE = companyRoute({ company: fromParam(), permission: CHANGES_WRITE }, async ({ companyId, params }) => NextResponse.json(await cancelCompanyChange(companyId, params.changeId as string)))
