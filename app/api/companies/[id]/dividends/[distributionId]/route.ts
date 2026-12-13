import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { DIVIDENDS_WRITE } from '@/lib/dividends/permissions'
import { deleteDistribution, updateDistribution } from '@/lib/dividends/save-distribution.service'
import { DistributionBodySchema } from '@/lib/dividends/schemas'

/** PUT /api/companies/[id]/dividends/[distributionId]: replaces a distribution; a beneficiary paid keeps at least what it was paid. */
export const PUT = companyRoute({ company: fromParam(), permission: DIVIDENDS_WRITE, body: DistributionBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await updateDistribution(companyId, params.distributionId as string, body)),
)

/** DELETE /api/companies/[id]/dividends/[distributionId]: deletes a distribution without payments. */
export const DELETE = companyRoute({ company: fromParam(), permission: DIVIDENDS_WRITE }, async ({ companyId, params }) => {
  await deleteDistribution(companyId, params.distributionId as string)
  return NextResponse.json({ success: true })
})
