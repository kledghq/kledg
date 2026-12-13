import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { FixedAssetVatRegularisationBodySchema, prepareFixedAssetVatRegularisation } from '@/lib/vat-deduction/prepare-fixed-asset-regularisation.service'
import { VAT_DEDUCTION_WRITE } from '@/lib/vat-deduction/permissions'

/**
 * POST /api/companies/[id]/vat-deduction/fixed-assets { year }: the yearly regularisations of the VAT deducted on
 * fixed assets (CGI ann. II art. 207, II; CIBS art. L223-25 from 2027) of a finished year as DRAFT entries dated
 * 31 March of the following year, one for the complements of deduction (44562 / 758) and one for the VAT to pay
 * back (6352 / 44562), never validated. Idempotent: a matching draft is kept, a stale one replaced or deleted, a
 * validated entry left alone.
 */
export const POST = companyRoute(
  { company: fromParam(), permission: VAT_DEDUCTION_WRITE, body: FixedAssetVatRegularisationBodySchema },
  async ({ companyId, body }) => {
    const result = await prepareFixedAssetVatRegularisation(companyId, body)
    return NextResponse.json(result, { status: result.drafts.some((d) => d.status === 'created' || d.status === 'replaced') ? 201 : 200 })
  },
)
