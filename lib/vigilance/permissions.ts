import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the obligation of vigilance (docs/vigilance.md):
 * - reading the suppliers and their documents, and a document's file:
 *   reports:read;
 * - adding or removing a document, marking a supplier not concerned:
 *   entries:create (company administrators and accountants).
 */
export const VIGILANCE_READ: Permission = { reports: ['read'] }
export const VIGILANCE_WRITE: Permission = { entries: ['create'] }
