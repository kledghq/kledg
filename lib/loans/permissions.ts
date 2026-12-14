import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the loans register and of the 2062 (docs/emprunts-2062.md),
 * like the other tax pages:
 * - reading the register and the declaration: reports:read;
 * - the worksheet: reports:export;
 * - recording, changing or removing a loan: entries:create (company
 *   administrators and accountants).
 */
export const LOANS_READ: Permission = { reports: ['read'] }
export const LOANS_EXPORT: Permission = { reports: ['export'] }
export const LOANS_WRITE: Permission = { entries: ['create'] }
