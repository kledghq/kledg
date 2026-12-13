/**
 * What the user types for the liasse fiscale of a fiscal year
 * (docs/liasse-fiscale.md, "Saisies"): the figures neither the books nor
 * the fixed asset register hold (revaluation, derogatory depreciation by
 * line, deferred gains, special reserves). Rules in lib/liasse/answers.ts.
 */

import { NextResponse } from 'next/server'
import { companyRoute, fromBody, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { LiasseAnswersBodySchema, LiasseAnswersQuerySchema } from '@/lib/liasse/answers'
import { getLiasseAnswers, saveLiasseAnswers } from '@/lib/liasse/liasse-answers.service'

/** GET /api/reports/liasse/answers?companyId=&fiscalYearId=: the grids typed, amounts in cents. */
export const GET = companyRoute({ company: fromQuery(), permission: { reports: ['read'] }, query: LiasseAnswersQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await getLiasseAnswers(companyId, query.fiscalYearId), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/reports/liasse/answers { companyId, fiscalYearId, answers }: the grids given replace the saved ones, the others stay. */
export const PUT = companyRoute({ company: fromBody(), permission: { closing: ['execute'] }, body: LiasseAnswersBodySchema }, async ({ companyId, user, body }) =>
  NextResponse.json(await saveLiasseAnswers(companyId, body.fiscalYearId, body.answers, user.id), { headers: NO_CACHE_HEADERS }),
)
