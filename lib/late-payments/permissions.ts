import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the late payments (docs/retards-de-paiement.md):
 * - reading the late invoices, the penalties and the indemnities: reports:read;
 * - the reminder of an invoice as a PDF or Markdown: reports:export;
 * - the penalty rate of the conditions of sale: settings:update, with the
 *   payment terms of the company (PUT /api/companies/[id]/payment-terms).
 */
export const LATE_PAYMENTS_READ: Permission = { reports: ['read'] }
export const LATE_PAYMENTS_EXPORT: Permission = { reports: ['export'] }
