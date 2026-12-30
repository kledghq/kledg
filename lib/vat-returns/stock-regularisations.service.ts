/**
 * The events on goods other than fixed assets and on services whose VAT
 * was deducted (stock-regularisations.ts), by company: list, record,
 * delete, and the draft entry that books the regularisation @kledg/law
 * computes (stockRegularisationOf, compute.ts). GET, POST and DELETE of
 * /api/companies/[id]/vat-returns/stock-regularisations, POST
 * .../[eventId]/entry, the MCP tool manage_vat_stock_regularisations, and
 * the events of a period for the VAT return (load-vat-return.service.ts).
 *
 * The draft, never validated, journal OD, dated the day of the event,
 * reference REGUL-STOCK-<id>:
 * - VAT to pay back: debit 658 "Pénalités et autres charges", credit 44566
 *   "TVA sur autres biens et services" (CA3 line 15, CA12 line 18);
 * - VAT to deduct: debit 44566, credit 758 "Indemnités et autres produits"
 *   (CA3 line 21, CA12 line 25, through the reference prefix).
 * 44566 comes from @kledg/law (PCG art. 1214-44); 658 and 758 are Kledg's
 * defaults, as for the regularisation of the coefficient
 * (lib/vat-deduction/prepare-regularisation.service.ts): the accountant may
 * move the amount to the account of the goods before validating.
 * Idempotent through the draft writer of the corporate tax module.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { chartAccount, listedAccount } from '@/lib/accounting/pcg-labels'
import { vatAccount } from '@/lib/invoices/law-accounts'
import { calendarDay, optionalText } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { resolveCodes, writeDraft, type Planned } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import { calendarDayOf, formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, formatCentsFr, parseCents } from '@/lib/utils/money'
import type { SettlementLine } from './settlement'
import { stockRegularisationOf } from './compute'
import {
  DISAPPEARANCE_CAUSES,
  STOCK_REGULARISATION_KINDS,
  STOCK_REGULARISATION_REFERENCE_PREFIX,
  stockRegularisationReference,
  type StockRegularisationEvent,
  type StockRegularisationResult,
} from './stock-regularisations'

/** Events read at most. */
const MAX_EVENTS = 2000

export const StockRegularisationBodySchema = z
  .object({
    eventOn: calendarDay('Date de l’événement invalide'),
    kind: z.enum(STOCK_REGULARISATION_KINDS, { error: 'Événement inconnu' }),
    cause: z.enum(DISAPPEARANCE_CAUSES, { error: 'Cause inconnue' }).nullish(),
    proven: z.boolean().default(false),
    proof: optionalText(500),
    usedOrSoldBefore: z.boolean().default(false),
    lossInTheBusiness: z.boolean().default(true),
    deductiblePercent: z.number({ error: 'Pourcentage invalide' }).int('Pourcentage entier').min(0, 'Entre 0 et 100').max(100, 'Entre 0 et 100').nullish(),
    /** VAT deducted on the goods or services (taxableUse: the VAT borne and not deducted), cents. */
    vatCents: z.number({ error: 'TVA invalide' }).int('TVA en centimes').min(1, 'La TVA doit être positive').max(Number.MAX_SAFE_INTEGER),
    description: z.string({ error: 'Désignation requise' }).trim().min(1, 'Désignation requise').max(500, '500 caractères au maximum'),
  })
  .refine((b) => !b.proven || (b.proof?.trim().length ?? 0) > 0, { message: 'Indiquez la preuve de la destruction ou du vol (procès-verbal, dépôt de plainte).', path: ['proof'] })
export type StockRegularisationBody = z.infer<typeof StockRegularisationBodySchema>

export interface StockRegularisationsView {
  events: StockRegularisationResult[]
}

type Row = Awaited<ReturnType<typeof prisma.vatStockRegularisation.findMany>>[number]

const eventOf = (r: Row): StockRegularisationEvent => ({
  id: r.id,
  eventOn: calendarDayOf(r.eventOn) as string,
  kind: r.kind as StockRegularisationEvent['kind'],
  cause: (r.cause as StockRegularisationEvent['cause']) ?? null,
  proven: r.proven,
  proof: r.proof,
  usedOrSoldBefore: r.usedOrSoldBefore,
  lossInTheBusiness: r.lossInTheBusiness,
  deductiblePercent: r.deductiblePercent,
  vatCents: parseCents(r.vat.toString()) ?? 0,
  description: r.description,
})

/** The draft or validated entry of each event, by its reference. */
async function entriesOf(companyId: string, ids: string[]): Promise<Map<string, StockRegularisationResult['entry']>> {
  if (ids.length === 0) return new Map()
  const entries = await prisma.accountingEntry.findMany({
    where: { companyId, reference: { in: ids.map(stockRegularisationReference) } },
    select: { id: true, entryNumber: true, status: true, reference: true },
  })
  const out = new Map<string, StockRegularisationResult['entry']>()
  for (const e of entries) {
    const id = (e.reference ?? '').slice(STOCK_REGULARISATION_REFERENCE_PREFIX.length)
    const current = out.get(id)
    // A validated entry wins over a draft
    if (!current || e.status === 'validated') out.set(id, { id: e.id, number: e.entryNumber, status: e.status === 'validated' ? 'validated' : 'draft' })
  }
  return out
}

/** The events of the company, or of the days `start` to `end`, with their draft entry (for the VAT return). */
export async function stockRegularisationEvents(companyId: string, range?: { start: string; end: string }): Promise<Array<{ event: StockRegularisationEvent; entry: StockRegularisationResult['entry'] }>> {
  const rows = await prisma.vatStockRegularisation.findMany({
    where: { companyId, ...(range ? { eventOn: { gte: isoDateToUtc(range.start), lte: isoDateToUtc(range.end) } } : {}) },
    orderBy: [{ eventOn: 'desc' }, { createdAt: 'desc' }],
    take: MAX_EVENTS,
  })
  const entries = await entriesOf(
    companyId,
    rows.map((r) => r.id),
  )
  return rows.map((r) => ({ event: eventOf(r), entry: entries.get(r.id) ?? null }))
}

export async function loadStockRegularisations(companyId: string): Promise<StockRegularisationsView> {
  return { events: (await stockRegularisationEvents(companyId)).map(({ event, entry }) => stockRegularisationOf(event, entry)) }
}

/** Records an event; a cause only for a disappearance. */
export async function addStockRegularisation(companyId: string, body: StockRegularisationBody, options: { userId?: string } = {}): Promise<StockRegularisationsView> {
  if (body.kind === 'disappearance' && !body.cause) throw new ValidationError('Indiquez la cause de la disparition.')
  await prisma.vatStockRegularisation.create({
    data: {
      companyId,
      eventOn: isoDateToUtc(body.eventOn),
      kind: body.kind,
      cause: body.kind === 'disappearance' ? (body.cause ?? 'unknown') : null,
      proven: body.proven,
      proof: body.proof ?? null,
      usedOrSoldBefore: body.usedOrSoldBefore,
      lossInTheBusiness: body.lossInTheBusiness,
      deductiblePercent: body.deductiblePercent ?? null,
      vat: centsToDecimal(body.vatCents),
      description: body.description,
      createdById: options.userId ?? null,
    },
  })
  return loadStockRegularisations(companyId)
}

/** Deletes an event; one whose entry is validated stays (reverse the entry first). */
export async function deleteStockRegularisation(companyId: string, eventId: string): Promise<StockRegularisationsView> {
  const entry = (await entriesOf(companyId, [eventId])).get(eventId)
  if (entry?.status === 'validated') throw new ConflictError(`L’écriture ${entry.number} de cette régularisation est validée\u00a0: contre-passez-la avant de supprimer l’événement.`)
  const { count } = await prisma.vatStockRegularisation.deleteMany({ where: { id: eventId, companyId } })
  if (count === 0) throw new NotFoundError('Régularisation introuvable')
  return loadStockRegularisations(companyId)
}

export interface StockRegularisationEntryResult {
  status: 'created' | 'replaced' | 'unchanged' | 'validated' | 'nothing'
  reference: string
  entryId: string | null
  entryNumber: string | null
  lines: SettlementLine[]
  message: string
}

/** 44566, the subdivision of the list `Pcg_1214_44.compteDeTaxe` names (`vatAccount`). */
function deductibleGoodsAndServices(): { number: string; label: string } {
  const { root, label } = vatAccount('DeductibleSurAutresBiensEtServices')
  return { number: root, label }
}

/** The draft entry of the regularisation of an event (see the module header). */
export async function prepareStockRegularisationEntry(companyId: string, eventId: string, options: { source?: 'web' | 'mcp' } = {}): Promise<StockRegularisationEntryResult> {
  const row = await prisma.vatStockRegularisation.findFirst({ where: { id: eventId, companyId } })
  if (!row) throw new NotFoundError('Régularisation introuvable')
  const result = stockRegularisationOf(eventOf(row))
  const reference = stockRegularisationReference(row.id)
  const nothing = (message: string): StockRegularisationEntryResult => ({ status: 'nothing', reference, entryId: null, entryNumber: null, lines: [], message })
  if (!result.held) return nothing(result.explanation)
  if (result.deemedSupply) return nothing('Biens détenus à la cessation\u00a0: une livraison à soi-même à déclarer comme une vente taxée, pas une régularisation de la TVA déduite. Comptabilisez-la comme une vente.')
  const cents = result.repaymentCents > 0 ? result.repaymentCents : result.additionalDeductionCents
  if (cents === 0) return nothing(result.explanation)

  const date = result.eventOn
  const at = new Date(`${date}T00:00:00.000Z`)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${formatIsoDateFr(date)}\u00a0: créez-le pour préparer l’écriture.`)
  const vat = chartAccount(deductibleGoodsAndServices())
  const repayment = result.repaymentCents > 0
  const plan: Planned = {
    fiscalYearId: fiscalYear.id,
    journal: { code: 'OD', label: 'Opérations diverses' },
    date,
    description: `Régularisation de TVA ${repayment ? 'à reverser' : 'à déduire'}\u00a0: ${row.description}`.slice(0, 250),
    reference,
    lines: repayment
      ? [
          { ...listedAccount('658'), debitCents: cents, creditCents: 0 },
          { ...vat, debitCents: 0, creditCents: cents },
        ]
      : [
          { ...vat, debitCents: cents, creditCents: 0 },
          { ...listedAccount('758'), debitCents: 0, creditCents: cents },
        ],
  }
  plan.lines = await resolveCodes(companyId, plan.fiscalYearId, plan.lines, null)
  const written = await writeDraft(companyId, plan, 'vat-stock-regularisation')
  if (written.status === 'created' || written.status === 'replaced') {
    await writeAuditLog('info', `VAT stock regularisation draft prepared (${reference})`, {
      action: 'PREPARE_VAT_STOCK_REGULARISATION',
      companyId,
      metadata: { eventId, amountCents: repayment ? -cents : cents, reference, entryId: written.entryId, status: written.status, source: options.source ?? 'web' },
    })
  }
  const euros = formatCentsFr(cents)
  const messages: Record<typeof written.status, string> = {
    created: `Régularisation préparée en brouillon (${written.entryNumber}, ${repayment ? 'TVA à reverser' : 'TVA à déduire'} de ${euros})\u00a0: vérifiez-la, puis validez-la.`,
    replaced: `Le brouillon ne correspondait plus à l’événement\u00a0: il est remplacé (${written.entryNumber}, ${euros}).`,
    unchanged: `Le brouillon ${written.entryNumber} correspond déjà à l’événement.`,
    validated: `L’écriture ${written.entryNumber} est déjà validée\u00a0: pour la corriger, contre-passez-la puis préparez-la à nouveau.`,
  }
  return { ...written, lines: plan.lines, message: messages[written.status] }
}
