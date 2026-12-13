/**
 * The payroll of a month as a DRAFT entry, never validated (docs/paie.md):
 * gross pay to 6411, employer contributions to 645x and 633x, the net pay
 * to 421, the advance to 425, the URSSAF to 431, AGIRC-ARRCO and prévoyance to 437, the
 * prélèvement à la source to 4421 (lines from payrollEntryLines). Journal
 * OD, dated the last day of the month, reference "PAIE-2026-03", in the
 * fiscal year that contains that day (it must exist and be open).
 *
 * Idempotent through the draft writer of the corporate tax module (advisory
 * lock per company and reference, lock of the fiscal year): a matching
 * draft is kept, a stale one replaced, a validated entry never touched.
 */

import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { resolveCodes, writeDraft, type Planned } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { formatCentsFr } from '@/lib/utils/money'
import { isoDateToUtc } from '@/lib/utils/date'
import { monthBounds, payrollReference, payslipsOfMonth } from './pay-period.service'
import { payrollEntryLines } from './payroll-entry'
import { PayrollEntryBodySchema, type PayrollEntryBody } from './schemas'

export interface PayrollEntryResult {
  status: 'created' | 'replaced' | 'unchanged' | 'validated' | 'nothing'
  reference: string
  entryId: string | null
  entryNumber: string | null
  lines: SettlementLine[]
  message: string
}

export async function preparePayrollEntry(companyId: string, input: PayrollEntryBody): Promise<PayrollEntryResult> {
  const { month } = PayrollEntryBodySchema.parse(input)
  const view = await payslipsOfMonth(companyId, month)
  const reference = payrollReference(month)
  if (view.source === 'dsn') throw new ConflictError(`La paie de ${month} vient d’une DSN importée : son écriture a été passée avec l’ancien logiciel.`)
  if (!view.payslips.length) return { status: 'nothing', reference, entryId: null, entryNumber: null, lines: [], message: `Aucun bulletin pour ${month} : il n’y a rien à comptabiliser.` }

  const { last } = monthBounds(month)
  const at = isoDateToUtc(last)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${last.split('-').reverse().join('/')} : créez-le pour préparer l’écriture de paie.`)

  const plan: Planned = {
    fiscalYearId: fiscalYear.id,
    journal: { code: 'OD', label: 'Opérations diverses' },
    date: last,
    description: `Paie ${month}`,
    reference,
    lines: payrollEntryLines(view.payslips),
  }
  plan.lines = await resolveCodes(companyId, plan.fiscalYearId, plan.lines, null)
  const result = await writeDraft(companyId, plan, 'payroll-entry')
  if (result.status === 'created' || result.status === 'replaced') {
    await writeAuditLog('info', `Payroll draft prepared (${reference})`, { action: 'PREPARE_PAYROLL_ENTRY', companyId, metadata: { month, reference, entryId: result.entryId, status: result.status } })
  }
  const gross = formatCentsFr(view.payslips.reduce((s, p) => s + p.grossCents, 0))
  const messages: Record<typeof result.status, string> = {
    created: `Écriture de paie préparée en brouillon (${result.entryNumber}, brut ${gross}) : vérifiez-la, puis validez-la.`,
    replaced: `Le brouillon ne correspondait plus aux bulletins : il est remplacé (${result.entryNumber}).`,
    unchanged: `Le brouillon ${result.entryNumber} correspond déjà aux bulletins.`,
    validated: `L’écriture ${result.entryNumber} est déjà validée : pour la corriger, contre-passez-la puis préparez-la à nouveau.`,
  }
  return { ...result, lines: plan.lines, message: messages[result.status] }
}
