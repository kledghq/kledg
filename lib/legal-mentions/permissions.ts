import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the Mentions légales page (docs/mentions-legales.md): reading
 * the mentions is reading the company information (settings:read, every
 * role); the city of the greffe is saved with the company information
 * (PATCH /api/companies/[id], settings:update).
 */
export const LEGAL_MENTIONS_READ: Permission = { settings: ['read'] }
