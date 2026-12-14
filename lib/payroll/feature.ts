/**
 * Payroll is a beta module, off by default: the operator of an instance turns
 * it on with KLEDG_PAYROLL=beta (docs/configuration.md, docs/paie.md). Off,
 * the page, its navigation entry, the API routes and the MCP payroll tools
 * are hidden (404, not listed); on, the page, the payslip PDF and the DSN
 * export carry a beta notice.
 */

import { NotFoundError } from '@/lib/accounting/errors'
import { fromParam, type CompanyResolver } from '@/lib/api/route'

export const PAYROLL_FLAG = 'KLEDG_PAYROLL'

/** Whether this instance enabled payroll. */
export function payrollEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[PAYROLL_FLAG]?.trim().toLowerCase() === 'beta'
}

export const PAYROLL_DISABLED = 'La paie n’est pas activée sur cette instance.'

export function assertPayrollEnabled(): void {
  if (!payrollEnabled()) throw new NotFoundError(PAYROLL_DISABLED)
}

/** The company of a payroll route (`[id]` parameter), refused before any other check when payroll is off. */
export function payrollCompany(): CompanyResolver {
  const company = fromParam()
  return async (input) => {
    assertPayrollEnabled()
    return company(input)
  }
}

export { PAYROLL_BETA_NOTICE } from './beta-notice'
