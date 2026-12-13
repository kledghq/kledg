import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { FEES_RETURN_WRITE } from '@/lib/fees-return/permissions'
import { saveFeesBeneficiary } from '@/lib/fees-return/save-fees-beneficiary.service'
import { FeesBeneficiaryBodySchema } from '@/lib/fees-return/schemas'

/**
 * PUT /api/companies/[id]/fees-return/beneficiaries/[tiersId] { profession?, excluded?, note? }: the profession of a
 * beneficiary of fees, or leaves it out of the declaration (with why). Fields left out keep their value.
 */
export const PUT = companyRoute({ company: fromParam(), permission: FEES_RETURN_WRITE, body: FeesBeneficiaryBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await saveFeesBeneficiary(companyId, params.tiersId as string, body)),
)
