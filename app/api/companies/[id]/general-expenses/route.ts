import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadGeneralExpenses } from '@/lib/general-expenses/load-general-expenses.service'
import { GENERAL_EXPENSES_READ, GENERAL_EXPENSES_WRITE } from '@/lib/general-expenses/permissions'
import { saveGeneralExpensesInputs } from '@/lib/general-expenses/save-general-expenses.service'
import { GeneralExpensesBodySchema, GeneralExpensesQuerySchema } from '@/lib/general-expenses/schemas'

/**
 * GET /api/companies/[id]/general-expenses?fiscalYearId=: the relevé détaillé des frais généraux (2067-SD) of the
 * exercice and of the previous one: whether it is due, the best-paid persons from the payslips, the categories
 * with their thresholds (CGI ann. IV art. 4 J), the due day. Names and pay: payroll rights.
 */
export const GET = companyRoute({ company: fromParam(), permission: GENERAL_EXPENSES_READ, query: GeneralExpensesQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadGeneralExpenses(companyId, query.fiscalYearId), { headers: NO_CACHE_HEADERS }),
)

/**
 * PUT /api/companies/[id]/general-expenses { fiscalYearId, vehiclesAndPropertyCents, travelCents, giftsCents,
 * receptionCents, note }: what the books do not say (null: not entered, the accounts count). Nothing is booked.
 */
export const PUT = companyRoute({ company: fromParam(), permission: GENERAL_EXPENSES_WRITE, body: GeneralExpensesBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await saveGeneralExpensesInputs(companyId, body, { userId: user.id })),
)
