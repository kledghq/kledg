import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the e-invoicing page and of the e-invoice of an invoice
 * (docs/facturation-electronique.md):
 * - reading the readiness, the e-reporting data and the statuses: reports:read
 *   (statuses of an invoice: entries:read, like the invoice);
 * - the e-invoice and the e-reporting data as files: reports:export;
 * - the settings (headcount, category, platform): settings:update;
 * - recording a status read on the platform: entries:update.
 */
export const E_INVOICING_READ: Permission = { reports: ['read'] }
export const E_INVOICING_EXPORT: Permission = { reports: ['export'] }
export const E_INVOICING_SETTINGS: Permission = { settings: ['update'] }
export const E_INVOICE_STATUS_READ: Permission = { entries: ['read'] }
export const E_INVOICE_STATUS_WRITE: Permission = { entries: ['update'] }
