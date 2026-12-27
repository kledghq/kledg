/**
 * The approval of a fiscal year's accounts, as the screen, the MCP tool and
 * the document export read it: the books and the company record
 * (ApprovalContext), the details the user saved, and the pack built from
 * both (pack.ts).
 *
 * Every query is scoped by the company the route resolved; the fiscal year
 * must be the company's (404 otherwise). Read with reports:read. Names only
 * for natural persons: birth data and addresses stay on their record.
 */

import * as Pcg_1211_10 from '@kledg/law/Pcg_1211_10'
import * as Pcg_1211_12 from '@kledg/law/Pcg_1211_12'
import * as Pcg_821_2 from '@kledg/law/Pcg_821_2'
import { cents, date, money, UNIT, int, textInForce } from '@kledg/law/valeurs'
import * as Cgi_243_bis from '@kledg/law/Cgi_243_bis'
import { classDigit, isListedOn, roleAccountOn } from '@/lib/accounting/pcg-labels'
import { sumptuaryExpensesOf } from '@/lib/corporate-tax/load-corporate-tax.service'
import { eligibleToDividendAllowance } from '@/lib/dividends/law'
import { LawNotHeldError } from '@/lib/law/held'
import { parseBeneficiaries } from '@/lib/dividends/schemas'
import { ValidationError } from '@/lib/accounting/errors'
import { equityOfBalances } from '@/lib/accounting/equity-accounts'
import { prisma } from '@/lib/prisma'
import { ownedFiscalYear } from '@/lib/accounting/manage-fiscal-years.service'
import { loadYearBalances } from '@/lib/accounting/fiscal-year-closure/ledger'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import type { AllocationBalances } from '@/lib/accounting/result-allocation/compute'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet/generate-balance-sheet.service'
import { getCapitalComposition } from '@/lib/reports/capital-composition/get-capital-composition.service'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { formatAddress } from '@/lib/utils/address'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { auditorOf, buildApprovalPack, type ApprovalContext, type ApprovalPack } from './pack'
import { auditorRuleHeldFor, type AuditorView } from './auditor'
import { ApprovalDetailsSchema, emptyDetails, type ApprovalDetails } from './schemas'
import { fiscalYearMonths } from './size'
import { averageHeadcount, employeesOn, salariesBookedIn } from '@/lib/annexe/headcount'
import { SOURCES, type LegalSource } from './sources'
import { loadAnnexe } from '@/lib/annexe/get-annexe.service'
import { loadAgreementsReview } from '@/lib/registers/review-agreements.service'
import type { AgreementsReview } from '@/lib/registers/agreements'
import { loadEquityRestoration } from './equity-restoration.service'
import type { EquityRestoration } from './equity'
import { annexeTitle } from '@/lib/annexe/annexe-document'
import type { GroupAccess } from '@/lib/management-fees/access'
import { loadDelayInvoices } from '@/lib/late-payments/load-payment-delays.service'

const day = (value: Date) => calendarDayOf(value) as string
/** The postes of the chiffre d'affaires net of the income statement (PCG art. 821-2): ventes de marchandises, production vendue. */
const TURNOVER_LINES = new Set(['VentesDeMarchandises', 'ProductionVendue'])

/** Whether the balance of `code` goes to the chiffre d'affaires net (Pcg_821_2.posteDuCompte, PCG art. 821-2, commentary IR4) on `asOf`. */
export function isTurnoverAccount(code: string, asOf: string): boolean {
  if (!/^[1-9]\d*$/.test(code)) return false
  if (code.length > 18) throw new RangeError(`account must be an account number (digits, not starting with 0), got ${code}`)
  // The table names an account by its first digits ('70' every account starting with 70)
  const placement = Pcg_821_2.posteDuCompte({ dateAppreciationIn: date(asOf), debutsDuNumeroIn: Array.from({ length: code.length }, (_, k) => BigInt(code.slice(0, k + 1))) })
  if (!placement.applicable) throw new ValidationError(`Kledg ne connaît pas le modèle de compte de résultat du PCG (art. 821-2) au ${asOf.split('-').reverse().join('/')}.`)
  return placement.affectations.some((p) => TURNOVER_LINES.has(p.poste.tag))
}

interface YearRow {
  id: string
  year: number
  startDate: Date
  endDate: Date
  isClosed: boolean
}

/**
 * Balances of the year from its validated entries, without its closing
 * entry (journal CL): the result is classes 7 minus 6, and the equity
 * accounts are those before this year's allocation.
 */
async function yearFigures(companyId: string, fy: YearRow) {
  const rows = await loadYearBalances(prisma, companyId, fy.id, { excludeJournalCodes: [CLOSING_JOURNAL.code] })
  const credit = (test: (code: string) => boolean) => rows.filter((r) => test(r.code)).reduce((s, r) => s + r.creditCents - r.debitCents, 0)
  // Capitaux propres, capital (poste Capital) and écart de réévaluation (poste Ecarts de réévaluation) as the balance sheet
  // places the accounts (Pcg_821_1.posteDuCompte, PCG art. 821-1), the result of classes 6 and 7 (Pcg_1111_1.classeDeCompte) included
  const equity = equityOfBalances(rows, day(fy.endDate))
  const result = equity.incomeStatementResultCents
  // Accounts of the allocation (PCG art. 1211-10 to 1211-12, @kledg/law Pcg_1211_12.soldeDuResultat and Pcg_1211_10.reserve): 1061 legal reserve, 110 and 119
  // report à nouveau, 1062 and 1063 non-distributable reserves, 1068 free reserves, 120 and 129 the result not yet allocated
  const profitAccounts = Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: true, comptes120Et129In: true, comptes110Et119In: true })
  const lossAccounts = Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: false, comptes120Et129In: true, comptes110Et119In: true })
  const reserveOf = (nature: Pcg_1211_10.NatureDeReserve) => String(Pcg_1211_10.reserve({ reserveIn: nature }).subdivision)
  const reserves = {
    legal: reserveOf(Pcg_1211_10.NatureDeReserve.ReserveLegale(UNIT)),
    unavailable: reserveOf(Pcg_1211_10.NatureDeReserve.ReservesIndisponibles(UNIT)),
    statutory: reserveOf(Pcg_1211_10.NatureDeReserve.ReservesStatutairesOuContractuelles(UNIT)),
    other: reserveOf(Pcg_1211_10.NatureDeReserve.AutresReserves(UNIT)),
  }
  const balances: AllocationBalances = {
    resultCents: result,
    legalReserveCents: Math.max(0, credit((c) => c.startsWith(reserves.legal))),
    capitalCents: equity.capitalCents,
    retainedEarningsCents: Math.max(0, credit((c) => c.startsWith(String(profitAccounts.compteDuSoldeNonAffecte)))),
    priorLossesCents: Math.max(0, -credit((c) => c.startsWith(String(lossAccounts.compteDuSoldeNonAffecte)))),
    // L232-11 al. 3: reserves that cannot be distributed (legal, indisponibles, statutaires, écart de réévaluation) and those at the meeting's disposal
    nonDistributableReservesCents:
      [reserves.legal, reserves.unavailable, reserves.statutory].reduce((s, prefix) => s + Math.max(0, credit((c) => c.startsWith(prefix))), 0) +
      Math.max(0, equity.revaluationCents),
    freeReservesCents: Math.max(0, credit((c) => c.startsWith(reserves.other))),
  }
  // 120 / 129 carried forward and not allocated yet: the part of account 12 that is not the result of the year (PCG art. 1211-12,
  // Pcg_1211_12.resultatEnInstance). The balances are read before this year's closing entry, which would carry the result to 12.
  const ofClass = (accountClass: number) => (c: string) => classDigit(c) === accountClass
  const productsCents = credit(ofClass(7))
  const chargesCents = -credit(ofClass(6))
  const account12Cents = credit((c) => c.startsWith(String(profitAccounts.compteDuResultat)) || c.startsWith(String(lossAccounts.compteDuResultat))) + productsCents - chargesCents
  const unallocatedPreviousCents = cents(
    Pcg_1211_12.resultatEnInstance({ soldeDuCompte12In: money(account12Cents, 'account12BalanceCents'), totalDesProduitsIn: money(productsCents, 'productsCents'), totalDesChargesIn: money(chargesCents, 'chargesCents') }).resultatAnterieurEnInstance,
  )
  // Turnover (chiffre d'affaires net of L123-16 and D123-200): the accounts the income statement places on its postes
  const revenueCents = credit((c) => isTurnoverAccount(c, day(fy.endDate)))
  balances.equityCents = equity.equityCents
  const sheet = await generateBalanceSheet(companyId, fy.id, 'complete')
  return { balances, unallocatedPreviousCents, revenueCents, equityCents: equity.equityCents, totalAssetsCents: toCents(sheet.actifTotal) ?? 0, salariesBooked: salariesBookedIn(rows, day(fy.endDate)) }
}

/**
 * Hints for the management report, from the validated entries of the year
 * without its opening and closing entries: gifts booked (debits of the
 * account of the role DiversPourboiresDonsCourants, 6238 "dons courants",
 * and of 6713 "dons, libéralités" while the list of PCG art. 932-1 holds it,
 * mécénat of L232-1 II 5° bis) and stakes acquired (debits of the accounts
 * of TitresDeParticipation and AutresFormesDeParticipation, 261 and 266,
 * L233-6), from `compteDuRole` of the PCG lists of @kledg/law. Hints only:
 * the user writes the report.
 */
async function reportHints(companyId: string, fy: YearRow) {
  const rows = await loadYearBalances(prisma, companyId, fy.id, { excludeJournalCodes: [CLOSING_JOURNAL.code, OPENING_JOURNAL.code] })
  const debits = (prefixes: string[]) => rows.filter((r) => prefixes.some((p) => r.code.startsWith(p))).reduce((s, r) => s + r.debitCents, 0)
  const closing = day(fy.endDate)
  const roles = (names: Array<Parameters<typeof roleAccountOn>[0]>) => names.map((n) => roleAccountOn(n, closing)?.number).filter((n): n is string => !!n)
  const donationAccounts = [...roles(['DiversPourboiresDonsCourants']), ...(isListedOn('6713', closing) ? ['6713'] : [])]
  const participationAccounts = roles(['TitresDeParticipation', 'AutresFormesDeParticipation'])
  return { donationsCents: debits(donationAccounts), donationAccounts, participationsAcquiredCents: debits(participationAccounts), participationAccounts }
}

/** Contracts read at most for the headcounts (a small company holds a few). */
const MAX_CONTRACTS = 500

/**
 * The payroll and the share register for the commissaire aux comptes and the
 * documents de gestion prévisionnelle (pack.ts companyFacts): the average
 * headcount of the exercice and of the one before (lib/annexe/headcount.ts),
 * the employees at each closing, the companies the company holds a share of
 * (share registers of the companies the caller can read) and its holders
 * that are companies. Every query is scoped by the company or by the rows
 * that name it as holder.
 */
async function companyFactsOf(
  companyId: string,
  fy: { startDate: string; endDate: string; salariesBooked: boolean },
  previous: { startDate: string; endDate: string; salariesBooked: boolean } | null,
  holders: ReadonlyArray<{ name: string; kind: 'PHYSICAL' | 'LEGAL'; shares: number | null }>,
  totalShares: number | null,
  nextFiscalYearEnd: string | null,
): Promise<NonNullable<ApprovalContext['companyFacts']>> {
  const [contracts, held] = await Promise.all([
    prisma.employmentContract.findMany({ where: { companyId }, select: { kind: true, startDate: true, endDate: true, workingTimeShare: true }, take: MAX_CONTRACTS }),
    prisma.shareholder.findMany({ where: { companyShareholderId: companyId }, select: { sharePercentage: true, company: { select: { name: true } } }, take: 200 }),
  ])
  const spans = contracts.map((c) => ({ kind: c.kind, startDate: day(c.startDate), endDate: c.endDate ? day(c.endDate) : null, workingTimeShare: Number(c.workingTimeShare.toString()) }))
  const total = totalShares && totalShares > 0 ? totalShares : holders.reduce((s, h) => s + (h.shares ?? 0), 0)
  return {
    averageHeadcount: averageHeadcount(fy, spans, fy.salariesBooked),
    previousAverageHeadcount: previous ? averageHeadcount(previous, spans, previous.salariesBooked) : null,
    employeesAtClosing: employeesOn(fy.endDate, fy, spans, fy.salariesBooked),
    previousEmployeesAtClosing: previous ? employeesOn(previous.endDate, previous, spans, previous.salariesBooked) : null,
    holdings: held.map((h) => ({ name: h.company.name, ownershipBp: Math.round(Number(h.sharePercentage.toString()) * 100) })),
    corporateHolders: total > 0 ? holders.filter((h) => h.kind === 'LEGAL' && (h.shares ?? 0) > 0).map((h) => ({ name: h.name, ownershipBp: Math.round(((h.shares ?? 0) * 10_000) / total) })) : [],
    nextFiscalYearEnd,
  }
}

/** What the books and the company record say about the approval of `fiscalYearId`. */
async function loadApprovalContext(companyId: string, fiscalYearId: string, now?: Date): Promise<ApprovalContext & { unallocatedPreviousCents: number }> {
  const fiscalYear = await ownedFiscalYear(companyId, fiscalYearId)
  const [company, previous, following, drafts, capital] = await Promise.all([
    prisma.company.findUniqueOrThrow({
      where: { id: companyId },
      select: {
        name: true,
        siren: true,
        legalType: true,
        shareCapital: true,
        totalShares: true,
        isHolding: true,
        foundationDate: true,
        corporateTaxRegime: true,
        deadlineSettings: true,
        address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } },
        headquartersAddress: { select: { street: true, street2: true, postalCode: true, city: true, country: true } },
      },
    }),
    prisma.fiscalYear.findFirst({
      where: { companyId, endDate: { lt: fiscalYear.startDate } },
      orderBy: { endDate: 'desc' },
      select: { id: true, year: true, startDate: true, endDate: true, isClosed: true },
    }),
    // The next exercices held, for the closes of the equity deadlines (two for the restoration, two more for the capital reduction)
    prisma.fiscalYear.findMany({
      where: { companyId, endDate: { gt: fiscalYear.endDate } },
      orderBy: { endDate: 'asc' },
      take: 6,
      select: { startDate: true, endDate: true },
    }),
    prisma.accountingEntry.count({ where: { companyId, fiscalYearId: fiscalYear.id, status: 'draft' } }),
    getCapitalComposition(companyId, { fiscalYearId: fiscalYear.id }),
  ])
  const [current, hints, delayInvoices] = await Promise.all([yearFigures(companyId, fiscalYear), reportHints(companyId, fiscalYear), loadDelayInvoices(companyId, day(fiscalYear.endDate))])
  const before = previous ? await yearFigures(companyId, previous) : null
  const holders = capital.rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, shares: r.shares }))
  const companyFacts = await companyFactsOf(
    companyId,
    { startDate: day(fiscalYear.startDate), endDate: day(fiscalYear.endDate), salariesBooked: current.salariesBooked },
    previous && before ? { startDate: day(previous.startDate), endDate: day(previous.endDate), salariesBooked: before.salariesBooked } : null,
    holders,
    company.totalShares,
    following[0] ? day(following[0].endDate) : null,
  )
  const address = company.headquartersAddress ?? company.address
  return {
    today: day(todayUtc(now)),
    company: {
      name: company.name,
      siren: company.siren,
      legalType: company.legalType,
      shareCapitalCents: company.shareCapital === null ? null : toCents(company.shareCapital),
      address: address ? formatAddress({ ...address, street2: address.street2 ?? undefined }) : null,
      isHolding: company.isHolding,
      corporateTaxRegime: company.corporateTaxRegime,
      accountsFiledOnline: parseDeadlineSettings(company.deadlineSettings).accountsFiledOnline,
      foundedOn: company.foundationDate ? day(company.foundationDate) : null,
    },
    fiscalYear: { id: fiscalYear.id, year: fiscalYear.year, startDate: day(fiscalYear.startDate), endDate: day(fiscalYear.endDate), isClosed: fiscalYear.isClosed },
    followingYears: following.map((y) => ({ startDate: day(y.startDate), endDate: day(y.endDate) })),
    holders,
    totalShares: company.totalShares,
    balances: current.balances,
    figures: {
      revenueCents: current.revenueCents,
      totalAssetsCents: current.totalAssetsCents,
      previous:
        before && previous
          ? { revenueCents: before.revenueCents, totalAssetsCents: before.totalAssetsCents, months: fiscalYearMonths(day(previous.startDate), day(previous.endDate)) }
          : null,
      ...hints,
    },
    draftEntries: drafts,
    equityCents: current.equityCents,
    delayInvoices,
    companyFacts,
    unallocatedPreviousCents: current.unallocatedPreviousCents,
  }
}

/** The saved details, read leniently: a stored value that no longer validates starts again from empty. */
export function parseStoredDetails(json: unknown): ApprovalDetails {
  const parsed = ApprovalDetailsSchema.safeParse(json ?? {})
  return parsed.success ? parsed.data : emptyDetails()
}

export interface ApprovalView {
  context: ApprovalContext
  details: ApprovalDetails
  /** Answers Kledg filled from the books because none was saved: the user checks them and saves. */
  prefilled?: { priorDividends: boolean; nonDeductibleExpenses: boolean }
  saved: { updatedAt: string } | null
  pack: ApprovalPack
  /** Persons of the company, to pick the officers from (names only). */
  persons: Array<{ id: string; name: string }>
  /** Every source the pack cites, once. */
  sources: LegalSource[]
  /** SAS or SASU: the agreements with the président or the associé unique the books reveal (lib/registers/agreements.ts, C. com. L227-10). */
  agreements?: AgreementsReview
  /** This exercice closes the delay to restore the equity after an earlier one showed it below half the capital (equity.ts). */
  equityRestoration?: EquityRestoration
}

export interface ApprovalOptions {
  /** false: leave the annexe out of the documents (the annexe service reads the size category here). */
  annexe?: boolean
  /** Reads the participations of a holding for the annexe; null leaves them unread. */
  access?: GroupAccess | null
}

/**
 * The annexe as a document of the pack, with what it still misses
 * (lib/annexe): required unless the company is a micro-entreprise
 * (C. com. L123-16-1), filed with the accounts (L232-22, L232-23).
 */
async function annexeDocumentOf(companyId: string, fiscalYearId: string, pack: ApprovalPack, details: ApprovalDetails, access: GroupAccess | null): Promise<ApprovalPack['documents'][number]> {
  const category = pack.size.confirmed ?? pack.size.proposed
  const view = await loadAnnexe(companyId, fiscalYearId, {
    category,
    confirmed: pack.size.confirmed !== null,
    groupMember: details.groupMember ?? null,
    employees: details.size.employees,
    access,
  })
  // A micro company may skip the annex, C. com. L123-16-1 (Pcg_811_7.annexeMicroEntreprise, Pcg_811_8.annexeRegimeSimplifie, Pcg_811_9.annexePetiteEntreprise of @kledg/law, in loadAnnexe)
  const micro = !view.annexe.required
  return {
    id: 'annexe',
    title: annexeTitle(view.annexe),
    required: !micro,
    reason: micro
      ? "Une micro-entreprise peut ne pas établir d'annexe ; elle mentionne à la suite du bilan ses engagements et les avances à ses dirigeants (page Annexe)."
      : `Partie des comptes annuels, déposée avec eux : ${view.annexe.listLabel.toLowerCase()} (page Annexe).`,
    sources: micro ? [SOURCES.L123_16_1] : [SOURCES.L123_16],
    missing: view.annexe.missing.map((m) => m.label),
  }
}

/**
 * Answers of the approval the books give when the user saved none:
 * - the dividends of the three previous exercices (CGI art. 243 bis,
 *   `Cgi_243_bis.rappelDividendes` reads how many): the distributions recorded in
 *   Kledg for each of them (lib/dividends), the part eligible to the 40 %
 *   allowance being the gross paid to natural persons domiciled in France
 *   (CGI art. 158, 3, 2°). Only when Kledg holds every one of those
 *   exercices, or the company was founded within them, and the company has
 *   a single category of shares;
 * - the expenses of CGI art. 39, 4 the associés approve (art. 223 quater):
 *   the amount of the impôt sur les sociétés worksheet of the year (vehicle
 *   depreciation above the cap, sumptuary lines typed there).
 */
async function prefillFromBooks(companyId: string, context: ApprovalContext, details: ApprovalDetails, now?: Date): Promise<{ details: ApprovalDetails; prefilled: NonNullable<ApprovalView['prefilled']> }> {
  const prefilled = { priorDividends: false, nonDeductibleExpenses: false }
  const next = { ...details }
  const subjectToCorporateTax = context.company.corporateTaxRegime !== null
  if (next.nonDeductibleExpensesCents == null && subjectToCorporateTax) {
    const amount = await sumptuaryExpensesOf(companyId, context.fiscalYear.id, now)
    if (amount !== null) {
      next.nonDeductibleExpensesCents = amount
      prefilled.nonDeductibleExpenses = true
    }
  }
  const recallDay = context.fiscalYear.endDate
  const recall = textInForce(Cgi_243_bis, recallDay) ? Cgi_243_bis.rappelDividendes({ dateAppreciationIn: date(recallDay), dividendesDistribuesIn: money(0), revenusEligiblesIn: money(0) }) : null
  if (next.priorDividends == null && recall && next.shareCategories.length <= 1) {
    const years = Array.from({ length: int(recall.exercicesARappeler) }, (_, i) => context.fiscalYear.year - 1 - i)
    const held = await prisma.fiscalYear.findMany({ where: { companyId, year: { in: years } }, select: { id: true, year: true, startDate: true, endDate: true } })
    const earliest = held.reduce<Date | null>((min, y) => (min === null || y.startDate < min ? y.startDate : min), null)
    const founded = context.company.foundedOn ?? null
    const complete = held.length === years.length || (held.length > 0 && founded !== null && earliest !== null && day(earliest) <= founded)
    if (complete) {
      const distributions = await prisma.dividendDistribution.findMany({ where: { companyId, fiscalYearId: { in: held.map((y) => y.id) } }, select: { fiscalYearId: true, beneficiaries: true }, take: 50 })
      const yearOf = new Map(held.map((y) => [y.id, y.year]))
      const endOf = new Map(held.map((y) => [y.year, day(y.endDate)]))
      // The eligible part on the closing day of the exercice; unknown (asked) before the first version of art. 158 held
      const eligibleOf = (list: ReturnType<typeof parseBeneficiaries>, year: number): number | null => {
        try {
          return list.filter((b) => eligibleToDividendAllowance(b, endOf.get(year) ?? `${year}-12-31`)).reduce((s, b) => s + b.grossCents, 0)
        } catch (error) {
          if (error instanceof LawNotHeldError) return null
          throw error
        }
      }
      next.priorDividends = years.map((year) => {
        const ofYear = distributions.filter((d) => yearOf.get(d.fiscalYearId) === year).flatMap((d) => parseBeneficiaries(d.beneficiaries))
        const amountCents = ofYear.reduce((s, b) => s + b.grossCents, 0)
        return { year, amountCents, eligibleCents: amountCents > 0 ? eligibleOf(ofYear, year) : null, byCategory: [] }
      })
      prefilled.priorDividends = true
    }
  }
  return { details: next, prefilled }
}

/**
 * The pack of an exercice alone (no annexe, no review of the agreements):
 * what the company checks read of the commissaire aux comptes and the
 * documents de gestion prévisionnelle.
 */
/**
 * The commissaire aux comptes of `fiscalYearId` alone (pack.ts auditorOf),
 * for the company checks of the dashboard: the figures, the payroll and the
 * registers it is read on, without the rest of the approval pack (documents,
 * report hints, payment delays). Same answer as `loadApprovalPack(...).auditor`
 * (GAPS 231). Null for a form whose rule Kledg does not hold, before any
 * figure is read.
 */
export async function loadAuditorObligation(companyId: string, fiscalYearId: string): Promise<AuditorView | null> {
  const fiscalYear = await ownedFiscalYear(companyId, fiscalYearId)
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { legalType: true, totalShares: true } })
  if (!auditorRuleHeldFor(company.legalType)) return null
  const [previous, following, capital, row] = await Promise.all([
    prisma.fiscalYear.findFirst({ where: { companyId, endDate: { lt: fiscalYear.startDate } }, orderBy: { endDate: 'desc' }, select: { id: true, year: true, startDate: true, endDate: true, isClosed: true } }),
    prisma.fiscalYear.findFirst({ where: { companyId, endDate: { gt: fiscalYear.endDate } }, orderBy: { endDate: 'asc' }, select: { endDate: true } }),
    getCapitalComposition(companyId, { fiscalYearId: fiscalYear.id }),
    prisma.accountsApproval.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: fiscalYear.id, companyId } }, select: { details: true } }),
  ])
  const [current, before] = await Promise.all([yearFigures(companyId, fiscalYear), previous ? yearFigures(companyId, previous) : null])
  const holders = capital.rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, shares: r.shares }))
  const companyFacts = await companyFactsOf(
    companyId,
    { startDate: day(fiscalYear.startDate), endDate: day(fiscalYear.endDate), salariesBooked: current.salariesBooked },
    previous && before ? { startDate: day(previous.startDate), endDate: day(previous.endDate), salariesBooked: before.salariesBooked } : null,
    holders,
    company.totalShares,
    following ? day(following.endDate) : null,
  )
  return auditorOf(
    {
      company: { legalType: company.legalType },
      fiscalYear: { startDate: day(fiscalYear.startDate), endDate: day(fiscalYear.endDate) },
      figures: { revenueCents: current.revenueCents, totalAssetsCents: current.totalAssetsCents, previous: before ? { revenueCents: before.revenueCents, totalAssetsCents: before.totalAssetsCents } : null },
      companyFacts,
    },
    parseStoredDetails(row?.details),
  )
}

export async function loadApprovalPack(companyId: string, fiscalYearId: string, now?: Date): Promise<ApprovalPack> {
  const context = await loadApprovalContext(companyId, fiscalYearId, now)
  const row = await prisma.accountsApproval.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: context.fiscalYear.id, companyId } }, select: { details: true } })
  return buildApprovalPack(context, parseStoredDetails(row?.details))
}

export async function getApproval(companyId: string, fiscalYearId: string, now?: Date, options: ApprovalOptions = {}): Promise<ApprovalView> {
  const context = await loadApprovalContext(companyId, fiscalYearId, now)
  const [row, persons] = await Promise.all([
    prisma.accountsApproval.findUnique({
      where: { fiscalYearId_companyId: { fiscalYearId: context.fiscalYear.id, companyId } },
      select: { details: true, updatedAt: true },
    }),
    prisma.person.findMany({
      where: { companyId },
      orderBy: [{ name: 'asc' }, { firstName: 'asc' }],
      take: 200,
      select: { id: true, firstName: true, name: true, usualName: true },
    }),
  ])
  const { details, prefilled } = await prefillFromBooks(companyId, context, parseStoredDetails(row?.details), now)
  const pack = buildApprovalPack(context, details)
  if (options.annexe !== false && pack.regime) {
    const annexe = await annexeDocumentOf(companyId, context.fiscalYear.id, pack, details, options.access ?? null)
    const at = pack.documents.findIndex((d) => d.id === 'filing-checklist')
    pack.documents.splice(at < 0 ? pack.documents.length : at, 0, annexe)
  }
  // The agreements of an SAS the books reveal (C. com. L227-10, L227-12): each one not mentioned in the register is said
  let agreements: AgreementsReview | undefined
  if (pack.regime?.regulatedAgreements?.article === 'L. 227-10') {
    agreements = await loadAgreementsReview(companyId, context.fiscalYear.id, { now })
    const uncovered = agreements.candidates.filter((c) => c.coveredBy === null)
    if (agreements.forbiddenLoan) pack.warnings.unshift(agreements.notes[agreements.notes.length - 1])
    if (uncovered.length > 0) {
      pack.warnings.push(
        `Conventions avec ${agreements.mentionInRegister ? 'le président ou l’associé unique' : 'le président ou un associé'} relevées dans les comptes et absentes du registre des décisions : ${uncovered.map((c) => `${c.label.toLowerCase()} (${c.counterparty})`).join(', ')}. ${agreements.mentionInRegister ? 'Mentionnez-les au registre (C. com., art. L227-10)' : 'Elles relèvent du rapport sur les conventions (C. com., art. L227-10)'}, sauf opérations courantes conclues à des conditions normales (art. L227-11).`,
      )
    }
  }
  // The close by which the equity had to be restored (C. com. L225-248, L223-42): is it?
  const equityRestoration = pack.regime
    ? await loadEquityRestoration(companyId, context.fiscalYear, { equityCents: context.equityCents, capitalCents: context.company.shareCapitalCents ?? (context.balances.capitalCents > 0 ? context.balances.capitalCents : null) })
    : null
  if (equityRestoration && !equityRestoration.restored) pack.warnings.unshift(equityRestoration.message)
  if (context.unallocatedPreviousCents !== 0) {
    pack.warnings.unshift(
      "Le résultat de l'exercice précédent n'est pas encore affecté (comptes 120 ou 129 reportés à nouveau) : affectez-le d'abord depuis la page Exercices, les réserves et le report à nouveau en dépendent.",
    )
  }
  const plainContext: ApprovalContext = {
    today: context.today,
    company: context.company,
    fiscalYear: context.fiscalYear,
    followingYears: context.followingYears,
    holders: context.holders,
    totalShares: context.totalShares,
    balances: context.balances,
    figures: context.figures,
    draftEntries: context.draftEntries,
    equityCents: context.equityCents,
    companyFacts: context.companyFacts,
  }
  const seen = new Set<string>()
  const sources = [...pack.deadlines.sources, ...pack.managementReport.sources, ...pack.documents.flatMap((d) => d.sources), ...(pack.auditor?.sources ?? []), ...(pack.provisionalDocuments?.sources ?? []), ...(pack.managementReport.disclosure?.sources ?? [])].filter((s) => {
    if (seen.has(s.label)) return false
    seen.add(s.label)
    return true
  })
  return {
    context: plainContext,
    details,
    prefilled,
    saved: row ? { updatedAt: row.updatedAt.toISOString() } : null,
    pack,
    persons: persons.map((p) => ({ id: p.id, name: `${p.firstName} ${p.usualName || p.name}`.trim() })),
    sources,
    ...(agreements ? { agreements } : {}),
    ...(equityRestoration ? { equityRestoration } : {}),
  }
}
