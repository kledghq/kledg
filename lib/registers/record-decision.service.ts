/**
 * Inscribes the decisions of the associés in the register of decisions
 * (lib/registers, docs/registres.md): for a SASU the decisions of the
 * associé unique, "répertoriées dans un registre" (C. com. L227-9, al. 3),
 * and the agreements of L227-10, al. 4.
 *
 * Invariants owned here, under a lock per company:
 * - the entries are numbered without gaps; the text is frozen when
 *   inscribed; only the last entry may be cancelled (an input error);
 * - the approval of the accounts is inscribed from the decision document
 *   of the approval page (lib/approval, same builder as its PDF), once
 *   approved and complete; a distribution of dividends from the dividends
 *   page. Once inscribed, they no longer change there (see the guards
 *   below, called by those services).
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { writeAuditLog } from '@/lib/audit'
import { buildDocument } from '@/lib/approval/documents/build'
import { eur, type Block } from '@/lib/approval/documents/model'
import { getApproval } from '@/lib/approval/get-approval.service'
import { parseBeneficiaries } from '@/lib/dividends/schemas'
import { calendarDayOf, formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { writtenDecision } from './decision-text'
import { isSoleAssociate, loadRegisterData } from './register-data'
import { holdingsAt, totalShares } from './share-ledger'
import { DECISION_LABELS, DecisionBodySchema, type DecisionBody, type DecisionKind, type WrittenDecision } from './schemas'

type Tx = Prisma.TransactionClient

/** The lock of the register of decisions of a company (numbering, cancellation). */
export async function lockDecisions(tx: Tx, companyId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:decisions:${companyId}`}))`
}

export interface PreparedDecision {
  kind: DecisionKind
  decidedOn: string
  title: string
  blocks: Block[]
  details: Record<string, unknown>
  fiscalYearId: string | null
  distributionId: string | null
}

/** The approval decision as the approval page writes it, once the accounts are approved and nothing is missing. */
async function approvalEntry(companyId: string, fiscalYearId: string, now?: Date): Promise<PreparedDecision> {
  const view = await getApproval(companyId, fiscalYearId, now, { annexe: false })
  if (view.pack.unsupported) throw new ValidationError(view.pack.unsupported)
  const approvedOn = view.details.approvedOn
  if (!approvedOn) throw new ValidationError(`Les comptes de l’exercice ${view.context.fiscalYear.year} ne sont pas encore approuvés : indiquez la date d’approbation sur la page Approbation des comptes.`)
  const entry = view.pack.documents.find((d) => d.id === 'decision')
  if (!entry) throw new ValidationError('La décision d’approbation ne fait pas partie des documents de cette société.')
  if (entry.missing.length > 0) throw new ValidationError(`Complétez d’abord la décision d’approbation : ${entry.missing.join(' ; ')}.`).withDetails({ missing: entry.missing })
  const doc = buildDocument('decision', { context: view.context, details: view.details, pack: view.pack })
  return { kind: 'accounts-approval', decidedOn: approvedOn, title: doc.title, blocks: doc.blocks, details: { year: view.context.fiscalYear.year, subtitle: doc.subtitle }, fiscalYearId, distributionId: null }
}

async function distributionEntry(companyId: string, distributionId: string, soleAssociate: boolean): Promise<PreparedDecision> {
  const d = await prisma.dividendDistribution.findFirst({ where: { id: distributionId, companyId }, select: { id: true, decidedOn: true, totalAmount: true, beneficiaries: true, fiscalYear: { select: { year: true } } } })
  if (!d) throw new NotFoundError('Distribution introuvable')
  const decidedOn = calendarDayOf(d.decidedOn) as string
  const total = parseCents(d.totalAmount.toString()) ?? 0
  const beneficiaries = parseBeneficiaries(d.beneficiaries)
  return {
    kind: 'dividend-distribution',
    decidedOn,
    title: DECISION_LABELS['dividend-distribution'],
    blocks: [
      { kind: 'paragraph', text: `Le ${formatIsoDateFr(decidedOn)}, ${soleAssociate ? 'l’associé unique décide' : 'les associés décident'} de distribuer à titre de dividendes la somme de ${eur(total)}, prélevée sur le résultat de l’exercice ${d.fiscalYear.year} et les sommes distribuables, répartie comme suit :` },
      { kind: 'table', columns: ['Bénéficiaire', 'Dividende brut'], rows: beneficiaries.map((b) => [b.name, eur(b.grossCents)]), numeric: [1] },
      { kind: 'paragraph', text: 'Les dividendes sont mis en paiement dans un délai maximal de neuf mois après la clôture de l’exercice.' },
    ],
    details: { year: d.fiscalYear.year, totalCents: total },
    fiscalYearId: null,
    distributionId: d.id,
  }
}

export interface RecordedDecision {
  id: string
  number: number
  warnings: string[]
}

/**
 * A decision Kledg writes from what is entered, its text frozen as it will
 * be inscribed: the associés of the day (the register, else the capital
 * table) and the capital before the decision. Also used by the changes of
 * the company (lib/company-changes), which inscribe it in their own
 * transaction with inscribeDecisionInTx.
 */
export async function prepareWrittenDecision(companyId: string, body: WrittenDecision, now?: Date): Promise<PreparedDecision> {
  const today = todayParis(now)
  if (body.decidedOn > today) throw new ValidationError('Une décision est inscrite une fois prise : sa date ne peut pas être dans le futur.')
  const data = await loadRegisterData(prisma, companyId, today)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { shareCapital: true, totalShares: true } })
  const holdings = holdingsAt(data.movements, body.decidedOn)
  const names = new Map(data.holders.map((h) => [h.id, h.name]))
  const associates = data.movements.length > 0 ? [...holdings].filter(([, h]) => h.shares > 0).map(([id]) => names.get(id) ?? '') : data.holders.filter((h) => h.sharePercentHundredths > 0).map((h) => h.name)
  const shares = data.movements.length > 0 ? totalShares(holdings) : (company?.totalShares ?? null)
  const nominal = company?.shareCapital && company.totalShares ? (parseCents(company.shareCapital.toString()) ?? 0) / company.totalShares : null
  const capitalCents = shares !== null && nominal !== null ? Math.round(shares * nominal) : company?.shareCapital ? parseCents(company.shareCapital.toString()) : null
  const written = writtenDecision(body, { soleAssociate: isSoleAssociate(data, body.decidedOn), associates, capitalCents, shares })
  const { kind, decidedOn, ...details } = body
  return { kind, decidedOn, title: written.title, blocks: written.blocks, details, fiscalYearId: null, distributionId: null }
}

export async function recordDecision(companyId: string, input: DecisionBody, options: { userId?: string | null; now?: Date } = {}): Promise<RecordedDecision> {
  const body = DecisionBodySchema.parse(input)
  let prepared: PreparedDecision
  if (body.kind === 'accounts-approval') prepared = await approvalEntry(companyId, body.fiscalYearId, options.now)
  else if (body.kind === 'dividend-distribution') {
    const today = todayParis(options.now)
    prepared = await distributionEntry(companyId, body.distributionId, isSoleAssociate(await loadRegisterData(prisma, companyId, today), today))
  } else prepared = await prepareWrittenDecision(companyId, body, options.now)

  const result = await prisma.$transaction((tx) => inscribeDecisionInTx(tx, companyId, prepared, options.userId ?? null))
  await writeAuditLog('info', `Decision ${result.number} inscribed (${prepared.kind})`, { action: 'RECORD_COMPANY_DECISION', companyId, metadata: { decisionId: result.id, number: result.number, kind: prepared.kind, decidedOn: prepared.decidedOn } })
  return result
}

/** Inscribes a prepared decision at the next number of the register, under the lock of the register of the company. */
export async function inscribeDecisionInTx(tx: Tx, companyId: string, prepared: PreparedDecision, userId: string | null): Promise<RecordedDecision> {
  await lockDecisions(tx, companyId)
  if (prepared.fiscalYearId && (await tx.companyDecision.findFirst({ where: { companyId, fiscalYearId: prepared.fiscalYearId }, select: { number: true } }))) {
    throw new ConflictError('L’approbation des comptes de cet exercice est déjà inscrite au registre.')
  }
  if (prepared.distributionId && (await tx.companyDecision.findFirst({ where: { companyId, distributionId: prepared.distributionId }, select: { number: true } }))) {
    throw new ConflictError('Cette distribution est déjà inscrite au registre.')
  }
  const last = await tx.companyDecision.findFirst({ where: { companyId }, orderBy: { number: 'desc' }, select: { number: true, decidedOn: true } })
  const warnings: string[] = []
  const lastDay = last ? (calendarDayOf(last.decidedOn) as string) : null
  if (lastDay && prepared.decidedOn < lastDay) warnings.push(`Décision du ${formatIsoDateFr(prepared.decidedOn)} inscrite après une décision du ${formatIsoDateFr(lastDay)} : le registre la mentionne à sa date, à la suite des précédentes.`)
  const number = (last?.number ?? 0) + 1
  const row = await tx.companyDecision.create({
    data: {
      companyId,
      number,
      decidedOn: isoDateToUtc(prepared.decidedOn),
      kind: prepared.kind,
      title: prepared.title,
      blocks: prepared.blocks as unknown as Prisma.InputJsonValue,
      details: prepared.details as Prisma.InputJsonValue,
      fiscalYearId: prepared.fiscalYearId,
      distributionId: prepared.distributionId,
      createdById: userId,
    },
    select: { id: true },
  })
  return { id: row.id, number, warnings }
}

/** Cancels the last entry of the register of decisions (an input error); not one a share movement refers to. */
export async function cancelLastDecision(companyId: string, decisionId: string): Promise<{ number: number }> {
  const number = await prisma.$transaction(async (tx) => {
    await lockDecisions(tx, companyId)
    const row = await tx.companyDecision.findFirst({ where: { id: decisionId, companyId }, select: { id: true, number: true, _count: { select: { movements: true } }, change: { select: { id: true } }, capitalCall: { select: { id: true } } } })
    if (!row) throw new NotFoundError('Décision introuvable')
    if (row.change || row.capitalCall) throw new ConflictError('Cette décision vient de la page Modifications de la société : annulez-la depuis cette page.')
    const last = await tx.companyDecision.findFirst({ where: { companyId }, orderBy: { number: 'desc' }, select: { id: true } })
    if (last?.id !== row.id) throw new ConflictError('Seule la dernière décision du registre peut être annulée : une décision plus ancienne se corrige par une nouvelle décision.')
    if (row._count.movements > 0) throw new ConflictError('Un mouvement du registre des titres se rattache à cette décision : annulez-le d’abord.')
    await tx.companyDecision.delete({ where: { id: row.id } })
    return row.number
  })
  await writeAuditLog('info', `Decision ${number} cancelled`, { action: 'CANCEL_COMPANY_DECISION', companyId, metadata: { decisionId, number } })
  return { number }
}

/** The number of the entry of the register that inscribed the approval of this exercice, or null. */
export async function inscribedApproval(companyId: string, fiscalYearId: string): Promise<number | null> {
  const row = await prisma.companyDecision.findFirst({ where: { companyId, fiscalYearId }, select: { number: true } })
  return row?.number ?? null
}

/** Refuses to change a distribution of dividends inscribed in the register of decisions. */
export async function assertDistributionNotInscribed(tx: Tx, companyId: string, distributionId: string): Promise<void> {
  const row = await tx.companyDecision.findFirst({ where: { companyId, distributionId }, select: { number: true } })
  if (row) throw new ConflictError(`Cette distribution est inscrite au registre des décisions (n° ${row.number}) : elle ne se modifie plus. Annulez d’abord cette inscription si c’est la dernière.`)
}
