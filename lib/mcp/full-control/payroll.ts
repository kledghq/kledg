/**
 * Full control tools of the payroll (docs/paie.md), each through the
 * service of its route with the route's right (entries:create), approved by
 * the user in Kledg in validation mode:
 * - close_pay_period: POST /api/companies/[id]/payroll/periods/close (a
 *   closed month no longer changes);
 * - reopen_pay_period: POST /api/companies/[id]/payroll/periods/reopen (the
 *   last month closed by its DSN, until the day before the DSN is due);
 * - import_dsn: POST /api/companies/[id]/payroll/dsn (a past DSN mensuelle:
 *   employees, contracts and closed months of source dsn).
 */

import { z } from 'zod'
import { enforceRateLimit } from '@/lib/rate-limit'
import { forAssistant } from '@/lib/mcp/euros'
import { closePayPeriod, loadPayPeriod, reopenPayPeriod } from '@/lib/payroll/pay-period.service'
import { importDsn } from '@/lib/payroll/dsn/dsn.service'
import { readDsn } from '@/lib/payroll/dsn/read-dsn'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { ImportDsnBodySchema, MonthBodySchema } from '@/lib/payroll/schemas'
import { ACTS_AS_USER, TWO_STEP } from './descriptions'
import { fullControlTool, type RegisterTool } from './define'
import { companyLock } from './fingerprint'

const closePayPeriodTool = fullControlTool({
  name: 'close_pay_period',
  title: 'Clôturer la paie du mois',
  description: `Closes the payroll of a month: its payslips no longer change, a correction goes into a later month. Months close in order, and a month computed in Kledg closes only once its DSN was exported (export_payroll_file file dsn, not a test file). ${ACTS_AS_USER} ${TWO_STEP} The dry run is the month as get_payroll section period gives it.`,
  input: MonthBodySchema.shape,
  permission: PAYROLL_WRITE,
  amounts: 'euros',
  never: 'posts an entry or files a DSN.',
  destructive: true,
  idempotent: false,
  targetState: ({ companyId }) => [companyLock(companyId)],
  confirmation: true,
  async preview({ companyId, month }) {
    const view = await loadPayPeriod(companyId, { month })
    return { month: view.month, status: view.status, source: view.source, payslips: view.payslips.length, gross: view.payslips.reduce((s, p) => s + p.grossCents, 0) / 100 }
  },
  async execute({ companyId, month }) {
    const view = await closePayPeriod(companyId, { month })
    return { month: view.month, status: view.status }
  },
  audit: ({ month }) => ({ month }),
})

const reopenPayPeriodTool = fullControlTool({
  name: 'reopen_pay_period',
  title: 'Rouvrir la paie du mois',
  description: `Reopens the last month of the payroll, computed in Kledg and closed by its DSN, to correct it: compute it again (compute_pay_period), then export its DSN again (export_payroll_file file dsn, not a test file), which replaces the one filed (annule et remplace intégral). Allowed until the day before the due date of the DSN (replaceableUntil in get_payroll section period; cahier technique DSN §1.4.3.3); after it, or when a later month exists, the correction goes into a later month (409). A validated payroll entry must be reversed before a new one is prepared. The files already exported stay in Kledg. ${ACTS_AS_USER} ${TWO_STEP} The dry run is the month as get_payroll section period gives it.`,
  input: MonthBodySchema.shape,
  permission: PAYROLL_WRITE,
  amounts: 'euros',
  never: 'recomputes the month, files a DSN, or reverses an entry.',
  destructive: false,
  idempotent: false,
  targetState: ({ companyId }) => [companyLock(companyId)],
  confirmation: true,
  async preview({ companyId, month }) {
    const view = await loadPayPeriod(companyId, { month })
    return { month: view.month, status: view.status, source: view.source, replaceableUntil: view.replaceableUntil, payslips: view.payslips.length, entry: view.draft.status }
  },
  async execute({ companyId, month }) {
    const view = await reopenPayPeriod(companyId, { month })
    return { month: view.month, status: view.status, replaceableUntil: view.replaceableUntil }
  },
  audit: ({ month }) => ({ month }),
})

const importDsnTool = fullControlTool({
  name: 'import_dsn',
  title: 'Importer une DSN passée',
  description: `Imports the DSN mensuelle of a past month filed with another software (the text of the file, rubric per line): employees matched by NIR (else name and birth date), contracts matched by number (else start date), created when missing; the payslips as declared in a closed month of source dsn, with the year-to-date amounts the next months computed in Kledg carry on. The SIREN must be the company's; months are imported in order (a month already there or followed by another is refused). ${ACTS_AS_USER} ${TWO_STEP} The dry run reads the file: month, SIREN, employees and their gross pay, warnings.`,
  input: { fileName: ImportDsnBodySchema.shape.fileName, content: z.string().min(1, 'Le fichier DSN est vide').max(5_000_000, 'Fichier DSN trop volumineux (5 Mo au plus)').describe('The DSN file as text (ISO-8859-1 decoded), one rubric per line.') },
  permission: PAYROLL_WRITE,
  amounts: 'euros',
  never: 'files a DSN, overwrites a month already in Kledg, or posts an entry.',
  destructive: false,
  idempotent: false,
  targetState: ({ companyId }) => [companyLock(companyId)],
  confirmation: true,
  async preview({ content }, ctx) {
    await enforceRateLimit('import', ctx.access.user.id)
    const dsn = readDsn(content)
    return {
      month: dsn.month,
      siren: dsn.siren,
      test: dsn.test,
      employees: dsn.individuals.map((i) => ({ name: `${i.employee.firstName} ${i.employee.lastName}`, nir: i.employee.nir, contracts: i.contracts.length, gross: i.payments.reduce((s, p) => s + p.grossCents, 0) / 100 })),
      warnings: dsn.warnings,
    }
  },
  async execute({ companyId, fileName, content }, ctx) {
    await enforceRateLimit('import', ctx.access.user.id)
    return forAssistant(await importDsn(companyId, { fileName, content })) as { month: string; employeesCreated: number; contractsCreated: number; payslips: number; warnings: string[] }
  },
  audit: ({ fileName }, result) => ({ fileName, month: result.month, payslips: result.payslips }),
})

export function registerPayrollTools(register: RegisterTool) {
  register(closePayPeriodTool)
  register(reopenPayPeriodTool)
  register(importDsnTool)
}
