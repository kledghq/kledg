import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { DECLARATIONS_READ, DECLARATIONS_WRITE } from '@/lib/declarations/permissions'
import {
  CorrectiveReturnBodySchema,
  CorrectiveReturnQuerySchema,
  deleteCorrectiveReturn,
  loadCorrectiveReturns,
  saveCorrectiveReturn,
} from '@/lib/late-obligations/corrective-returns.service'

/**
 * GET /api/companies/[id]/corrective-returns: the filed returns Kledg
 * prepares (CA3, CA12, 2065 and 2572, 1447, DAS2, 2777), the drafts of their
 * correction and the corrections Kledg proposes when the books changed after
 * the filing, each with the difference of duties, the interest and
 * surcharge of correcting now, the droit à l'erreur and the deadlines
 * (lib/late-obligations/corrective-return.ts, @kledg/law).
 */
export const GET = companyRoute({ company: fromParam(), permission: DECLARATIONS_READ }, async ({ companyId }) =>
  NextResponse.json(await loadCorrectiveReturns(companyId), { headers: NO_CACHE_HEADERS }),
)

/**
 * PUT /api/companies/[id]/corrective-returns { deadlineId, correctedCents?, conduct?, firstOffence?, omissions?, reason?,
 * correctionFiledOn?, status? }: drafts the correction of a filed return, or sets a proposal aside (status dismissed).
 * A draft only: Kledg never files.
 */
export const PUT = companyRoute({ company: fromParam(), permission: DECLARATIONS_WRITE, body: CorrectiveReturnBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json({ item: await saveCorrectiveReturn(companyId, body, { userId: user.id }) }),
)

/** DELETE /api/companies/[id]/corrective-returns?deadlineId=: removes the draft or the dismissal. */
export const DELETE = companyRoute({ company: fromParam(), permission: DECLARATIONS_WRITE, query: CorrectiveReturnQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await deleteCorrectiveReturn(companyId, query.deadlineId)),
)
