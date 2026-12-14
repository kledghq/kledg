/**
 * Prepares the draft entry of a step of the capital
 * (docs/modifications-societe.md, the lines in rules.ts): a cash increase
 * on its effective day, a reduction, a call of the président, the payment
 * of a call. Idempotent by reference (writeDraft): a draft that no longer
 * matches is replaced, a validated entry is left alone.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { resolveCodes, writeDraft, type Planned } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { formatCentsFr, parseCents } from '@/lib/utils/money'
import { callEntryReference, callPaymentEntryReference } from './capital-payup.service'
import { CHANGE_SELECT, storedChangeOf } from './load-company-changes.service'
import { changeEntryReference } from './record-company-change.service'
import { callEntryLines, callPaymentEntryLines, increaseEntryLines, reductionEntryLines } from './rules'

export const CapitalEntryBodySchema = z.discriminatedUnion(
  'kind',
  [
    z.object({ kind: z.literal('change'), changeId: z.string().trim().min(1).max(64) }),
    z.object({ kind: z.literal('call'), callId: z.string().trim().min(1).max(64) }),
    z.object({ kind: z.literal('payment'), callId: z.string().trim().min(1).max(64) }),
  ],
  { error: 'Indiquez l’écriture à préparer' },
)
export type CapitalEntryBody = z.infer<typeof CapitalEntryBodySchema>

export interface CapitalEntryResult {
  status: 'created' | 'replaced' | 'unchanged' | 'validated'
  reference: string
  entryId: string
  entryNumber: string
  lines: SettlementLine[]
  message: string
}

const BANK_JOURNAL = { code: 'BQ', label: 'Banque' }
const OD_JOURNAL = { code: 'OD', label: 'Opérations diverses' }

async function planOf(companyId: string, body: CapitalEntryBody): Promise<Omit<Planned, 'fiscalYearId'>> {
  if (body.kind === 'change') {
    const row = await prisma.companyChange.findFirst({ where: { id: body.changeId, companyId }, select: CHANGE_SELECT })
    if (!row) throw new NotFoundError('Modification introuvable')
    const change = storedChangeOf(row)
    const d = change.details
    const nominal = change.previous.nominalCents ?? null
    if (nominal === null) throw new ValidationError('La valeur nominale des actions au jour de la décision est inconnue : préparez l’écriture à la main.')
    if (d.kind === 'capital-increase') {
      const paidPerShare = d.paidPerShareCents ?? nominal
      return {
        journal: BANK_JOURNAL,
        date: change.effectiveOn,
        description: `Augmentation du capital en numéraire du ${formatIsoDateFr(change.effectiveOn)}`,
        reference: changeEntryReference(change.id),
        lines: increaseEntryLines(change.effectiveOn, { nominalCents: d.newShares * nominal, paidNominalCents: d.newShares * paidPerShare, premiumCents: d.newShares * d.premiumCents }),
      }
    }
    if (d.kind === 'capital-reduction') {
      return {
        journal: OD_JOURNAL,
        date: change.effectiveOn,
        description: `Réduction du capital du ${formatIsoDateFr(change.effectiveOn)}`,
        reference: changeEntryReference(change.id),
        lines: reductionEntryLines(change.effectiveOn, { amountCents: d.cancelledShares * nominal, reason: d.reason }),
      }
    }
    throw new ValidationError('Cette modification ne passe pas d’écriture : seules celles du capital en ont une.')
  }
  const call = await prisma.capitalCall.findFirst({ where: { id: body.callId, companyId }, select: { id: true, decidedOn: true, amount: true, paidOn: true } })
  if (!call) throw new NotFoundError('Appel introuvable')
  const amount = parseCents(call.amount.toString()) ?? 0
  if (body.kind === 'call') {
    const date = call.decidedOn.toISOString().slice(0, 10)
    return { journal: OD_JOURNAL, date, description: `Appel du capital non libéré du ${formatIsoDateFr(date)}`, reference: callEntryReference(call.id), lines: callEntryLines(date, amount) }
  }
  if (!call.paidOn) throw new ValidationError('Notez d’abord la date du versement de cet appel.')
  const date = call.paidOn.toISOString().slice(0, 10)
  return { journal: BANK_JOURNAL, date, description: `Libération du capital appelé, versement du ${formatIsoDateFr(date)}`, reference: callPaymentEntryReference(call.id), lines: callPaymentEntryLines(date, amount) }
}

export async function prepareCapitalEntry(companyId: string, input: CapitalEntryBody, options: { source?: 'web' | 'mcp' } = {}): Promise<CapitalEntryResult> {
  const body = CapitalEntryBodySchema.parse(input)
  const draft = await planOf(companyId, body)
  const at = isoDateToUtc(draft.date)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${formatIsoDateFr(draft.date)} : créez-le pour préparer l’écriture.`)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { defaultBankAccountCode: true } })
  const plan: Planned = { ...draft, fiscalYearId: fiscalYear.id }
  plan.lines = await resolveCodes(companyId, plan.fiscalYearId, plan.lines, company?.defaultBankAccountCode ?? null)
  const result = await writeDraft(companyId, plan, 'capital-entry')
  if (result.status === 'created' || result.status === 'replaced') {
    await writeAuditLog('info', `Capital draft entry prepared (${plan.reference})`, { action: 'PREPARE_CAPITAL_ENTRY', companyId, metadata: { ...body, reference: plan.reference, entryId: result.entryId, status: result.status, source: options.source ?? 'web' } })
  }
  const total = formatCentsFr(plan.lines.reduce((s, l) => s + l.debitCents, 0))
  const messages: Record<typeof result.status, string> = {
    created: `Écriture préparée en brouillon (${result.entryNumber}, ${total}) : vérifiez-la, puis validez-la.`,
    replaced: `Le brouillon ne correspondait plus : il est remplacé (${result.entryNumber}, ${total}).`,
    unchanged: `Le brouillon ${result.entryNumber} est déjà à jour.`,
    validated: `L’écriture ${result.entryNumber} est déjà validée : pour la corriger, contre-passez-la puis préparez-la à nouveau.`,
  }
  return { ...result, lines: plan.lines, message: messages[result.status] }
}
