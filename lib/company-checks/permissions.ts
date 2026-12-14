/** The standing checks read the books (balances of the current accounts): reports:read. */

import type { Permission } from '@/lib/rbac/authorize'

export const COMPANY_CHECKS_READ: Permission = { reports: ['read'] }
