/**
 * Rights of the description of the accounting procedures: it names the
 * members and their roles and describes the books, so it is read and
 * exported with reports:export, like the other generated documents.
 */

import type { Permission } from '@/lib/rbac/authorize'

export const PROCEDURES_EXPORT: Permission = { reports: ['export'] }
