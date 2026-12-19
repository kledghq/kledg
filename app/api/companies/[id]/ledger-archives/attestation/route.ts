import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { attestationDraftOf } from '@/lib/accounting/integrity/ledger-archive.service'
import { LEDGER_ARCHIVE_READ } from '@/lib/accounting/integrity/archive-permissions'

/** GET: the draft of the publisher's attestation (BOI-LETTRE-000242), marked unsigned; Kledg never signs nor sends it. */
export const GET = companyRoute({ company: fromParam(), permission: LEDGER_ARCHIVE_READ }, async ({ companyId }) => {
  const draft = await attestationDraftOf(companyId)
  return downloadResponse({ content: draft.content, fileName: draft.fileName, contentType: 'text/plain; charset=utf-8' }, { 'Cache-Control': 'private, no-store' })
})
