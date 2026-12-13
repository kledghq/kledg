import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { DIVIDENDS_WRITE } from '@/lib/dividends/permissions'
import { recordDividendPayment } from '@/lib/dividends/record-dividend-payment.service'
import { PaymentBodySchema } from '@/lib/dividends/schemas'

/**
 * POST /api/companies/[id]/dividends/payments { distributionId, beneficiaryId, paidOn, grossCents }: records the
 * payment of a dividend, computes what is withheld on its day and prepares its entry (457 / 4422, 4423 / 512) as
 * a DRAFT. The money is paid by the user, from the bank.
 */
export const POST = companyRoute({ company: fromParam(), permission: DIVIDENDS_WRITE, body: PaymentBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await recordDividendPayment(companyId, body, { userId: user.id }), { status: 201 }),
)
