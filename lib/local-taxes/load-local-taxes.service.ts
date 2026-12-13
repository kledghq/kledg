/**
 * The local taxes of a company for a calendar year (docs/impots-locaux.md):
 * the CFE from the avis the user entered (Kledg cannot compute it), its
 * acompte and balance, the expected charge for the budget, the CVAE
 * computed from the value added of the books with the manual adjustments,
 * the plafonnement estimate, the deadlines of both taxes with their status,
 * and the CFE drafts. Kledg prepares; the user pays on impots.gouv.fr.
 *
 * Every query is scoped by the company the caller resolved.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { computeDeadlines } from '@/lib/deadlines/engine'
import { loadDeadlineContext, type CompanyContext } from '@/lib/deadlines/load-deadlines.service'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { formatCentsFr, parseCents } from '@/lib/utils/money'
import { cfeMinimum, cfeSchedule, cfeYearSituation, expectedCfeCharge, type CfeAvis, type CfeSchedule, type CfeYearSituation, type ExpectedCfeCharge } from './cfe'
import {
  computeCvae,
  cvaeAcomptes,
  cvaeMaxRateLabel,
  cvaeYearStatus,
  cvaeZeroRateBelowCents,
  plafonnementEstimate,
  type CvaeAcomptes,
  type CvaeComputation,
  type CvaeYearStatus,
} from './cvae'
import { annualize, annualizedByDays, cvaePeriodOf, cvaeTurnoverFullYear, type CvaePeriod } from './period'
import { LOCAL_TAX_SOURCES, type LocalTaxSource } from './sources'
import { sumValueAdded, valueAddedFromBooks, type ValueAddedFromBooks } from './value-added'

export const LocalTaxesQuerySchema = z.object({
  year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide').optional(),
})
export type LocalTaxesQuery = z.infer<typeof LocalTaxesQuerySchema>

export const CvaeAdjustmentSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1, 'Le libellé est requis').max(200),
  /** Signed: positive adds to the value added, negative deducts. */
  amountCents: z.number().int().min(-100_000_000_000_000).max(100_000_000_000_000),
})
export type CvaeAdjustment = z.infer<typeof CvaeAdjustmentSchema>

/** References of the CFE drafts of a year: "CFE-2026-AC" (acompte), "CFE-2026-SOLDE". */
export const cfeReference = (year: number, kind: 'acompte' | 'solde') => `CFE-${year}-${kind === 'acompte' ? 'AC' : 'SOLDE'}`

export interface DraftState {
  reference: string
  status: 'none' | 'draft' | 'validated'
  entryId: string | null
  entryNumber: string | null
}

/** What the company ticked or entered for the CVAE forms of a year (local_taxes): boxes D0, G, H and M0 / J0. */
export interface CvaeBoxes {
  /** Box M0 of the 1329-AC, J0 of the 1329-DEF. */
  additionalTaxExempt: boolean
  /** Box D0 of both forms. */
  noValueAddedCap: boolean
  /** Boxes G and H of the 1329-DEF; null: none. */
  exemptionsCents: number | null
  reductionCents: number | null
  /** Boxes G and H of each relevé 1329-AC; null: none. */
  acompteExemptionsCents: number | null
  acompteReductionCents: number | null
}

const NO_BOXES: CvaeBoxes = { additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: null, reductionCents: null, acompteExemptionsCents: null, acompteReductionCents: null }

export interface CvaeYearView {
  year: number
  status: CvaeYearStatus
  maxRate: string | null
  /** The turnover up to which the rate of CVAE is nil (CGI art. 1586 quater, I, a, `cvaeRate`), null outside the years in force. */
  zeroRateBelowCents: number | null
  period: CvaePeriod | null
  books: ValueAddedFromBooks | null
  adjustments: CvaeAdjustment[]
  adjustmentsCents: number
  boxes: CvaeBoxes
  turnoverAnnualCents: number | null
  /** The period is not made of whole months: the turnover was brought to twelve months in days, a reading of Kledg. */
  annualizedByDays: boolean
  computation: CvaeComputation | null
}

export interface LocalTaxesView {
  today: string
  year: number
  /** Years the page offers: from the first fiscal year to next year. */
  years: number[]
  foundationYear: number | null
  settings: Pick<CompanyContext['settings'], 'cfeAcompte' | 'cfeChanges' | 'cvae' | 'cvaeDue' | 'cvaeAcomptes'>
  cfe: {
    situation: CfeYearSituation
    avis: (CfeAvis & { noticeOn: string | null; note: string | null }) | null
    previous: { year: number; totalCents: number } | null
    schedule: CfeSchedule
    expected: ExpectedCfeCharge
    /**
     * Cotisation minimum (CGI art. 1647 D, I, 1): turnover of the reference
     * year (N-2), the same brought to twelve months, whether it exempts
     * (5 000 € at most), and the band of the table with the limits of its
     * minimum base. Nulls without books for the reference year.
     */
    minimum: {
      referenceYear: number
      turnoverCents: number | null
      turnoverTwelveMonthsCents: number | null
      exempt: boolean | null
      band: number | null
      baseFloorCents: number | null
      baseCeilingCents: number | null
      /** The cotisation minimum of the commune for the year, as the user read it on the avis; null: not entered. */
      cotisationCents: number | null
    }
    drafts: { acompte: DraftState; solde: DraftState }
  }
  cvae: CvaeYearView & {
    previous: { year: number; cvaeCents: number | null } | null
    acomptes: CvaeAcomptes
    /** Settings of the calendar that do not match the turnover: what to switch on or off. */
    hints: string[]
  }
  /**
   * Estimate of the dégrèvement of art. 1647 B sexies. `minimumCfeCents` is
   * the cotisation minimum of the commune the estimate stops at (IV of the
   * article); null: not entered, the estimate ignores that floor.
   */
  plafonnement: { rate: number; ceilingCents: number; excessCents: number; minimumCfeCents: number | null } | null
  deadlines: TrackedDeadline[]
  sources: LocalTaxSource[]
}

const day = (value: Date) => calendarDayOf(value) as string
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const cents = (value: { toString(): string } | null) => (value === null ? null : parseCents(value.toString()))

function adjustmentsOf(json: unknown): CvaeAdjustment[] {
  if (!Array.isArray(json)) return []
  return json.flatMap((item) => {
    const parsed = CvaeAdjustmentSchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** The value added parts of the fiscal years of a period, from their validated entries (closing excluded). */
async function booksOf(companyId: string, period: CvaePeriod | null): Promise<ValueAddedFromBooks | null> {
  if (!period) return null
  const parts = await Promise.all(
    period.fiscalYears.map(async (fy) => valueAddedFromBooks(await loadStatementAccounts(companyId, { id: fy.id, startDate: utc(fy.startDate), endDate: utc(fy.endDate) }), Number(fy.endDate.slice(0, 4)))),
  )
  return sumValueAdded(parts)
}

async function draftState(companyId: string, reference: string): Promise<DraftState> {
  const entry = await prisma.accountingEntry.findFirst({ where: { companyId, reference }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, entryNumber: true } })
  return { reference, status: entry ? (entry.status === 'validated' ? 'validated' : 'draft') : 'none', entryId: entry?.id ?? null, entryNumber: entry?.entryNumber ?? null }
}

/** Whole euros for a hint: "152 500 €". */
const wholeEuros = (cents: number) => formatCentsFr(cents).replace(/,00\s€$/, ' €')

/** The CVAE of a year: the period, the books, the adjustments and the computation. */
async function cvaeYear(companyId: string, context: CompanyContext, year: number, adjustments: CvaeAdjustment[], boxes: CvaeBoxes, today: string): Promise<CvaeYearView> {
  const status = cvaeYearStatus(year)
  const period = cvaePeriodOf(year, context.fiscalYears, today)
  const books = status === 'in-force' ? await booksOf(companyId, period) : null
  const adjustmentsCents = adjustments.reduce((sum, a) => sum + a.amountCents, 0)
  const turnoverAnnualCents = books && period ? cvaeTurnoverFullYear(year, books.turnoverCents, period) : null
  const computation =
    books && turnoverAnnualCents !== null
      ? computeCvae({
          year,
          turnoverCents: books.turnoverCents,
          turnoverAnnualCents,
          valueAddedCents: books.valueAddedCents + adjustmentsCents,
          noValueAddedCap: boxes.noValueAddedCap,
          exemptionsCents: boxes.exemptionsCents ?? 0,
          reductionCents: boxes.reductionCents ?? 0,
          additionalTaxExempt: boxes.additionalTaxExempt,
        })
      : null
  return { year, status, maxRate: cvaeMaxRateLabel(year), zeroRateBelowCents: cvaeZeroRateBelowCents(year), period, books, adjustments, adjustmentsCents, boxes, turnoverAnnualCents, annualizedByDays: period ? annualizedByDays(period) : false, computation }
}

/** The deadline ids of the local taxes of `year` (the 1330-CVAE and the 1329-DEF of a year are filed the year after). */
function concernsYear(d: TrackedDeadline, year: number): boolean {
  if (d.category !== 'cfe' && d.category !== 'cvae') return false
  return d.id.slice(d.id.indexOf(':') + 1).split(':')[0] === String(year)
}

export async function loadLocalTaxes(companyId: string, query: LocalTaxesQuery, options: { now?: Date } = {}): Promise<LocalTaxesView> {
  const today = day(todayUtc(options.now))
  const currentYear = Number(today.slice(0, 4))
  const year = query.year ?? currentYear
  const context = await loadDeadlineContext(companyId)
  const foundationYear = context.company.foundationDate ? Number(context.company.foundationDate.slice(0, 4)) : null

  const rows = await prisma.localTaxYear.findMany({
    where: { companyId, year: { in: [year - 1, year] } },
    select: {
      year: true,
      cfeTotal: true,
      cfeAcompte: true,
      cfeNoticeOn: true,
      cfeNote: true,
      cvaeAdjustments: true,
      cfeMinimum: true,
      cvaeAdditionalTaxExempt: true,
      cvaeNoValueAddedCap: true,
      cvaeExemptions: true,
      cvaeReduction: true,
      cvaeAcompteExemptions: true,
      cvaeAcompteReduction: true,
    },
    take: 2,
  })
  const boxesOf = (r: (typeof rows)[number] | null): CvaeBoxes =>
    r
      ? {
          additionalTaxExempt: r.cvaeAdditionalTaxExempt,
          noValueAddedCap: r.cvaeNoValueAddedCap,
          exemptionsCents: cents(r.cvaeExemptions),
          reductionCents: cents(r.cvaeReduction),
          acompteExemptionsCents: cents(r.cvaeAcompteExemptions),
          acompteReductionCents: cents(r.cvaeAcompteReduction),
        }
      : NO_BOXES
  const row = rows.find((r) => r.year === year) ?? null
  const previousRow = rows.find((r) => r.year === year - 1) ?? null
  const avisOf = (r: (typeof rows)[number] | null): CfeAvis | null => {
    const total = r ? cents(r.cfeTotal) : null
    return r && total !== null ? { totalCents: total, acompteCents: cents(r.cfeAcompte) } : null
  }

  // CFE
  const situation = cfeYearSituation(year, foundationYear)
  const avis = avisOf(row)
  const previousAvis = avisOf(previousRow)
  const schedule = cfeSchedule(year, avis, previousAvis, situation)
  const expected = expectedCfeCharge(year, avis, previousAvis, situation)

  // CVAE of the year and of the year before (its amount decides the acomptes, art. 1679 septies)
  const referencePeriod = cvaePeriodOf(year - 2, context.fiscalYears, today)
  const [current, previous, reference, drafts] = await Promise.all([
    cvaeYear(companyId, context, year, adjustmentsOf(row?.cvaeAdjustments), boxesOf(row), today),
    cvaeYearStatus(year - 1) === 'in-force' ? cvaeYear(companyId, context, year - 1, adjustmentsOf(previousRow?.cvaeAdjustments), boxesOf(previousRow), today) : Promise.resolve(null),
    booksOf(companyId, referencePeriod),
    Promise.all([draftState(companyId, cfeReference(year, 'acompte')), draftState(companyId, cfeReference(year, 'solde'))]),
  ])
  const previousCvae = previous?.computation && previous.period && !previous.period.estimate ? previous.computation.cvaeCents : null
  // The last value added declared: the figures of the year before, to which the 1329-AC applies the scale of this year.
  const lastDeclared =
    previous?.books && previous.turnoverAnnualCents !== null
      ? { turnoverCents: previous.books.turnoverCents, turnoverAnnualCents: previous.turnoverAnnualCents, valueAddedCents: previous.books.valueAddedCents + previous.adjustmentsCents }
      : null
  // Cotisation minimum: the turnover of N-2 brought to twelve months (in days when the period is not in whole months).
  const minimum =
    reference && referencePeriod
      ? referencePeriod.months !== null
        ? cfeMinimum(year, reference.turnoverCents, referencePeriod.months)
        : cfeMinimum(year, annualize(reference.turnoverCents, referencePeriod), 12)
      : null

  const hints: string[] = []
  const turnover = current.turnoverAnnualCents
  // The thresholds are the law's (computeCvae: CGI art. 1586 ter for the declaration, art. 1586 quater for a rate above zero)
  const computation = current.computation
  if (current.status === 'in-force' && turnover !== null && computation) {
    if (computation.declarationRequired && !context.settings.cvae) {
      hints.push(`Votre chiffre d’affaires dépasse ${wholeEuros(computation.declarationThresholdCents ?? 0)} : la déclaration 1330-CVAE est due. Activez-la dans les paramètres des échéances.`)
    }
    if (computation.taxable && !context.settings.cvaeDue) {
      hints.push('Votre chiffre d’affaires rend la CVAE due : elle se liquide avec la 1329-DEF. Activez-la dans les paramètres des échéances.')
    }
  }
  if (current.status === 'abolished') {
    let firstAbolished = year
    while (cvaeYearStatus(firstAbolished - 1) === 'abolished') firstAbolished -= 1
    hints.push(`La CVAE est supprimée à partir de ${firstAbolished} (loi de finances pour 2025) : rien à déclarer ni à payer pour ${year}.`)
  }

  // The value added of the plafonnement is the one kept for the CVAE, "corrigé pour correspondre à une année pleine" (CGI art. 1647 B sexies, I).
  // Its floor (IV) is the cotisation minimum of the commune, when the user entered it.
  const minimumCfeCents = row ? cents(row.cfeMinimum) : null
  const estimate = plafonnementEstimate(
    year,
    avis?.totalCents ?? null,
    current.computation?.cvaeCents ?? 0,
    current.computation && current.period ? annualize(current.computation.valueAdded.cents, current.period) : null,
    minimumCfeCents ?? 0,
  )
  const plafonnement = estimate ? { ...estimate, minimumCfeCents } : null

  const deadlines = computeDeadlines({ ...context, from: `${year}-01-01`, to: `${year + 1}-12-31` })
  const tracked = (await trackDeadlines(companyId, context, deadlines, today)).filter((d) => concernsYear(d, year))

  const firstYear = Math.min(...context.fiscalYears.map((fy) => Number(fy.startDate.slice(0, 4))), currentYear)
  const years = Array.from({ length: Math.max(currentYear + 1, year) - Math.min(firstYear, year) + 1 }, (_, i) => Math.min(firstYear, year) + i).reverse()

  const S = LOCAL_TAX_SOURCES
  return {
    today,
    year,
    years,
    foundationYear,
    settings: {
      cfeAcompte: context.settings.cfeAcompte,
      cfeChanges: context.settings.cfeChanges,
      cvae: context.settings.cvae,
      cvaeDue: context.settings.cvaeDue,
      cvaeAcomptes: context.settings.cvaeAcomptes,
    },
    cfe: {
      situation,
      avis: avis && row ? { ...avis, noticeOn: row.cfeNoticeOn ? day(row.cfeNoticeOn) : null, note: row.cfeNote } : null,
      previous: previousAvis ? { year: year - 1, totalCents: previousAvis.totalCents } : null,
      schedule,
      expected,
      minimum: {
        referenceYear: year - 2,
        turnoverCents: reference?.turnoverCents ?? null,
        turnoverTwelveMonthsCents: minimum?.turnoverTwelveMonthsCents ?? null,
        exempt: minimum?.exempt ?? null,
        band: minimum?.band ?? null,
        baseFloorCents: minimum?.baseFloorCents ?? null,
        baseCeilingCents: minimum?.baseCeilingCents ?? null,
        cotisationCents: minimumCfeCents,
      },
      drafts: { acompte: drafts[0], solde: drafts[1] },
    },
    cvae: {
      ...current,
      previous: previous ? { year: year - 1, cvaeCents: previousCvae } : null,
      // The relevés of this year carry the boxes of this year (D0, G, H, M0), on the figures of the year before.
      acomptes: cvaeAcomptes(year, previousCvae, lastDeclared, {
        noValueAddedCap: current.boxes.noValueAddedCap,
        exemptionsCents: current.boxes.acompteExemptionsCents ?? 0,
        reductionCents: current.boxes.acompteReductionCents ?? 0,
        additionalTaxExempt: current.boxes.additionalTaxExempt,
      }),
      hints,
    },
    plafonnement,
    deadlines: tracked,
    sources: [
      S.cgi1447, S.cgi1467, S.cgi1477, S.cgi1478, S.cgi1647D, S.cgi1679quinquies, S.cgi1647Bsexies,
      S.cgi1586ter, S.cgi1586quater, S.cgi1586quinquies, S.cgi1586sexies, S.cgi1586septies, S.cgi1586septies2023, S.cgi1586octies, S.cgi1679septies, S.cgi1600, S.lf2025,
      S.bofipCvaeRates, S.bofipCvaeDecla, S.bofipAdditionalTax, S.bofipCfeDecla, S.bofipCfeMinimum, S.bofipCfePayment, S.bofipPlafonnement,
      S.form1447C, S.form1330, S.form1329AC, S.form1329DEF, S.cetPage,
    ],
  }
}
