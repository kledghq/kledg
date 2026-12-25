/**
 * The premises of the company and the declaration of rents DECLOYER of a
 * year of filing (docs/locaux-decloyer.md): the premises recorded, those
 * rented on 1 January with their rent (entered, or read on the rent account
 * of the books for the year before), whether the declaration is due and
 * whether anything changed, the due day (with the first return of results
 * of the year). Kledg prepares; it never files. Scoped by company, bounded.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { profitTaxationOf } from '@/lib/companies/profit-taxation'
import { firstResultsReturnFiledIn } from '@/lib/deadlines/results-return'
import { addIsoDays, calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents, toCents } from '@/lib/utils/money'
import { CGI_ANN4_121_DC, DECLOYER_FILING, OCCUPANCY_LABELS, decloyerFields, rentAccount, type Occupancy } from './law-missing'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet/generate-balance-sheet.service'
import { decloyerStatus, realEstateYear, rentOf, type DecloyerStatus, type PremisesFacts, type RealEstateCompany, type RealEstateDeadline, type RealEstatePenalty, type RealEstateYear } from './rules'
import { PROPERTY_RIGHTS, areaByUseOf, realEstateOf, type AreaByUse, type RealEstate } from './schemas'
import type { TextSource } from '@/lib/law/text-source'

const day = (value: Date) => calendarDayOf(value) as string
export const MAX_PREMISES = 200
const MAX_FISCAL_YEARS = 100
const MAX_SHAREHOLDERS = 200

export const PREMISES_SELECT = {
  id: true,
  label: true,
  street: true,
  postalCode: true,
  city: true,
  occupancy: true,
  lessorName: true,
  localId: true,
  surfaceM2: true,
  areaByUse: true,
  startOn: true,
  endOn: true,
  annualRent: true,
  rentAccountCode: true,
  note: true,
  realEstate: true,
} satisfies Prisma.PremisesSelect

type PremisesRecord = Prisma.PremisesGetPayload<{ select: typeof PREMISES_SELECT }>

export interface PremisesRow {
  id: string
  label: string
  street: string
  postalCode: string
  city: string
  occupancy: Occupancy
  occupancyLabel: string
  lessorName: string | null
  localId: string | null
  surfaceM2: number | null
  /** Area by use, m² (1447 cadre C, lines 8 to 15); null: not given. */
  areaByUse: AreaByUse | null
  startOn: string
  endOn: string | null
  annualRentCents: number | null
  rentAccountCode: string | null
  note: string | null
  /** Real-estate taxes (owned premises, dwellings, Île-de-France, avis, works); null: none. */
  realEstate: RealEstate | null
}

export interface DecloyerPremises extends PremisesRow {
  /** The rent declared: entered, or the rent booked the year before (to confirm). */
  rent: { cents: number | null; origin: 'entered' | 'books' | 'missing' }
  /** What the declaration needs and the record lacks, in French. */
  missing: string[]
}

export interface PremisesView {
  /** Year of filing: premises rented on 1 January of it. */
  year: number
  years: number[]
  corporateTax: boolean
  status: DecloyerStatus
  unchanged: boolean
  due: { date: string; extendedDate: string; exerciceEnd: string } | null
  company: { name: string; siren: string | null }
  premises: PremisesRow[]
  declared: DecloyerPremises[]
  toCheck: PremisesRow[]
  /** Rent booked in the year before the filing, by account. */
  booksRent: { account: string; label: string; amountCents: number; year: number }
  occupancies: Array<{ occupancy: Occupancy; label: string }>
  fields: string[]
  warnings: string[]
  sources: TextSource[]
  /** The real-estate taxes of the year (lib/premises/rules.ts realEstateYear). */
  realEstate: RealEstateYear
  rights: Array<(typeof PROPERTY_RIGHTS)[number]>
}

export function premisesOf(row: PremisesRecord): PremisesRow {
  const occupancy = row.occupancy as Occupancy
  return {
    id: row.id,
    label: row.label,
    street: row.street,
    postalCode: row.postalCode,
    city: row.city,
    occupancy,
    occupancyLabel: OCCUPANCY_LABELS[occupancy],
    lessorName: row.lessorName,
    localId: row.localId,
    surfaceM2: row.surfaceM2,
    areaByUse: areaByUseOf(row.areaByUse),
    startOn: day(row.startOn),
    endOn: row.endOn ? day(row.endOn) : null,
    annualRentCents: row.annualRent ? (parseCents(row.annualRent.toString()) ?? null) : null,
    rentAccountCode: row.rentAccountCode,
    note: row.note,
    realEstate: realEstateOf(row.realEstate),
  }
}

const factsOf = (p: PremisesRow): PremisesFacts => ({ id: p.id, occupancy: p.occupancy, startOn: p.startOn, endOn: p.endOn, annualRentCents: p.annualRentCents, rentAccountCode: p.rentAccountCode })

/** Charges booked in a calendar year, by class 6 account (opening and closing entries left out): the rent accounts are read from it. */
async function loadBooksRent(companyId: string, year: number): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ code: string; amount: Prisma.Decimal }>>`
    SELECT a."code", sum(l."debit" - l."credit") AS amount
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(`${year}-01-01`)} AND e."date" <= ${isoDateToUtc(`${year}-12-31`)}
      AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
      AND a."code" LIKE '6%'
    GROUP BY a."code"
    LIMIT 500
  `
  return new Map(rows.map((r) => [r.code, parseCents(r.amount.toString()) ?? 0]))
}

/** The year of filing shown by default: the year of the next return of results still to come, else the current one. */
function defaultYear(today: string, fiscalYears: Array<{ endDate: string }>): number {
  const current = Number(today.slice(0, 4))
  const filed = firstResultsReturnFiledIn(current, fiscalYears)
  return filed && filed.dueDate < today ? current + 1 : current
}

export async function loadPremises(companyId: string, options: { year?: number; now?: Date } = {}): Promise<PremisesView> {
  const today = todayParis(options.now)
  const [company, fyRows, rows] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true, legalType: true, corporateTaxRegime: true, shareholders: { take: MAX_SHAREHOLDERS, select: { type: true } } } }),
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: MAX_FISCAL_YEARS, select: { startDate: true, endDate: true } }),
    prisma.premises.findMany({ where: { companyId }, orderBy: [{ startOn: 'asc' }, { createdAt: 'asc' }], take: MAX_PREMISES, select: PREMISES_SELECT }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const fiscalYears = fyRows.map((fy) => ({ startDate: day(fy.startDate), endDate: day(fy.endDate) }))
  const year = options.year ?? defaultYear(today, fiscalYears)
  const corporateTax = profitTaxationOf({ asOf: `${year}-01-01`, legalType: company.legalType, regime: company.corporateTaxRegime, shareholders: company.shareholders }).taxation === 'IS'
  const account = rentAccount(`${year}-01-01`)
  const premises = rows.map(premisesOf)
  const books = await loadBooksRent(companyId, year - 1)
  const booksRentCents = [...books.entries()].filter(([code]) => code.startsWith(account.number)).reduce((s, [, c]) => s + c, 0)
  const result = decloyerStatus(year, premises.map(factsOf), booksRentCents)
  const declaredFacts = premises.filter((p) => result.declared.includes(p.id)).map(factsOf)
  const declared: DecloyerPremises[] = premises
    .filter((p) => result.declared.includes(p.id))
    .map((p) => {
      const rent = rentOf(factsOf(p), declaredFacts, books, account.number)
      const missing: string[] = []
      if (!p.localId) missing.push('Identifiant du local (numéro invariant)')
      if (!p.lessorName) missing.push('Nom du bailleur')
      if (rent.cents === null) missing.push('Loyer annuel hors charges et hors taxes')
      return { ...p, rent, missing }
    })
  const filed = corporateTax ? firstResultsReturnFiledIn(year, fiscalYears) : null
  const due = filed ? { date: filed.dueDate, extendedDate: addIsoDays(filed.dueDate, DECLOYER_FILING.onlineExtensionDays), exerciceEnd: filed.endDate } : null

  const warnings: string[] = []
  if (result.unchanged) warnings.push(`Rien n’a changé depuis le 1er janvier ${year - 1} : la déclaration reste à déposer cette année ; dans l’espace professionnel, reprenez les données de l’an dernier et confirmez le loyer.`)
  if (declared.some((p) => p.rent.origin === 'books')) warnings.push(`Le loyer proposé est celui comptabilisé en ${year - 1} sur le compte ${account.number} : vérifiez qu’il est hors charges et hors taxes, et qu’il reste le même en ${year}.`)
  if (declared.some((p) => p.missing.length > 0)) warnings.push('Des locaux à déclarer n’ont pas toutes les informations de la déclaration (identifiant du local, bailleur, loyer).')
  if (result.toCheck.length > 0) warnings.push('Une domiciliation n’est pas un bail de locaux : rien à déclarer, sauf si le contrat vous donne un bureau à votre seul usage.')
  if (premises.length === 0 && booksRentCents > 0) warnings.push(`Des loyers sont comptabilisés en ${year - 1} sur le compte ${account.number} mais aucun local n’est enregistré : ajoutez le local loué pour préparer la déclaration.`)
  if (!corporateTax) warnings.push('La société n’est pas à l’impôt sur les sociétés : Kledg ne date pas la déclaration des loyers.')
  else if (!due && result.status !== 'not-required') warnings.push(`Kledg ne trouve pas d’exercice dont la déclaration de résultat est due en ${year} : créez-le pour dater la déclaration.`)

  const realEstate = realEstateYear(year, premises, await realEstateCompanyOf(companyId, year, today, premises))

  const firstYear = fiscalYears[0] ? Number(fiscalYears[0].startDate.slice(0, 4)) + 1 : year
  const years: number[] = []
  for (let y = Number(today.slice(0, 4)) + 1; y >= Math.min(firstYear, year) && years.length < 30; y--) years.push(y)
  if (!years.includes(year)) years.push(year)

  return {
    year,
    years,
    corporateTax,
    status: result.status,
    unchanged: result.unchanged,
    due,
    company: { name: company.name, siren: company.siren },
    premises,
    declared,
    toCheck: premises.filter((p) => result.toCheck.includes(p.id)),
    booksRent: { account: account.number, label: account.label, amountCents: booksRentCents, year: year - 1 },
    occupancies: Object.entries(OCCUPANCY_LABELS).map(([occupancy, label]) => ({ occupancy: occupancy as Occupancy, label })),
    fields: decloyerFields(),
    warnings,
    sources: [...DECLOYER_FILING.sources, CGI_ANN4_121_DC],
    realEstate,
    rights: [...PROPERTY_RIGHTS],
  }
}

/**
 * What the real-estate taxes of `year` need of the company: the total of
 * the balance sheet of the last exercice closed before 1 January (only
 * when it owns premises then: the 3 % tax compares its buildings to its
 * assets, CGI art. 990 E, 2°) and the associés above 1 % (the 2746).
 */
async function realEstateCompanyOf(companyId: string, year: number, today: string, premises: Array<Pick<PremisesRow, 'occupancy' | 'startOn' | 'endOn' | 'realEstate'>>): Promise<RealEstateCompany> {
  const jan1 = `${year}-01-01`
  const ownsOnJan1 = premises.some((p) => p.occupancy === 'owned' && p.startOn <= jan1 && (p.endOn === null || p.endOn >= jan1))
  const salesOfGoodsPreviousYearCents = premises.some((p) => p.realEstate?.retail) ? await loadSalesOfGoods(companyId, year - 1) : null
  if (!ownsOnJan1) return { today, totalAssetsCents: null, associatesAbove1Percent: 0, salesOfGoodsPreviousYearCents }
  const [closed, shareholders] = await Promise.all([
    prisma.fiscalYear.findFirst({ where: { companyId, endDate: { lt: isoDateToUtc(jan1) } }, orderBy: { endDate: 'desc' }, select: { id: true } }),
    prisma.shareholder.count({ where: { companyId, sharePercentage: { gt: 1 } } }),
  ])
  const totalAssetsCents = closed ? (toCents((await generateBalanceSheet(companyId, closed.id, 'complete')).actifTotal) ?? null) : null
  return { today, totalAssetsCents, associatesAbove1Percent: shareholders, salesOfGoodsPreviousYearCents }
}

/**
 * The sales of goods booked in a calendar year (credit less debit of 707,
 * closing entries left out): Kledg's estimate of the retail turnover of the
 * TASCOM when the user enters none.
 */
// LAW-MISSING: which accounts make the retail turnover of the TASCOM (loi n° 72-657 art. 3: "chiffre d'affaires annuel hors taxe ... des ventes au détail"; no account in @kledg/law): provisional 707, ventes de marchandises (PCG art. 947-70)
async function loadSalesOfGoods(companyId: string, year: number): Promise<number> {
  const [row] = await prisma.$queryRaw<Array<{ amount: Prisma.Decimal | null }>>`
    SELECT sum(l."credit" - l."debit") AS amount
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND e."date" >= ${isoDateToUtc(`${year}-01-01`)} AND e."date" <= ${isoDateToUtc(`${year}-12-31`)}
      AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
      AND a."code" LIKE '707%'
  `
  return row?.amount ? Math.max(parseCents(row.amount.toString()) ?? 0, 0) : 0
}

/** The real-estate taxes of the years around `asOf` (the year before to the year after), with their deadlines and penalties. */
async function realEstateYearsAround(companyId: string, asOf: string): Promise<RealEstateYear[]> {
  const rows = await prisma.premises.findMany({ where: { companyId }, take: MAX_PREMISES, select: PREMISES_SELECT })
  const premises = rows.map(premisesOf)
  if (!premises.some((p) => p.occupancy === 'owned' || p.realEstate?.furnishedNotMainResidence || p.realEstate?.retail)) return []
  const current = Number(asOf.slice(0, 4))
  const out: RealEstateYear[] = []
  for (let y = current - 1; y <= current + 1; y++) out.push(realEstateYear(y, premises, await realEstateCompanyOf(companyId, y, asOf, premises)))
  return out
}

/** The deadlines of the real-estate taxes for the deadline calendar (lib/deadlines): one per tax, declaration or work, keyed once. */
export async function loadRealEstateDeadlines(companyId: string, asOf: string): Promise<RealEstateDeadline[]> {
  const byKey = new Map<string, RealEstateDeadline>()
  for (const y of await realEstateYearsAround(companyId, asOf)) for (const d of y.deadlines) byKey.set(`${d.ruleId}:${d.key}`, d)
  return [...byKey.values()]
}

/** The fines and surcharges that apply (the year before and the current one), for the dashboard checks: shown to the président. */
export async function loadRealEstatePenalties(companyId: string, asOf: string): Promise<RealEstatePenalty[]> {
  const byTitle = new Map<string, RealEstatePenalty>()
  for (const y of await realEstateYearsAround(companyId, asOf)) if (y.year <= Number(asOf.slice(0, 4))) for (const p of y.penalties) byTitle.set(p.title, p)
  return [...byTitle.values()]
}

/**
 * The status of the DECLOYER of each year of filing around `asOf` (the year
 * before to the year after), for the deadline calendar: one query of the
 * premises, one of the rent account.
 */
export async function loadDecloyerYears(companyId: string, asOf: string): Promise<Record<number, 'required' | 'to-check'>> {
  const current = Number(asOf.slice(0, 4))
  const account = rentAccount(asOf)
  const [rows, rents] = await Promise.all([
    prisma.premises.findMany({ where: { companyId }, take: MAX_PREMISES, select: PREMISES_SELECT }),
    prisma.$queryRaw<Array<{ year: number; amount: Prisma.Decimal }>>`
      SELECT extract(year FROM e."date")::int AS year, sum(l."debit" - l."credit") AS amount
      FROM "entry_lines" l
      JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
      JOIN "accounts" a ON a."id" = l."accountId"
      JOIN "journals" j ON j."id" = e."journalId"
      WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
        AND e."date" >= ${isoDateToUtc(`${current - 2}-01-01`)} AND e."date" <= ${isoDateToUtc(`${current}-12-31`)}
        AND j."code" NOT IN (${OPENING_JOURNAL.code}, ${CLOSING_JOURNAL.code})
        AND a."code" LIKE ${`${account.number}%`}
      GROUP BY 1
    `,
  ])
  const facts = rows.map(premisesOf).map(factsOf)
  const out: Record<number, 'required' | 'to-check'> = {}
  for (let y = current - 1; y <= current + 1; y++) {
    const booked = rents.find((r) => r.year === y - 1)
    const status = decloyerStatus(y, facts, booked ? (parseCents(booked.amount.toString()) ?? 0) : 0).status
    if (status !== 'not-required') out[y] = status
  }
  return out
}

