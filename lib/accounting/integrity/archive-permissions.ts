/**
 * Rights of the archives of the ledger (ledger-archive.service.ts): reading
 * the list, verifying an archive and the draft attestation need
 * reports:read; downloading an archive is an export of the books, like the
 * FEC (reports:export); archiving a period freezes it with a seal, a step
 * of the closing (closing:execute, like the period closing).
 */

import type { Permission } from '@/lib/rbac/authorize'

export const LEDGER_ARCHIVE_READ: Permission = { reports: ['read'] }
export const LEDGER_ARCHIVE_EXPORT: Permission = { reports: ['export'] }
export const LEDGER_ARCHIVE_CREATE: Permission = { closing: ['execute'] }
