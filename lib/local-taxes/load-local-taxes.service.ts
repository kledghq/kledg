/**
 * The local taxes of a company for a calendar year (docs/impots-locaux.md):
 * the CFE from the avis the user entered (Kledg cannot compute it), its
 * acompte and balance, the expected charge for the budget, the CVAE
 * computed from the value added of the books with the manual adjustments,
 * the plafonnement estimate, the deadlines of both taxes with their status,
 * and the CFE drafts. Kledg prepares; the user pays on impots.gouv.fr.
 * The instalments of CVAE paid in the year (boxes I2, J2 and L2 of the
 * 1329-DEF) come from the books, else from the payments recorded on the
 * deadlines (`cvaeInstalmentsPaidOf`).
 *
 * Every query is scoped by the company the caller resolved.
 */

import { z } from 'zod'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { UNIT } from '@kledg/law/valeurs'
import { listed } from '@/lib/accounting/pcg-labels'
import { prisma } from '@/lib/prisma'
import { computeDeadlines } from '@/lib/deadlines/engine'
import { loadDeadlineContext, type CompanyContext } from '@/lib/deadlines/load-deadlines.service'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { formatCentsFr, parseCents } from '@/lib/utils/money'
import { cvaeObligation, type CvaeObligation } from './cvae-obligation'
import { cfeBaseShare, cfeMinimum, cfeReferenceYear, cfeSchedule, cfeYearSituation, expectedCfeCharge, type CfeAvis, type CfeSchedule, type CfeYearSituation, type ExpectedCfeCharge } from './cfe'
import { checkCfe, type CfeExpectation } from './cfe-check'
import { establishmentsOn, type CfeDeclarationEvent } from './establishments'
import { cfePaymentDeadlines, BOI_CFE_MINIMUM, BOI_CVAE_DECLA, CGI_ANN4_199_0, NOTICE_1330, type CfePaymentDeadlines } from './law-missing'
import { loadCfePremises } from './load-cfe-facts.service'
import { OCCUPANCY_LABELS, type Occupancy } from '@/lib/premises/law-missing'
import {
  computeCvae,
  cvaeAcomptes,
  cvaeInstalmentReferences,
  splitCvaeInstalmentsPaid,
  cvaeAbolishedFrom,
  cvaeDeclaration1330,
  cvaeMaxRateLabel,
  cvaeYearStatus,
  cvaeZeroRateBelowCents,
  plafonnementEstimate,
  type CvaeAcomptes,
  type CvaeComputation,
  type CvaeDeclaration1330,
  type CvaeYearStatus,
} from './cvae'
import { annualize, annualizedByDays, cvaePeriodOf, cvaeTurnoverFullYear, type CvaePeriod } from './period'
import { LOCAL_TAX_SOURCES, type LocalTaxSource } from './sources'
import { citeAll } from '@/lib/law/text-source'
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
    avis: (CfeAvis & { baseCents: number | null; noticeOn: string | null; note: string | null }) | null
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
    /** The establishments on 1 January of the year, from the premises recorded (lib/premises), by commune. */
    establishments: Array<{
      label: string
      minimumBaseOnly: boolean
      premises: Array<{ id: string; label: string; street: string; occupancy: Occupancy; occupancyLabel: string; surfaceM2: number | null; localId: string | null; startOn: string }>
    }>
    /** At least one premises is recorded, whatever the year. */
    premisesRecorded: boolean
    /** The base to expect, an amount range from last year's rate, the checks of the avis (cfe-check.ts). */
    check: CfeExpectation
    /** The declarations of CFE of the year: the 1447-C of a creation in the year (due 31 December), the 1447-M of the changes of the year before (due in May). */
    declarations: CfeDeclarationEvent[]
    /** The days of the acompte and of the balance, moved to the next working day (law-missing.ts, cfePaymentDeadlines). */
    payment: CfePaymentDeadlines | null
  }
  cvae: CvaeYearView & {
    previous: { year: number; cvaeCents: number | null } | null
    acomptes: CvaeAcomptes
    /**
     * The CVAE year whose figures (fiscal years closed that year) each relevé takes: the last declaration of results
     * required on the day of the instalment (CGI art. 1679 septies, `cvaeInstalmentReferences`); null without figures.
     */
    instalmentReferences: { june: number | null; september: number | null; currentDeclarationDueOn: string | null }
    /** Settings of the calendar that do not match the turnover: what to switch on or off. */
    hints: string[]
    /** The 1330-CVAE-SD of the year (`cvaeDeclaration1330`); null without a closed period or outside the years in force. */
    declaration1330: CvaeDeclaration1330 | null
    /**
     * What the company owes for the CVAE of the year, and why: nothing under
     * the threshold of the 1330 (CGI art. 1586 ter, `cvaeLiability`); above
     * it, the 1330, or the CVAE frame of the 2033-E / 2059-E for a single
     * establishment without employees working more than three months outside
     * the company (`declaration1330.employeeSplitRequired`);
     * a CVAE only above the turnover of the nil rate (art. 1586 quater).
     */
    obligation: CvaeObligation
    /**
     * The instalments of the year paid, which the 1329-DEF deducts (boxes I2, J2 and L2): `totalCents` from the bank
     * payments booked to 63511 or 447 that name the CVAE (`from: 'books'`), else from the amounts recorded as paid on the
     * deadlines of the instalments (`from: 'deadlines'`), split in the proportion of the relevés; null: none found.
     */
    instalmentsPaid: { totalCents: number; from: 'books' | 'deadlines'; cvaeCents: number; additionalTaxCents: number; complementaryCents: number } | null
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

// PCG art. 1214-44 and the list of accounts: the CET (CFE and CVAE) is charged to 63511, credited to 447.
const CET = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.ContributionEconomiqueTerritoriale(UNIT) })
const CET_ACCOUNTS = { charge: listed(CET.compteDeCharge), credit: listed(CET.compteCredite) }
// The taxe additionnelle à la CVAE, which prepare-cvae-entry.service.ts books on 63513 (Pcg_1214_44.autresImpots, AutresImpotsLocaux)
const LOCAL_TAX_CHARGE = listed(Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.AutresImpotsLocaux(UNIT) }).compteDeCharge)
/** A line that names the CVAE or its relevé, and not the liquidation of the year before (1329-DEF). */
const NAMES_CVAE = /cvae|1329-?ac|valeur ajout/i
const NAMES_LIQUIDATION = /1329-?def|liquidation|solde/i

/**
 * The instalments of CVAE of `year` paid (art. 1679 septies: 15 June and 15
 * September). From the books: the debits of 63511 (CET), 63513 (the taxe
 * additionnelle as Kledg books it) or 447 of the
 * validated entries dated from 1 June of the year to 31 January after,
 * paid through a financial account (a credit on class 5), whose entry or
 * line names the CVAE or the relevé 1329-AC and not the liquidation; the
 * CFE shares 63511, the label tells them apart. Else the amounts recorded
 * as paid on the deadlines of the instalments (declaration tracker). Null:
 * nothing found.
 */
export async function cvaeInstalmentsPaidOf(companyId: string, year: number): Promise<{ totalCents: number; from: 'books' | 'deadlines' } | null> {
  const lines = await prisma.entryLine.findMany({
    where: {
      debit: { gt: 0 },
      account: { companyId, OR: [{ code: { startsWith: CET_ACCOUNTS.charge.number } }, { code: { startsWith: CET_ACCOUNTS.credit.number } }, { code: { startsWith: LOCAL_TAX_CHARGE.number } }] },
      accountingEntry: {
        companyId,
        status: 'validated',
        date: { gte: utc(`${year}-06-01`), lt: utc(`${year + 1}-02-01`) },
        lines: { some: { credit: { gt: 0 }, account: { code: { startsWith: '5' } } } },
      },
    },
    select: { debit: true, description: true, accountingEntry: { select: { description: true, reference: true } } },
  })
  const booked = lines
    .filter((l) => {
      const text = [l.description, l.accountingEntry.description, l.accountingEntry.reference].filter(Boolean).join(' ')
      return NAMES_CVAE.test(text) && !NAMES_LIQUIDATION.test(text)
    })
    .reduce((sum, l) => sum + (cents(l.debit) ?? 0), 0)
  if (booked > 0) return { totalCents: booked, from: 'books' }
  const tracked = await prisma.declarationStatus.findMany({
    where: { companyId, deadlineId: { in: [`cvae-acompte:${year}:1`, `cvae-acompte:${year}:2`] }, paidOn: { not: null }, amount: { not: null } },
    select: { amount: true },
  })
  const recorded = tracked.reduce((sum, t) => sum + (cents(t.amount) ?? 0), 0)
  return recorded > 0 ? { totalCents: recorded, from: 'deadlines' } : null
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
      cfeBase: true,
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
  // The turnover of reference of the cotisation minimum: N-2, or the first year of activity just after a creation
  const referenceYear = cfeReferenceYear({ year, creationYear: foundationYear })
  const referencePeriod = cvaePeriodOf(referenceYear, context.fiscalYears, today)
  const [currentBefore, previous, reference, drafts, premises, employees, paidInstalments] = await Promise.all([
    cvaeYear(companyId, context, year, adjustmentsOf(row?.cvaeAdjustments), boxesOf(row), today),
    cvaeYearStatus(year - 1) === 'in-force' ? cvaeYear(companyId, context, year - 1, adjustmentsOf(previousRow?.cvaeAdjustments), boxesOf(previousRow), today) : Promise.resolve(null),
    booksOf(companyId, referencePeriod),
    Promise.all([draftState(companyId, cfeReference(year, 'acompte')), draftState(companyId, cfeReference(year, 'solde'))]),
    loadCfePremises(companyId),
    // Salariés of the year (the mandat social of the président is not one), for the dispense of the 1330-CVAE
    prisma.employmentContract.count({ where: { companyId, kind: { not: 'corporate_officer' }, startDate: { lte: utc(`${year}-12-31`) }, OR: [{ endDate: null }, { endDate: { gte: utc(`${year}-01-01`) } }] } }),
    cvaeYearStatus(year) === 'in-force' ? cvaeInstalmentsPaidOf(companyId, year) : Promise.resolve(null),
  ])
  const previousCvae = previous?.computation && previous.period && !previous.period.estimate ? previous.computation.cvaeCents : null
  // The value added of the last declaration of results required on the day of each instalment (CGI art. 1679 septies):
  // the figures of the year before, or of the fiscal years closed this year once their declaration is due
  // (`cvaeInstalmentReferences`); the 1329-AC applies the scale of this year to them.
  const figuresOf = (v: CvaeYearView | null) => (v?.books && v.turnoverAnnualCents !== null ? { turnoverCents: v.books.turnoverCents, turnoverAnnualCents: v.turnoverAnnualCents, valueAddedCents: v.books.valueAddedCents + v.adjustmentsCents } : null)
  const references = cvaeInstalmentReferences(year, currentBefore.period)
  const currentFigures = figuresOf(currentBefore)
  const juneFigures = references.june === 'current' && currentFigures ? currentFigures : figuresOf(previous)
  const septemberFigures = references.september === 'current' && currentFigures ? currentFigures : juneFigures
  // The relevés of this year carry the boxes of this year (D0, G, H, M0); September adjusts the first instalment (J, K)
  // when the declaration required on 15 September is a newer one.
  const acomptes = cvaeAcomptes(year, previousCvae, juneFigures, {
    noValueAddedCap: currentBefore.boxes.noValueAddedCap,
    exemptionsCents: currentBefore.boxes.acompteExemptionsCents ?? 0,
    reductionCents: currentBefore.boxes.acompteReductionCents ?? 0,
    additionalTaxExempt: currentBefore.boxes.additionalTaxExempt,
    secondReference: septemberFigures !== juneFigures ? septemberFigures : null,
  })
  const instalmentReferences = {
    june: juneFigures ? (juneFigures === currentFigures ? year : year - 1) : null,
    september: septemberFigures ? (septemberFigures === currentFigures ? year : year - 1) : null,
    currentDeclarationDueOn: references.currentDeclarationDueOn,
  }
  // Boxes I2, J2 and L2 of the 1329-DEF: the instalments paid, split as the relevés of the year ask
  const instalmentsPaid = paidInstalments ? { ...paidInstalments, ...splitCvaeInstalmentsPaid(paidInstalments.totalCents, acomptes) } : null
  const current: CvaeYearView =
    instalmentsPaid && currentBefore.computation && currentBefore.books && currentBefore.turnoverAnnualCents !== null
      ? {
          ...currentBefore,
          computation: computeCvae({
            year,
            turnoverCents: currentBefore.books.turnoverCents,
            turnoverAnnualCents: currentBefore.turnoverAnnualCents,
            valueAddedCents: currentBefore.books.valueAddedCents + currentBefore.adjustmentsCents,
            noValueAddedCap: currentBefore.boxes.noValueAddedCap,
            exemptionsCents: currentBefore.boxes.exemptionsCents ?? 0,
            reductionCents: currentBefore.boxes.reductionCents ?? 0,
            additionalTaxExempt: currentBefore.boxes.additionalTaxExempt,
            instalmentsPaid,
          }),
        }
      : currentBefore
  // Cotisation minimum: the turnover of N-2 brought to twelve months (in days when the period is not in whole months).
  const minimum =
    reference && referencePeriod
      ? referencePeriod.months !== null
        ? cfeMinimum(year, reference.turnoverCents, referencePeriod.months)
        : cfeMinimum(year, annualize(reference.turnoverCents, referencePeriod), 12)
      : null

  // Establishments of the year (on 1 January, CGI art. 1447) and the checks of the avis
  const establishments = establishmentsOn(premises, `${year}-01-01`)
  const baseOf = (r: (typeof rows)[number] | null) => (r ? cents(r.cfeBase) : null)
  const check = checkCfe({
    year,
    situation,
    baseShare: cfeBaseShare(year, foundationYear),
    establishments,
    minimum,
    avis: avis ? { ...avis, baseCents: baseOf(row) } : null,
    previous: previousAvis ? { ...previousAvis, baseCents: baseOf(previousRow) } : null,
  })
  const declarations = [...context.cfeDeclarations.filter((d) => d.form === 'C' && d.year === year), ...context.cfeDeclarations.filter((d) => d.form === 'M' && d.year === year - 1)]

  const hints: string[] = []
  const turnover = current.turnoverAnnualCents
  // The thresholds are the law's (computeCvae: CGI art. 1586 ter for the declaration, art. 1586 quater for a rate above zero)
  const computation = current.computation
  // The 1330-CVAE-SD of the year (`cvaeDeclaration1330`): boxes A3 and A2, and whether the employees are split by
  // establishment; when they are not, the CVAE frame of the 2033-E or 2059-E serves (notice 1330-CVAE-SD)
  const declaration1330 =
    current.status === 'in-force' && current.books && current.period && turnover !== null
      ? cvaeDeclaration1330(year, {
          turnoverCents: current.books.turnoverCents,
          turnoverAnnualCents: turnover,
          months: current.period.months,
          valueAddedCents: current.books.valueAddedCents + current.adjustmentsCents,
          establishments: establishments.length,
          employees,
        })
      : null
  const dispensed = declaration1330 !== null && !declaration1330.employeeSplitRequired
  if (current.status === 'in-force' && turnover !== null && computation) {
    if (computation.declarationRequired && dispensed) {
      hints.push(`Votre chiffre d’affaires dépasse ${wholeEuros(computation.declarationThresholdCents ?? 0)}, mais avec un seul établissement et sans salarié travaillant plus de trois mois hors de l’entreprise, le cadre CVAE de la 2033-E ou de la 2059-E de votre liasse remplace la 1330-CVAE (BOI-CVAE-DECLA-10, § 20).`)
    } else if (computation.declarationRequired && !context.settings.cvae) {
      hints.push(`Votre chiffre d’affaires dépasse ${wholeEuros(computation.declarationThresholdCents ?? 0)} : la déclaration 1330-CVAE est due. Activez-la dans les paramètres des échéances.`)
    }
    // The calendar shows the 1329-DEF on its own once the books settle it (cvae-deadline-facts.service.ts)
    if (computation.taxable && !context.settings.cvaeDue && (context.cvaeFacts[year]?.liquidation ?? null) === null) {
      hints.push('Votre chiffre d’affaires rend la CVAE due : elle se liquide avec la 1329-DEF. Activez-la dans les paramètres des échéances.')
    }
  }
  if (current.status === 'abolished') {
    hints.push(`La CVAE est supprimée à partir de ${cvaeAbolishedFrom(year)} (loi de finances pour 2025) : rien à déclarer ni à payer pour ${year}.`)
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
      avis: avis && row ? { ...avis, baseCents: baseOf(row), noticeOn: row.cfeNoticeOn ? day(row.cfeNoticeOn) : null, note: row.cfeNote } : null,
      previous: previousAvis ? { year: year - 1, totalCents: previousAvis.totalCents } : null,
      schedule,
      expected,
      minimum: {
        referenceYear,
        turnoverCents: reference?.turnoverCents ?? null,
        turnoverTwelveMonthsCents: minimum?.turnoverTwelveMonthsCents ?? null,
        exempt: minimum?.exempt ?? null,
        band: minimum?.band ?? null,
        baseFloorCents: minimum?.baseFloorCents ?? null,
        baseCeilingCents: minimum?.baseCeilingCents ?? null,
        cotisationCents: minimumCfeCents,
      },
      drafts: { acompte: drafts[0], solde: drafts[1] },
      establishments: establishments.map((e) => ({
        label: e.label,
        minimumBaseOnly: e.minimumBaseOnly,
        premises: e.premises.map((p) => ({ id: p.id, label: p.label, street: p.street, occupancy: p.occupancy, occupancyLabel: OCCUPANCY_LABELS[p.occupancy], surfaceM2: p.surfaceM2, localId: p.localId, startOn: p.startOn })),
      })),
      premisesRecorded: premises.length > 0,
      check,
      declarations,
      payment: cfePaymentDeadlines({ year }),
    },
    cvae: {
      ...current,
      previous: previous ? { year: year - 1, cvaeCents: previousCvae } : null,
      acomptes,
      instalmentReferences,
      instalmentsPaid,
      hints,
      declaration1330,
      obligation: cvaeObligation(current, dispensed),
    },
    plafonnement,
    deadlines: tracked,
    sources: citeAll(`${year}-12-31`, [
      S.cgi1447, S.cgi1467, S.cgi1477, S.cgi1478, S.cgi1647D, S.cgi1679quinquies, S.cgi1647Bsexies,
      S.cgi1586ter, S.cgi1586quater, S.cgi1586quinquies, S.cgi1586sexies, S.cgi1586septies, S.cgi1586septies2023, S.cgi1586octies, S.cgi1679septies, S.cgi1600, S.lf2025,
      S.bofipCvaeRates, S.bofipCvaeDecla, S.bofipAdditionalTax, S.bofipCfeDecla, S.bofipCfeMinimum, S.bofipCfePayment, S.bofipPlafonnement,
      S.form1447C, S.form1330, S.form1329AC, S.form1329DEF, S.cetPage,
      CGI_ANN4_199_0, BOI_CFE_MINIMUM, BOI_CVAE_DECLA, NOTICE_1330,
    ]),
  }
}
