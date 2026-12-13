import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfFixedAsset } from '@/lib/api/resources'
import { VatChangeOfUseBodySchema, prepareVatChangeOfUse } from '@/lib/vat-deduction/prepare-fixed-asset-regularisation.service'

/**
 * POST /api/fixed-assets/[id]/vat-change { date, kind, newPercent, dryRun }: the global regularisation of the VAT
 * deducted on the asset when its use changes (CGI ann. II art. 207, III, 1, 3°: the rules change its coefficient
 * d'admission; 4°: its coefficient de taxation takes a new value). With dryRun, only computes; otherwise prepares
 * the DRAFT entry on the day of the change and records the new reference coefficient on the asset (art. 207, V, 2).
 * 409 from 2027 (CIBS art. L223-34), without the VAT borne, or once the period is over.
 */
export const POST = companyRoute(
  // The asset changes and a draft entry is created
  { company: fromResource(companyOfFixedAsset), permission: { ledger: ['manage'], entries: ['create'] }, body: VatChangeOfUseBodySchema },
  async ({ params, companyId, body }) => {
    const result = await prepareVatChangeOfUse(companyId, params.id as string, body)
    return NextResponse.json(result, { status: result.draft?.status === 'created' || result.draft?.status === 'replaced' ? 201 : 200 })
  },
)
