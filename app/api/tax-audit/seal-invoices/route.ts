import { NextResponse } from 'next/server'
import { companyRoute, fromBody } from '@/lib/api/route'
import { sealPostedInvoices } from '@/lib/invoices/verify-invoices-integrity.service'
import { TAX_AUDIT_SEAL } from '@/lib/tax-audit/permissions'
import { SealInvoicesBodySchema } from '@/lib/tax-audit/schemas'

/** POST /api/tax-audit/seal-invoices { companyId }: seals the posted invoices without a seal (posted before Kledg sealed invoices, LPF L102 B bis). */
export const POST = companyRoute({ company: fromBody(), permission: TAX_AUDIT_SEAL, body: SealInvoicesBodySchema }, async ({ companyId }) => {
  return NextResponse.json(await sealPostedInvoices(companyId))
})
