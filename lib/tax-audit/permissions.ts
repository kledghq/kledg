/**
 * Rights of the tax audit page (docs/controle-fiscal.md): reading the
 * storage place and the integrity of the invoices needs reports:read; the
 * pack of documents for the administration is a generated export of the
 * books (reports:export, like the FEC); sealing the invoices posted before
 * the seal existed writes on the invoices, like posting them
 * (entries:create).
 */

import type { Permission } from '@/lib/rbac/authorize'

export const TAX_AUDIT_READ: Permission = { reports: ['read'] }
export const TAX_AUDIT_EXPORT: Permission = { reports: ['export'] }
export const TAX_AUDIT_SEAL: Permission = { entries: ['create'] }
