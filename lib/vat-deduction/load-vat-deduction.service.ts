/**
 * The coefficient de déduction of a company for a calendar year
 * (docs/organisme-de-formation.md): where the revenue comes from (taxed,
 * exempt, excluded, to classify), the coefficient de taxation of the year,
 * the provisional coefficient applied during the year, the definitive one
 * and the regularisation to declare before 25 April of the following year,
 * with the line of the return and the state of its draft entry.
 *
 * Every query is scoped by the company the caller resolved.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { vatFilingAt } from '@/lib/deadlines/engine'
import { loadDeadlineContext } from '@/lib/deadlines/load-deadlines.service'
import { isTrainingOrganisation } from '@/lib/companies/nav-features'
import { calendarDayOf, formatIsoDateFr, todayUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { deductionModeOn, loadAccountSettings, provisionalCoefficientOf, taxationOf, type DeductionMode, type ProvisionalCoefficient } from './coefficient'
import type { RevenueSummary, VatTreatment } from './revenue'
import {
  COEFFICIENT_LINE,
  REGULARISATION_REFERENCE_PREFIX,
  deductionPercent,
  incurredFromDeducted,
  regularisationCents,
  regularisationDeadline,
  becameLiableDuring,
  regularisationLine,
  regularisationReference,
} from './rules'
import { VAT_DEDUCTION_SOURCES, type VatDeductionSource } from './sources'
import { citeAll } from '@/lib/law/text-source'
import { fixedAssetVatYearReference, yearlyVatRegularisation, type FixedAssetVatRegime } from './fixed-asset-regularisation'

export const VatDeductionQuerySchema = z.object({
  year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide').optional(),
})
export type VatDeductionQuery = z.infer<typeof VatDeductionQuerySchema>

interface DraftState {
  reference: string
  status: 'none' | 'draft' | 'validated'
  entryId: string | null
  entryNumber: string | null
}

export interface VatDeductionView {
  today: string
  year: number
  years: number[]
  mode: DeductionMode
  partialVatDeduction: boolean
  isVatExempt: boolean
  trainingOrganisation: boolean
  revenue: RevenueSummary
  /** The year is over: its coefficient de taxation is definitive. */
  yearClosed: boolean
  /** Coefficient de taxation of the year's revenue (to date while the year runs). */
  taxationPercent: number | null
  provisional: ProvisionalCoefficient
  /** Definitive coefficient de déduction of the year (rounded up product), null without turnover. */
  definitiveDeductionPercent: number | null
  /** The line where the coefficient de taxation is written on the return (22A or 25A). */
  coefficientLine: string | null
  regularisation: {
    /** VAT deducted in the year on 44562 and 44566 (settlements and regularisations aside). */
    deductedCents: number
    incurredCents: number | null
    incurredSource: 'entered' | 'books' | null
    amountCents: number | null
    form: 'CA3' | 'CA12' | null
    line: { code: string; box: string; label: string } | null
    deadline: string
    /** Day of the draft: 31 March of the following year, in the return filed in April. */
    entryDate: string
    draft: DraftState
  }
  /**
   * Yearly regularisations of the VAT deducted on fixed assets, from the
   * coefficients of the year (definitive once the year is over); empty
   * outside the coefficient mode or without turnover. Not in the draft
   * entry of the coefficient: they have their own drafts, one for the
   * complements of deduction and one for the VAT to pay back
   * (prepare-fixed-asset-regularisation.service.ts).
   */
  fixedAssets: { rows: FixedAssetVatRow[]; totalCents: number; complementCents: number; reversalCents: number; drafts: { complement: DraftState; reversal: DraftState } }
  settings: { estimatedTaxationPercent: number | null; assujettissementPercent: number; incurredVatCents: number | null; note: string | null }
  accountSettings: Array<{ accountCode: string; vatTreatment: VatTreatment | null }>
  hints: string[]
  sources: VatDeductionSource[]
}

/** One fixed asset whose deducted VAT is regularised for the year (lib/vat-deduction/fixed-asset-regularisation.ts). */
export interface FixedAssetVatRow {
  fixedAssetId: string
  label: string
  assetAccountCode: string
  regime: FixedAssetVatRegime
  firstYear: number
  lastYear: number
  initialVatCents: number
  referenceDeductionPercent: number
  yearDeductionPercent: number
  due: boolean
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  /** From 2027: VAT deductible for the year on its share of the VAT. */
  deductibleCents: number | null
  deadline: string | null
}

/** Fixed assets read at most for the regularisations of a year. */
const MAX_FOLLOWED_ASSETS = 2_000

const day = (value: Date) => calendarDayOf(value) as string

/**
 * The yearly regularisations of the fixed assets whose VAT borne is
 * recorded, from the definitive coefficients of `year` (CGI ann. II art.
 * 207, II until 2026; CIBS art. L223-25 and L223-26 from 2027).
 */
export async function fixedAssetVatRows(companyId: string, year: number, coefficients: { liabilityPercent: number; taxationPercent: number }): Promise<FixedAssetVatRow[]> {
  // After a change of use from 2027 (CIBS art. L223-34): the deduction percent of the year of taking into account, the year after the change
  const takingIntoAccount = new Map<number, Promise<number | null>>()
  const deductionPercentOf = (y: number): Promise<number | null> => {
    if (!takingIntoAccount.has(y)) {
      takingIntoAccount.set(
        y,
        (async () => {
          const [taxation, row] = await Promise.all([
            taxationOf(companyId, `${y}-01-01`, `${y}-12-31`),
            prisma.vatDeductionYear.findUnique({ where: { companyId_year: { companyId, year: y } }, select: { assujettissementPercent: true } }),
          ])
          return taxation.percent === null ? null : deductionPercent(`${y}-12-31`, row?.assujettissementPercent ?? 100, taxation.percent)
        })(),
      )
    }
    return takingIntoAccount.get(y) as Promise<number | null>
  }
  const assets = await prisma.fixedAsset.findMany({
    where: { companyId, initialVat: { gt: 0 }, acquisitionDate: { lt: utc(`${year}-01-01`) } },
    select: {
      id: true,
      label: true,
      acquisitionDate: true,
      depreciationStartDate: true,
      disposalDate: true,
      initialVat: true,
      vatLiabilityPercent: true,
      vatTaxationPercent: true,
      vatAdmissionPercent: true,
      vatChangeOfUseDate: true,
      assetAccount: { select: { code: true } },
    },
    orderBy: [{ acquisitionDate: 'asc' }, { id: 'asc' }],
    take: MAX_FOLLOWED_ASSETS,
  })
  const rows: FixedAssetVatRow[] = []
  for (const asset of assets) {
    const initialVatCents = parseCents(asset.initialVat?.toString() ?? '') ?? 0
    const changeOfUseDate = asset.vatChangeOfUseDate ? day(asset.vatChangeOfUseDate) : null
    const takingIntoAccountYear = changeOfUseDate ? Number(changeOfUseDate.slice(0, 4)) + 1 : null
    const takingIntoAccountPercent = takingIntoAccountYear !== null && year > takingIntoAccountYear ? await deductionPercentOf(takingIntoAccountYear) : null
    const result = yearlyVatRegularisation(
      {
        assetAccountCode: asset.assetAccount.code,
        acquisitionDate: day(asset.acquisitionDate),
        inServiceDate: day(asset.depreciationStartDate),
        initialVatCents,
        liabilityPercent: asset.vatLiabilityPercent,
        taxationPercent: asset.vatTaxationPercent,
        admissionPercent: asset.vatAdmissionPercent,
        disposalDate: asset.disposalDate ? day(asset.disposalDate) : null,
        changeOfUseDate,
      },
      year,
      coefficients,
      takingIntoAccountPercent,
    )
    if (!result) continue
    rows.push({
      fixedAssetId: asset.id,
      label: asset.label,
      assetAccountCode: asset.assetAccount.code,
      regime: result.regime,
      firstYear: result.firstYear,
      lastYear: result.lastYear,
      initialVatCents,
      referenceDeductionPercent: result.referenceDeductionPercent,
      yearDeductionPercent: result.yearDeductionPercent,
      due: result.due,
      regularisationCents: result.regularisationCents,
      deductibleCents: result.deductibleCents,
      deadline: result.deadline,
    })
  }
  return rows
}
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

/** VAT deducted on 44562 and 44566 between two days: validated entries, balances, settlements and regularisations aside. */
export async function deductedVatOf(companyId: string, from: string, to: string): Promise<number> {
  const [row] = await prisma.$queryRaw<Array<{ cents: bigint | null }>>`
    SELECT round(sum(l."debit" - l."credit") * 100)::bigint AS cents
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "journals" j ON j."id" = e."journalId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND e."date" >= ${utc(from)} AND e."date" <= ${utc(to)}
      AND (a."code" LIKE '44562%' OR a."code" LIKE '44566%' OR a."code" = '4456')
      AND j."code" NOT IN ('AN', 'CL')
      AND coalesce(e."reference", '') NOT LIKE 'TVA-%' AND coalesce(e."reference", '') NOT LIKE ${`${REGULARISATION_REFERENCE_PREFIX}%`}
  `
  return Number(row?.cents ?? 0)
}

async function draftState(companyId: string, reference: string): Promise<DraftState> {
  // The reversal of a validated entry keeps its reference: the entry itself is the one to show
  const entry = await prisma.accountingEntry.findFirst({ where: { companyId, reference, reversalOfId: null, reversedBy: { is: null } }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, entryNumber: true } })
  return { reference, status: entry ? (entry.status === 'validated' ? 'validated' : 'draft') : 'none', entryId: entry?.id ?? null, entryNumber: entry?.entryNumber ?? null }
}

export async function loadVatDeduction(companyId: string, query: VatDeductionQuery, options: { now?: Date } = {}): Promise<VatDeductionView> {
  const today = day(todayUtc(options.now))
  const currentYear = Number(today.slice(0, 4))
  // The year before until the day its coefficients must be set (CGI ann. II art. 206, V, 2)
  const year = query.year ?? (today <= regularisationDeadline(currentYear - 1) ? currentYear - 1 : currentYear)
  const yearEnd = `${year}-12-31`
  const yearClosed = today > yearEnd
  const asOf = yearClosed ? yearEnd : today

  const [company, row, accountSettings, context, training, { mode }] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { isVatExempt: true, partialVatDeduction: true } }),
    prisma.vatDeductionYear.findUnique({
      where: { companyId_year: { companyId, year } },
      select: { estimatedTaxationPercent: true, assujettissementPercent: true, incurredVat: true, note: true, coefficientChangedOn: true },
    }),
    loadAccountSettings(companyId),
    loadDeadlineContext(companyId),
    isTrainingOrganisation(companyId),
    deductionModeOn(companyId, asOf),
  ])
  const [taxation, provisional, deductedCents, draft, complementDraft, reversalDraft] = await Promise.all([
    taxationOf(companyId, `${year}-01-01`, asOf, accountSettings),
    provisionalCoefficientOf(companyId, year, asOf, accountSettings),
    deductedVatOf(companyId, `${year}-01-01`, yearEnd),
    draftState(companyId, regularisationReference(year)),
    draftState(companyId, fixedAssetVatYearReference(year, 'complement')),
    draftState(companyId, fixedAssetVatYearReference(year, 'reversal')),
  ])

  const assujettissement = row?.assujettissementPercent ?? 100
  const definitive = taxation.percent === null ? null : deductionPercent(yearEnd, assujettissement, taxation.percent)
  const entered = row?.incurredVat === null || row?.incurredVat === undefined ? null : parseCents(row.incurredVat.toString())
  // The VAT borne reads back from the VAT deducted only when one coefficient applied all year: the
  // definitive one of the year before, or an estimate set before any deduction (not the books to date,
  // which move with every sale, nor a coefficient changed during the year)
  const constantApplied = provisional.source !== 'books-to-date' && !row?.coefficientChangedOn
  const derived = constantApplied ? incurredFromDeducted(deductedCents, provisional.deductionPercent) : null
  const incurredCents = entered ?? derived
  // CGI ann. II art. 207, I; BOI-TVA-DED-20-10-40, example 3: definitive x VAT borne - VAT deducted
  const amountCents = mode === 'coefficient' && definitive !== null && incurredCents !== null ? regularisationCents(yearEnd, incurredCents, deductedCents, definitive) : null
  const assetRows = mode === 'coefficient' && taxation.percent !== null ? await fixedAssetVatRows(companyId, year, { liabilityPercent: assujettissement, taxationPercent: taxation.percent }) : []
  const filing = vatFilingAt(context.company, context.settings, `${year + 1}-03-01`)
  const form = filing && filing.form !== 'none' ? filing.form : null

  const hints: string[] = []
  if (mode === 'full' && training) {
    hints.push('Un établissement est un organisme de formation : si la société réalise aussi des opérations taxées, activez la déduction par coefficient. Sa formation exonérée (CGI, art. 261, 4, 4° a) ne donne pas droit à déduction.')
  }
  if (mode === 'franchise') hints.push('Franchise en base (CGI, art. 293 B) : la société ne déduit aucune TVA.')
  if (taxation.revenue.toClassifyCents > 0) {
    hints.push('Des ventes sans TVA ni exonération sont à classer : comptées comme exonérées en attendant. Marquez les exportations et livraisons intracommunautaires comme ouvrant droit à déduction.')
  }
  if (provisional.source === 'books-to-date') {
    hints.push(`Pas de coefficient définitif pour ${year - 1} : saisissez l’estimation du coefficient de taxation de ${year}. En attendant, Kledg applique celui des comptes de l’année à ce jour.`)
  }
  if (mode === 'coefficient' && entered === null) {
    if (!constantApplied) {
      hints.push(
        row?.coefficientChangedOn
          ? `Le coefficient appliqué a changé le ${formatIsoDateFr(day(row.coefficientChangedOn))} après des déductions de l’année : Kledg ne peut pas retrouver la TVA supportée dans les comptes, saisissez-la pour calculer la régularisation.`
          : 'Le coefficient appliqué a suivi les comptes de l’année au fil des écritures : Kledg ne peut pas retrouver la TVA supportée dans les comptes, saisissez-la pour calculer la régularisation.',
      )
    } else if (provisional.deductionPercent === 0) {
      hints.push('Avec un coefficient provisoire de 0 %, Kledg ne peut pas retrouver la TVA supportée dans les comptes : saisissez-la pour calculer la régularisation.')
    }
  }
  if (form === 'CA12') {
    hints.push(`Au régime simplifié, aucun texte consulté ne dit sur quelle CA12 porter la régularisation due au plus tard le ${formatIsoDateFr(regularisationDeadline(year))} (le ${formatIsoDateFr(regularisationDeadline(year, true))} pour une société devenue redevable en cours d’année) : vérifiez avec votre service des impôts.`)
  }

  const dueRows = assetRows.filter((r) => r.due)
  // Last day of the yearly regularisation (CGI ann. II art. 207, II, @kledg/law Cgian2_207.regularisationAnnuelle)
  const deadline = dueRows.map((r) => r.deadline).find((d): d is string => d !== null) ?? null
  if (dueRows.length > 0) {
    hints.push(
      year >= 2027
        ? `Biens d’investissement : le coefficient de ${year} s’écarte de celui de la première année au-delà de l’écart toléré pour ${dueRows.length} immobilisation${dueRows.length > 1 ? 's' : ''} (CIBS, art. L223-25 et L223-26). Kledg affiche l’écart, hors du brouillon de régularisation du coefficient : préparez son écriture dans « Immobilisations ${year} ».`
        : `Immobilisations : ${dueRows.length} régularisation${dueRows.length > 1 ? 's' : ''} par cinquième ou vingtième ${dueRows.length > 1 ? 'sont dues' : 'est due'} pour ${year} (CGI, annexe II, art. 207, II), hors du brouillon de régularisation du coefficient : préparez ${dueRows.length > 1 ? 'leur' : 'son'} écriture dans « Immobilisations ${year} » et déclarez-${dueRows.length > 1 ? 'les' : 'la'}${deadline ? ` au plus tard le ${formatIsoDateFr(deadline)}` : ''}.`,
    )
  }
  if (assetRows.length > 0 && year >= 2027 && assetRows.some((r) => r.firstYear < 2027)) {
    hints.push('Les textes que Kledg détient ne disent rien des biens dont la période a commencé avant 2027 : Kledg leur applique le régime du CIBS, vérifiez-le avec votre conseil.')
  }

  const firstYear = Math.min(...context.fiscalYears.map((fy) => Number(fy.startDate.slice(0, 4))), currentYear)
  const years = Array.from({ length: currentYear - Math.min(firstYear, year) + 1 }, (_, i) => Math.min(firstYear, year) + i).reverse()

  const S = VAT_DEDUCTION_SOURCES
  return {
    today,
    year,
    years,
    mode,
    partialVatDeduction: company?.partialVatDeduction ?? false,
    isVatExempt: company?.isVatExempt ?? false,
    trainingOrganisation: training,
    revenue: taxation.revenue,
    yearClosed,
    taxationPercent: taxation.percent,
    provisional,
    definitiveDeductionPercent: definitive,
    coefficientLine: form ? COEFFICIENT_LINE[form] : null,
    regularisation: {
      deductedCents,
      incurredCents,
      incurredSource: entered !== null ? 'entered' : derived !== null ? 'books' : null,
      amountCents,
      form,
      line: form && amountCents !== null && amountCents !== 0 ? regularisationLine(form, amountCents) : null,
      deadline: regularisationDeadline(year, becameLiableDuring(context.company, year)),
      entryDate: `${year + 1}-03-31`,
      draft,
    },
    fixedAssets: {
      rows: assetRows,
      totalCents: assetRows.reduce((sum, r) => sum + r.regularisationCents, 0),
      complementCents: assetRows.reduce((sum, r) => sum + Math.max(r.regularisationCents, 0), 0),
      reversalCents: assetRows.reduce((sum, r) => sum + Math.max(-r.regularisationCents, 0), 0),
      drafts: { complement: complementDraft, reversal: reversalDraft },
    },
    settings: {
      estimatedTaxationPercent: row?.estimatedTaxationPercent ?? null,
      assujettissementPercent: assujettissement,
      incurredVatCents: entered,
      note: row?.note ?? null,
    },
    accountSettings: accountSettings.filter((s) => s.vatTreatment !== null).map((s) => ({ accountCode: s.accountCode, vatTreatment: s.vatTreatment })),
    hints,
    sources: citeAll(`${year}-12-31`, [S.ann2art205, S.ann2art206, S.ann2art207, S.cibsL223_25, S.ann2art209, S.cgi261, S.cgi293E, S.bofipDed10, S.bofipTaxation, S.bofipRounding, S.bofipRegularisation, S.bofipTraining, S.ca3Notice, S.ca12Notice]),
  }
}
