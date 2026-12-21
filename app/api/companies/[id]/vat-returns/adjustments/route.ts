import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { saveVatAdjustments, VatAdjustmentsBodySchema } from '@/lib/vat-returns/adjustments.service'
import { VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/**
 * PUT /api/companies/[id]/vat-returns/adjustments { period, exciseCreditCents?, exciseDueCents?, assimilatedTaxesCents?, groupMember?, baseLines? }:
 * what the return of a period asks and the books do not hold (energy excise, taxes assimilées, payment group, typed
 * lines). Replaces the period's amounts as a whole; nothing typed removes them.
 */
export const PUT = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_WRITE, body: VatAdjustmentsBodySchema },
  async ({ companyId, body, user }) => NextResponse.json(await saveVatAdjustments(companyId, body, { userId: user.id })),
)
