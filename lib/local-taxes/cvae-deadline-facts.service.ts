/**
 * What the books say of the CVAE of each year, for the deadline calendar
 * (lib/deadlines/engine.ts): whether the 1330-CVAE is due (turnover above
 * the threshold of CGI art. 1586 ter, `Cgi_1586_ter.assujettissement`), whether a CVAE is
 * due and so a 1329-DEF (`computeCvae`: art. 1586 quater and septies), and
 * whether the instalments of 15 June and 15 September are due (the CVAE of
 * the year before above the threshold of art. 1679 septies,
 * `Cgi_1679_septies.acomptesCvae`). A fact the books cannot settle yet (no fiscal year
 * closed in the year, or one still running whose figures do not reach the
 * threshold) is null: the calendar then follows the setting of the company.
 *
 * Cheap for most companies: one query of the turnover by fiscal year; the
 * value added (statement accounts) is read only for the years whose
 * turnover exceeds the nil rate of art. 1586 quater. Scoped by company.
 */

import * as Cgi_1586_quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi_1586_ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import { date, decimalOf, money, textInForce } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import { parseCents } from '@/lib/utils/money'
import { computeCvae, cvaeYearStatus } from './cvae'
import { cvaePeriodOf, cvaeTurnoverFullYear, type CvaePeriod, type PeriodFiscalYear } from './period'
import { sumValueAdded, valueAddedFromBooks } from './value-added'

export interface CvaeYearFacts {
  /** 1330-CVAE due (CGI art. 1586 ter). */
  declaration: boolean | null
  /** A CVAE is due for the year: the 1329-DEF liquidates it. */
  liquidation: boolean | null
  /** The instalments of the year are due (CVAE of the year before above the threshold). */
  instalments: boolean | null
}

const YEARS_BACK = 6
const YEARS_AHEAD = 1
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const cents = (value: { toString(): string } | null): number => (value === null ? 0 : (parseCents(value.toString()) ?? 0))

interface Figures {
  period: CvaePeriod
  turnoverCents: number
  turnoverAnnualCents: number
}

/** The CVAE of a year computed from the books, with the adjustments and boxes the user entered; null without figures. */
type CvaeOf = (year: number) => Promise<{ cvaeCents: number; estimate: boolean } | null>

/**
 * Whether a turnover of twelve months puts the company under the CVAE of `year` (CGI art. 1586 ter) and whether its
 * rate is nil (art. 1586 quater, the rate rounded to the hundredth may be 0); null without a version of art. 1586 ter.
 */
function liabilityOf(year: number, turnoverAnnualCents: number): { liable: boolean; nilRate: boolean } | null {
  const asOf = `${year}-01-01`
  if (!textInForce(Cgi_1586_ter, asOf)) return null
  const d = date(asOf)
  const liable = Cgi_1586_ter.assujettissement({ dateAppreciationIn: d, chiffreAffairesIn: money(turnoverAnnualCents, 'turnoverCents') }).soumise
  const nilRate = textInForce(Cgi_1586_quater, asOf) !== null && decimalOf(Cgi_1586_quater.tauxCvae({ dateAppreciationIn: d, chiffreAffairesIn: money(turnoverAnnualCents, 'turnoverCents') }).taux) === 0
  return { liable, nilRate }
}

/** Pure: the facts of `year` from its figures, its liability and the CVAE of it and of the year before. */
export async function cvaeFactsOf(year: number, figuresOf: (year: number) => Figures | null, cvaeOf: CvaeOf): Promise<CvaeYearFacts> {
  const unknown: CvaeYearFacts = { declaration: null, liquidation: null, instalments: null }
  if (cvaeYearStatus(year) !== 'in-force') return { declaration: false, liquidation: false, instalments: false }
  const figures = figuresOf(year)
  const previous = cvaeYearStatus(year - 1) === 'in-force' ? await cvaeOf(year - 1) : null
  const instalmentsHeld = previous && !previous.estimate && textInForce(Cgi_1679_septies, `${year}-01-01`)
  const instalments = instalmentsHeld ? Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: date(`${year}-01-01`), cotisationAnneePrecedenteIn: money(previous.cvaeCents, 'previousYearCvaeCents'), cotisationDeReferenceIn: money(0) }).acomptesDus : null
  if (!figures) return { ...unknown, instalments }
  const liability = liabilityOf(year, figures.turnoverAnnualCents)
  if (!liability) return { ...unknown, instalments }
  const estimate = figures.period.estimate
  // A year still running settles a "yes" (the threshold already passed), never a "no"
  const settled = (value: boolean) => (value || !estimate ? value : null)
  const cvaeDue = !liability.liable || liability.nilRate ? false : ((await cvaeOf(year))?.cvaeCents ?? 0) > 0
  // Instalments paid are liquidated on the 1329-DEF even when no CVAE turns out due (the excess is refunded)
  return { declaration: settled(liability.liable), liquidation: instalments === true ? true : settled(cvaeDue), instalments }
}

/** The CVAE facts of the years around `today` (lib/deadlines/load-deadlines.service.ts). */
export async function loadCvaeDeadlineFacts(companyId: string, fiscalYears: readonly PeriodFiscalYear[], today: string): Promise<Record<number, CvaeYearFacts>> {
  if (fiscalYears.length === 0) return {}
  const current = Number(today.slice(0, 4))
  const [turnovers, rows] = await Promise.all([
    prisma.$queryRaw<Array<{ fiscalYearId: string; cents: bigint | null }>>`
      SELECT e."fiscalYearId" AS "fiscalYearId", round(sum(l."credit" - l."debit") * 100)::bigint AS cents
      FROM "entry_lines" l
      JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
      JOIN "journals" j ON j."id" = e."journalId"
      JOIN "accounts" a ON a."id" = l."accountId"
      WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND a."code" LIKE '70%' AND j."code" NOT IN ('AN', 'CL')
      GROUP BY 1
    `,
    prisma.localTaxYear.findMany({
      where: { companyId, year: { gte: current - YEARS_BACK - 1, lte: current + YEARS_AHEAD } },
      select: { year: true, cvaeAdjustments: true, cvaeNoValueAddedCap: true, cvaeExemptions: true, cvaeReduction: true, cvaeAdditionalTaxExempt: true },
      take: 20,
    }),
  ])
  const turnoverOf = new Map(turnovers.map((t) => [t.fiscalYearId, Number(t.cents ?? 0)]))
  const figuresOf = (year: number): Figures | null => {
    const period = cvaePeriodOf(year, fiscalYears, today)
    if (!period) return null
    // Books with no revenue entry in the period say nothing (books kept elsewhere): the settings decide
    if (!period.fiscalYears.some((fy) => turnoverOf.has(fy.id))) return null
    const turnoverCents = period.fiscalYears.reduce((sum, fy) => sum + (turnoverOf.get(fy.id) ?? 0), 0)
    return { period, turnoverCents, turnoverAnnualCents: cvaeTurnoverFullYear(year, turnoverCents, period) }
  }
  const memo = new Map<number, Promise<{ cvaeCents: number; estimate: boolean } | null>>()
  const cvaeOf: CvaeOf = (year) => {
    const known = memo.get(year)
    if (known) return known
    const computed = (async () => {
      const figures = figuresOf(year)
      if (!figures) return null
      const row = rows.find((r) => r.year === year)
      const adjustments = Array.isArray(row?.cvaeAdjustments) ? (row.cvaeAdjustments as Array<{ amountCents?: unknown }>).reduce((sum, a) => sum + (typeof a?.amountCents === 'number' ? a.amountCents : 0), 0) : 0
      const liable = liabilityOf(year, figures.turnoverAnnualCents)
      // Under the threshold or at the nil rate no CVAE is due: the value added is not read
      if (!liable || !liable.liable || liable.nilRate) return { cvaeCents: 0, estimate: figures.period.estimate }
      const parts = await Promise.all(figures.period.fiscalYears.map(async (fy) => valueAddedFromBooks(await loadStatementAccounts(companyId, { id: fy.id, startDate: utc(fy.startDate), endDate: utc(fy.endDate) }), Number(fy.endDate.slice(0, 4)))))
      const books = sumValueAdded(parts)
      const computation = computeCvae({
        year,
        turnoverCents: books.turnoverCents,
        turnoverAnnualCents: figures.turnoverAnnualCents,
        valueAddedCents: books.valueAddedCents + adjustments,
        noValueAddedCap: row?.cvaeNoValueAddedCap ?? false,
        exemptionsCents: row ? cents(row.cvaeExemptions) : 0,
        reductionCents: row ? cents(row.cvaeReduction) : 0,
        additionalTaxExempt: row?.cvaeAdditionalTaxExempt ?? false,
      })
      return { cvaeCents: computation.cvaeCents, estimate: figures.period.estimate }
    })()
    memo.set(year, computed)
    return computed
  }
  const facts: Record<number, CvaeYearFacts> = {}
  for (let year = current - YEARS_BACK; year <= current + YEARS_AHEAD; year++) facts[year] = await cvaeFactsOf(year, figuresOf, cvaeOf)
  return facts
}
