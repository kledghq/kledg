import { NextResponse } from 'next/server'
import { z } from 'zod'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_READ } from '@/lib/registers/permissions'
import { loadAgreementsReview } from '@/lib/registers/review-agreements.service'

const Query = z.object({ fiscalYearId: z.string({ error: 'Indiquez l’exercice (fiscalYearId)' }).min(1).max(100) })

/**
 * GET /api/companies/[id]/registers/agreements?fiscalYearId=: the agreements with the président or the associé unique the books
 * of the exercice reveal (current account 455, its interest 6615, purchases from a supplier named as one of them), whether the
 * register of decisions mentions them (C. com. L227-10), and a debit current account of the président (L227-12).
 */
export const GET = companyRoute({ company: fromParam(), permission: REGISTERS_READ, query: Query }, async ({ companyId, query }) =>
  NextResponse.json(await loadAgreementsReview(companyId, query.fiscalYearId)),
)
