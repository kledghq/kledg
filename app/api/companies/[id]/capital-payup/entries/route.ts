import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { CapitalEntryBodySchema, prepareCapitalEntry } from '@/lib/company-changes/prepare-capital-entry.service'

/** POST /api/companies/[id]/capital-payup/entries { kind: change|call|payment, changeId | callId }: prepares the draft entry of a step of the capital. */
export const POST = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: CapitalEntryBodySchema }, async ({ companyId, body }) =>
  NextResponse.json(await prepareCapitalEntry(companyId, body)),
)
