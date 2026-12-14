import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the page Modifications de la société (docs/modifications-societe.md),
 * those of the registers it writes to (lib/registers/permissions.ts):
 * - reading the changes and the capital paid up: reports:read;
 * - the dossier of a change as a PDF: reports:export;
 * - recording a change, applying it, its formalities, the capital not paid
 *   up, a call and its payment: settings:update (company administrators),
 *   since they rewrite the company record, the capital table and the
 *   register of decisions, and prepare draft entries.
 */
export const CHANGES_READ: Permission = { reports: ['read'] }
export const CHANGES_EXPORT: Permission = { reports: ['export'] }
export const CHANGES_WRITE: Permission = { settings: ['update'] }
