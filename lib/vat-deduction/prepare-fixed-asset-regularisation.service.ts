/**
 * The regularisations of the VAT deducted on fixed assets as DRAFT entries,
 * never validated (rules in fixed-asset-regularisation.ts):
 * - the yearly ones of a finished calendar year (CGI ann. II art. 207, II
 *   until 2026; CIBS art. L223-25 and L223-26 from 2027), from the
 *   coefficient page: one draft for the complements of deduction
 *   ("COEF-TVA-IMMO-2026-COMP") and one for the VAT to pay back
 *   ("COEF-TVA-IMMO-2026-REV"), since the two go to different lines of the
 *   return (CA3 lines 21 and 15) and the return reads the net of an entry.
 *   Dated like the regularisation of the coefficient, 31 March of the
 *   following year, before the 25 April limit (art. 207, II, 4);
 * - the global one of an exit (art. 207, III; residual tax of CIBS art.
 *   L223-35 to L223-42 from 2027), written by record-disposal.service.ts in
 *   its own transaction on the day of exit ("COEF-TVA-SORTIE-<asset>");
 * - the global one of a change of use (art. 207, III, 1, 3° and 4°), on the
 *   day of the change ("COEF-TVA-USAGE-<asset>-<day>"); the reference
 *   coefficient of the asset then takes its new value (art. 207, V, 2, 2°).
 *   From 2027 the residual tax of the change, deductible at the new share
 *   (CIBS art. L223-32 to L223-34); the day of the change is kept on the
 *   asset (fixed_assets.vatChangeOfUseDate), its next year being the year of
 *   taking into account of the yearly regularisations (art. L223-31);
 * - a transfer between sectors or a deemed supply from 2027 (CIBS art.
 *   L223-35, 2° and 3°): its residual tax and the new deduction period
 *   (art. L223-39, 1°) are computed and said, no draft is prepared.
 *
 * Accounts: 44562 with 758 (complement) or 6352 (VAT paid back), defaults
 * the accountant may change before validating (FIXED_ASSET_VAT_ACCOUNTS).
 *
 * Idempotent, under the lock of the fiscal year row: a draft with the same
 * lines on the same day is kept, a stale one replaced, a draft whose amount
 * fell to zero deleted; a validated entry that was not reversed is never
 * touched.
 */

import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ClosedFiscalYearError, ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { createEntryInTx, deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { ensureAccounts, ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { lockFiscalYearRow } from '@/lib/accounting/fiscal-year-closure/lock'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, formatIsoDateFr, isIsoDate } from '@/lib/utils/date'
import { centsToDecimal, formatCentsFr, parseCents } from '@/lib/utils/money'
import { resolveRootCode, sameLines } from '@/lib/vat-returns/settlement'
import {
  changeOfUseVatRegularisation,
  cibsChangeOfUseRegularisation,
  cibsInvestmentGoodsOn,
  fixedAssetVatChangeReference,
  fixedAssetVatYearReference,
  residualTaxOnExit,
  vatRegularisationLines,
  type ChangeOfUseKind,
  type VatFollowedAsset,
  type VatRegularisationLine,
} from './fixed-asset-regularisation'
import { loadVatDeduction } from './load-vat-deduction.service'

const OD_JOURNAL = { code: 'OD', label: 'Opérations diverses' }
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const

export interface VatDraftPlan {
  fiscalYearId: string
  /** Day of the entry, yyyy-mm-dd. */
  date: string
  description: string
  reference: string
  /** Positive: complement of deduction; negative: VAT to pay back; zero deletes a stale draft. */
  regularisationCents: number
}

export interface VatDraft {
  reference: string
  status: 'created' | 'replaced' | 'unchanged' | 'validated' | 'deleted' | 'nothing'
  entryId: string | null
  entryNumber: string | null
  lines: VatRegularisationLine[]
}

/**
 * Writes the draft of a regularisation in the caller's transaction, which
 * holds the lock of the fiscal year row. See the module header.
 */
export async function syncVatRegularisationDraftInTx(tx: Prisma.TransactionClient, companyId: string, plan: VatDraftPlan): Promise<VatDraft> {
  const existing = await tx.accountingEntry.findMany({
    where: { companyId, reference: plan.reference, reversalOfId: null },
    select: {
      id: true,
      status: true,
      entryNumber: true,
      date: true,
      reversedBy: { select: { id: true } },
      lines: { select: { debit: true, credit: true, account: { select: { code: true } } } },
    },
    take: 20,
  })
  const planned = vatRegularisationLines(plan.regularisationCents)
  // A validated entry stands until it is reversed (PCG art. 1031-3)
  const validated = existing.find((e) => e.status === 'validated' && !e.reversedBy)
  if (validated) return { reference: plan.reference, status: 'validated', entryId: validated.id, entryNumber: validated.entryNumber, lines: planned }
  const drafts = existing.filter((e) => e.status !== 'validated')
  if (planned.length === 0) {
    for (const draft of drafts) await deleteDraftEntryInTx(tx, companyId, draft.id)
    return { reference: plan.reference, status: drafts.length > 0 ? 'deleted' : 'nothing', entryId: null, entryNumber: null, lines: [] }
  }
  const chart = (
    await tx.account.findMany({ where: { companyId, fiscalYearId: plan.fiscalYearId, OR: planned.map((l) => ({ code: { startsWith: l.code } })) }, select: { code: true }, take: 500 })
  ).map((a) => a.code)
  const lines = planned.map((l) => ({ ...l, code: resolveRootCode(l.code, chart) }))
  const asLines = (e: (typeof existing)[number]) => e.lines.map((l) => ({ code: l.account.code, debitCents: parseCents(l.debit) ?? 0, creditCents: parseCents(l.credit) ?? 0 }))
  if (drafts.length === 1 && sameLines(lines, asLines(drafts[0])) && calendarDayOf(drafts[0].date) === plan.date) {
    return { reference: plan.reference, status: 'unchanged', entryId: drafts[0].id, entryNumber: drafts[0].entryNumber, lines }
  }
  for (const draft of drafts) await deleteDraftEntryInTx(tx, companyId, draft.id)
  const journal = await ensureJournal(tx, companyId, OD_JOURNAL)
  const accountIds = await ensureAccounts(tx, companyId, plan.fiscalYearId, lines.map(({ code, label }) => ({ code, label })))
  const entry = await createEntryInTx(tx, {
    companyId,
    fiscalYearId: plan.fiscalYearId,
    journalId: journal.id,
    date: new Date(`${plan.date}T00:00:00.000Z`),
    description: plan.description.slice(0, 250),
    reference: plan.reference,
    status: 'draft',
    lines: lines.map((line) => ({
      accountId: accountIds.get(line.code) as string,
      debit: centsToDecimal(line.debitCents),
      credit: centsToDecimal(line.creditCents),
      description: plan.description.slice(0, 250),
    })),
  })
  const created = await tx.accountingEntry.findUniqueOrThrow({ where: { id: entry.id }, select: { entryNumber: true } })
  return { reference: plan.reference, status: drafts.length > 0 ? 'replaced' : 'created', entryId: entry.id, entryNumber: created.entryNumber, lines }
}

/** Deletes the draft of a reference (an exit cancelled); a validated entry stays. Returns whether one was deleted. */
export async function deleteVatRegularisationDraftInTx(tx: Prisma.TransactionClient, companyId: string, reference: string): Promise<boolean> {
  const drafts = await tx.accountingEntry.findMany({ where: { companyId, reference, status: 'draft' }, select: { id: true }, take: 20 })
  for (const draft of drafts) await deleteDraftEntryInTx(tx, companyId, draft.id)
  return drafts.length > 0
}

async function fiscalYearOfDay(companyId: string, date: string): Promise<{ id: string }> {
  const at = new Date(`${date}T00:00:00.000Z`)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${formatIsoDateFr(date)} : créez-le pour préparer l’écriture.`)
  return fiscalYear
}

/** Runs `write` under the advisory lock of the reference and the lock of the fiscal year row. */
async function inLockedYear<T>(companyId: string, fiscalYearId: string, lockKey: string, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:fixed-asset-vat:${companyId}:${lockKey}`}))`
    const locked = await lockFiscalYearRow(tx, fiscalYearId, companyId)
    if (!locked) throw new NotFoundError('Exercice introuvable')
    if (locked.closed) throw new ClosedFiscalYearError(locked.year)
    return write(tx)
  }, TX_OPTIONS)
}

// Yearly regularisations

export const FixedAssetVatRegularisationBodySchema = z.object({
  year: z.number({ error: 'L’année est requise' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide'),
})
export type FixedAssetVatRegularisationBody = z.infer<typeof FixedAssetVatRegularisationBodySchema>

export interface FixedAssetVatRegularisationResult {
  year: number
  /** Sum of the complements of deduction, and of the VAT to pay back (positive). */
  complementCents: number
  reversalCents: number
  drafts: VatDraft[]
  message: string
}

const draftWord = (draft: VatDraft): string =>
  draft.status === 'validated'
    ? `${draft.entryNumber} déjà validée`
    : draft.status === 'unchanged'
      ? `${draft.entryNumber} inchangé`
      : draft.status === 'deleted'
        ? 'brouillon supprimé'
        : `${draft.entryNumber}`

export async function prepareFixedAssetVatRegularisation(
  companyId: string,
  input: FixedAssetVatRegularisationBody,
  options: { now?: Date; source?: 'web' | 'mcp' } = {},
): Promise<FixedAssetVatRegularisationResult> {
  const body = FixedAssetVatRegularisationBodySchema.parse(input)
  const view = await loadVatDeduction(companyId, { year: body.year }, { now: options.now })
  const nothing = (message: string): FixedAssetVatRegularisationResult => ({ year: body.year, complementCents: 0, reversalCents: 0, drafts: [], message })
  if (view.mode !== 'coefficient') return nothing('La société ne déduit pas sa TVA par coefficient : il n’y a pas de régularisation des immobilisations.')
  if (!view.yearClosed) throw new ConflictError(`L’année ${body.year} n’est pas terminée : les régularisations des immobilisations se calculent sur le coefficient définitif.`)
  if (view.taxationPercent === null) throw new ConflictError(`Sans chiffre d’affaires en ${body.year}, le coefficient de l’année n’est pas connu : Kledg ne calcule pas les régularisations des immobilisations.`)

  const due = view.fixedAssets.rows.filter((r) => r.due)
  const complements = due.filter((r) => r.regularisationCents > 0)
  const reversals = due.filter((r) => r.regularisationCents < 0)
  const complementCents = complements.reduce((sum, r) => sum + r.regularisationCents, 0)
  const reversalCents = -reversals.reduce((sum, r) => sum + r.regularisationCents, 0)
  const date = view.regularisation.entryDate
  const fiscalYear = await fiscalYearOfDay(companyId, date)
  const text = body.year >= 2027 ? 'CIBS, art. L223-25' : 'CGI, ann. II, art. 207, II'
  const count = (n: number) => `${n} immobilisation${n > 1 ? 's' : ''}`

  const drafts = await inLockedYear(companyId, fiscalYear.id, `year:${body.year}`, async (tx) => [
    await syncVatRegularisationDraftInTx(tx, companyId, {
      fiscalYearId: fiscalYear.id,
      date,
      description: `Régularisation de TVA des immobilisations ${body.year}, complément de déduction (${count(complements.length)}, ${text})`,
      reference: fixedAssetVatYearReference(body.year, 'complement'),
      regularisationCents: complementCents,
    }),
    await syncVatRegularisationDraftInTx(tx, companyId, {
      fiscalYearId: fiscalYear.id,
      date,
      description: `Régularisation de TVA des immobilisations ${body.year}, TVA à reverser (${count(reversals.length)}, ${text})`,
      reference: fixedAssetVatYearReference(body.year, 'reversal'),
      regularisationCents: -reversalCents,
    }),
  ])

  const written = drafts.filter((d) => d.status === 'created' || d.status === 'replaced' || d.status === 'deleted')
  if (written.length > 0) {
    await writeAuditLog('info', `Fixed asset VAT regularisation drafts prepared (${body.year})`, {
      action: 'PREPARE_FIXED_ASSET_VAT_REGULARISATION',
      companyId,
      metadata: { year: body.year, complementCents, reversalCents, drafts: drafts.map((d) => ({ reference: d.reference, status: d.status, entryId: d.entryId })), source: options.source ?? 'web' },
    })
  }
  const [complement, reversal] = drafts
  if (complementCents === 0 && reversalCents === 0) {
    const removed = drafts.some((d) => d.status === 'deleted')
    return { year: body.year, complementCents, reversalCents, drafts, message: `Aucune régularisation de TVA n’est due sur les immobilisations pour ${body.year}${removed ? ' : le brouillon qui ne correspondait plus est supprimé' : ''}.` }
  }
  const parts = [
    complementCents > 0 ? `complément de déduction de ${formatCentsFr(complementCents)} (${draftWord(complement)})` : null,
    reversalCents > 0 ? `TVA à reverser de ${formatCentsFr(reversalCents)} (${draftWord(reversal)})` : null,
  ].filter((p): p is string => p !== null)
  const validated = drafts.some((d) => d.status === 'validated')
  return {
    year: body.year,
    complementCents,
    reversalCents,
    drafts,
    message: `Régularisations de TVA des immobilisations ${body.year} en brouillon au ${formatIsoDateFr(date)} : ${parts.join(' ; ')}. Vérifiez-les, puis validez-les.${validated ? ' Une écriture déjà validée n’est pas modifiée : contre-passez-la pour la corriger.' : ''}`,
  }
}

// Change of use (CGI ann. II art. 207, III, 1, 3° and 4°)

export const VatChangeOfUseBodySchema = z.object({
  /** Day of the change, yyyy-mm-dd. */
  date: z.string({ error: 'Indiquez la date du changement' }).min(1, 'Indiquez la date du changement').max(10, 'Date invalide'),
  kind: z.enum(['admission_change', 'taxation_change', 'sector_transfer', 'deemed_supply'], {
    error: 'Nature du changement invalide : admission_change (coefficient d’admission), taxation_change (coefficient de taxation), sector_transfer (transfert entre secteurs) ou deemed_supply (opération assimilée)',
  }),
  /** New coefficient, for admission_change and taxation_change. */
  newPercent: z
    .number({ error: 'Indiquez le nouveau coefficient' })
    .int('Le coefficient est un pourcentage entier de 0 à 100')
    .min(0, 'Le coefficient est un pourcentage entier de 0 à 100')
    .max(100, 'Le coefficient est un pourcentage entier de 0 à 100')
    .nullish(),
  /** Only compute: nothing is written. */
  dryRun: z.boolean({ error: 'Indicateur de simulation invalide' }).nullish(),
})
export type VatChangeOfUseBody = z.infer<typeof VatChangeOfUseBodySchema>

export interface VatChangeOfUseResult {
  fixedAsset: { id: string; label: string }
  date: string
  kind: ChangeOfUseKind | 'sector_transfer' | 'deemed_supply'
  previousPercent: number
  newPercent: number
  remainingYears: number
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  lines: VatRegularisationLine[]
  /** Null for a simulation, or when nothing is due. */
  draft: VatDraft | null
  /** The reference coefficient of the asset was replaced by the new one. */
  referenceUpdated: boolean
  message: string
  /** From 2027: the residual tax of the change (CIBS art. L223-29); null before. */
  residualCents: number | null
  /** Transfer between sectors or deemed supply: first year of the new deduction period (CIBS art. L223-39, 1°). */
  newPeriodFirstYear: number | null
  sources: Array<{ label: string; url: string }>
}

const CHANGE_ASSET_SELECT = {
  id: true,
  label: true,
  acquisitionDate: true,
  depreciationStartDate: true,
  disposalDate: true,
  initialVat: true,
  vatLiabilityPercent: true,
  vatTaxationPercent: true,
  vatAdmissionPercent: true,
  assetAccount: { select: { code: true } },
} satisfies Prisma.FixedAssetSelect

const day = (value: Date) => calendarDayOf(value) as string

/**
 * Computes the global regularisation of a change of use of a fixed asset
 * and, unless `dryRun`, prepares its draft on the day of the change and
 * records the new reference coefficient on the asset.
 */
export async function prepareVatChangeOfUse(
  companyId: string,
  fixedAssetId: string,
  input: VatChangeOfUseBody,
  options: { source?: 'web' | 'mcp' } = {},
): Promise<VatChangeOfUseResult> {
  const body = VatChangeOfUseBodySchema.parse(input)
  if (!isIsoDate(body.date)) throw new ValidationError('Date du changement invalide : attendu aaaa-mm-jj.')
  const asset = await prisma.fixedAsset.findFirst({ where: { id: fixedAssetId, companyId }, select: CHANGE_ASSET_SELECT })
  if (!asset) throw new NotFoundError('Immobilisation introuvable')
  const cibs = cibsInvestmentGoodsOn(body.date)
  const ART = cibs ? 'CIBS, art. L223-32 à L223-34' : 'CGI, annexe II, art. 207, III'
  const acquisitionDate = day(asset.acquisitionDate)
  if (body.date < acquisitionDate) throw new ValidationError(`La date du changement précède l’acquisition (${formatIsoDateFr(acquisitionDate)}).`)
  if (asset.disposalDate && body.date > day(asset.disposalDate)) throw new ValidationError('L’immobilisation est sortie avant cette date.')
  const followed: VatFollowedAsset = {
    assetAccountCode: asset.assetAccount.code,
    acquisitionDate,
    inServiceDate: day(asset.depreciationStartDate),
    initialVatCents: parseCents(asset.initialVat?.toString() ?? '') ?? 0,
    liabilityPercent: asset.vatLiabilityPercent,
    taxationPercent: asset.vatTaxationPercent,
    admissionPercent: asset.vatAdmissionPercent,
  }
  if (followed.initialVatCents <= 0) {
    throw new ConflictError(`Renseignez la TVA supportée à l’acquisition sur la fiche de l’immobilisation : Kledg en a besoin pour calculer la régularisation (${ART}).`)
  }
  if (body.kind === 'sector_transfer' || body.kind === 'deemed_supply') {
    if (!cibs) {
      throw new ValidationError(
        body.kind === 'sector_transfer'
          ? 'Jusqu’en 2026, un transfert entre secteurs d’activité donne lieu à la régularisation d’une cession sans TVA (CGI, annexe II, art. 207, III, 1, 1°) : enregistrez-le comme un changement du coefficient de taxation à 0 %.'
          : 'Kledg traite les opérations assimilées à compter de 2027 (CIBS, art. L223-35, 3°).',
      )
    }
    const what = body.kind === 'sector_transfer' ? 'Transfert entre secteurs (CIBS, art. L223-35, 2° et L223-36)' : 'Opération assimilée grevant le bien de taxe (CIBS, art. L223-35, 3°)'
    const residual = residualTaxOnExit(followed, body.date, { kind: body.kind })
    if (!residual) throw new ConflictError(`La période de déduction de cette immobilisation est terminée, ou se termine cette année : aucune taxe résiduelle (CIBS, art. L223-27).`)
    return {
      fixedAsset: { id: asset.id, label: asset.label },
      date: body.date,
      kind: body.kind,
      previousPercent: 0,
      newPercent: 0,
      remainingYears: residual.remainingYears,
      regularisationCents: 0,
      lines: [],
      draft: null,
      referenceUpdated: false,
      residualCents: residual.residualCents,
      newPeriodFirstYear: residual.newPeriodFirstYear,
      // Kledg follows one deduction period per asset (fixed_assets.initialVat and depreciationStartDate): the new one is said, not followed
      message: `${what} : taxe résiduelle de ${formatCentsFr(residual.residualCents)} (${residual.remainingYears} ${residual.remainingYears > 1 ? 'années restantes' : 'année restante'}, art. L223-29), déductible dans une nouvelle période de déduction${residual.newPeriodFirstYear ? ` débutant le 1er janvier ${residual.newPeriodFirstYear}` : ''} (art. L223-39, 1°). Kledg ne suit pas cette nouvelle période : calculez-la avec votre conseil. Aucune écriture n’est préparée.`,
      sources: residual.sources,
    }
  }
  if (body.newPercent === null || body.newPercent === undefined) throw new ValidationError('Indiquez le nouveau coefficient')
  const newPercent = body.newPercent
  const kind: ChangeOfUseKind = body.kind
  const previousPercent = (kind === 'admission_change' ? asset.vatAdmissionPercent : asset.vatTaxationPercent) ?? 100
  const fromCibs = cibs && previousPercent !== newPercent ? cibsChangeOfUseRegularisation(followed, body.date, kind, newPercent) : null
  const computed = cibs
    ? previousPercent === newPercent
      ? { kind, previousPercent, newPercent, remainingYears: 0, regularisationCents: 0, sources: [] as Array<{ label: string; url: string }>, residualCents: null as number | null }
      : fromCibs && { kind, previousPercent, newPercent, remainingYears: fromCibs.remainingYears, regularisationCents: fromCibs.regularisationCents, sources: fromCibs.sources, residualCents: fromCibs.residualCents as number | null }
    : (() => {
        const old = changeOfUseVatRegularisation(followed, body.date, kind, newPercent)
        return old && { ...old, residualCents: null as number | null }
      })()
  if (!computed) {
    throw new ConflictError(`La période de régularisation de cette immobilisation est terminée, ou se termine cette année : aucune régularisation n’est due (${ART}).`)
  }
  const coefficient = kind === 'admission_change' ? 'd’admission' : 'de taxation'
  const paragraph = kind === 'admission_change' ? (cibs ? 'art. L223-33' : '1, 3°') : cibs ? 'art. L223-32' : '1, 4°'
  const lines = vatRegularisationLines(computed.regularisationCents)
  const base = {
    fixedAsset: { id: asset.id, label: asset.label },
    date: body.date,
    kind,
    previousPercent: computed.previousPercent,
    newPercent: computed.newPercent,
    remainingYears: computed.remainingYears,
    regularisationCents: computed.regularisationCents,
    lines,
    residualCents: computed.residualCents,
    newPeriodFirstYear: null,
    sources: computed.sources,
  }
  const years = `${computed.remainingYears} ${computed.remainingYears > 1 ? 'années restantes' : 'année restante'}`
  const amount =
    computed.regularisationCents === 0
      ? 'aucune régularisation'
      : `${computed.regularisationCents > 0 ? 'déduction complémentaire' : 'reversement'} de ${formatCentsFr(Math.abs(computed.regularisationCents))}`
  const what = cibs
    ? `Coefficient ${coefficient} de ${computed.previousPercent} % à ${computed.newPercent} % (${years}, CIBS, ${paragraph} et L223-34${fromCibs ? ` ; taxe résiduelle de ${formatCentsFr(fromCibs.residualCents)}, déductible à ${fromCibs.newDeductionPercent} % au lieu de ${fromCibs.previousDeductionPercent} %` : ''}) : ${amount}`
    : `Coefficient ${coefficient} de ${computed.previousPercent} % à ${computed.newPercent} % (${years}, ${ART}, ${paragraph}) : ${amount}`
  if (body.dryRun) return { ...base, draft: null, referenceUpdated: false, message: `${what}.` }
  if (computed.previousPercent === computed.newPercent) {
    return { ...base, draft: null, referenceUpdated: false, message: `Le coefficient ${coefficient} de référence est déjà de ${computed.newPercent} % : rien à régulariser.` }
  }

  const fiscalYear = await fiscalYearOfDay(companyId, body.date)
  const reference = fixedAssetVatChangeReference(asset.id, body.date)
  const draft = await inLockedYear(companyId, fiscalYear.id, `change:${asset.id}`, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "fixed_assets" WHERE "id" = ${asset.id} AND "companyId" = ${companyId} FOR UPDATE`
    // Read again under the lock: a concurrent change already replaced the reference
    const current = await tx.fixedAsset.findFirstOrThrow({ where: { id: asset.id, companyId }, select: { vatTaxationPercent: true, vatAdmissionPercent: true } })
    const currentPercent = (kind === 'admission_change' ? current.vatAdmissionPercent : current.vatTaxationPercent) ?? 100
    if (currentPercent !== computed.previousPercent) throw new ConflictError('Le coefficient de référence de cette immobilisation vient de changer : relancez le calcul.')
    const written = await syncVatRegularisationDraftInTx(tx, companyId, {
      fiscalYearId: fiscalYear.id,
      date: body.date,
      description: `Régularisation de TVA, changement d’utilisation - ${asset.label} (coefficient ${coefficient} de ${computed.previousPercent} % à ${computed.newPercent} %)`,
      reference,
      regularisationCents: computed.regularisationCents,
    })
    // Art. 207, V, 2, 2° (CIBS art. L223-34 from 2027): after the regularisation the reference coefficient takes the new value;
    // from 2027 the day of the change sets the year of taking into account of the yearly regularisations (art. L223-31)
    await tx.fixedAsset.update({
      where: { id: asset.id },
      data: {
        ...(kind === 'admission_change' ? { vatAdmissionPercent: newPercent } : { vatTaxationPercent: newPercent }),
        ...(cibs ? { vatChangeOfUseDate: new Date(`${body.date}T00:00:00.000Z`) } : {}),
      },
    })
    return written
  })
  await writeAuditLog('info', `Fixed asset VAT change of use recorded (${reference})`, {
    action: 'PREPARE_FIXED_ASSET_VAT_CHANGE',
    companyId,
    metadata: { fixedAssetId: asset.id, date: body.date, kind: body.kind, previousPercent: computed.previousPercent, newPercent: computed.newPercent, regularisationCents: computed.regularisationCents, entryId: draft.entryId, source: options.source ?? 'web' },
  })
  const entry = draft.entryNumber ? ` Brouillon ${draft.entryNumber} au ${formatIsoDateFr(body.date)} : vérifiez-le, puis validez-le.` : ''
  return {
    ...base,
    lines: draft.lines.length > 0 ? draft.lines : lines,
    draft,
    referenceUpdated: true,
    message: `${what}.${entry} Le coefficient ${coefficient} de référence de la fiche est désormais de ${computed.newPercent} % (${cibs ? 'CIBS, art. L223-34' : 'art. 207, V, 2'}).`,
  }
}
