import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportDsn, importDsn } from '@/lib/payroll/dsn/dsn.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { ExportDsnQuerySchema, ImportDsnBodySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/dsn?month=2026-03&test=true: the DSN mensuelle of the month, to check and file on net-entreprises. */
export const GET = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, query: ExportDsnQuerySchema },
  async ({ companyId, query, user }) => {
    await enforceRateLimit('export', user.id)
    const { file, warnings } = await exportDsn(companyId, query)
    // What the file leaves out, URI-encoded JSON (headers are ASCII).
    return downloadResponse(file, { 'Cache-Control': 'no-store', 'X-Dsn-Warnings': encodeURIComponent(JSON.stringify(warnings)) })
  },
)

/** POST /api/companies/[id]/payroll/dsn { fileName, content }: imports the DSN of a past month (employees, contracts, year-to-date amounts). */
export const POST = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: ImportDsnBodySchema },
  async ({ companyId, body, user }) => {
    await enforceRateLimit('import', user.id)
    return NextResponse.json(await importDsn(companyId, body), { status: 201 })
  },
)
