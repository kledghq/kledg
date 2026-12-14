import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the premises and of the DECLOYER (docs/locaux-decloyer.md),
 * like the other tax pages: reading reports:read, the worksheet
 * reports:export, recording a premises entries:create.
 */
export const PREMISES_READ: Permission = { reports: ['read'] }
export const PREMISES_EXPORT: Permission = { reports: ['export'] }
export const PREMISES_WRITE: Permission = { entries: ['create'] }
