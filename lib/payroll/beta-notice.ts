/** The beta notice of the payroll page, the payslip PDF and the DSN export (lib/payroll/feature.ts). Safe for the client. */
export const PAYROLL_BETA_NOTICE = 'Paie en version bêta : vérifiez chaque résultat. Le journal de paie de votre logiciel ou de votre prestataire de paie reste la référence.'

/** The beta sentence that opens the description of every MCP payroll tool (lib/mcp/payroll-tools.ts, drafts/payroll.ts, full-control/payroll.ts). */
export const PAYROLL_BETA_TOOL = 'Beta module, listed only where the instance enabled payroll (KLEDG_PAYROLL=beta): tell the user to check every result; the payroll journal of their payroll software or provider remains the reference.'

export const payrollBeta = (description: string) => `${PAYROLL_BETA_TOOL} ${description}`
