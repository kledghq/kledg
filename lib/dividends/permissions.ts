import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the dividends page (docs/dividendes.md), like the other tax
 * pages:
 * - reading the distributions, payments, 2777 and IFU: reports:read;
 * - the 2777 and IFU as files: reports:export;
 * - recording a distribution or a payment and preparing its draft entries:
 *   entries:create (company administrators and accountants).
 */
export const DIVIDENDS_READ: Permission = { reports: ['read'] }
export const DIVIDENDS_EXPORT: Permission = { reports: ['export'] }
export const DIVIDENDS_WRITE: Permission = { entries: ['create'] }
