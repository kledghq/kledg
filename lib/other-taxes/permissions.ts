import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the other taxes (docs/taxes-diverses.md), like the other tax
 * pages: reading reports:read, recording the facts the books do not hold
 * entries:create.
 */
export const OTHER_TAXES_READ: Permission = { reports: ['read'] }
export const OTHER_TAXES_WRITE: Permission = { entries: ['create'] }
