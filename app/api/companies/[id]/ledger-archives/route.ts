import { NextResponse } from 'next/server'
import { z } from 'zod'
import { companyRoute, fromParam } from '@/lib/api/route'
import { archiveLedgerPeriod, listLedgerArchives } from '@/lib/accounting/integrity/ledger-archive.service'
import { LEDGER_ARCHIVE_CREATE, LEDGER_ARCHIVE_READ } from '@/lib/accounting/integrity/archive-permissions'

const ArchiveBodySchema = z.object({ fiscalYearId: z.string().min(1).max(64) })

/** GET: the archives of the ledger of the company and the closed periods left to archive (CGI art. 286, I, 3° bis). */
export const GET = companyRoute({ company: fromParam(), permission: LEDGER_ARCHIVE_READ }, async ({ companyId }) => NextResponse.json(await listLedgerArchives(companyId)))

/** POST { fiscalYearId }: archives the next closed period of the year (FEC of the period, notice, manifest), append only. */
export const POST = companyRoute(
  { company: fromParam(), permission: LEDGER_ARCHIVE_CREATE, body: ArchiveBodySchema },
  async ({ companyId, body, user }) => NextResponse.json(await archiveLedgerPeriod(companyId, body.fiscalYearId, user.id), { status: 201 }),
)
