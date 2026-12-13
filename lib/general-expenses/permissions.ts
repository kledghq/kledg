import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the relevé des frais généraux (docs/frais-generaux.md). It
 * names the best-paid persons with their pay: personal data, read like the
 * payroll (lib/payroll/permissions.ts) with entries:create (company
 * administrators and accountants), never the read-only role. The PDF also
 * needs reports:export; entering the amounts the books do not give,
 * entries:create.
 */
export const GENERAL_EXPENSES_READ: Permission = { entries: ['create'] }
export const GENERAL_EXPENSES_EXPORT: Permission = { entries: ['create'], reports: ['export'] }
export const GENERAL_EXPENSES_WRITE: Permission = { entries: ['create'] }
