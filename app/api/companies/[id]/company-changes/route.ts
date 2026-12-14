import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { loadCompanyChanges } from '@/lib/company-changes/load-company-changes.service'
import { CHANGES_READ, CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { recordCompanyChange } from '@/lib/company-changes/record-company-change.service'
import { ChangeBodySchema } from '@/lib/company-changes/schemas'

/** GET /api/companies/[id]/company-changes: the changes of the company with their notice, documents and deadline. */
export const GET = companyRoute({ company: fromParam(), permission: CHANGES_READ }, async ({ companyId }) => NextResponse.json(await loadCompanyChanges(companyId)))

/**
 * POST /api/companies/[id]/company-changes { kind, decidedOn, effectiveOn?, ... }: records a change (président, seat,
 * cash capital increase, reduction, name, purpose, statuts), its decision inscribed in the register of decisions; the
 * company data follows it at once when its effective day has come.
 */
export const POST = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: ChangeBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await recordCompanyChange(companyId, body, { userId: user.id }), { status: 201 }),
)
