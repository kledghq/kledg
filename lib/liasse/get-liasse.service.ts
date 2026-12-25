/**
 * Loads the liasse fiscale of a fiscal year (docs/liasse-fiscale.md): the
 * regime and the tax result of the impôt sur les sociétés worksheet
 * (lib/corporate-tax), the validated entries of the year on the provision
 * and VAT accounts, the balances of the income statement, the balance
 * sheet of the regime's layout, the provisions register (lib/provisions,
 * lib/year-end), the capital composition and the shareholders' records,
 * the participations of the group (lib/group) and the answers of the
 * annexe and of the approval; then runs the pure builders of lib/liasse.
 *
 * Every query is scoped by the company the route resolved; the fiscal year
 * must be the company's (404 otherwise). Read with reports:read. A
 * subsidiary is read through the GroupAccess (counted, never read, when the
 * user cannot read it). Personal data of the shareholders (birth, address)
 * is never returned: only whether it is filled.
 */

import { loadVehicleAllocationStatement } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'
import { vehicleStatementWarnings } from '@/lib/corporate-tax/vehicle-allocation-statement'
import { z } from 'zod'
import { currentAccountAccounts, form2033DDeficits, form2058BDeficits } from '@kledg/law'
import * as Loi202512748 from '@kledg/law/Loi_2025_127_48'
import { cents as centsOf, date, integer, money, textInForce } from '@kledg/law/valeurs'
import * as Cgi302SeptiesABis from '@kledg/law/Cgi_302_septies_a_bis'
import * as CibsL1626 from '@kledg/law/Cibs_l162_6'
import { eligibleToDividendAllowance } from '@/lib/corporate-tax/law-missing'
import { parseBeneficiaries } from '@/lib/dividends/schemas'
import { prisma } from '@/lib/prisma'
import { ownedFiscalYear } from '@/lib/accounting/manage-fiscal-years.service'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { isOpeningJournal } from '@/lib/fec/format'
import type { LedgerLine } from '@/lib/annexe/movements'
import { loadAccountYears, loadAnnexeRecords, parseStoredAnnexeDetails } from '@/lib/annexe/get-annexe.service'
import { getFixedAssetMovements } from '@/lib/annexe/get-fixed-asset-movements.service'
import { debtMaturities, receivableMaturities } from '@/lib/annexe/maturities'
import { parseStoredDetails } from '@/lib/approval/get-approval.service'
import { buildCorporateTax } from '@/lib/corporate-tax/load-corporate-tax.service'
import { durationOf, liasseMillesimeOf, type FiscalYearDuration } from '@/lib/corporate-tax/rules'
import { formHeading, isOtherMillesime, nearestHeldMillesime, type MillesimeChoice } from '@/lib/forms/millesime'
import { isMainActivity, simplifiedRegimeCeilingsOn, simplifiedRegimeCheck } from '@/lib/companies/regime-turnover'
import type { CorporateTaxRegime } from '@/lib/corporate-tax/compute'
import { getParticipations } from '@/lib/group/get-participations.service'
import { readIfAllowed } from '@/lib/group/perimeter'
import type { GroupAccess } from '@/lib/management-fees/access'
import { getCapitalComposition } from '@/lib/reports/capital-composition/get-capital-composition.service'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet/generate-balance-sheet.service'
import { generateIncomeStatement } from '@/lib/reports/income-statement/generate-income-statement.service'
import type { IncomeStatementLine, IncomeStatementSection } from '@/lib/reports/income-statement/types'
import type { BalanceSheetLine } from '@/lib/reports/balance-sheet/types'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import { computeSig } from '@/lib/reports/financial-indicators/sig'
import { deductibilityOf } from '@/lib/provisions/tax'
import { getYearEndInventory } from '@/lib/year-end/get-year-end-inventory.service'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents, toCents } from '@/lib/utils/money'
import { assembleLiasse, type LiasseView } from './build-liasse'
import { buildCapitalForm, buildSubsidiariesForm, CAPITAL_CODES_2033F, CAPITAL_CODES_2059F, listedHoldings, type AddressText, type CompanyIdentity, type HolderIdentity, type SubsidiaryIdentity } from './capital'
import type { LiasseForm } from './cells'
import type { DeficitsInput } from './deficits'
import { buildForm2033D } from './form-2033d'
import { buildCoverForm } from './form-2065'
import { incomeStatementProvisions, isProvisionAccount, provisionMovements, type ProvisionRegisterItem, type ProvisionsInput } from './provisions'
import { buildForm2054Bis } from './form-2054bis'
import { buildForm2055 } from './form-2055'
import { buildForm2059B } from './form-2059b'
import { buildForm2059D } from './form-2059d'
import { loadLiasseAnswers } from './liasse-answers.service'
import { buildForm2056 } from './form-2056'
import { buildForm2057 } from './form-2057'
import { buildForm2058B } from './form-2058b'
import { buildForm2058C } from './form-2058c'
import { buildRenvois2033A, buildRenvois2050, buildRenvois2053, type RenvoisInput } from './renvois'
import { buildValueAddedForm, quarterEndHeadcounts, VALUE_ADDED_CODES_2033E, VALUE_ADDED_CODES_2059E } from './value-added'
import { VAT_COLLECTED_PREFIX, VAT_DEDUCTIBLE_PREFIX, VAT_SETTLEMENT_PREFIXES, vatTotals, type VatLine } from './vat'

export const LiasseQuerySchema = z.object({ fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64) })

const day = (value: Date) => calendarDayOf(value) as string
const cents = (value: { toString(): string } | null | undefined) => (value == null ? 0 : (parseCents(value) ?? 0))

type AddressRow = { street: string; postalCode: string; city: string; country: string } | null
const addressOf = (row: AddressRow): AddressText | null => (row ? { street: row.street, postalCode: row.postalCode, city: row.city, country: row.country } : null)

/** Balance sheet boxes of the provisions in each layout: provisions réglementées and provisions pour risques et charges. */
const PROVISION_BOXES: Record<CorporateTaxRegime, { regulated: string; riskCharges: string }> = {
  simplified: { regulated: '140', riskCharges: '154' },
  normal: { regulated: 'DK', riskCharges: 'DR' },
}

function findLine(lines: readonly BalanceSheetLine[], formCode: string): BalanceSheetLine | null {
  for (const line of lines) {
    if (line.formCode === formCode) return line
    const child = line.children ? findLine(line.children, formCode) : null
    if (child) return child
  }
  return null
}

/**
 * The boxes of the bilan of the layout, in cents: the brut column (the net
 * of a line without columns) and the depreciation column of the actif, the
 * passif. A box on two lines keeps the first.
 */
/** The boxes of the income statement of the company's layout (2052-SD and 2053-SD), in cents: the first line bearing each form code. */
function incomeBoxesOf(sections: readonly IncomeStatementSection[]): Record<string, number> {
  const out: Record<string, number> = {}
  const walkLines = (lines: readonly IncomeStatementLine[]) => {
    for (const line of lines) {
      if (line.formCode && !(line.formCode in out)) out[line.formCode] = toCents(line.value) ?? 0
      if (line.children) walkLines(line.children)
    }
  }
  const walk = (section: IncomeStatementSection | undefined) => {
    if (!section) return
    walkLines(section.lines)
    for (const sub of Object.values(section.subsections ?? {})) walk(sub)
  }
  for (const section of sections) walk(section)
  return out
}

function sheetBoxesOf(actif: readonly BalanceSheetLine[], passif: readonly BalanceSheetLine[]): Record<string, number> {
  const out: Record<string, number> = {}
  const put = (box: string | null | undefined, euros: number | undefined) => {
    if (box && euros !== undefined && !(box in out)) out[box] = toCents(euros) ?? 0
  }
  const walk = (lines: readonly BalanceSheetLine[], side: 'actif' | 'passif') => {
    for (const line of lines) {
      if (side === 'actif') {
        put(line.formCode, line.brut ?? line.value)
        put(line.amortissementFormCode, line.amortissements ?? 0)
      } else put(line.formCode, line.value)
      if (line.children) walk(line.children, side)
    }
  }
  walk(actif, 'actif')
  walk(passif, 'passif')
  return out
}

/** Validated lines of the year on the provision accounts (14, 15, 29, 39, 49, 59), closing entry excluded. */
async function loadProvisionLines(companyId: string, fiscalYearId: string): Promise<LedgerLine[]> {
  const rows = await prisma.entryLine.findMany({
    where: {
      accountFiscalYearId: fiscalYearId,
      accountingEntry: { companyId, fiscalYearId, status: 'validated', journal: { code: { not: CLOSING_JOURNAL.code } } },
      OR: ['14', '15', '29', '39', '49', '59'].map((prefix) => ({ account: { code: { startsWith: prefix } } })),
    },
    select: {
      accountingEntryId: true,
      debit: true,
      credit: true,
      account: { select: { code: true } },
      accountingEntry: { select: { reversalOfId: true, journal: { select: { code: true } } } },
    },
  })
  return rows
    .map(
      (r): LedgerLine => ({
        entryId: r.accountingEntryId,
        reversalOfId: r.accountingEntry.reversalOfId,
        opening: isOpeningJournal(r.accountingEntry.journal.code),
        code: r.account.code,
        debitCents: cents(r.debit),
        creditCents: cents(r.credit),
      }),
    )
    .filter((l) => isProvisionAccount(l.code))
}

/** VAT collected and deductible of the year, summed by account in the database, settlement entries apart. */
async function loadVatLines(companyId: string, fiscalYearId: string): Promise<VatLine[]> {
  const journals = await prisma.journal.findMany({ where: { companyId }, select: { code: true } })
  const excluded = [...journals.map((j) => j.code).filter(isOpeningJournal), CLOSING_JOURNAL.code]
  const settles = { lines: { some: { OR: VAT_SETTLEMENT_PREFIXES.map((prefix) => ({ account: { code: { startsWith: prefix } } })) } } }
  const where = (settlement: boolean) => ({
    accountFiscalYearId: fiscalYearId,
    OR: [VAT_COLLECTED_PREFIX, VAT_DEDUCTIBLE_PREFIX].map((prefix) => ({ account: { code: { startsWith: prefix } } })),
    accountingEntry: { companyId, fiscalYearId, status: 'validated', journal: { code: { notIn: excluded } }, ...(settlement ? settles : { NOT: settles }) },
  })
  const [ordinary, settlement] = await Promise.all([
    prisma.entryLine.groupBy({ by: ['accountId'], where: where(false), _sum: { debit: true, credit: true } }),
    prisma.entryLine.groupBy({ by: ['accountId'], where: where(true), _sum: { debit: true, credit: true } }),
  ])
  const ids = [...new Set([...ordinary, ...settlement].map((r) => r.accountId))]
  const accounts = ids.length ? await prisma.account.findMany({ where: { id: { in: ids }, companyId }, select: { id: true, code: true } }) : []
  const codeOf = new Map(accounts.map((a) => [a.id, a.code]))
  const toLine = (settles: boolean) => (r: (typeof ordinary)[number]): VatLine => ({
    code: codeOf.get(r.accountId) ?? '',
    debitCents: cents(r._sum.debit),
    creditCents: cents(r._sum.credit),
    settlement: settles,
    opening: false,
  })
  return [...ordinary.map(toLine(false)), ...settlement.map(toLine(true))].filter((l) => l.code !== '')
}

/**
 * Gross of the payslips of the months of the exercice (lib/payroll, computed
 * or read from an imported DSN): box ØB of the 2058-C-SD is read in the DSN.
 * Null when Kledg holds no payslip for those months.
 */
async function loadPayrollGross(companyId: string, start: Date, end: Date): Promise<{ grossCents: number; payslips: number } | null> {
  const r = await prisma.payslip.aggregate({ where: { companyId, payrollPeriod: { companyId, month: { gte: start, lte: end } } }, _sum: { gross: true }, _count: { _all: true } })
  return r._count._all > 0 ? { grossCents: cents(r._sum.gross), payslips: r._count._all } : null
}

/** The provisions register at the closing: validated movements only. */
async function loadRegister(companyId: string, fiscalYearId: string): Promise<ProvisionRegisterItem[]> {
  const inventory = await getYearEndInventory(companyId, fiscalYearId)
  return inventory.provisions
    .filter((p) => p.status !== 'not_in_year' || p.openingCents !== 0)
    .map((p) => {
      const validated = p.entry?.status === 'validated' ? p.bookedCents : 0
      return { label: p.label, category: p.category, accountCode: p.accountCode, taxDeductible: deductibilityOf(p.taxNature, p.taxDeductible) !== 'none', movementCents: validated, closingCents: p.openingCents + validated }
    })
}

async function loadCompany(companyId: string) {
  const company = await prisma.company.findUniqueOrThrow({
    where: { id: companyId },
    select: {
      name: true,
      siren: true,
      email: true,
      legalType: true,
      legalForm: true,
      activityCode: true,
      headquartersAddress: { select: { street: true, postalCode: true, city: true, country: true } },
      address: { select: { street: true, postalCode: true, city: true, country: true } },
      establishments: { where: { isMain: true }, select: { siret: true }, take: 1 },
    },
  })
  return company
}

/** Shareholders with the identity the forms need: legal form and address of a legal person, whether a natural person's record is complete. */
async function loadHolders(companyId: string, fiscalYearId: string) {
  const [composition, records] = await Promise.all([
    getCapitalComposition(companyId, { fiscalYearId }),
    prisma.shareholder.findMany({
      where: { companyId },
      select: {
        id: true,
        person: { select: { name: true, firstName: true, usualName: true, birthDate: true, birthCity: true, birthDepartment: true, birthCountry: true, addressId: true } },
        companyShareholder: {
          select: {
            legalType: true,
            legalForm: true,
            headquartersAddress: { select: { street: true, postalCode: true, city: true, country: true } },
            address: { select: { street: true, postalCode: true, city: true, country: true } },
          },
        },
      },
    }),
  ])
  const byId = new Map(records.map((r) => [r.id, r]))
  const holders: HolderIdentity[] = composition.rows.map((row) => {
    const record = byId.get(row.id)
    const person = record?.person ?? null
    const legal = record?.companyShareholder ?? null
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      shares: row.shares,
      percentHundredths: row.sharesPercentHundredths ?? row.percentHundredths,
      siren: row.siren,
      legalForm: legal ? (legal.legalForm ?? legal.legalType ?? null) : null,
      address: legal ? addressOf(legal.headquartersAddress ?? legal.address) : null,
      lastName: person?.name || null,
      firstNames: person?.firstName || null,
      usualName: person?.usualName || null,
      birthRecorded: Boolean(person?.birthDate && person.birthCity && (person.birthDepartment || (person.birthCountry && person.birthCountry !== 'FR'))),
      addressRecorded: Boolean(person?.addressId),
    }
  })
  return { composition, holders }
}

/** Companies held for 10 % or more: subsidiaries recorded in Kledg (read when the user can) and participations answered on the annexe. */
async function loadSubsidiaries(companyId: string, fiscalYearId: string, access: GroupAccess | null, annexeParticipations: ReadonlyArray<{ name: string; siren: string | null; sharePercent: number }>) {
  const fromAnnexe: SubsidiaryIdentity[] = annexeParticipations.map((p) => ({
    name: p.name,
    siren: p.siren,
    ownershipHundredths: Math.round(p.sharePercent * 100),
    legalForm: null,
    address: null,
    from: 'annexe',
  }))
  if (!access) return { subsidiaries: fromAnnexe, unreachable: 0, unattributed: [] }
  const report = await getParticipations(companyId, { fiscalYearId }, access)
  const fromGroup: SubsidiaryIdentity[] = []
  // One read per subsidiary, each in its own scope (lib/group/perimeter.ts): a group holds a handful.
  for (const row of report.rows) {
    const read = await readIfAllowed(access, row.subsidiaryId, () =>
      prisma.company.findUnique({
        where: { id: row.subsidiaryId },
        select: {
          legalType: true,
          legalForm: true,
          headquartersAddress: { select: { street: true, postalCode: true, city: true, country: true } },
          address: { select: { street: true, postalCode: true, city: true, country: true } },
        },
      }),
    )
    const identity = read.ok ? read.value : null
    fromGroup.push({
      name: row.name,
      siren: row.siren,
      ownershipHundredths: row.ownershipBp,
      legalForm: identity ? (identity.legalForm ?? identity.legalType ?? null) : null,
      address: identity ? addressOf(identity.headquartersAddress ?? identity.address) : null,
      from: 'group',
    })
  }
  return { subsidiaries: [...fromGroup, ...fromAnnexe], unreachable: report.unreachable.length, unattributed: report.unattributed.filter((u) => u.accountCode.startsWith('261')) }
}

/**
 * The allocation voted at the approval of the accounts of the fiscal year
 * before (the one the 2058-C-SD of this year shows), when recorded in Kledg.
 */
async function loadPreviousAllocation(companyId: string, startDate: Date) {
  const previous = await prisma.fiscalYear.findFirst({ where: { companyId, endDate: { lt: startDate } }, orderBy: { endDate: 'desc' }, select: { id: true, year: true } })
  if (!previous) return null
  const row = await prisma.accountsApproval.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: previous.id, companyId } }, select: { details: true } })
  if (!row) return null
  const allocation = parseStoredDetails(row.details).allocation
  return { year: previous.year, dividendsCents: allocation.dividendsCents, otherReservesCents: allocation.otherReservesCents }
}

/** Turnover excluding tax (accounts 70) of a fiscal year, cents, its length and its last day. */
interface YearTurnover {
  cents: number
  duration: FiscalYearDuration
  endDate: string
}

/** Turnover of the two fiscal years before this one, the latest first; null for a year Kledg does not hold. */
async function loadPreviousTurnovers(companyId: string, startDate: Date): Promise<[YearTurnover | null, YearTurnover | null]> {
  const years = await prisma.fiscalYear.findMany({ where: { companyId, endDate: { lt: startDate } }, orderBy: { endDate: 'desc' }, take: 2, select: { id: true, startDate: true, endDate: true } })
  const turnovers = await Promise.all(
    years.map(async (y) => {
      const accounts = await loadStatementAccounts(companyId, y)
      const cents = accounts.filter((a) => a.code.startsWith('70')).reduce((sum, a) => sum + a.creditCents - a.debitCents, 0)
      return { cents: Math.max(cents, 0), duration: durationOf(day(y.startDate), day(y.endDate)), endDate: day(y.endDate) }
    }),
  )
  return [turnovers[0] ?? null, turnovers[1] ?? null]
}

/**
 * The ceilings of the régime simplifié a fiscal year's turnover is compared
 * with (CGI art. 302 septies A bis, III, b): the turnover is the one of the
 * previous calendar year, taken as is; only in the calendar year the
 * activity started are the ceilings prorated to its days of activity
 * (@kledg/law `Cibs_l162_6.seuilCorrige`: CIBS art. L162-6 until 2026;
 * `Cgi_302_septies_a_bis.seuilAjuste`: III, c from 2027; BOI-BIC-DECLA-10-10-20 § 30). The fiscal year
 * stands for the calendar year of its closing (Kledg's reading); a
 * cessation is not recorded in Kledg. Null when the law holds no rule for
 * a year the activity started in.
 */
function simplifiedRegimeCeilingsOf(year: YearTurnover | null, asOf: string, activityStart: string | null): { salesCents: number; otherCents: number } | undefined | null {
  const ceilings = simplifiedRegimeCeilingsOn(asOf)
  if (!year || !ceilings) return undefined
  const calendarYear = Number(year.endDate.slice(0, 4))
  const start = activityStart !== null && Number(activityStart.slice(0, 4)) === calendarYear ? activityStart : undefined
  if (!start) return ceilings
  const prorate = (thresholdCents: number) => {
    const facts = { dateAppreciationIn: date(asOf), anneeIn: integer(calendarYear), debutExploitationIn: date(start), finExploitationIn: date(`${String(calendarYear).padStart(4, '0')}-12-31`), seuilIn: money(thresholdCents) }
    // LAW-IN-KLEDG: the threshold of a year of creation, CIBS art. L162-6 until 2026-12-31, CGI art. 302 septies A bis, III, c from 2027-01-01
    if (textInForce(CibsL1626, asOf)) return centsOf(CibsL1626.seuilCorrige(facts).seuilCorrige)
    const law = Cgi302SeptiesABis.seuilAjuste(facts)
    return law.applicable ? centsOf(law.seuilAjuste) : null
  }
  const salesCents = prorate(ceilings.salesCents)
  const otherCents = prorate(ceilings.otherCents)
  return salesCents === null || otherCents === null ? null : { salesCents, otherCents }
}

/**
 * The turnover of the fiscal year before « ramené le cas échéant à douze
 * mois » as the contribution exceptionnelle sur les bénéfices des grandes
 * entreprises reads it (loi n° 2025-127, art. 48, II, second alinéa,
 * @kledg/law `Loi_2025_127_48.chiffreDAffaires`), the article read at
 * `closing`, the closing of the exercice whose contribution is computed
 * (2065-SD cadre F). Null when Kledg does not hold the year or the library
 * no rule on that day.
 */
function contributionTurnover(year: YearTurnover | null, closing: string): number | null {
  if (!year) return null
  if (textInForce(Loi202512748, closing) === null) return null
  const length = year.duration.months !== null ? Loi202512748.DureeExercice.MoisEntiers(integer(year.duration.months)) : Loi202512748.DureeExercice.Jours(integer(year.duration.days))
  return centsOf(Loi202512748.chiffreDAffaires({ dateAppreciationIn: date(closing), chiffreAffairesIn: money(year.cents), dureeExerciceIn: length }).chiffreAffairesDouzeMois)
}

/** IS at the rates of art. 219 of the fiscal year before this one, as filed (page Impôt sur les sociétés); null when its return is not recorded. */
async function loadPreviousCorporateTax(companyId: string, startDate: Date): Promise<number | null> {
  const previous = await prisma.fiscalYear.findFirst({ where: { companyId, endDate: { lt: startDate } }, orderBy: { endDate: 'desc' }, select: { id: true } })
  if (!previous) return null
  const row = await prisma.corporateTaxReturn.findFirst({ where: { companyId, fiscalYearId: previous.id, filedOn: { not: null } }, select: { corporateTax: true } })
  return row?.corporateTax == null ? null : cents(row.corporateTax)
}

/**
 * The millésime of the forms of an exercice closed on `closing`
 * (`liasseMillesimeOf`) when @kledg/law holds them, else the nearest one it
 * holds (lib/forms/millesime.ts; the caller says so); the deficits table
 * stands for the liasse of the regime (2033-SD or 2050-LIASSE).
 */
function heldMillesime(regime: CorporateTaxRegime, wanted: number): MillesimeChoice {
  const held = (millesime: number) => (regime === 'simplified' ? form2033DDeficits({ millesime, boxes: {} }) : form2058BDeficits({ millesime, boxes: {} })).available
  return nearestHeldMillesime(wanted, held) ?? { millesime: wanted, requestedMillesime: wanted }
}

/**
 * The dividends paid during the exercice (2065 bis-SD, cadre G): the gross
 * of the payments recorded (lib/dividends), and the part paid to natural
 * persons domiciled in France (CGI art. 158, 3, 2°). Null when none.
 */
async function loadDistributionsPaid(companyId: string, start: Date, end: Date): Promise<{ grossCents: number; eligibleCents: number } | null> {
  const payments = await prisma.dividendPayment.findMany({
    where: { companyId, paidOn: { gte: start, lte: end } },
    take: 1_000,
    select: { beneficiaryId: true, gross: true, distribution: { select: { beneficiaries: true } } },
  })
  if (payments.length === 0) return null
  let grossCents = 0
  let eligibleCents = 0
  for (const p of payments) {
    const cents = parseCents(p.gross) ?? 0
    grossCents += cents
    const beneficiary = parseBeneficiaries(p.distribution.beneficiaries).find((b) => b.id === p.beneficiaryId)
    if (beneficiary && eligibleToDividendAllowance(beneficiary)) eligibleCents += cents
  }
  return { grossCents, eligibleCents }
}

/**
 * The statement of the passenger cars of the exercice (CGI art. 54 bis,
 * lib/corporate-tax/vehicle-allocation-statement.ts): warned when due and
 * incomplete, or when the books show transport equipment (2182) or car
 * mileage allowances while the register holds no car of the exercice.
 */
async function vehicleWarnings(companyId: string, fiscalYear: { id: string; startDate: string; endDate: string }): Promise<string[]> {
  const statement = await loadVehicleAllocationStatement(companyId, fiscalYear.id)
  if (statement.required) return vehicleStatementWarnings(statement, { transportAssets: 0, carAllowances: 0 })
  const start = new Date(`${fiscalYear.startDate}T00:00:00.000Z`)
  const end = new Date(`${fiscalYear.endDate}T00:00:00.000Z`)
  const [transportAssets, carAllowances] = await Promise.all([
    prisma.fixedAsset.count({ where: { companyId, assetAccount: { code: { startsWith: '2182' } }, acquisitionDate: { lte: end }, OR: [{ disposalDate: null }, { disposalDate: { gte: start } }] } }),
    prisma.expenseLine.count({ where: { kind: 'MILEAGE', OR: [{ vehicleType: 'CAR' }, { vehicleType: null }], date: { gte: start, lte: end }, report: { companyId, status: 'VALIDATED' } } }),
  ])
  return vehicleStatementWarnings(statement, { transportAssets, carAllowances })
}

export async function getLiasse(companyId: string, fiscalYearId: string, access: GroupAccess | null, now?: Date): Promise<LiasseView> {
  const fy = await ownedFiscalYear(companyId, fiscalYearId)
  const fiscalYear = { id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate), isClosed: fy.isClosed }
  const [{ view: is }, company] = await Promise.all([buildCorporateTax(companyId, { fiscalYearId: fy.id }, { access, now }), loadCompany(companyId)])
  const base = { company: { name: company.name, siren: company.siren }, fiscalYear }
  if (is.status === 'not-subject' || is.status === 'missing-regime') return assembleLiasse({ ...base, status: is.status, regime: null, forms: [], warnings: [] })
  const regime = is.regime as CorporateTaxRegime

  const [ledger, register, sheet, vatLines, accounts, annexeRow, approvalRow, holders, drafts] = await Promise.all([
    loadProvisionLines(companyId, fy.id),
    loadRegister(companyId, fy.id),
    generateBalanceSheet(companyId, fy.id, regime === 'simplified' ? 'simplified' : 'complete'),
    loadVatLines(companyId, fy.id),
    loadStatementAccounts(companyId, fy),
    prisma.annexeNote.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: fy.id, companyId } }, select: { details: true } }),
    prisma.accountsApproval.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: fy.id, companyId } }, select: { details: true } }),
    loadHolders(companyId, fy.id),
    prisma.accountingEntry.count({ where: { companyId, fiscalYearId: fy.id, status: 'draft' } }),
  ])
  // What the user typed for the liasse (lib/liasse/answers.ts): both regimes have grids (2033-D cadre I B; 2054 bis to 2059-D)
  const answers = await loadLiasseAnswers(companyId, fy.id)
  const annexe = parseStoredAnnexeDetails(annexeRow?.details)
  const approval = parseStoredDetails(approvalRow?.details)
  const { subsidiaries, unreachable, unattributed } = await loadSubsidiaries(companyId, fy.id, access, annexe.externalParticipations ?? [])

  const identity: CompanyIdentity = {
    name: company.name,
    siren: company.siren,
    siret: company.establishments[0]?.siret ?? null,
    legalType: company.legalType,
    address: addressOf(company.headquartersAddress ?? company.address),
    endDate: fiscalYear.endDate,
  }
  const boxes = PROVISION_BOXES[regime]
  const boxValue = (box: string) => {
    const line = findLine(sheet.passif.lines, box)
    return line ? { box, cents: toCents(line.value) ?? 0 } : null
  }
  const provisions: ProvisionsInput = {
    movements: provisionMovements(ledger),
    register,
    balanceSheet: { regulated: boxValue(boxes.regulated), riskCharges: boxValue(boxes.riskCharges) },
    incomeStatement: incomeStatementProvisions(accounts),
  }
  const computation = is.computation
  const deficits: DeficitsInput | null = computation
    ? { known: computation.deficits.known, openingCents: computation.deficits.openingCents, imputedCents: computation.deficits.imputedCents, createdCents: computation.deficits.createdCents + computation.deficits.carriedBackCents, carriedBackCents: computation.deficits.carriedBackCents, transferredCents: computation.deficits.transferredCents }
    : null
  const deficitsWhy = computation && !computation.deficits.known ? "Les déficits reportés à l'ouverture ne sont pas connus : indiquez-les sur la page Impôt sur les sociétés." : "Aucun calcul de l'impôt sur les sociétés pour cet exercice."
  const employees = annexe.employees !== null ? { value: annexe.employees, from: 'annexe' as const } : approval.size.employees !== null ? { value: approval.size.employees, from: 'approval' as const } : null
  const titresCents = accounts.filter((a) => a.code.startsWith('261')).reduce((s, a) => s + a.debitCents - a.creditCents, 0)
  const salariesCents = accounts.filter((a) => a.code.startsWith('641')).reduce((s, a) => s + a.debitCents - a.creditCents, 0)
  // Sums lent to the associés: the debit balance of their current accounts (455, currentAccountAccounts, PCG art. 1214-45)
  const partnerLoansCents = accounts.filter((a) => a.code.startsWith(currentAccountAccounts().partners.number)).reduce((s, a) => s + a.debitCents - a.creditCents, 0)
  const distributions = await loadDistributionsPaid(companyId, fy.startDate, fy.endDate)

  const [[previousYear, yearBefore], previousCorporateTaxCents] = await Promise.all([loadPreviousTurnovers(companyId, fy.startDate), loadPreviousCorporateTax(companyId, fy.startDate)])
  const forms: LiasseForm[] = [
    buildCoverForm({
      regime,
      company: { ...identity, email: company.email, activityCode: company.activityCode },
      fiscalYear,
      corporateTax: computation
        ? {
            taxResultCents: computation.taxableProfitCents > 0 ? computation.taxableProfitCents : -computation.deficits.createdCents,
            turnoverCents: computeSig(accounts).chiffreAffairesCents,
            capitalPaidUp: computation.eligibility.capitalPaidUp,
            naturalPersons75: computation.eligibility.naturalPersons75,
            reliable: is.reliable,
          }
        : null,
      why: "Aucun calcul de l'impôt sur les sociétés pour cet exercice.",
      salariesCents,
      distributions,
      partnerLoansCents,
      rentalIncomeCents: is.acomptes?.rentalContribution?.rentsCents ?? null,
      rentalIncomeFrom: is.rentalIncome?.from ?? null,
      exceptionalContribution: {
        turnoverCents: computation ? computation.eligibility.turnoverAnnualCents : null,
        previousTurnoverCents: contributionTurnover(previousYear, fiscalYear.endDate),
        corporateTaxCents: computation ? computation.corporateTaxCents : null,
        previousCorporateTaxCents,
      },
    }),
  ]
  const duration = durationOf(fiscalYear.startDate, fiscalYear.endDate)
  const vat = vatTotals(vatLines)
  const choice = heldMillesime(regime, liasseMillesimeOf(fiscalYear.endDate))
  const millesime = choice.millesime
  const listed = listedHoldings(subsidiaries.map((x) => x.ownershipHundredths), millesime).filter(Boolean).length
  // The renvois of the bilan: its boxes, the maturities of the annexe (answer, else the books and the loan register) and the fixed assets of the year
  const accountYears = await loadAccountYears(companyId, fy.id)
  const records = await loadAnnexeRecords(companyId, fiscalYear, accountYears)
  const computedDebts = debtMaturities(accountYears, records.loans)
  const renvoisInput: RenvoisInput = {
    sheetBoxes: sheetBoxesOf(sheet.actif.lines, sheet.passif.lines),
    accounts: accountYears,
    receivables: receivableMaturities(accountYears),
    debtsOverOneYearCents: annexe.debtMaturities?.overOneYearCents ?? (computedDebts.uncovered.length === 0 ? computedDebts.overOneYearCents : null),
  }
  // The headcount at the end of each quarter, from the employment contracts of the payroll (2033-E 376, 2059-E YP)
  const contracts = await prisma.employmentContract.findMany({ where: { companyId, startDate: { lte: fy.endDate }, OR: [{ endDate: null }, { endDate: { gte: fy.startDate } }] }, select: { kind: true, startDate: true, endDate: true }, take: 500 })
  // Without a contract of the exercice in the payroll, the headcount answered on the annexe or the approval prevails
  const spans = contracts.map((c) => ({ kind: c.kind, startDate: day(c.startDate), endDate: c.endDate ? day(c.endDate) : null })).filter((c) => c.kind !== 'corporate_officer')
  const quarterEnds = spans.length === 0 && employees ? null : quarterEndHeadcounts(fiscalYear, spans, salariesCents !== 0)
  if (regime === 'simplified') {
    const movements = await getFixedAssetMovements(companyId, fy.id)
    // Acquisitions and creations: the entries of the gross accounts less the transfers from one line to another, which enter one and leave the other
    const lines2054 = movements.form2054.filter((r) => !r.isTotal)
    const acquisitionsCents = lines2054.reduce((s, r) => s + (r.amounts.increase ?? 0) - (r.amounts.transferOut ?? 0), 0)
    const disposalsSalePriceCents = movements.disposals.form2033c.find((t) => t.box === '584')?.cents ?? 0
    forms.push(
      buildRenvois2033A({ ...renvoisInput, fixedAssets: { acquisitionsCents, disposalsSalePriceCents } }, millesime),
      buildForm2033D({ provisions, deficits, deficitsWhy, vat, answers }, millesime),
      buildValueAddedForm({ form: { id: '2033-E', number: '2033-E-SD' }, notice: '2033-NOT-SD', codes: VALUE_ADDED_CODES_2033E, fiscalYear, duration, accounts, employees, quarterEnds, millesime }),
      buildCapitalForm({
        form: { id: '2033-F', number: '2033-F-SD', title: 'Composition du capital social' },
        codes: CAPITAL_CODES_2033F,
        identifier: 'siren',
        company: identity,
        holders: holders.holders,
        compositionChecks: holders.composition.checks,
      }, millesime),
      buildSubsidiariesForm({ form: { id: '2033-G', number: '2033-G-SD', title: 'Filiales et participations' }, countBox: '905', identifier: 'siren', company: identity, subsidiaries, unreachable, titresCents, unattributed }, millesime),
    )
  } else {
    const [previousAllocation, payroll, incomeStatement, partnerLoans] = await Promise.all([
      loadPreviousAllocation(companyId, fy.startDate),
      loadPayrollGross(companyId, fy.startDate, fy.endDate),
      generateIncomeStatement(companyId, fy.id, 'complete'),
      // The current accounts and loans of the associés of the loan register opened by the closing (2058-C ZK)
      prisma.loan.findMany({ where: { companyId, kind: { in: ['associate-current-account', 'associate-loan'] }, concludedOn: { lte: fy.endDate } }, select: { rateBp: true }, take: 500 }),
    ])
    const partners = holders.holders.length > 0 ? { naturalPersons: holders.holders.filter((h) => h.kind === 'PHYSICAL').length, legalPersons: holders.holders.filter((h) => h.kind === 'LEGAL').length } : null
    const debts = findLine(sheet.passif.lines, 'EC')
    const leasing = annexe.commitments?.items.filter((c) => c.kind === 'leasing' && c.amountCents !== null).reduce((sum, c) => sum + (c.amountCents ?? 0), 0) ?? null
    forms.push(
      buildRenvois2050(renvoisInput, millesime),
      buildRenvois2053({ accounts: accountYears, incomeBoxes: incomeBoxesOf([incomeStatement.produits, incomeStatement.charges]), answers }, millesime),
      buildForm2054Bis(answers, millesime),
      buildForm2055({ movements: provisions.movements, accounts: accountYears, answers }, millesime),
      buildForm2056({ ...provisions, statementAccounts: accounts }, millesime),
      buildForm2057({
        accounts: accountYears,
        receivableMaturities: annexe.receivableMaturities,
        debtMaturities: annexe.debtMaturities,
        balanceSheetDebtsCents: debts ? (toCents(debts.value) ?? 0) : null,
        answers,
        partners,
      }, millesime),
      buildForm2058B({ deficits, deficitsWhy, register, accounts: accountYears, answers }, millesime),
      buildForm2058C({ accounts: accountYears, vat, approvedAllocation: previousAllocation, leasingCommitmentsCents: leasing || null, subsidiaries: { listed, unreachable }, payroll, answers, partnerLoanRatesBp: partnerLoans.length > 0 ? partnerLoans.map((l) => l.rateBp) : null }, millesime),
      buildForm2059B(answers, millesime),
      buildForm2059D(answers, millesime),
      buildValueAddedForm({ form: { id: '2059-E', number: '2059-E-SD' }, notice: '2032-NOT-SD', codes: VALUE_ADDED_CODES_2059E, fiscalYear, duration, accounts, employees, quarterEnds, millesime }),
      buildCapitalForm({
        form: { id: '2059-F', number: '2059-F-SD', title: 'Composition du capital social' },
        codes: CAPITAL_CODES_2059F,
        identifier: 'siret',
        company: identity,
        holders: holders.holders,
        compositionChecks: holders.composition.checks,
      }, millesime),
      buildSubsidiariesForm({ form: { id: '2059-G', number: '2059-G-SD', title: 'Filiales et participations' }, countBox: 'P5', identifier: 'siret', company: identity, subsidiaries, unreachable, titresCents, unattributed }, millesime),
    )
  }
  const warnings = drafts > 0 ? [`${drafts} écriture${drafts > 1 ? 's' : ''} en brouillon sur l'exercice : elle${drafts > 1 ? 's' : ''} ne compte${drafts > 1 ? 'nt' : ''} qu'une fois validée${drafts > 1 ? 's' : ''}.`] : []
  // The forms of another millésime than the closing's: said on the page, the PDF, the CSV and the MCP output
  if (isOtherMillesime(choice)) {
    warnings.push(
      `${formHeading(regime === 'simplified' ? '2033-SD' : '2050-LIASSE', choice, 'Liasse')}\u00a0: les tableaux de l'exercice clos le ${fiscalYear.endDate.split('-').reverse().join('/')} sont préparés sur les formulaires du millésime ${choice.millesime}, à vérifier sur ceux de l'année.`,
    )
  }
  if (fiscalYear.endDate >= todayParis(now)) warnings.push("L'exercice n'est pas terminé : la liasse se prépare après la clôture, sur les comptes définitifs.")
  if (regime === 'simplified') {
    // The main activity typed with the regime in force at the closing (tax settings of the company)
    const regimeRow = await prisma.taxRegimeHistory.findFirst({
      where: { companyId, regimeType: 'corporateTax', startDate: { lte: fy.endDate }, OR: [{ endDate: null }, { endDate: { gte: fy.endDate } }] },
      orderBy: { startDate: 'desc' },
      select: { mainActivity: true },
    })
    // The first day of the activity: the date of creation of the company, else the start of the first fiscal year Kledg holds
    const [foundation, firstYear] = await Promise.all([
      prisma.company.findUnique({ where: { id: companyId }, select: { foundationDate: true } }),
      prisma.fiscalYear.findFirst({ where: { companyId }, orderBy: { startDate: 'asc' }, select: { startDate: true } }),
    ])
    const activityStart = foundation?.foundationDate ? day(foundation.foundationDate) : firstYear ? day(firstYear.startDate) : null
    const previousYearCeilings = simplifiedRegimeCeilingsOf(previousYear, fiscalYear.endDate, activityStart)
    const yearBeforeCeilings = simplifiedRegimeCeilingsOf(yearBefore, fiscalYear.endDate, activityStart)
    const check = simplifiedRegimeCheck({
      asOf: fiscalYear.endDate,
      // A year whose prorated ceiling the law does not give is read as not known
      previousYearCents: previousYearCeilings === null ? null : (previousYear?.cents ?? null),
      yearBeforeCents: yearBeforeCeilings === null ? null : (yearBefore?.cents ?? null),
      previousYearCeilings: previousYearCeilings ?? undefined,
      yearBeforeCeilings: yearBeforeCeilings ?? undefined,
      mainActivity: isMainActivity(regimeRow?.mainActivity) ? regimeRow.mainActivity : null,
    })
    if (check.warning) warnings.push(check.warning)
  }
  warnings.push(...(await vehicleWarnings(companyId, fiscalYear)))
  return assembleLiasse({ ...base, status: 'ready', regime, forms, millesime: choice, warnings })
}
