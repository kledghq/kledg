import type { Permission } from '@/lib/rbac/authorize'

/**
 * Rights of the registers page (docs/registres.md):
 * - reading the share register, the accounts of the holders, the
 *   beneficial owners and the register of decisions: reports:read;
 * - the registers as files: reports:export;
 * - inscribing a movement or a decision, the controls of the beneficial
 *   owners and the record of a declaration: settings:update, the right of
 *   the capital table (company administrators), since a movement rewrites
 *   the shares of each associé.
 */
export const REGISTERS_READ: Permission = { reports: ['read'] }
export const REGISTERS_EXPORT: Permission = { reports: ['export'] }
export const REGISTERS_WRITE: Permission = { settings: ['update'] }
