import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { verifyLedgerArchive } from '@/lib/accounting/integrity/ledger-archive.service'
import { LEDGER_ARCHIVE_READ } from '@/lib/accounting/integrity/archive-permissions'

/** GET: checks an archive (SHA-256 of the ZIP, hash of the entries of the period, seals of the year). */
export const GET = companyRoute({ company: fromParam(), permission: LEDGER_ARCHIVE_READ }, async ({ companyId, params }) =>
  NextResponse.json(await verifyLedgerArchive(companyId, params.archiveId as string)),
)
