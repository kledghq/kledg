import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { loadVatInstalments, saveVatInstalments, VatInstalmentsBodySchema, VatInstalmentsQuerySchema } from '@/lib/vat-returns/instalments.service'
import { VAT_RETURN_READ, VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/**
 * GET /api/companies/[id]/vat-returns/instalments?year=2026: the July and December instalments of the réel simplifié
 * of a year (CGI art. 287, 3), on line 57 of the previous CA12 (kept with that CA12 recorded as filed, or typed): the
 * 3514 of each with the credit of line 52 and a reduction typed, or none under 1 000 €.
 */
export const GET = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_READ, query: VatInstalmentsQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await loadVatInstalments(companyId, query.year)),
)

/**
 * PUT /api/companies/[id]/vat-returns/instalments { year, previousVatCents?, creditCents?, julyCents?, decemberCents? }:
 * what the instalments of a year need and the books do not hold. Replaces the year's amounts as a whole; nothing typed
 * removes them.
 */
export const PUT = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_WRITE, body: VatInstalmentsBodySchema },
  async ({ companyId, body, user }) => NextResponse.json(await saveVatInstalments(companyId, body, { userId: user.id })),
)
