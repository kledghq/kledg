/**
 * The e-invoicing page of a company: its category for the reform and the
 * figures it comes from, the obligations and their dates, the checks of
 * what Kledg holds, and the settings. Scoped by the company.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { todayParis } from '@/lib/accounting/entry-date'
import { isTurnoverAccount } from '@/lib/approval/get-approval.service'
import { loadYearBalances } from '@/lib/accounting/fiscal-year-closure/ledger'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet/generate-balance-sheet.service'
import { isFranchiseRegime } from '@/lib/companies/vat-regime-on'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { calendarDayOf } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { eInvoiceDataOn, eInvoiceFormats, eInvoicingCategory, eReportingSchedule, lifecycleStatuses, referenceFiscalYear, reformMentions, type CategoryFigures, type ReformMention, type ReformMentionId, type ReportingSchedule } from './law-missing'
import { pickReferenceYear, readiness, type Readiness } from './readiness'
import { customerKind } from './scope'
import { reportingRegime } from './e-reporting'
import { LEGAL_MENTIONS_COMPANY_SELECT } from '@/lib/legal-mentions/load-legal-mentions.service'
import { legalMentions, legalMentionsInputOf, type MentionField } from '@/lib/legal-mentions/mentions'

/** The identity mentions the other checks do not cover (SIREN, VAT number and seat have their own). */
const IDENTITY_FIELDS: ReadonlySet<MentionField> = new Set(['legalType', 'shareCapital', 'rcsCity'])
import { EInvoicingSettingsSchema, parseEInvoicingSettings, type EInvoicingSettings } from './settings'
import type { TextSource } from '@/lib/law/text-source'
import { heldScope, LawNotHeldError } from '@/lib/law/held'
import * as Decret200813543 from '@kledg/law/Decret_2008_1354_3'
import { cents, date, decimal, int, money } from '@kledg/law/valeurs'

const day = (d: Date) => calendarDayOf(d) as string

/** When each mention is due: the inputs of reformMentions (goods, services, delivery address, option for debits), said in French for the page. */
const MENTION_WHEN: Record<ReformMentionId, string> = {
  customerSiren: 'Toujours (SIREN du vendeur et du client).',
  deliveryAddress: 'Livraison de biens à une autre adresse que celle du client.',
  operationCategory: 'Toujours.',
  debitsOption: 'Prestataire ayant opté pour les débits.',
}

/**
 * The length in months and the chiffre d'affaires annuel of the reference
 * fiscal year, from Decret_2008_1354_3.categorieDeLExercice (décret
 * n° 2008-1354, art. 2: the data of the last fiscal year closed "sont
 * calculées sur une base annuelle"), read on its closing day on the raw
 * revenue of the year. The category itself is eInvoicingCategory's, which
 * reads an unknown headcount the prudent way: the headcount given here
 * (0 when unknown) only feeds the category this call also returns, unused.
 */
export function annualFigures(year: { start: string; end: string; revenueCents: number; totalAssetsCents: number; employees: number | null }): { months: number; revenueCents: number } {
  const law = heldScope(
    Decret200813543,
    'le décret n° 2008-1354, art. 2 et 3',
    year.end,
    () =>
      Decret200813543.categorieDeLExercice({
        dateAppreciationIn: date(year.end),
        effectifIn: decimal(String(year.employees ?? 0)),
        exerciceIn: { debut: date(year.start), fin: date(year.end), chiffreDAffaires: money(year.revenueCents, 'revenueCents'), totalDeBilan: money(year.totalAssetsCents, 'totalAssetsCents') },
      }),
  )
  if (!law.applicable) throw new LawNotHeldError('le décret n° 2008-1354, art. 2 et 3', year.end)
  return { months: int(law.dureeEnMois), revenueCents: cents(law.chiffreDAffairesAnnuel) }
}

async function referenceFigures(companyId: string, headcount: number | null, today: string): Promise<{ figures: CategoryFigures; year: { id: string; start: string; end: string; revenueCents: number; totalAssetsCents: number; months: number } } | null> {
  const years = await prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, startDate: true, endDate: true } })
  const fy = pickReferenceYear(years, today)
  if (!fy) return null
  const rows = await loadYearBalances(prisma, companyId, fy.id, { excludeJournalCodes: [CLOSING_JOURNAL.code] })
  const end = day(fy.endDate)
  const revenue = rows.filter((r) => isTurnoverAccount(r.code, end)).reduce((s, r) => s + r.creditCents - r.debitCents, 0)
  const sheet = await generateBalanceSheet(companyId, fy.id, 'complete')
  const totalAssetsCents = toCents(sheet.actifTotal) ?? 0
  const { months, revenueCents } = annualFigures({ start: day(fy.startDate), end, revenueCents: revenue, totalAssetsCents, employees: headcount })
  return { figures: { employees: headcount, revenueCents, totalAssetsCents }, year: { id: fy.id, start: day(fy.startDate), end, revenueCents, totalAssetsCents, months } }
}

/** Facts about the sales Kledg holds: customers without SIREN, unexplained 0 % lines, consumer or foreign sales, services. */
async function salesFacts(companyId: string) {
  const invoices = await prisma.invoice.findMany({
    where: { companyId, direction: 'SALE' },
    select: { tiersId: true, buyerSiren: true, buyerVatNumber: true, tiers: { select: { siren: true, vatNumber: true, address: { select: { country: true } } } }, lines: { select: { nature: true, vatRateBp: true, vatExemption: true } } },
  })
  const withoutSiren = new Set<string>()
  let zeroRate = 0
  let consumerOrForeign = false
  let services = false
  for (const inv of invoices) {
    const facts = { siren: inv.tiers?.siren ?? inv.buyerSiren, vatNumber: inv.tiers?.vatNumber ?? inv.buyerVatNumber, country: inv.tiers?.address?.country ?? null }
    const kind = customerKind(facts)
    if (kind === 'domestic-business' && !facts.siren) withoutSiren.add(inv.tiersId ?? `${facts.vatNumber}`)
    if (kind !== 'domestic-business') consumerOrForeign = true
    for (const l of inv.lines) {
      if (l.nature === 'SERVICES') services = true
      if (l.vatRateBp === 0 && !l.vatExemption && kind !== 'foreign-business' && kind !== 'foreign-consumer') zeroRate += 1
    }
  }
  return { domesticCustomersWithoutSiren: withoutSiren.size, zeroRateLinesWithoutReason: zeroRate, hasConsumerOrForeignSales: consumerOrForeign, hasServiceSales: services }
}

export interface EInvoicingView extends Readiness {
  settings: EInvoicingSettings
  referenceYear: { start: string; end: string; revenueCents: number; totalAssetsCents: number; months: number } | null
  proposedCategory: Readiness['category'] | null
  /** Schedule in force when the transmissions start; null before the texts (2026-07-29). */
  reporting: { regime: ReturnType<typeof reportingRegime>; schedule: ReportingSchedule | null }
  /** The four mentions of the reform (Cgian2_242_nonies_a.mentionsAjoutees, Decret_2022_1299_3.datesDApplication, Loi_2022_1157_26.calendrierDeLaReforme of @kledg/law), with when each is due. */
  mentions: Array<ReformMention & { when: string }>
  /** The formats of the text on the day, each with whether Kledg writes it (Cgian4_41_septies_c.formatsDeFacture of @kledg/law). */
  formats: ReturnType<typeof eInvoiceFormats>['formats']
  /** Every status, the mandatory ones of the text for this company (Cgian4_41_septies_g.statutsDeTraitement, Cgian4_41_septies_g.auteurDuStatut of @kledg/law). */
  statuses: ReturnType<typeof lifecycleStatuses>['statuses']
  /** The data an e-invoice carries and from when (Cgian4_41_septies_d.listeDesDonnees of @kledg/law); null before the text. */
  invoiceData: ReturnType<typeof eInvoiceDataOn>
  platformConnected: false
  sources: TextSource[]
}

export async function loadEInvoicing(companyId: string, options: { now?: Date } = {}): Promise<EInvoicingView> {
  const today = todayParis(options.now)
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { ...LEGAL_MENTIONS_COMPANY_SELECT, servicesVatOnDebits: true, addressId: true, headquartersAddressId: true, eInvoicingSettings: true, deadlineSettings: true },
  })
  if (!company) throw new NotFoundError('Entreprise introuvable')
  const settings = parseEInvoicingSettings(company.eInvoicingSettings)
  const franchise = isFranchiseRegime(company.vatRegime)
  const [reference, sales] = await Promise.all([referenceFigures(companyId, settings.headcount, today), salesFacts(companyId)])
  const ready = readiness({
    today,
    figures: reference?.figures ?? null,
    referenceYear: reference ? { start: reference.year.start, end: reference.year.end } : null,
    chosenCategory: settings.category,
    singleTaxableMember: settings.singleTaxableMember,
    franchise,
    debitsOption: company.servicesVatOnDebits,
    company: { siren: company.siren, vatNumber: company.vatNumber, hasAddress: !!(company.headquartersAddressId ?? company.addressId), identityMissing: legalMentions(legalMentionsInputOf(company, franchise)).missing.filter((m) => IDENTITY_FIELDS.has(m.field)).map((m) => m.label) },
    ...sales,
    platformName: settings.platformName,
  })
  const regime = reportingRegime({ vatRegime: company.vatRegime, quarterlyCa3: parseDeadlineSettings(company.deadlineSettings).vatCa3Frequency === 'quarterly' })
  // Every mention, as an invoice of goods and services delivered elsewhere by a company under the debits would carry them
  const mentions = reformMentions({ issueDate: today, category: ready.category, singleTaxableMember: settings.singleTaxableMember, goods: true, services: true, deliveryAddressDiffers: true, debitsOption: true })
  const formats = eInvoiceFormats({ asOf: today })
  // "Encaissée" is mandatory for services whose VAT is due on receipt (CGI art. 290 A): not under the debits option nor the franchise
  const statuses = lifecycleStatuses({ asOf: today, cashBasisServices: !company.servicesVatOnDebits && !franchise })
  const invoiceData = eInvoiceDataOn(today)
  const proposed = reference ? eInvoicingCategory(reference.figures, reference.year.end) : null
  const referenceRule = referenceFiscalYear({ asOf: today, closingDates: [] })
  const schedule = eReportingSchedule({ asOf: today > ready.calendar.eReportingFrom ? today : ready.calendar.eReportingFrom, regime })
  return {
    ...ready,
    settings,
    referenceYear: reference?.year ? { start: reference.year.start, end: reference.year.end, revenueCents: reference.year.revenueCents, totalAssetsCents: reference.year.totalAssetsCents, months: reference.year.months } : null,
    proposedCategory: proposed?.category ?? null,
    reporting: { regime, schedule },
    mentions: (mentions?.mentions ?? []).map((m) => ({ ...m, when: MENTION_WHEN[m.id] })),
    formats: formats.formats,
    statuses: statuses.statuses,
    invoiceData,
    platformConnected: false,
    // One line per text: the law package gives a source object per call
    sources: [...new Map([...referenceRule.sources, ...(proposed?.sources ?? []), ...ready.calendar.sources, ...(mentions?.sources ?? []), ...formats.sources, ...statuses.sources, ...(invoiceData?.sources ?? []), ...(schedule?.sources ?? [])].map((s) => [s.url, s] as const)).values()],
  }
}

export const SaveEInvoicingSettingsBodySchema = EInvoicingSettingsSchema

export async function saveEInvoicingSettings(companyId: string, body: EInvoicingSettings): Promise<EInvoicingSettings> {
  const settings: EInvoicingSettings = { ...body, platformName: body.platformName?.trim() || null }
  const updated = await prisma.company.updateMany({ where: { id: companyId }, data: { eInvoicingSettings: settings } })
  if (updated.count === 0) throw new NotFoundError('Entreprise introuvable')
  await writeAuditLog('info', 'E-invoicing settings saved', { action: 'SAVE_E_INVOICING_SETTINGS', companyId, metadata: { ...settings } })
  return settings
}
