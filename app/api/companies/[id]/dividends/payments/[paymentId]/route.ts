import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { DIVIDENDS_WRITE } from '@/lib/dividends/permissions'
import { deleteDividendPayment } from '@/lib/dividends/record-dividend-payment.service'

/** DELETE /api/companies/[id]/dividends/payments/[paymentId]: deletes a payment and its draft entry (409 once validated). */
export const DELETE = companyRoute({ company: fromParam(), permission: DIVIDENDS_WRITE }, async ({ companyId, params }) => {
  await deleteDividendPayment(companyId, params.paymentId as string)
  return NextResponse.json({ success: true })
})
