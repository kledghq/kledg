import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { readLedgerArchive } from '@/lib/accounting/integrity/ledger-archive.service'
import { LEDGER_ARCHIVE_EXPORT } from '@/lib/accounting/integrity/archive-permissions'

/** GET: the ZIP of an archive of the ledger, as stored. */
export const GET = companyRoute({ company: fromParam(), permission: LEDGER_ARCHIVE_EXPORT }, async ({ companyId, params, user }) => {
  await enforceRateLimit('export', user.id)
  const archive = await readLedgerArchive(companyId, params.archiveId as string)
  return downloadResponse({ content: archive.content, fileName: archive.fileName, contentType: 'application/zip' }, { 'Cache-Control': 'private, no-store' })
})
