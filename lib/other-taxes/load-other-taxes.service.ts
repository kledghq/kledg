/**
 * The other taxes of a company (docs/taxes-diverses.md): reads what Kledg
 * holds (the turnover of the accounts 70 and the expenses of 6236 by
 * calendar year, the insurance premiums of 616 booked with a supplier
 * established abroad, the vehicle register, the exercices and the facts the
 * books do not hold, companies.otherTaxFacts), then the pure rules of
 * rules.ts. Used by GET and PUT /api/companies/[id]/other-taxes, the MCP
 * tools get_other_taxes and save_other_tax_facts, and the deadline calendar
 * (loadOtherTaxDeadlines). Every query is scoped by the company the caller
 * resolved.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { writeAuditLog } from '@/lib/audit'
import { loadVehicles, vehicleVatRegime } from '@/lib/corporate-tax/vehicle-register.service'
import { vehicleTaxDeclaration } from '@/lib/corporate-tax/vehicle-taxes'
import { liasseLegalDate, vatFilingAt } from '@/lib/deadlines/engine'
import { loadDeadlineContext, type CompanyContext } from '@/lib/deadlines/load-deadlines.service'

/** What the deadline calendar knows of the VAT returns of the company (lib/deadlines, vatFilingAt). */
export type VatCalendar = Pick<CompanyContext, 'company' | 'settings'>
import { defaultVatFilingDay } from '@/lib/deadlines/settings'
import { legalVatFilingDay } from '@/lib/deadlines/vat-filing-day'
import { supplierCountryOf } from '@/lib/invoices/non-resident-withholding'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import type { PrintedAdvertisingOfYear } from '@/lib/vat-returns/annexes'
import { printedAdvertisingReturnOf } from './printed-advertising'
import { otherTaxesYear, printedAdvertisingOfYear, type InsurancePremium, type OtherTaxDeadline, type OtherTaxesYear, type PrintedAdvertisingFiling } from './rules'
import { otherTaxFactsOf, type OtherTaxFactsBody, type StoredOtherTaxFacts } from './schemas'

export interface OtherTaxesView extends OtherTaxesYear {
  today: string
  years: number[]
  /** The facts stored with the company (companies.otherTaxFacts). */
  facts: StoredOtherTaxFacts
}

const MAX_PREMIUMS = 2_000
const MAX_FISCAL_YEARS = 100
const FRANCE = new Set(['FR', 'GP', 'MQ', 'GF', 'RE', 'YT'])
const day = (d: Date) => calendarDayOf(d) as string

/** Turnover of the accounts 70 (credit less debit) and expenses of 6236 (debit less credit) by calendar year, closing entries left out. */
// LAW-MISSING: the accounts of the turnover of the C3S (CSS art. L137-33) and of the expenses of printed advertising (CIBS art. L454-36), none in @kledg/law: provisional 70 and 6236 (PCG art. 946-62, catalogues et imprimés)
async function loadYearAmounts(companyId: string, from: number, to: number): Promise<{ sales: Record<number, number>; printed: Record<number, number> }> {
  const rows = await prisma.$queryRaw<Array<{ year: number; sales: bigint | null; printed: bigint | null }>>`
    SELECT extract(year FROM e."date")::int AS year,
      round(sum(l."credit" - l."debit") FILTER (WHERE a."code" LIKE '70%') * 100)::bigint AS sales,
      round(sum(l."debit" - l."credit") FILTER (WHERE a."code" LIKE '6236%') * 100)::bigint AS printed
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(`${from}-01-01`)} AND e."date" <= ${isoDateToUtc(`${to}-12-31`)}
      AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
      AND (a."code" LIKE '70%' OR a."code" LIKE '6236%')
    GROUP BY 1
  `
  const sales: Record<number, number> = {}
  const printed: Record<number, number> = {}
  for (const r of rows) {
    sales[r.year] = Number(r.sales ?? 0)
    printed[r.year] = Number(r.printed ?? 0)
  }
  return { sales, printed }
}

/**
 * The insurance premiums of a calendar year: the debit of 616 of each
 * validated entry that credits the account of a supplier whose country (its
 * address, else its VAT number) is not France, or cannot be read.
 */
// LAW-MISSING: the account of insurance premiums (PCG art. 946-61, 616 primes d'assurances; no posting scheme in @kledg/law): provisional 616
async function loadForeignInsurancePremiums(companyId: string, year: number): Promise<InsurancePremium[]> {
  const rows = await prisma.$queryRaw<Array<{ entryId: string; date: Date; account: string; cents: bigint; tiersId: string; name: string; country: string | null; vatNumber: string | null }>>`
    SELECT e."id" AS "entryId", e."date" AS date, min(a."code") AS account, round(sum(l."debit" - l."credit") * 100)::bigint AS cents,
      t."id" AS "tiersId", t."name" AS name, ad."country" AS country, t."vatNumber" AS "vatNumber"
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "entry_lines" s ON s."accountingEntryId" = e."id" AND s."auxiliaryAccountNumber" IS NOT NULL AND s."credit" > 0
    JOIN "tiers" t ON t."companyId" = e."companyId" AND t."auxiliaryAccountNumber" = s."auxiliaryAccountNumber" AND t."kind" = 'SUPPLIER'
    LEFT JOIN "addresses" ad ON ad."id" = t."addressId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(`${year}-01-01`)} AND e."date" <= ${isoDateToUtc(`${year}-12-31`)}
      AND a."code" LIKE '616%'
    GROUP BY e."id", e."date", t."id", t."name", ad."country", t."vatNumber"
    ORDER BY e."date", e."id"
    LIMIT ${MAX_PREMIUMS}
  `
  return rows.flatMap((r) => {
    const country = supplierCountryOf({ country: r.country, vatNumber: r.vatNumber })
    // A supplier whose country Kledg cannot read is kept (country null): the company says whether it is established abroad
    if ((country !== null && FRANCE.has(country)) || Number(r.cents) <= 0) return []
    return [{ entryId: r.entryId, date: day(r.date), account: r.account, cents: Number(r.cents), tiersId: r.tiersId, supplier: r.name, country }]
  })
}

/**
 * The VAT return that declares the tax on printed advertising of an expenses year (rules.ts, printedAdvertisingReturnOf
 * of printed-advertising.ts): the CA12 of the exercice that holds the day the law names when the company is then at the
 * simplified regime, else the CA3 of March or of the first quarter of the next year (the return of the calendar,
 * vatFilingAt), filed on the company's CA3 day (the deadline settings, else the grid of CIBS art. A161-29, else the
 * earliest day of its legal form, indicative). Null when it files no VAT return or its regime is not set.
 */
function printedAdvertisingFilingOf(context: VatCalendar): (expensesYear: number) => PrintedAdvertisingFiling | null {
  return (expensesYear) => {
    const probe = printedAdvertisingReturnOf({ expensesYear, vatRegime: 'simplified' })
    const holding = probe ? probe.exerciceHolding : null
    if (holding !== null) {
      const atHolding = vatFilingAt(context.company, context.settings, `${holding.slice(0, 7)}-01`)
      if (atHolding?.form === 'CA12') return { vatRegime: 'simplified', exerciceEnd: atHolding.exerciceEnd }
    }
    const march = vatFilingAt(context.company, context.settings, `${expensesYear + 1}-03-01`)
    if (march?.form !== 'CA3') return null
    const asOf = `${expensesYear + 1}-04-15`
    const legal = context.settings.vatFilingDay ?? legalVatFilingDay({ legalType: context.company.legalType, siren: context.company.siren ?? undefined, postalCode: context.company.postalCode ?? undefined }, asOf)
    return { vatRegime: march.quarterly ? 'quarterly' : 'monthly', filingDay: legal ?? defaultVatFilingDay(context.company.legalType, asOf), estimated: legal === null }
  }
}

async function computeYear(companyId: string, year: number, today: string, vat?: VatCalendar): Promise<OtherTaxesYear & { facts: OtherTaxesView['facts'] }> {
  const [company, fiscalYears, amounts, premiums, vehicles] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, vatRegime: true, isVatExempt: true, otherTaxFacts: true } }),
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: MAX_FISCAL_YEARS, select: { endDate: true } }),
    loadYearAmounts(companyId, year - 2, year),
    loadForeignInsurancePremiums(companyId, year),
    loadVehicles(companyId),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  // The VAT calendar dates the return of the tax on printed advertising: loaded only when expenses of 6236 call for it
  const calendar = vat ?? ((amounts.printed[year - 1] ?? 0) > 0 ? await loadDeadlineContext(companyId) : null)
  const facts = otherTaxFactsOf(company.otherTaxFacts)
  const fleetFactOf = new Map(facts.fleetVehicles.map((v) => [v.vehicleId, v]))
  const vatRegime = vehicleVatRegime(company.vatRegime, company.isVatExempt)
  const exercices = fiscalYears.flatMap((fy) => {
    try {
      return [{ endDate: day(fy.endDate), returnDueDate: liasseLegalDate(day(fy.endDate)) }]
    } catch {
      return []
    }
  })
  const view = otherTaxesYear({
    year,
    today,
    legalType: company.legalType,
    salesCentsByYear: amounts.sales,
    vatRegistered: !company.isVatExempt && company.vatRegime !== null && company.vatRegime !== 'none',
    printedAdvertisingCentsByYear: amounts.printed,
    insurancePremiums: premiums,
    insurers: facts.insurers,
    vehicles: [
      ...vehicles.map((v) => {
        const fact = fleetFactOf.get(v.id)
        return {
          id: v.id,
          category: 'tourist' as const,
          registration: v.registration,
          holding: v.holding,
          usedFrom: v.usedFrom,
          usedTo: v.usedTo,
          co2Scale: v.co2Scale,
          co2GramsPerKm: v.co2GramsPerKm,
          pollutantCategory: v.pollutantCategory,
          ...(fact ? { shortLease: fact.shortLease, ...(fact.pollutantsWithin80Percent !== undefined ? { pollutantsWithin80Percent: fact.pollutantsWithin80Percent } : {}), ...(fact.lowCarbon ? { qualification: 'low-carbon' as const } : {}) } : {}),
        }
      }),
      ...facts.fleetVans.map((van) => ({ id: `van:${van.registration}`, category: 'van' as const, registration: van.registration, holding: 'owned' as const, usedFrom: van.usedFrom, usedTo: van.usedTo, co2Scale: 'wltp', co2GramsPerKm: null, qualification: van.qualification, shortLease: van.shortLease })),
    ],
    vehicleDeclaration: (y) => vehicleTaxDeclaration(y, vatRegime),
    exercices,
    crypto: facts.crypto,
    ...(calendar ? { printedAdvertisingFiling: printedAdvertisingFilingOf(calendar) } : {}),
  })
  return { ...view, facts }
}

/**
 * The tax on printed advertising of the expenses of `expensesYear`, for the VAT return that carries it
 * (lib/vat-returns/load-vat-return.service.ts, annexes.ts printedAdvertisingYearOf, from printedAdvertisingReturnOf); null when none is due or
 * @kledg/law holds no version for that year (the Taxes diverses page says so).
 */
export async function loadPrintedAdvertisingOfYear(companyId: string, expensesYear: number): Promise<PrintedAdvertisingOfYear | null> {
  const [company, amounts] = await Promise.all([prisma.company.findUnique({ where: { id: companyId }, select: { vatRegime: true, isVatExempt: true } }), loadYearAmounts(companyId, expensesYear - 1, expensesYear)])
  if (!company) throw new NotFoundError('Société introuvable')
  const printed = printedAdvertisingOfYear({ expensesYear, salesCentsByYear: amounts.sales, printedAdvertisingCentsByYear: amounts.printed, vatRegistered: !company.isVatExempt && company.vatRegime !== null && company.vatRegime !== 'none' })
  if (printed === null || printed === 'not-applicable') return null
  return { expensesYear: printed.expensesYear, baseCents: printed.baseCents, taxCents: printed.taxCents, sources: printed.sources }
}

/** GET /api/companies/[id]/other-taxes?year=: the other taxes of a calendar year (the current one by default). */
export async function loadOtherTaxes(companyId: string, options: { year?: number; now?: Date } = {}): Promise<OtherTaxesView> {
  const today = todayParis(options.now)
  const current = Number(today.slice(0, 4))
  const year = options.year ?? current
  const view = await computeYear(companyId, year, today)
  const years: number[] = []
  for (let y = current + 1; y >= current - 4; y--) years.push(y)
  if (!years.includes(year)) years.push(year)
  return { ...view, today, years }
}

/**
 * The deadlines of the other taxes for the calendar (lib/deadlines): the year before to the year after `asOf`, keyed
 * once. `vat`: the company and settings of the calendar, which date the return of the tax on printed advertising
 * (absent: read from the calendar when the expenses call for it).
 */
export async function loadOtherTaxDeadlines(companyId: string, asOf: string, vat?: VatCalendar): Promise<OtherTaxDeadline[]> {
  const current = Number(asOf.slice(0, 4))
  const byKey = new Map<string, OtherTaxDeadline>()
  for (let y = current - 1; y <= current + 1; y++) for (const d of (await computeYear(companyId, y, asOf, vat)).deadlines) byKey.set(`${d.ruleId}:${d.key}`, d)
  return [...byKey.values()]
}

/**
 * PUT /api/companies/[id]/other-taxes: records the facts the books do not
 * hold. A list sent replaces the stored one (one row per exercice, per
 * supplier), a list left out is kept. A supplier must be one of the
 * company's. Writes an audit row (SAVE_OTHER_TAX_FACTS).
 */
export async function saveOtherTaxFacts(companyId: string, body: OtherTaxFactsBody, options: { now?: Date; year?: number } = {}): Promise<OtherTaxesView> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { otherTaxFacts: true } })
  if (!company) throw new NotFoundError('Société introuvable')
  const stored = otherTaxFactsOf(company.otherTaxFacts)
  const crypto = body.crypto ?? stored.crypto
  const insurers = body.insurers ?? stored.insurers
  const fleetVehicles = body.fleetVehicles ?? stored.fleetVehicles
  const fleetVans = body.fleetVans ?? stored.fleetVans
  if (new Set(crypto.map((c) => c.exerciceEnd)).size !== crypto.length) throw new ValidationError('Un exercice est indiqué deux fois.')
  if (new Set(insurers.map((i) => i.tiersId)).size !== insurers.length) throw new ValidationError('Un assureur est indiqué deux fois.')
  if (new Set(fleetVehicles.map((v) => v.vehicleId)).size !== fleetVehicles.length) throw new ValidationError('Un véhicule est indiqué deux fois.')
  if (new Set(fleetVans.map((v) => v.registration.toUpperCase())).size !== fleetVans.length) throw new ValidationError('Une camionnette est indiquée deux fois.')
  if (body.insurers && insurers.length > 0) {
    const own = await prisma.tiers.count({ where: { companyId, id: { in: insurers.map((i) => i.tiersId) } } })
    if (own !== insurers.length) throw new ValidationError('Assureur introuvable dans cette société.')
  }
  if (body.fleetVehicles && fleetVehicles.length > 0) {
    const own = await prisma.companyVehicle.count({ where: { companyId, id: { in: fleetVehicles.map((v) => v.vehicleId) } } })
    if (own !== fleetVehicles.length) throw new ValidationError('Véhicule introuvable dans le registre de cette société.')
  }
  const data = { crypto, insurers, fleetVehicles, fleetVans } as unknown as Prisma.InputJsonValue
  await prisma.company.update({ where: { id: companyId }, data: { otherTaxFacts: data }, select: { id: true } })
  await writeAuditLog('info', 'Other tax facts saved', { action: 'SAVE_OTHER_TAX_FACTS', companyId, metadata: { crypto: crypto.length, insurers: insurers.length, fleetVehicles: fleetVehicles.length, fleetVans: fleetVans.length } })
  return loadOtherTaxes(companyId, { year: options.year, now: options.now })
}
