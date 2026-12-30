/**
 * The obligation of vigilance of the company (docs/vigilance.md): the
 * suppliers billed, excluding VAT, at least the threshold of C. trav.
 * R8222-1 over the last twelve months (from the books: class 6 and 2 lines
 * of the entries on their 401 account), the documents each handed over
 * (URSSAF attestation, proof of registration) and their state, and the day
 * the next one is due. Every query is scoped by the company, and bounded.
 */

import { Prisma } from '@prisma/client'
import type { TextSource } from '@/lib/law/text-source'
import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { addIsoDays, addIsoMonths, calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { CSS_L243_15, TRAVAIL_L8222_2, VIGILANCE_DOCUMENT_LABELS, VIGILANCE_WINDOW, type VigilanceDocumentKind } from './law-missing'
import { reachesVigilanceThreshold, supplierVigilance, vigilanceSummaryFigures, type DocumentStatus, type SupplierState } from './rules'

const day = (value: Date) => calendarDayOf(value) as string
const MAX_SUPPLIERS = 2_000
const MAX_DOCUMENTS = 5_000

export interface VigilanceDocumentRow {
  id: string
  kind: VigilanceDocumentKind
  issuedOn: string
  fileName: string | null
  hasFile: boolean
  note: string | null
}

export interface VigilanceSupplier {
  /** The tiers record; null when the auxiliary account has none. */
  tiersId: string | null
  name: string
  auxiliary: string
  siret: string | null
  billedCents: number
  firstBilledOn: string | null
  lastBilledOn: string | null
  notConcerned: boolean
  registrationNotRequired: boolean
  note: string | null
  state: SupplierState
  documents: DocumentStatus[]
  dueOn: string | null
  history: VigilanceDocumentRow[]
}

export interface VigilanceView {
  today: string
  window: { from: string; to: string }
  /** Threshold of C. trav. R8222-1 on `today` (Travail_l8222_1.verifications, Travail_r8222_1.seuilVerifications of @kledg/law). */
  thresholdCents: number
  /** Months between two handovers (D8222-5, Travail_d8222_5.documentsARemettre of @kledg/law). */
  validityMonths: number
  /** The URSSAF attestation must be less than this many months old when handed over (D8222-5, 1°). */
  certificateMaxAgeMonths: number
  /** Suppliers at the threshold, or with a document or a choice recorded, the ones to act on first. */
  suppliers: VigilanceSupplier[]
  /** Suppliers at the threshold whose documents are missing or expired. */
  toActCount: number
  kinds: Array<{ kind: VigilanceDocumentKind; label: string }>
  truncated: boolean
  warnings: string[]
  sources: TextSource[]
}

/** What each supplier billed excluding VAT in the window, by auxiliary account of 401 (one query). */
async function loadBilled(companyId: string, from: string, to: string): Promise<Array<{ aux: string; label: string | null; cents: number; first: string; last: string }>> {
  const rows = await prisma.$queryRaw<Array<{ aux: string; label: string | null; amount: Prisma.Decimal; first: Date; last: Date }>>`
    SELECT s."aux", min(s."label") AS label, sum(l."debit" - l."credit") AS amount, min(e."date") AS first, max(e."date") AS last
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    JOIN LATERAL (
      SELECT sl."auxiliaryAccountNumber" AS aux, sl."auxiliaryAccountLabel" AS label FROM "entry_lines" sl JOIN "accounts" sa ON sa."id" = sl."accountId"
      WHERE sl."accountingEntryId" = e."id" AND sa."code" LIKE '401%' AND sl."auxiliaryAccountNumber" IS NOT NULL
      LIMIT 1
    ) s ON true
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(from)} AND e."date" <= ${isoDateToUtc(to)}
      AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
      AND (a."code" LIKE '6%' OR a."code" LIKE '2%')
    GROUP BY s."aux"
    LIMIT ${MAX_SUPPLIERS}
  `
  return rows.map((r) => ({ aux: r.aux, label: r.label, cents: parseCents(r.amount.toString()) ?? 0, first: day(r.first), last: day(r.last) }))
}

const STATE_ORDER: Record<SupplierState, number> = { missing: 0, expired: 1, expiring: 2, ok: 3, ended: 4, 'not-concerned': 5, 'under-threshold': 6 }

export async function loadVigilance(companyId: string, options: { now?: Date } = {}): Promise<VigilanceView> {
  const today = todayParis(options.now)
  const from = addIsoDays(addIsoMonths(today, -VIGILANCE_WINDOW.months), 1)
  const [billed, settings, documents] = await Promise.all([
    loadBilled(companyId, from, today),
    prisma.supplierVigilance.findMany({ where: { companyId }, take: MAX_SUPPLIERS, select: { tiersId: true, notConcerned: true, registrationNotRequired: true, note: true } }),
    prisma.vigilanceDocument.findMany({ where: { companyId }, orderBy: { issuedOn: 'desc' }, take: MAX_DOCUMENTS, select: { id: true, tiersId: true, kind: true, issuedOn: true, fileName: true, fileId: true, note: true } }),
  ])
  const law = vigilanceSummaryFigures(today)
  const thresholdCents = law.thresholdCents
  const relevant = billed.filter((b) => reachesVigilanceThreshold(today, b.cents))
  const tiersIds = [...new Set([...settings.map((s) => s.tiersId), ...documents.map((d) => d.tiersId)])]
  const tiers = await prisma.tiers.findMany({
    where: { companyId, OR: [{ auxiliaryAccountNumber: { in: relevant.map((b) => b.aux) } }, { id: { in: tiersIds } }] },
    take: MAX_SUPPLIERS,
    select: { id: true, name: true, siret: true, auxiliaryAccountNumber: true },
  })
  const tiersByAux = new Map(tiers.map((t) => [t.auxiliaryAccountNumber, t]))
  const billedByAux = new Map(billed.map((b) => [b.aux, b]))
  const settingOf = new Map(settings.map((s) => [s.tiersId, s]))
  const docsOf = new Map<string, VigilanceDocumentRow[]>()
  for (const d of documents) {
    const list = docsOf.get(d.tiersId) ?? []
    list.push({ id: d.id, kind: d.kind as VigilanceDocumentKind, issuedOn: day(d.issuedOn), fileName: d.fileName, hasFile: d.fileId !== null, note: d.note })
    docsOf.set(d.tiersId, list)
  }

  const auxiliaries = new Set([...relevant.map((b) => b.aux), ...tiers.map((t) => t.auxiliaryAccountNumber)])
  const suppliers: VigilanceSupplier[] = [...auxiliaries].map((aux) => {
    const t = tiersByAux.get(aux) ?? null
    const b = billedByAux.get(aux)
    const setting = t ? settingOf.get(t.id) : undefined
    const history = t ? (docsOf.get(t.id) ?? []) : []
    const facts = {
      billedCents: b?.cents ?? 0,
      firstBilledOn: b?.first ?? null,
      lastBilledOn: b?.last ?? null,
      notConcerned: setting?.notConcerned ?? false,
      registrationNotRequired: setting?.registrationNotRequired ?? false,
      documents: history.map((h) => ({ kind: h.kind, issuedOn: h.issuedOn })),
    }
    const result = supplierVigilance(facts, today)
    return {
      tiersId: t?.id ?? null,
      name: t?.name ?? b?.label ?? aux,
      auxiliary: aux,
      siret: t?.siret ?? null,
      ...facts,
      note: setting?.note ?? null,
      state: result.state,
      documents: result.documents,
      dueOn: result.dueOn,
      history,
    }
  })
  suppliers.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.billedCents - a.billedCents || a.name.localeCompare(b.name))

  const warnings: string[] = []
  const withoutTiers = suppliers.filter((s) => !s.tiersId)
  if (withoutTiers.length > 0) warnings.push(`${withoutTiers.length} fournisseur${withoutTiers.length > 1 ? 's' : ''} au-dessus du seuil sans fiche tiers : créez la fiche pour y joindre ses attestations.`)
  if (billed.length >= MAX_SUPPLIERS) warnings.push(`Plus de ${MAX_SUPPLIERS} fournisseurs lus : la liste est incomplète.`)
  const toActCount = suppliers.filter((s) => s.state === 'missing' || s.state === 'expired').length

  return {
    today,
    window: { from, to: today },
    thresholdCents,
    validityMonths: law.renewalMonths,
    certificateMaxAgeMonths: law.certificateMaxAgeMonths,
    suppliers,
    toActCount,
    kinds: Object.entries(VIGILANCE_DOCUMENT_LABELS).map(([kind, label]) => ({ kind: kind as VigilanceDocumentKind, label })),
    truncated: billed.length >= MAX_SUPPLIERS,
    warnings,
    sources: [...law.sources, CSS_L243_15, TRAVAIL_L8222_2],
  }
}

/** The suppliers whose next document is due, for the deadline calendar (lib/deadlines/load-deadlines.service.ts). */
export async function loadVigilanceDeadlines(companyId: string, now?: Date): Promise<Array<{ tiersId: string; name: string; dueOn: string; missing: string[] }>> {
  const view = await loadVigilance(companyId, { now })
  return view.suppliers.flatMap((s) =>
    s.tiersId && s.dueOn && ['missing', 'expired', 'expiring', 'ok'].includes(s.state)
      ? [{ tiersId: s.tiersId, name: s.name, dueOn: s.dueOn, missing: s.documents.filter((d) => d.state !== 'valid').map((d) => VIGILANCE_DOCUMENT_LABELS[d.kind]) }]
      : [],
  )
}
