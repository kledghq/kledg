import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { CHANGES_READ, CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { loadStatutes, saveStatutes } from '@/lib/company-changes/statutes.service'
import { StatutesBodySchema } from '@/lib/company-changes/statutes'

/** GET /api/companies/[id]/statutes: the text of the statuts on file and the text updated with the changes decided since. */
export const GET = companyRoute({ company: fromParam(), permission: CHANGES_READ }, async ({ companyId }) => NextResponse.json(await loadStatutes(companyId)))

/** PUT /api/companies/[id]/statutes { asOf, articles: [{ number, title, text, clause }] }: saves the text of the statuts (a new version replaces the former). */
export const PUT = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: StatutesBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await saveStatutes(companyId, body, { userId: user.id })),
)
