import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { downloadResponse, type GeneratedFile } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { EndOfContractQuerySchema, endOfContract } from '@/lib/payroll/end-of-contract-documents.service'
import { PAYROLL_READ } from '@/lib/payroll/permissions'

/**
 * GET /api/companies/[id]/payroll/end-of-contract?contractId=&format=json|pdf&document=certificate|receipt|france-travail:
 * the end of a contract (dates, reason, portabilité, sums of the last payslip) as JSON, or the draft of the certificat de
 * travail, the reçu pour solde de tout compte or the data of the attestation France Travail as a PDF. Never sent.
 */
export const GET = companyRoute({ company: fromParam(), permission: PAYROLL_READ, query: EndOfContractQuerySchema }, async ({ companyId, query, user }) => {
  if (query.format === 'json') return NextResponse.json(await endOfContract(companyId, query), { headers: NO_CACHE_HEADERS })
  await enforceRateLimit('export', user.id)
  return downloadResponse((await endOfContract(companyId, query)) as GeneratedFile, { 'Cache-Control': 'no-store' })
})
