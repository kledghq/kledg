import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the 2494-SD (form-2494.service.ts). It names the employees
 * domiciled abroad with their pay: personal data, read like the payroll
 * (lib/payroll/permissions.ts) with entries:create (company administrators
 * and accountants), never the read-only role. The PDF and the CSV also
 * need reports:export.
 */
export const FORM_2494_READ: Permission = { entries: ['create'] }
export const FORM_2494_EXPORT: Permission = { entries: ['create'], reports: ['export'] }
