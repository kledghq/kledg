/**
 * The declaration of fees (DAS2) of a calendar year (docs/das2.md): the
 * amounts paid to each beneficiary from the validated entries (rules.ts),
 * its identity from the tiers record (name, SIRET or SIREN, address) and
 * what the user entered (profession, left out), the columns of the form of
 * the year (colonnesDeLEtat), the amount of each zone (montantADeclarer),
 * whether each beneficiary is listed (sommesAIndiquer, else
 * Cgi_240.seuilDoctrinal) and the due day (Cgi_240.declarationHonoraires: with the return of
 * results for a company at IS). Kledg prepares; it never files. Every
 * query is scoped by the company the route resolved, and bounded.
 */

import * as Cgi_240 from '@kledg/law/Cgi_240'
import * as Cgi_1736 from '@kledg/law/Cgi_1736'
import * as Cgi_1738 from '@kledg/law/Cgi_1738'
import { cents as centsOf, date, integer, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { bpOf } from '@/lib/law/numbers'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { profitTaxationOf } from '@/lib/companies/profit-taxation'
import { liasseLegalDate, secondBusinessDayAfterMayFirst } from '@/lib/deadlines/engine'
import { addIsoDays, calendarDayOf, isoDateToUtc, endOfDay } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import * as Das2_etat from '@kledg/law/Das2_etat'
import { CGI_240, CGI_241, CGI_ANN3_47, BOI_DAS2, FEE_NATURES, das2Form, feeColumns, feesAccounts, feesAllowanceAccounts, onlineFormLimit, type FeeColumn, type FeesAccount } from './law-missing'
import { feesPaid, type BeneficiaryAmounts, type FeesEntry, type NatureAmounts, type UnidentifiedFee } from './rules'
import { LawNotHeldError } from '@/lib/law/held'

const day = (value: Date) => calendarDayOf(value) as string
/** Entries of the window read at most (two to three years of invoices and payments of the fee suppliers). */
export const MAX_FEES_ENTRIES = 20_000
const MAX_FISCAL_YEARS = 100
const MAX_SHAREHOLDERS = 200
const MAX_TIERS = 2_000

export interface FeesTiers {
  id: string
  name: string
  siret: string | null
  siren: string | null
  address: string | null
  profession: string | null
  excluded: boolean
  note: string | null
}

export interface FeesReturnBeneficiary extends BeneficiaryAmounts {
  name: string
  /** The tiers record of the auxiliary account; null when there is none (the identity is then missing). */
  tiers: FeesTiers | null
  /** Above the threshold of the year (sommesAIndiquer, else feesReturnThreshold). */
  aboveThreshold: boolean
  /** Above the threshold and not left out: on the declaration. */
  declared: boolean
  /** What the declaration needs and the records lack, in French. */
  missing: string[]
}

export interface FeesReturnView {
  year: number
  /** Calendar years the page offers, most recent first. */
  years: number[]
  corporateTax: boolean
  threshold: { amountCents: number; sources: TextSource[] } | null
  /** Due day: with the return of results for a company at IS, else the second working day after 1 May; 15 more days online. */
  due: { date: string; extendedDate: string; withResultsReturn: boolean; sources: TextSource[] } | null
  beneficiaries: FeesReturnBeneficiary[]
  /** Totals of the beneficiaries declared, by category. */
  totals: NatureAmounts & { all: number }
  declaredCount: number
  unidentified: UnidentifiedFee[]
  /** The columns of the form of the year Kledg fills (colonnesDeLEtat): `heldMillesime` differs from `year` when @kledg/law holds no form for it. */
  natures: FeeColumn[]
  heldMillesime: number
  accounts: FeesAccount[]
  allowanceAccounts: Array<{ number: string; label: string }>
  onlineFormLimit: number
  fines: { paperPerBeneficiaryCents: number | null; undeclaredRateBp: number | null; sources: TextSource[] }
  truncated: boolean
  warnings: string[]
  sources: TextSource[]
}

type AddressRow = { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
export const addressText = (a: AddressRow) => (a ? [a.street, a.street2, `${a.postalCode} ${a.city}`, a.country === 'FR' ? null : a.country].filter(Boolean).join(', ') : null)

/** First day of the window: the start of the exercice holding 1 January of the year before, else of the first one after it. */
function windowStartOf(year: number, fiscalYears: Array<{ startDate: string; endDate: string }>): string {
  const anchor = `${year - 1}-01-01`
  const holding = fiscalYears.find((fy) => fy.startDate <= anchor && fy.endDate >= anchor)
  if (holding) return holding.startDate
  return fiscalYears.find((fy) => fy.startDate > anchor)?.startDate ?? anchor
}

/** The due day of the DAS2 of `year` (CGI art. 240, 1, Cgi_240.declarationHonoraires): with the results return of the exercice that covers it at IS. */
function dueOf(year: number, corporateTax: boolean, fiscalYears: Array<{ endDate: string }>): FeesReturnView['due'] {
  let resultsReturnDue = secondBusinessDayAfterMayFirst(year + 1)
  let withResultsReturn = false
  if (corporateTax) {
    // An exercice closed on 31 December of the year, else the first one closed in the next year (BOI § 400)
    const fy = fiscalYears.find((f) => f.endDate === `${year}-12-31`) ?? fiscalYears.find((f) => f.endDate.startsWith(`${year + 1}-`))
    if (fy) {
      try {
        resultsReturnDue = liasseLegalDate(fy.endDate)
        withResultsReturn = true
      } catch (error) {
        // No rule of CGI art. 223, 1 for this closing: the second working day after 1 May
        if (!(error instanceof LawNotHeldError)) throw error
      }
    }
  }
  if (!textInForce(Cgi_240, resultsReturnDue)) return null
  const law = Cgi_240.declarationHonoraires({ dateAppreciationIn: date(resultsReturnDue), millesimeIn: integer(year, 'year'), dateLimiteDeclarationDeResultatsIn: date(resultsReturnDue) })
  const due = isoDate(law.dateLimiteParDerogation)
  return { date: due, extendedDate: addIsoDays(due, 15), withResultsReturn, sources: textSources(resultsReturnDue, [['CGI, art. 240, 1', Cgi_240]]) }
}

async function loadEntries(companyId: string, windowStart: string, year: number, roots: string[]): Promise<{ entries: FeesEntry[]; truncated: boolean }> {
  const dateRange = { gte: isoDateToUtc(windowStart), lte: endOfDay(isoDateToUtc(`${year}-12-31`)) }
  const validated = { companyId, status: 'validated', date: dateRange }
  // Entries with a fee line, then the suppliers they bill, then every entry of those suppliers
  const feeLines = await prisma.entryLine.findMany({
    where: { accountingEntry: validated, OR: roots.map((r) => ({ account: { code: { startsWith: r } } })) },
    select: { accountingEntryId: true },
    take: MAX_FEES_ENTRIES,
  })
  const feeEntryIds = [...new Set(feeLines.map((l) => l.accountingEntryId))]
  if (feeEntryIds.length === 0) return { entries: [], truncated: false }
  const supplierLines = await prisma.entryLine.findMany({
    where: { accountingEntryId: { in: feeEntryIds }, account: { code: { startsWith: '401' } }, auxiliaryAccountNumber: { not: null } },
    select: { auxiliaryAccountNumber: true },
    take: MAX_FEES_ENTRIES,
  })
  const auxiliaries = [...new Set(supplierLines.flatMap((l) => (l.auxiliaryAccountNumber?.trim() ? [l.auxiliaryAccountNumber] : [])))] as string[]
  const otherLines = auxiliaries.length
    ? await prisma.entryLine.findMany({
        where: { accountingEntry: validated, account: { code: { startsWith: '401' } }, auxiliaryAccountNumber: { in: auxiliaries } },
        select: { accountingEntryId: true },
        take: MAX_FEES_ENTRIES,
      })
    : []
  const ids = [...new Set([...feeEntryIds, ...otherLines.map((l) => l.accountingEntryId)])].slice(0, MAX_FEES_ENTRIES)
  const rows = await prisma.accountingEntry.findMany({
    where: { id: { in: ids }, companyId },
    take: MAX_FEES_ENTRIES,
    select: {
      id: true,
      date: true,
      fiscalYearId: true,
      description: true,
      journal: { select: { code: true } },
      lines: { select: { debit: true, credit: true, auxiliaryAccountNumber: true, auxiliaryAccountLabel: true, letteringCode: true, account: { select: { code: true } } } },
    },
  })
  const truncated = feeLines.length >= MAX_FEES_ENTRIES || otherLines.length >= MAX_FEES_ENTRIES
  return {
    truncated,
    entries: rows.map((e) => ({
      id: e.id,
      date: day(e.date),
      fiscalYearId: e.fiscalYearId,
      opening: e.journal.code === OPENING_JOURNAL.code,
      description: e.description,
      lines: e.lines.map((l) => ({
        accountCode: l.account.code,
        auxiliary: l.auxiliaryAccountNumber,
        auxiliaryLabel: l.auxiliaryAccountLabel,
        debitCents: parseCents(l.debit.toString()) ?? 0,
        creditCents: parseCents(l.credit.toString()) ?? 0,
        letteringCode: l.letteringCode,
      })),
    })),
  }
}

/** What the declaration needs of a beneficiary (BOI-BIC-DECLA-30-70-20 § 380: name, profession, address) and the records lack. */
function missingOf(tiers: FeesTiers | null): string[] {
  if (!tiers) return ['Aucune fiche tiers pour ce compte auxiliaire : créez le fournisseur pour son identité (nom, SIRET, adresse).']
  const missing: string[] = []
  if (!tiers.address) missing.push('Adresse du bénéficiaire')
  if (!tiers.siret) missing.push('SIRET du bénéficiaire (s’il en a un)')
  if (!tiers.profession) missing.push('Profession ou qualité du bénéficiaire')
  return missing
}

export async function loadFeesReturn(companyId: string, options: { year?: number; now?: Date } = {}): Promise<FeesReturnView> {
  const today = todayParis(options.now)
  const year = options.year ?? Number(today.slice(0, 4)) - 1
  const [company, fyRows] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, corporateTaxRegime: true, shareholders: { take: MAX_SHAREHOLDERS, select: { type: true } } } }),
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: MAX_FISCAL_YEARS, select: { startDate: true, endDate: true } }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const fiscalYears = fyRows.map((fy) => ({ startDate: day(fy.startDate), endDate: day(fy.endDate) }))
  const corporateTax = profitTaxationOf({ asOf: `${year}-12-31`, legalType: company.legalType, regime: company.corporateTaxRegime, shareholders: company.shareholders }).taxation === 'IS'

  const asOf = `${year}-12-31`
  const accounts = feesAccounts(asOf)
  const allowanceAccounts = feesAllowanceAccounts(asOf)
  const windowStart = windowStartOf(year, fiscalYears)
  const { entries, truncated } = await loadEntries(companyId, windowStart, year, accounts.map((a) => a.number))
  const paid = feesPaid({ year, windowStart, entries, accounts, allowanceRoots: allowanceAccounts.map((a) => a.number) })

  const auxiliaries = paid.beneficiaries.map((b) => b.auxiliary)
  const tiersRows = auxiliaries.length
    ? await prisma.tiers.findMany({
        where: { companyId, auxiliaryAccountNumber: { in: auxiliaries } },
        take: MAX_TIERS,
        select: {
          id: true,
          name: true,
          siret: true,
          siren: true,
          auxiliaryAccountNumber: true,
          address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } },
          feesReturnBeneficiaries: { where: { companyId }, take: 1, select: { profession: true, excluded: true, note: true } },
        },
      })
    : []
  const tiersByAux = new Map(
    tiersRows.map((t) => {
      const saved = t.feesReturnBeneficiaries[0]
      const tiers: FeesTiers = { id: t.id, name: t.name, siret: t.siret, siren: t.siren, address: addressText(t.address), profession: saved?.profession ?? null, excluded: saved?.excluded ?? false, note: saved?.note ?? null }
      return [t.auxiliaryAccountNumber, tiers]
    }),
  )

  // Listed on the form of the year (sommesAIndiquer); for a year whose form @kledg/law does not hold, the doctrine by year of payment (Cgi_240.seuilDoctrinal, BOI-BIC-DECLA-30-70-20, § 140)
  const das2 = das2Form(year)
  const listedOn = (cents: number): { applicable: boolean; listed: boolean; thresholdCents: number; sources: TextSource[] } => {
    if (das2) {
      const r = Das2_etat.sommesAIndiquer({ millesimeIn: integer(year), sommesDeLAnneeIn: money(cents, 'yearCents') })
      return { applicable: true, listed: r.aIndiquer, thresholdCents: centsOf(r.seuil), sources: [das2.source] }
    }
    const doctrine = Cgi_240.seuilDoctrinal({ anneeDeVersementIn: integer(year, 'year'), sommesVerseesIn: money(cents, 'paidCents') })
    return { applicable: true, listed: doctrine.aDeclarer, thresholdCents: centsOf(doctrine.seuil), sources: [BOI_DAS2('§ 140 (doctrine)')] }
  }
  // The amount of each zone: paid in the year, VAT included, less a withholding Kledg does not read (montantADeclarer)
  const zoneOf = (cents: number) => (das2 ? centsOf(Das2_etat.montantADeclarer({ millesimeIn: integer(year), sommesToutesTaxesComprisesIn: money(cents, 'taxIncludedCents'), retenueALaSourceIn: money(0) }).montant) : cents)
  const thresholdLaw = listedOn(0)
  const beneficiaries: FeesReturnBeneficiary[] = paid.beneficiaries.map((b) => {
    const tiers = tiersByAux.get(b.auxiliary) ?? null
    const amounts = Object.fromEntries(FEE_NATURES.map((n) => [n, zoneOf(b.amounts[n])])) as NatureAmounts
    const totalCents = FEE_NATURES.reduce((sum, n) => sum + amounts[n], 0)
    const aboveThreshold = listedOn(totalCents).listed
    return { ...b, amounts, totalCents, name: tiers?.name ?? b.lineLabel ?? b.auxiliary, tiers, aboveThreshold, declared: aboveThreshold && !tiers?.excluded, missing: missingOf(tiers) }
  })
  const declared = beneficiaries.filter((b) => b.declared)
  const totals = Object.fromEntries(FEE_NATURES.map((n) => [n, declared.reduce((s, b) => s + b.amounts[n], 0)])) as NatureAmounts
  const due = dueOf(year, corporateTax, fiscalYears)
  const finesAsOf = due?.date ?? `${year + 1}-05-01`
  const paper = textInForce(Cgi_1738, finesAsOf) ? Cgi_1738.amendeDeclarationDeTiers({ dateAppreciationIn: date(finesAsOf), beneficiairesIn: integer(Math.max(1, declared.length), 'beneficiaries') }) : null
  const undeclared = textInForce(Cgi_1736, finesAsOf) ? Cgi_1736.amendeSommesNonDeclarees({ dateAppreciationIn: date(finesAsOf), sommesNonDeclareesIn: money(0), premiereInfractionIn: false, omissionRepareeDansLAnneeIn: false, regularisationAdmiseIn: false }) : null
  const limit = onlineFormLimit()

  const warnings: string[] = []
  if (!thresholdLaw.applicable) warnings.push(`Kledg ne connaît pas le seuil de déclaration des sommes versées en ${year} : tous les bénéficiaires sont listés.`)
  if (truncated) warnings.push(`Plus de ${MAX_FEES_ENTRIES} écritures à lire : la déclaration est incomplète, vérifiez-la dans le grand livre.`)
  if (paid.unidentified.length > 0) warnings.push(`${paid.unidentified.length} paiement${paid.unidentified.length > 1 ? 's' : ''} d’honoraires sans compte fournisseur : Kledg ne sait pas à qui ${paid.unidentified.length > 1 ? 'ils ont été versés' : 'il a été versé'}. Comptabilisez-les sur le compte du fournisseur.`)
  if (declared.some((b) => b.missing.length > 0)) warnings.push('Des bénéficiaires à déclarer n’ont pas toutes les informations de la déclaration (adresse, SIRET, profession).')
  if (declared.length > limit.beneficiaries) warnings.push(`Plus de ${limit.beneficiaries} bénéficiaires : la déclaration en ligne n’est pas possible, déposez un fichier (TD/bilatéral) ou passez par la DSN.`)
  if (beneficiaries.some((b) => b.unsettledCents > 0)) warnings.push('Des paiements de l’année dépassent les factures enregistrées (acompte, facture absente de Kledg) : Kledg ne les déclare pas, vérifiez-les.')

  const firstYear = fiscalYears[0] ? Number(fiscalYears[0].startDate.slice(0, 4)) : year
  const lastYear = Number(today.slice(0, 4))
  const years: number[] = []
  for (let y = lastYear; y >= Math.min(firstYear, year) && years.length < 30; y--) years.push(y)
  if (!years.includes(year)) years.push(year)

  const form = feeColumns(year)
  if (form.heldMillesime !== year) warnings.push(`Kledg ne connaît pas encore le formulaire DAS2 des sommes versées en ${year}\u00a0: les colonnes sont celles du formulaire des sommes versées en ${form.heldMillesime}.`)
  return {
    year,
    years,
    corporateTax,
    threshold: thresholdLaw.applicable ? { amountCents: thresholdLaw.thresholdCents, sources: thresholdLaw.sources } : null,
    due,
    beneficiaries,
    totals: { ...totals, all: declared.reduce((s, b) => s + b.totalCents, 0) },
    declaredCount: declared.length,
    unidentified: paid.unidentified,
    natures: form.columns,
    heldMillesime: form.heldMillesime,
    accounts,
    allowanceAccounts,
    onlineFormLimit: limit.beneficiaries,
    fines: {
      paperPerBeneficiaryCents: paper ? centsOf(paper.amendeParBeneficiaire) : null,
      undeclaredRateBp: undeclared ? bpOf(undeclared.taux) : null,
      sources: textSources(finesAsOf, [['CGI, art. 1738, 2', Cgi_1738], ['CGI, art. 1736, I, 1', Cgi_1736]]),
    },
    truncated,
    warnings,
    sources: [CGI_240, CGI_241, CGI_ANN3_47, ...form.sources, ...thresholdLaw.sources.filter((t) => !form.sources.some((f) => f.url === t.url)), BOI_DAS2('§ 160 et § 170'), BOI_DAS2('§ 380'), ...limit.sources],
  }
}
