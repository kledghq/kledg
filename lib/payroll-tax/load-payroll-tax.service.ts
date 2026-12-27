/**
 * The taxe sur les salaires of a calendar year (docs/organisme-de-formation.md):
 * liability and rapport d'assujettissement from the revenue of the year
 * before (the reading of the coefficient de taxation, lib/vat-deduction),
 * the computation of the 2502 from the annual base of each employee the
 * user entered, the salaries of the books as a check, the frequency of the
 * relevés from the tax of the year before, the deadlines and the draft.
 * Line 18 of the 2502 (instalments paid) comes from the bank payments of
 * the relevés 2501 in the books, else from the payments recorded on their
 * deadlines, plus the surplus the 2502 of the year before carried forward
 * (its line 23); lines 20 to 23 are then `payrollTax2502`'s.
 * Kledg prepares; the employer files and pays on impots.gouv.fr.
 *
 * Every query is scoped by the company the caller resolved.
 */

import { z } from 'zod'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { prisma } from '@/lib/prisma'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { formatLawDay, formatPercent, lawToday } from '@/lib/utils/law-format'

/** The first day of CGI art. 231 A (@kledg/law `Cgi_231_a.exonerationMembre` premierJour, read on today's version), formatted. */
function vatGroupExemptionFrom(): string {
  if (!textInForce(Cgi_231_a, lawToday())) return 'son entrée en vigueur'
  return formatLawDay(isoDate(Cgi_231_a.exonerationMembre({ dateAppreciationIn: date(lawToday()), redevableHorsAssujettiUniqueIn: false, chiffreAffairesOuvrantDroitADeductionIn: money(0), chiffreAffairesImposableIn: money(0) }).premierJour))
}
import * as Cgi_231_a from '@kledg/law/Cgi_231_a'
import * as Pcg_1221_64 from '@kledg/law/Pcg_1221_64'
import { date, isoDate, money, textInForce, UNIT } from '@kledg/law/valeurs'
import { percentOf4 } from '@/lib/law/numbers'
import { deductionModeOn, taxationOf } from '@/lib/vat-deduction/coefficient'
import { parsePayrollTaxData, type PayrollTaxComputed, type PayrollTaxData } from './schemas'
import {
  annualDeclarationDate,
  appliedRatio,
  computePayrollTax,
  csgReductionPercent,
  frequencyOf,
  isLiable,
  nothingToFile,
  payrollTaxReference,
  receiptsOf,
  franchiseCeilingsForPay,
  withinFranchiseCeilings,
  releveAmounts,
  releveDates,
  payrollTaxYearRules,
  sectorRatios,
  vatGroupExemption,
  vatGroupMemberRatioPercent,
  type PayrollTaxComputation,
  type PayrollTaxFrequency,
  type ReleveAmount,
} from './rules'
import { employeeBasesOf, payslipBasesOf, releveBasesOf, undatedExemptions, type EmployeeBase } from './payslip-bases.service'
import { payrollTaxSources, type PayrollTaxSource } from './sources'

export const PayrollTaxQuerySchema = z.object({
  year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide').optional(),
})
export type PayrollTaxQuery = z.infer<typeof PayrollTaxQuerySchema>

/** `group-exempt`: member of a VAT group whose pay is exempt (CGI art. 231 A). */
export type Liability = 'liable' | 'not-liable' | 'franchise' | 'group-exempt' | 'unknown'

export interface PayrollTaxView {
  today: string
  year: number
  years: number[]
  /** The barème of the year is known to Kledg (from 2019 to the last year whose limits are published). */
  covered: boolean
  data: PayrollTaxData
  /** Revenue of the year before, as the rapport reads it. */
  reference: {
    year: number
    nonDeductibleCents: number
    totalCents: number
    toClassifyCents: number
    /** Receipts of the year before compared with the franchise ceilings (CGI art. 231, 1); null when Kledg holds no exercice of that year. */
    receipts: { totalCents: number; servicesCents: number } | null
  }
  ratio: { source: 'books' | 'entered' | 'none'; exactBasisPoints: number | null; truncatedPercent: number | null; appliedPercent: number }
  liability: Liability
  /**
   * Member of a VAT group (CGI art. 231 A): the share of the group's taxable turnover that opens a right to
   * deduct (whole percent below), whether the article applies to the year and whether the pay is exempt.
   * Null: not a member.
   */
  vatGroup: { deductibleSharePercent: number | null; applies: boolean; exempt: boolean } | null
  computation: PayrollTaxComputation | null
  /**
   * Distinct sectors (BOI-TPS-TS-20-30 § 190, @kledg/law Cgi_231.assietteParSecteurs): the rapport of each sector from its
   * receipts (exact and truncated), the pay of its staff and its base; `applied` false when the doctrine is not held
   * for the year (the general rapport then applies to all the pay). Null: one sector.
   */
  sectors: PayrollTaxSectorsView | null
  /**
   * Line 18 of the 2502: the relevés 2501 of the year paid (`paidCents`, from the books or the deadlines; `from` null
   * when none is found) and the surplus the 2502 of the year before carried forward (its line 23, `carriedCents`).
   */
  instalmentsPaid: { paidCents: number; from: 'books' | 'deadlines' | null; carriedCents: number; totalCents: number }
  /** Gross salaries of the year in the books (641 and 644), to check the bases entered. */
  booksSalariesCents: number
  /** Sum of the annual bases of the employees (payslips and months entered). */
  enteredBasesCents: number
  /** Annual base of each employee: its payslips in Kledg and the months outside Kledg entered (CGI art. 231, 1). */
  employeeBases: EmployeeBase[]
  /** The tax each relevé 2501 pays, from the payslips of its period; empty for the annual payment or without payslips. */
  releves: ReleveAmount[]
  previous: { taxCents: number | null; source: 'kledg' | 'entered' | 'none' }
  frequency: PayrollTaxFrequency
  schedule: Array<{ key: string; label: string; date: string; extendedDate?: string }>
  draft: { reference: string; status: 'none' | 'draft' | 'validated'; entryId: string | null; entryNumber: string | null }
  hints: string[]
  sources: PayrollTaxSource[]
}

export interface PayrollTaxSectorsView {
  applied: boolean
  rows: Array<{ id: string; label: string; payCents: number; exactRatioPercent: number | null; ratioPercent: number | null; baseCents: number | null }>
  commonPayCents: number
}

const day = (value: Date) => calendarDayOf(value) as string
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** The pay accounts (PCG art. 1221-64, @kledg/law `Pcg_1221_64.remuneration`): 641 for the staff, 644 for the exploitant of a sole trader. */
const STAFF_PAY_ACCOUNT = String(Pcg_1221_64.remuneration({ entrepriseIndividuelleIn: false, travailDeLExploitantIn: false, choixDuCompte644In: false }).compte)
const EXPLOITANT_PAY_ACCOUNT = String(Pcg_1221_64.remuneration({ entrepriseIndividuelleIn: true, travailDeLExploitantIn: true, choixDuCompte644In: true }).compte)

async function salariesOf(companyId: string, year: number): Promise<number> {
  const staffPrefix = `${STAFF_PAY_ACCOUNT}%`
  const exploitantPrefix = `${EXPLOITANT_PAY_ACCOUNT}%`
  const [row] = await prisma.$queryRaw<Array<{ cents: bigint | null }>>`
    SELECT round(sum(l."debit" - l."credit") * 100)::bigint AS cents
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "journals" j ON j."id" = e."journalId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND e."date" >= ${utc(`${year}-01-01`)} AND e."date" <= ${utc(`${year}-12-31`)}
      AND (a."code" LIKE ${staffPrefix} OR a."code" LIKE ${exploitantPrefix}) AND j."code" NOT IN ('AN', 'CL')
  `
  return Number(row?.cents ?? 0)
}

// PCG art. 1214-44 and the list of accounts: the taxe sur les salaires is charged to 6311, credited to 447.
const PAYROLL_TAX = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.TaxeSurLesSalaires(UNIT) })
const PAYROLL_TAX_ACCOUNTS = { charge: String(PAYROLL_TAX.compteDeCharge), credit: String(PAYROLL_TAX.compteCredite) }
/** A payment that names a relevé of the taxe sur les salaires, and not the annual return and balance (2502). */
const NAMES_RELEVE = /taxe sur les salaires|\b2501\b|\bTS\b/i
const NAMES_BALANCE = /2502|solde|annuel/i

/**
 * The relevés 2501 of `year` paid (CGI ann. III art. 369, 1: by the 15th
 * of the month after the month or quarter, none for December or the fourth
 * quarter). From the books: the debits of 6311 or 447 of the validated
 * entries dated from 1 February of the year to 31 December, paid through a
 * financial account (a credit on class 5), whose entry or line names the
 * taxe sur les salaires or the 2501 and not the annual return; January is
 * left out, it pays the 2502 of the year before. Else the amounts recorded
 * as paid on the deadlines of the relevés. Null: nothing found.
 */
export async function payrollTaxInstalmentsPaidOf(companyId: string, year: number): Promise<{ cents: number; from: 'books' | 'deadlines' } | null> {
  const lines = await prisma.entryLine.findMany({
    where: {
      debit: { gt: 0 },
      account: { companyId, OR: [{ code: { startsWith: PAYROLL_TAX_ACCOUNTS.charge } }, { code: { startsWith: PAYROLL_TAX_ACCOUNTS.credit } }] },
      accountingEntry: {
        companyId,
        status: 'validated',
        date: { gte: utc(`${year}-02-01`), lt: utc(`${year + 1}-01-01`) },
        lines: { some: { credit: { gt: 0 }, account: { code: { startsWith: '5' } } } },
      },
    },
    select: { debit: true, description: true, accountingEntry: { select: { description: true, reference: true } } },
  })
  const booked = lines
    .filter((l) => {
      const text = [l.description, l.accountingEntry.description, l.accountingEntry.reference].filter(Boolean).join(' ')
      return NAMES_RELEVE.test(text) && !NAMES_BALANCE.test(text)
    })
    .reduce((sum, l) => sum + Math.round(Number(l.debit.toString()) * 100), 0)
  if (booked > 0) return { cents: booked, from: 'books' }
  const tracked = await prisma.declarationStatus.findMany({
    where: { companyId, deadlineId: { startsWith: `ts-releve:${year}-` }, paidOn: { not: null }, amount: { not: null } },
    select: { amount: true },
  })
  const recorded = tracked.reduce((sum, t) => sum + Math.round(Number(t.amount!.toString()) * 100), 0)
  return recorded > 0 ? { cents: recorded, from: 'deadlines' } : null
}

interface YearCore {
  liability: Liability
  ratio: PayrollTaxView['ratio']
  reference: PayrollTaxView['reference']
  vatGroup: PayrollTaxView['vatGroup']
  /** Member of a VAT group, not liable on its own, outside art. 231 A: liable on its own rapport, without the table of 10 % to 20 % (vatGroupMemberRatioPercent). */
  memberOwnRatio: boolean
  computation: PayrollTaxComputation | null
  sectors: PayrollTaxSectorsView | null
}

const liabilityOf = (liable: boolean | null): Liability => (liable === null ? 'unknown' : liable ? 'liable' : 'not-liable')

/** Liability, rapport and tax of a year from its data and the revenue of the year before. */
async function coreOf(companyId: string, year: number, data: PayrollTaxData, employees: ReadonlyArray<Pick<EmployeeBase, 'totalCents' | 'sectorId'>>, instalmentsPaidCents = 0): Promise<YearCore> {
  const employeeBasesCents = employees.map((e) => e.totalCents)
  const [{ revenue }, { mode }, booksOfYearBefore] = await Promise.all([
    taxationOf(companyId, `${year - 1}-01-01`, `${year - 1}-12-31`),
    deductionModeOn(companyId, `${year - 1}-12-31`),
    prisma.fiscalYear.count({ where: { companyId, startDate: { lte: utc(`${year - 1}-12-31`) }, endDate: { gte: utc(`${year - 1}-01-01`) } } }),
  ])
  const nonDeductible = revenue.exemptCents + revenue.toClassifyCents
  const total = revenue.denominatorCents
  // The receipts of the year before are read only when Kledg holds its books: no exercice then (a company
  // created this year, or books kept elsewhere) proves nothing about its turnover.
  const receipts = booksOfYearBefore > 0 ? receiptsOf(revenue.accounts, `${year - 1}-12-31`) : null
  const reference = { year: year - 1, nonDeductibleCents: nonDeductible, totalCents: total, toClassifyCents: revenue.toClassifyCents, receipts }
  const fromBooks = appliedRatio(nonDeductible, total, `${year}-12-31`)
  let ratio: PayrollTaxView['ratio']
  let liability: Liability
  if (receipts ? withinFranchiseCeilings(year, receipts) : mode === 'franchise') {
    // Art. 231, 1, second alinéa: the turnover of the year before within the VAT franchise ceilings (art. 293 B,
    // CIBS L233-9 from 2027, @kledg/law Cibs_l233_3.entrepriseFranchisee, Cibs_l233_21.operationFranchisee, Cgi_293_b.entrepriseFranchisee), whether or not the company applies the franchise:
    // not liable. The books of that year decide; without them, a company that records the franchise regime at
    // its end is taken as within the ceilings (Kledg's assumption: the franchise goes on up to the higher
    // ceilings of 293 B, so it does not prove the turnover under the ceilings of art. 231).
    ratio = { source: 'none', exactBasisPoints: null, truncatedPercent: null, appliedPercent: 0 }
    liability = 'franchise'
  } else if (data.ratioPercent !== null) {
    // Entered with its decimals: 10,4 % is above 10 %, liable (CGI art. 231, 1), whatever the rapport's rounding
    const basisPoints = Math.round(data.ratioPercent * 100)
    ratio = { source: 'entered', ...appliedRatio(basisPoints, 10_000, `${year}-12-31`)! }
    liability = liabilityOf(isLiable(year, basisPoints, 10_000))
  } else if (fromBooks) {
    ratio = { source: 'books', ...fromBooks }
    liability = liabilityOf(isLiable(year, nonDeductible, total))
  } else {
    ratio = { source: 'none', exactBasisPoints: null, truncatedPercent: null, appliedPercent: 0 }
    liability = 'unknown'
  }
  // Member of a VAT group (assujetti unique): it is not a VAT taxable person itself, so the pay is exempt only
  // under art. 231 A, when it would not be liable on its own and 90 % of the group's taxable turnover of the
  // year before opens a right to deduct. The exemption of the franchise ceilings (art. 231, 1, second
  // paragraph) does not depend on it.
  let vatGroup: PayrollTaxView['vatGroup'] = null
  let memberOwnRatio = false
  if (data.vatGroup) {
    const result = vatGroupExemption({ year, liableOnItsOwn: liability === 'liable', ...data.vatGroup })
    const share = data.vatGroup.taxableTurnoverCents > 0 ? Number((BigInt(data.vatGroup.deductibleTurnoverCents) * BigInt(100)) / BigInt(data.vatGroup.taxableTurnoverCents)) : null
    vatGroup = { deductibleSharePercent: share, applies: result !== null, exempt: liability === 'not-liable' && result?.exempt === true }
    if (liability === 'not-liable') {
      if (vatGroup.exempt) liability = 'group-exempt'
      else {
        // Not a VAT taxable person itself, so liable (art. 231, 1), on its own rapport (art. 256 C, III, 7).
        liability = 'liable'
        memberOwnRatio = true
        ratio = { ...ratio, appliedPercent: vatGroupMemberRatioPercent(ratio) }
      }
    }
  }
  const rules = payrollTaxYearRules(year)
  // Distinct sectors (BOI-TPS-TS-20-30 § 190): the pay of the staff of each sector at its own rapport, the common staff
  // at the general one (the one applied above), each a column of the 2502.
  let sectors: PayrollTaxSectorsView | null = null
  let columns: Parameters<typeof computePayrollTax>[0]['sectors'] = null
  if (data.sectors.length > 0) {
    const known = new Set(data.sectors.map((x) => x.id))
    const sectorOf = (e: Pick<EmployeeBase, 'sectorId'>) => (e.sectorId && known.has(e.sectorId) ? e.sectorId : null)
    const payOf = (id: string | null) => employees.filter((e) => sectorOf(e) === id).reduce((sum, e) => sum + Math.max(e.totalCents, 0), 0)
    const sectorTotal = data.sectors.reduce((sum, x) => sum + x.totalReceiptsCents, 0)
    const sectorNonDeductible = data.sectors.reduce((sum, x) => sum + x.nonDeductibleReceiptsCents, 0)
    const law = sectorRatios({
      year,
      sectors: data.sectors.map((x) => ({ payCents: payOf(x.id), totalReceiptsCents: x.totalReceiptsCents, nonDeductibleReceiptsCents: x.nonDeductibleReceiptsCents })),
      commonPayCents: payOf(null),
      // The general rapport's receipts: those of the books, else the sum of the sectors entered
      totalReceiptsCents: total > 0 ? total : sectorTotal,
      nonDeductibleReceiptsCents: total > 0 ? nonDeductible : sectorNonDeductible,
    })
    sectors = {
      applied: law !== null,
      rows: data.sectors.map((x, i) => ({ id: x.id, label: x.label, payCents: payOf(x.id), exactRatioPercent: law?.sectors[i].exactRatioPercent ?? null, ratioPercent: law?.sectors[i].ratioPercent ?? null, baseCents: law?.sectors[i].baseCents ?? null })),
      commonPayCents: payOf(null),
    }
    if (law) {
      columns = [
        ...data.sectors.map((x, i) => ({ sectorId: x.id, label: x.label, ratioPercent: law.sectors[i].ratioPercent, employeeBasesCents: employees.filter((e) => sectorOf(e) === x.id).map((e) => e.totalCents) })),
        { sectorId: null, label: 'Personnel commun', ratioPercent: ratio.appliedPercent, employeeBasesCents: employees.filter((e) => sectorOf(e) === null).map((e) => e.totalCents) },
      ]
    }
  }
  const computation =
    rules && liability === 'liable'
      ? computePayrollTax({
          rules,
          employeeBasesCents,
          ratioPercent: ratio.appliedPercent,
          association: data.association,
          territory: data.territory,
          instalmentsPaidCents,
          surplus: data.surplus,
          sectors: columns,
        })
      : null
  return { liability, ratio, reference, vatGroup, memberOwnRatio, computation, sectors }
}

/** What the deadline calendar reads, written with the year's data (schemas.ts). */
export function computedOf(core: YearCore, frequency: PayrollTaxFrequency, event: PayrollTaxData['event'] = null, association = false): PayrollTaxComputed {
  return {
    liable: core.liability === 'liable',
    frequency,
    dueCents: core.computation?.dueCents ?? 0,
    known: core.computation !== null,
    annualTaxCents: core.computation ? Math.max(core.computation.afterRatioCents, 0) : null,
    association,
    event,
  }
}

export async function buildPayrollTax(
  companyId: string,
  query: PayrollTaxQuery,
  /** `data`: the year's inputs about to be saved, used instead of the stored ones (savePayrollTax computes before it writes). */
  options: { now?: Date; data?: PayrollTaxData } = {},
): Promise<{ view: PayrollTaxView; core: YearCore }> {
  const today = day(todayUtc(options.now))
  const currentYear = Number(today.slice(0, 4))
  const year = query.year ?? currentYear
  const rows = await prisma.payrollTaxYear.findMany({ where: { companyId, year: { in: [year - 1, year] } }, select: { year: true, data: true }, take: 2 })
  const data = options.data ?? parsePayrollTaxData(rows.find((r) => r.year === year)?.data)
  const previousData = rows.find((r) => r.year === year - 1) ? parsePayrollTaxData(rows.find((r) => r.year === year - 1)!.data) : null

  // Line 18: the relevés of the year paid, and the surplus the 2502 of the year before carried forward (its line 23)
  const paid = await payrollTaxInstalmentsPaidOf(companyId, year)
  const carriedCents = previousData?.surplus?.carryForwardCents ?? 0
  const instalmentsPaid: PayrollTaxView['instalmentsPaid'] = { paidCents: paid?.cents ?? 0, from: paid?.from ?? null, carriedCents, totalCents: (paid?.cents ?? 0) + carriedCents }
  // Each employee's annual base: its payslips in Kledg plus the months outside Kledg entered (payslip-bases.service.ts)
  const [payslips, previousPayslips] = await Promise.all([payslipBasesOf(companyId, year), payslipBasesOf(companyId, year - 1)])
  const employeeBases = employeeBasesOf(year, data.employees, payslips)
  const previousBases = employeeBasesOf(year - 1, previousData?.employees ?? [], previousPayslips)
  const [core, previousCore, booksSalariesCents, entry, fiscalYears] = await Promise.all([
    coreOf(companyId, year, data, employeeBases, instalmentsPaid.totalCents),
    previousBases.length > 0 && payrollTaxYearRules(year - 1) ? coreOf(companyId, year - 1, previousData ?? parsePayrollTaxData(null), previousBases) : Promise.resolve(null),
    salariesOf(companyId, year),
    prisma.accountingEntry.findFirst({ where: { companyId, reference: payrollTaxReference(year) }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, entryNumber: true } }),
    prisma.fiscalYear.findMany({ where: { companyId }, select: { startDate: true }, orderBy: { startDate: 'asc' }, take: 1 }),
  ])

  const previous: PayrollTaxView['previous'] = previousCore
    ? { taxCents: previousCore.computation?.dueCents ?? 0, source: 'kledg' }
    : data.previousYearTaxCents !== null
      ? { taxCents: data.previousYearTaxCents, source: 'entered' }
      : { taxCents: null, source: 'none' }
  const frequency = frequencyOf(year, previous.taxCents ?? 0)
  const liable = core.liability === 'liable'
  const event = data.event && data.event.date.slice(0, 4) === String(year) ? data.event : null
  const declaration = annualDeclarationDate(year, event)
  const yearRules = payrollTaxYearRules(year)
  // Nothing to file when the tax of the year does not exceed the franchise or the abattement (CGI ann. III art. 369, 5).
  const schedule = !nothingToFile({ year, liable, known: core.computation !== null, annualTaxCents: core.computation?.afterRatioCents ?? null, association: data.association })
    ? [
        ...releveDates(year, frequency, event).map((r) => ({
          key: r.key,
          label: r.period.includes('T') ? `Relevé 2501 du ${r.period.slice(-1)}${r.period.endsWith('1') ? 'er' : 'e'} trimestre ${year}` : `Relevé 2501 de ${MONTHS[Number(r.period.slice(5)) - 1]} ${year}`,
          date: r.date,
        })),
        { key: `${year}`, label: `Déclaration annuelle 2502 des salaires ${year}`, date: declaration.date, ...(declaration.extendedDate ? { extendedDate: declaration.extendedDate } : {}) },
      ]
    : []

  const hints: string[] = []
  if (!yearRules) hints.push(`Le barème ${year} (seuils des tranches, abattement) n’est pas dans Kledg\u00a0: les seuils sont connus de 2019 à la dernière année publiée à l’article 231 du CGI.`)
  if (data.event && !event) hints.push(`L’événement saisi (${data.event.date.split('-').reverse().join('/')}) n’est pas dans l’année ${year}\u00a0: il ne change pas l’échéance de la déclaration ${year}.`)
  if (event) {
    hints.push(
      event.kind === 'death'
        ? `Décès de l’employeur le ${event.date.split('-').reverse().join('/')}\u00a0: la déclaration annuelle 2502 est déposée, avec le paiement, au plus tard le ${formatLawDay(declaration.date)} (CGI, annexe III, art. 369, 4, c).`
        : `Cession ou cessation d’activité le ${event.date.split('-').reverse().join('/')}\u00a0: la déclaration annuelle 2502 est déposée, avec le paiement, au plus tard le ${formatLawDay(declaration.date)} (CGI, annexe III, art. 369, 4, b).`,
    )
  }
  if (data.territory !== 'mainland' && core.liability === 'liable' && core.computation) {
    const rate = `${String(core.computation.baseRateHundredths / 100).replace('.', ',')}\u00a0%`
    hints.push(`Employeur établi ${data.territory === 'guyane_mayotte' ? 'en Guyane ou à Mayotte' : 'en Guadeloupe, en Martinique ou à La Réunion'}\u00a0: taux unique de ${rate}, sans les taux majorés (CGI, art. 231, 2 bis et 5).`)
  }
  if (core.vatGroup) {
    const share = core.vatGroup.deductibleSharePercent === null ? 'non renseignée' : `${core.vatGroup.deductibleSharePercent}\u00a0%`
    // CGI art. 231 A (@kledg/law `Cgi_231_a.exonerationMembre` partMinimale): the least deductible share of the group's turnover
    const groupShareMin = textInForce(Cgi_231_a, `${year}-12-31`) ? formatPercent(percentOf4(Cgi_231_a.exonerationMembre({ dateAppreciationIn: date(`${year}-12-31`), redevableHorsAssujettiUniqueIn: false, chiffreAffairesOuvrantDroitADeductionIn: money(0), chiffreAffairesImposableIn: money(0) }).partMinimale)) : 'la part légale'
    if (core.liability === 'group-exempt') {
      hints.push(`Membre d’un assujetti unique\u00a0: la société ne serait pas redevable seule et ${share} du chiffre d’affaires imposable du groupe en ${year - 1} ouvre droit à déduction (${groupShareMin} au moins). Les rémunérations ${year} sont exonérées (CGI, art. 231 A).`)
    } else if (core.memberOwnRatio) {
      const own = `La société n’est plus assujettie à la TVA elle-même\u00a0: elle est redevable de la taxe sur les salaires sur son propre rapport d’assujettissement, ${core.ratio.appliedPercent}\u00a0%, sans le tableau de 10 à 20\u00a0% (CGI, art. 231, 1 et 256 C, III, 7). Ses ventes aux autres membres du groupe comptent sans droit à déduction, au numérateur et au dénominateur (BOI-TVA-AU-30 §80)\u00a0: vérifiez qu’elles ne sont pas classées avec droit à déduction, ou saisissez le rapport.`
      hints.push(
        core.vatGroup.applies
          ? `Membre d’un assujetti unique\u00a0: la part du chiffre d’affaires imposable du groupe ouvrant droit à déduction en ${year - 1} est de ${share}, sous les ${groupShareMin} de l’article 231 A du CGI, les rémunérations ne sont pas exonérées. ${own}`
          : `Membre d’un assujetti unique\u00a0: l’exonération de l’article 231 A du CGI ne s’applique qu’à compter du ${vatGroupExemptionFrom()}. ${own}`,
      )
    } else if (core.liability === 'liable') {
      hints.push('Membre d’un assujetti unique\u00a0: la société serait redevable seule, l’exonération de l’article 231 A du CGI ne s’applique pas.')
    }
  }
  if (core.liability === 'liable' && employeeBases.length === 0) {
    hints.push('Les comptes donnent le total des salaires, pas la base annuelle de chaque salarié : saisissez-la (rémunérations retenues pour la CSG, sans l’abattement de 1,75 %), les tranches s’appliquent salarié par salarié.')
  }
  if (core.reference.toClassifyCents > 0 && core.ratio.source === 'books') {
    hints.push(`Des ventes ${year - 1} sans TVA ni exonération sont comptées sans droit à déduction : classez-les sur la page Coefficient de déduction de TVA (une exportation ouvre droit à déduction).`)
  }
  if (core.ratio.source === 'books') {
    hints.push('Les recettes hors du champ de la TVA (indemnités, dividendes...) entrent au dénominateur du rapport et ne sont pas lues dans les comptes : saisissez le rapport si vous en avez.')
  }
  const ceilings = franchiseCeilingsForPay(year)
  if (core.liability === 'franchise' && core.reference.receipts && ceilings && withinFranchiseCeilings(year, core.reference.receipts)) {
    hints.push(
      `Recettes ${year - 1} de ${formatCentsFr(core.reference.receipts.totalCents)}, dont ${formatCentsFr(core.reference.receipts.servicesCents)} hors ventes de biens\u00a0: sous les seuils de la franchise en base de TVA (${formatCentsFr(ceilings.totalCents)} et ${formatCentsFr(ceilings.servicesCents)}), les rémunérations ${year} sont exonérées de taxe sur les salaires (CGI, art. 231, 1), que la société applique ou non la franchise.`,
    )
  }
  if (liable && core.computation && core.computation.dueCents === 0) {
    hints.push('La taxe calculée est nulle (franchise, décote ou abattement)\u00a0: aucun relevé ni déclaration annuelle à déposer (CGI, annexe III, art. 369, 5).')
  }
  if (core.liability === 'unknown') hints.push(`Aucune recette en ${year - 1} : pour une première année, saisissez le rapport estimé de l’année.`)
  if (core.sectors && !core.sectors.applied) {
    hints.push(`Secteurs distincts saisis\u00a0: Kledg ne tient pas la règle de la doctrine (BOI-TPS-TS-20-30, § 190) pour les rémunérations ${year}. Le rapport général s’applique à toutes les rémunérations.`)
  }
  const basesCents = employeeBases.reduce((s, e) => s + e.totalCents, 0)
  if (employeeBases.length > 0 && booksSalariesCents > 0 && basesCents < booksSalariesCents) {
    hints.push('Les bases saisies sont inférieures aux salaires bruts des comptes 641 et 644 : vérifiez qu’aucun salarié ne manque (les avantages en nature s’ajoutent à la base).')
  }

  const grossMonths = payslips.filter((p) => p.grossMonths.length > 0)
  if (grossMonths.length > 0) {
    hints.push(`Bulletins sans base de taxe sur les salaires (importés d’une DSN ou calculés avant que Kledg la conserve) : leur salaire brut est retenu, sans les contributions patronales de prévoyance et de retraite supplémentaire (${grossMonths.map((p) => `${p.label}, ${p.grossMonths.map((m) => m.slice(5)).join(', ')}`).join(' ; ')}). Recalculez ces mois ou saisissez la différence.`)
  }
  if (payslips.length > 0 && data.employees.some((e) => e.employeeId === null)) {
    hints.push('Des bases sont saisies sans être liées à un salarié de la paie de Kledg : elles s’ajoutent aux bulletins. Vérifiez que ces salariés ne sont pas aussi payés dans Kledg, sinon liez la ligne au salarié pour n’y saisir que les mois hors de Kledg.')
  }
  // The tax of each relevé 2501 from the payslips of its months (CGI ann. II art. 142 and 143); none for the annual payment
  const releves =
    liable && core.computation && frequency !== 'annual' && schedule.length > 0 && payslips.length > 0
      ? releveAmounts({ year, frequency, territory: data.territory, ratioPercent: core.ratio.appliedPercent, monthlyBases: releveBasesOf(year, data.employees, payslips), event })
      : []
  if (releves.length > 0 && undatedExemptions(data.employees)) {
    hints.push('Des sommes exonérées sont saisies sans mois de versement\u00a0: elles sont retirées de la déclaration 2502, pas des relevés 2501. Indiquez leur mois pour les retirer du relevé de leur période.')
  }
  if (releves.length > 0 && core.computation?.columns) {
    hints.push('Les relevés 2501 sont calculés au rapport général\u00a0: Kledg ne les répartit pas par secteur, la déclaration 2502 applique le rapport de chaque secteur.')
  }
  if (releves.length > 0 && employeeBases.some((e) => e.enteredCents > 0)) {
    hints.push('Les relevés 2501 sont calculés sur les bulletins de Kledg du mois ou du trimestre : les bases saisies pour les mois hors de Kledg n’y sont pas réparties, ajoutez leur taxe au relevé de leur période.')
  }

  const balance = core.computation?.balance ?? null
  if (balance && balance.surplusCents > 0 && !balance.surplusUse) {
    hints.push(`Les acomptes versés dépassent la taxe de l’année de ${formatCentsFr(balance.surplusCents)} (ligne 21 de la 2502) : indiquez s’il est remboursé (ligne 22), imputé sur une échéance (ligne 22 bis) ou reporté sur le relevé de janvier (ligne 23).`)
  }
  if (balance?.surplusUse && !balance.surplusUse.fullyAllocated) {
    hints.push('L’emploi de l’excédent saisi ne correspond pas à la ligne 21 de la 2502 : remboursement et imputation ne se cumulent pas, et avec le report ils font l’excédent.')
  }

  const firstYear = Math.min(fiscalYears[0] ? Number(day(fiscalYears[0].startDate).slice(0, 4)) : currentYear, currentYear)
  const years = Array.from({ length: Math.max(currentYear, year) - Math.min(firstYear, year) + 1 }, (_, i) => Math.min(firstYear, year) + i).reverse()

  const view: PayrollTaxView = {
    today,
    year,
    years,
    covered: yearRules !== null,
    data,
    reference: core.reference,
    ratio: core.ratio,
    liability: core.liability,
    vatGroup: core.vatGroup,
    computation: core.computation,
    sectors: core.sectors,
    instalmentsPaid,
    booksSalariesCents,
    enteredBasesCents: basesCents,
    employeeBases,
    releves,
    previous,
    frequency,
    schedule,
    draft: {
      reference: payrollTaxReference(year),
      status: entry ? (entry.status === 'validated' ? 'validated' : 'draft') : 'none',
      entryId: entry?.id ?? null,
      entryNumber: entry?.entryNumber ?? null,
    },
    hints,
    sources: payrollTaxSources(year),
  }
  return { view, core }
}

export async function loadPayrollTax(companyId: string, query: PayrollTaxQuery, options: { now?: Date } = {}): Promise<PayrollTaxView> {
  return (await buildPayrollTax(companyId, query, options)).view
}
