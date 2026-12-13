import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the payroll draft (docs/paie.md). Salaries are personal data:
 * reading them, like entering them and preparing the payroll entry, needs
 * entries:create (company administrators and accountants), never the
 * read-only role.
 */
export const PAYROLL_READ: Permission = { entries: ['create'] }
export const PAYROLL_WRITE: Permission = { entries: ['create'] }
