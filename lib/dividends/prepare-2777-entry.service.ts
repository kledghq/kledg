/**
 * The payment of the 2777-SD of a month as a DRAFT entry, never validated
 * (docs/dividendes.md): debit 4422 with the prélèvement forfaitaire and
 * 4423 with the prélèvements sociaux and the retenue à la source withheld
 * on the payments of the month, credit of the bank (512, Pcg_1215_51.soldesBancaires of
 * @kledg/law), journal BQ, on the due day of the return, reference
 * "2777-2026-07". Filing and paying the return stay the user's acts, on
 * impots.gouv.fr.
 *
 * Idempotent through the draft writer of the corporate tax module (advisory
 * lock per company and reference, lock of the fiscal year): a matching
 * draft is kept, a stale one replaced, a validated entry never touched.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { resolveCodes, writeDraft, type Planned } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { form2777EntryLines } from './entry-lines'
import { form2777Of, monthOf } from './rules'
import { PAYMENT_SELECT, paymentOf } from './rows'
import { beneficiariesByKey, Form2777EntryBodySchema, type Form2777EntryBody } from './schemas'

export interface Form2777EntryResult {
  status: 'created' | 'replaced' | 'unchanged' | 'validated' | 'nothing'
  reference: string
  entryId: string | null
  entryNumber: string | null
  lines: SettlementLine[]
  message: string
}

export const form2777Reference = (month: string) => `2777-${month}`

export async function prepare2777Entry(companyId: string, input: Form2777EntryBody, options: { source?: 'web' | 'mcp' } = {}): Promise<Form2777EntryResult> {
  const body = Form2777EntryBodySchema.parse(input)
  const reference = form2777Reference(body.month)
  const [y, m] = body.month.split('-').map(Number)
  const from = new Date(Date.UTC(y, m - 1, 1))
  const to = new Date(Date.UTC(y, m, 1))
  const rows = await prisma.dividendPayment.findMany({ where: { companyId, paidOn: { gte: from, lt: to } }, select: PAYMENT_SELECT, take: 5_000 })
  const payments = rows.map(paymentOf).filter((p) => monthOf(p.paidOn) === body.month)
  const distributions = await prisma.dividendDistribution.findMany({ where: { companyId, id: { in: [...new Set(payments.map((p) => p.distributionId))] } }, select: { id: true, beneficiaries: true } })
  const form = form2777Of(body.month, payments, beneficiariesByKey(distributions))
  if (!form) return { status: 'nothing', reference, entryId: null, entryNumber: null, lines: [], message: 'Aucun prélèvement retenu sur les dividendes de ce mois : il n’y a pas de 2777 à payer.' }

  const at = isoDateToUtc(form.dueDate)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${formatIsoDateFr(form.dueDate)} : créez-le pour préparer l’écriture.`)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { defaultBankAccountCode: true } })
  const plan: Planned = {
    fiscalYearId: fiscalYear.id,
    journal: { code: 'BQ', label: 'Banque' },
    date: form.dueDate,
    description: `Prélèvements sur les dividendes de ${body.month.split('-').reverse().join('/')} (2777)`,
    reference,
    lines: form2777EntryLines(form),
  }
  plan.lines = await resolveCodes(companyId, plan.fiscalYearId, plan.lines, company?.defaultBankAccountCode ?? null)
  const result = await writeDraft(companyId, plan, 'dividend-2777-entry')
  if (result.status === 'created' || result.status === 'replaced') {
    await writeAuditLog('info', `2777 payment draft prepared (${reference})`, {
      action: 'PREPARE_2777_ENTRY',
      companyId,
      metadata: { month: body.month, amountCents: form.totalCents, reference, entryId: result.entryId, status: result.status, source: options.source ?? 'web' },
    })
  }
  const euros = formatCentsFr(form.totalCents)
  const messages: Record<typeof result.status, string> = {
    created: `Écriture préparée en brouillon (${result.entryNumber}, ${euros}) : vérifiez-la, puis validez-la après le paiement.`,
    replaced: `Le brouillon ne correspondait plus aux paiements : il est remplacé (${result.entryNumber}, ${euros}).`,
    unchanged: `Le brouillon ${result.entryNumber} correspond déjà aux paiements.`,
    validated: `L’écriture ${result.entryNumber} est déjà validée : pour la corriger, contre-passez-la puis préparez-la à nouveau.`,
  }
  return { ...result, lines: plan.lines, message: messages[result.status] }
}
