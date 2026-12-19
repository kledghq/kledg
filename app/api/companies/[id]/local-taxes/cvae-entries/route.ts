import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { CvaeEntryBodySchema, prepareCvaeEntry } from '@/lib/local-taxes/prepare-cvae-entry.service'
import { LOCAL_TAXES_WRITE } from '@/lib/local-taxes/permissions'

/**
 * POST /api/companies/[id]/local-taxes/cvae-entries { year, kind: 'acompte-1' | 'acompte-2' | 'liquidation' }:
 * prepares the payment of a relevé 1329-AC or of the balance of the 1329-DEF (63511 and 63513 / 512), or the excess to
 * refund (447 / 63511, 63513), as a DRAFT, never validated. Idempotent: a matching draft is kept, a stale one replaced,
 * a validated entry left alone.
 */
export const POST = companyRoute(
  { company: fromParam(), permission: LOCAL_TAXES_WRITE, body: CvaeEntryBodySchema },
  async ({ companyId, body }) => {
    const result = await prepareCvaeEntry(companyId, body)
    return NextResponse.json(result, { status: result.status === 'created' || result.status === 'replaced' ? 201 : 200 })
  },
)
