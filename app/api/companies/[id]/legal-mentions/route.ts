import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadLegalMentions } from '@/lib/legal-mentions/load-legal-mentions.service'
import { LEGAL_MENTIONS_READ } from '@/lib/legal-mentions/permissions'

/**
 * GET /api/companies/[id]/legal-mentions: the identity mentions of the company (name, legal form and capital, SIREN,
 * RCS and city of the greffe, seat; the VAT number of its invoices) as its documents and its website state them
 * (C. com. R123-237, R123-238), the texts to copy, and what is missing.
 */
export const GET = companyRoute({ company: fromParam(), permission: LEGAL_MENTIONS_READ }, async ({ companyId }) =>
  NextResponse.json(await loadLegalMentions(companyId), { headers: NO_CACHE_HEADERS }),
)
