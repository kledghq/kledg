import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the declaration of fees (docs/das2.md), like the other tax
 * pages:
 * - reading the beneficiaries and their amounts: reports:read;
 * - the worksheet and the file: reports:export;
 * - entering a beneficiary's profession or leaving it out: entries:create
 *   (company administrators and accountants).
 */
export const FEES_RETURN_READ: Permission = { reports: ['read'] }
export const FEES_RETURN_EXPORT: Permission = { reports: ['export'] }
export const FEES_RETURN_WRITE: Permission = { entries: ['create'] }
