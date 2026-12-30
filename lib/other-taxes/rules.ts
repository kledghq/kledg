/**
 * The other taxes of a company for a calendar year (docs/taxes-diverses.md),
 * each from its @kledg/law function, on plain values. Pure; amounts in
 * cents. Each tax shows only when its condition is met: then a checklist
 * item with its deadline, its amount and its articles.
 *
 * - C3S (c3sOf: Securite_sociale_l137_30, l137_32 and l137_35, CSS art. L137-30 to L137-35): the
 *   form of the article the legal type falls under, 0,16 % of the turnover
 *   of the year before above 19 M€, declared and paid by 15 May; the
 *   turnover is that of the accounts 70 (credit less debit).
 * - Tax on printed advertising (printedAdvertisingTaxOf, CIBS art. L454-36
 *   and L454-37; CGI art. 302 bis MA for expenses up to 2023): 1 % of the
 *   expenses of the year before, the base of line 47 of the annex 3310-A
 *   (`taxePubliciteImprimes` of A3310_taxes); the expenses are those of 6236, catalogues et imprimés;
 *   the return that carries it and its due date (printedAdvertisingReturnOf, printed-advertising.ts).
 * - Insurance premium tax paid by the insured (insurancePremiumTaxOf, CGI
 *   art. 1000, 1001; ann. III art. 390): each premium booked on 616 with a
 *   supplier established abroad, on the 2787 by the 15th of the next month,
 *   unless the insurer, its representative or an intermediary pays it.
 * - Incentive tax on the acquisition of low-emission vehicles
 *   (Cibs_l421_94.taxeFlotte, Cibs_l421_132_2.taxe, CIBS art. L421-94, 1°
 *   bis and L421-132-2 to L421-132-6): fleets of 100 vehicles or more, from
 *   the vehicle register, declared with the vehicle taxes in January; a car
 *   of the register is low-emission as Cibs_l421_3_1.vehiculeLeger says (CIBS art.
 *   L421-3-1, C. env. art. L224-6-2).
 * - Crypto-asset accounts held abroad (Cgi_1649_bis_c.obligationDeclarative,
 *   Cgi_1736.amendeActifsNumeriques, CGI art. 1649 bis C and 1736, X): the 3916-bis
 *   with the return of results of each exercice where the company says it
 *   held such accounts, and the fine once the return is due without it.
 */

import * as Cibs_l421_94 from '@kledg/law/Cibs_l421_94'
import * as Cibs_l421_132_2 from '@kledg/law/Cibs_l421_132_2'
import * as Cibs_l421_132_3 from '@kledg/law/Cibs_l421_132_3'
import * as Cibs_l421_132_4 from '@kledg/law/Cibs_l421_132_4'
import * as Cibs_l421_132_5 from '@kledg/law/Cibs_l421_132_5'
import * as Cibs_l421_132_6 from '@kledg/law/Cibs_l421_132_6'
import * as Cibs_l421_3_1 from '@kledg/law/Cibs_l421_3_1'
import * as Environnement_l224_6_2 from '@kledg/law/Environnement_l224_6_2'
import * as Environnement_l224_6_4 from '@kledg/law/Environnement_l224_6_4'
import { UNIT, cents, date, decimal, decimalOf, int, integer, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { c3sOf, cryptoDeclarationOf, cryptoFineOf, insurancePremiumTaxOf } from './law'
import { annex3310ALine47, printedAdvertisingReturnOf, printedAdvertisingTaxOf, type PrintedAdvertisingVatRegime } from './printed-advertising'
import { addIsoDays, formatIsoDateFr } from '@/lib/utils/date'
import { isLegalType, type LegalType } from '@/lib/companies/legal-forms'
import { formatCentsFr } from '@/lib/utils/money'
import type { PrintedAdvertisingOfYear } from '@/lib/vat-returns/annexes'
import type { FleetQualification, InsuranceCategory } from './kinds'
import type { CryptoAccounts, ForeignInsurer } from './schemas'


export type OtherTaxKind = 'c3s' | 'printed-advertising' | 'insurance-premium' | 'fleet' | 'crypto'

/** A checklist item: what to file or pay, by when, how much, under which articles. */
export interface OtherTaxItem {
  id: string
  kind: OtherTaxKind
  title: string
  form: string
  /** The last day (yyyy-mm-dd); null when the day is that of a return Kledg dates elsewhere (dueLabel says which). */
  dueDate: string | null
  dueLabel: string
  /** The amount to pay, or the fine that applies; null when the law gives no amount. */
  amountCents: number | null
  amountLabel: string
  detail: string
  /** A fact the amount rests on is Kledg's reading, to confirm. */
  toConfirm: string | null
  sources: TextSource[]
}

/** A deadline of the other taxes, in the shape of the deadline calendar (lib/deadlines/engine.ts). */
export interface OtherTaxDeadline {
  key: string
  ruleId: 'c3s' | 'tsca-2787' | '3916-bis' | 'imprimes-publicitaires'
  legalDate: string
  label: string
  postpone?: boolean
  estimated?: boolean
  condition?: string
  note?: string
}

export interface InsurancePremium {
  /** The entry that books it. */
  entryId: string
  /** Day of the entry: Kledg's reading of the day the premium falls due. */
  date: string
  account: string
  cents: number
  tiersId: string
  supplier: string
  /** ISO country of the supplier (its address, else its VAT number); null when Kledg cannot read it. */
  country: string | null
}

/**
 * A light vehicle of the fleet tax: a passenger car of the register (lib/corporate-tax), with the facts the register
 * does not hold (otherTaxFacts.fleetVehicles), or a van the company recorded for the fleet (otherTaxFacts.fleetVans).
 */
export interface FleetVehicle {
  id: string
  /** tourist: a passenger car of the register (not for special use); van: a light vehicle that is not a passenger car. */
  category?: 'tourist' | 'van'
  registration?: string
  holding: 'owned' | 'leased' | 'reimbursed'
  usedFrom: string
  usedTo: string | null
  co2Scale: string
  co2GramsPerKm: number | null
  /** Category of pollutant emissions of the register (CIBS art. L421-134): E is electricity, hydrogen or both only. */
  pollutantCategory?: string
  /** Each pollutant at most 80 % of the strictest limit, on the certificate of conformity (C. env. art. L224-6-2, 1° and 2°), as the company said; absent: not said. */
  pollutantsWithin80Percent?: boolean
  /** The qualification of CIBS art. L421-132-5 given by the company (a van, or a car of low carbon footprint); else Kledg reads it from the register. */
  qualification?: FleetQualification
  /** Leased or made available for less than a year (CIBS art. L421-132-6, 1°, b). */
  shortLease?: boolean
}

export interface OtherTaxesFacts {
  year: number
  today: string
  legalType: string | null
  /** Turnover of the accounts 70 by calendar year, cents. */
  salesCentsByYear: Record<number, number>
  vatRegistered: boolean
  /** Expenses of 6236 by calendar year, cents. */
  printedAdvertisingCentsByYear: Record<number, number>
  insurancePremiums: InsurancePremium[]
  insurers: ForeignInsurer[]
  vehicles: FleetVehicle[]
  /** Where and when the vehicle taxes of a year are declared (lib/corporate-tax/vehicle-taxes.ts, vehicleTaxDeclaration). */
  vehicleDeclaration: (year: number) => { month: string | null; label: string }
  /** The exercices, with the day their return of results is due. */
  exercices: Array<{ endDate: string; returnDueDate: string }>
  /**
   * The VAT return that declares the tax on printed advertising of an expenses year: the regime then (monthly or
   * quarterly CA3, CA12), the CA3 filing day (`estimated` when Kledg does not know the company's) or the closing of
   * the exercice whose CA12 carries it (`printedAdvertisingReturn` asks for the day that exercice holds); null when
   * the company files no VAT return or its regime is not set.
   */
  printedAdvertisingFiling?: (expensesYear: number) => PrintedAdvertisingFiling | null
  crypto: CryptoAccounts[]
}

export type PrintedAdvertisingFiling =
  | { vatRegime: Exclude<PrintedAdvertisingVatRegime, 'simplified'>; filingDay: number; estimated: boolean }
  | { vatRegime: 'simplified'; exerciceEnd: string | null }

export interface OtherTaxesYear {
  year: number
  items: OtherTaxItem[]
  deadlines: OtherTaxDeadline[]
  /** The exercices whose return falls in the year, with what the company said of its crypto-asset accounts abroad (null: not answered yet). */
  cryptoQuestions: Array<{ exerciceEnd: string; returnDueDate: string; answer: CryptoAccounts | null }>
  /** Suppliers established abroad booked on 616 in the year, and those whose country Kledg cannot read (country null), with what the company said of them. */
  foreignInsurers: Array<{ tiersId: string; name: string; country: string | null; premiumsCents: number; recorded: ForeignInsurer | null }>
  /** The light vehicles of the fleet tax of the year before (the one declared in the year), with their qualification; empty without any. */
  fleet: { year: number; vehicles: Array<{ id: string; category: 'tourist' | 'van'; registration: string; usedFrom: string; usedTo: string | null; qualification: FleetQualification; shortLease: boolean; readFromRegister: boolean }> }
  /** What Kledg cannot compute for the year, in French. */
  notices: string[]
  sources: TextSource[]
}

const euros = (cents: number) => formatCentsFr(cents)
const unique = (list: TextSource[]) => [...new Map(list.map((s) => [s.url + s.label, s])).values()]

/** A legal type of the company Kledg knows (LEGAL_TYPES); null when not set. */
const legalFormOf = (legalType: string | null): LegalType | null => (legalType !== null && isLegalType(legalType) ? legalType : null)

/** Days of `year` within [from, to] (both included, to null: still running). */
function daysIn(year: number, from: string, to: string | null): number {
  const start = from > `${year}-01-01` ? from : `${year}-01-01`
  const end = to === null || to > `${year}-12-31` ? `${year}-12-31` : to
  if (end < start) return 0
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1
}

/**
 * A low-emission light vehicle of the fleet tax (Cibs_l421_3_1.vehiculeLeger, CIBS art. L421-3-1, C. env. art. L224-6-2): a
 * passenger car of the register is M1; its energy is electricity or hydrogen only in the pollutant category E; its
 * pollutants are within 80 % of the strictest limit when the company says so (an electric or hydrogen car emits none).
 * Null when @kledg/law holds no version that day.
 */
function lowEmission(v: FleetVehicle, asOf: string): { lowEmission: boolean; pollutantsUnsaid: boolean; sources: TextSource[] } | null {
  const electric = v.pollutantCategory === 'E'
  const wltp = v.co2Scale === 'wltp'
  // A WLTP car that is not electric needs its CO2 figure; without it, it is not shown low-emission
  if (wltp && v.co2GramsPerKm === null && !electric) return { lowEmission: false, pollutantsUnsaid: false, sources: [] }
  if (!textInForce(Cibs_l421_3_1, asOf) || !textInForce(Environnement_l224_6_2, asOf)) return null
  // A passenger car of the register is M1, under the Euro 5 and 6 regulation; electric or hydrogen without a figure: 0 g/km
  const ask = (pollutantsWithin80Percent: boolean) =>
    Cibs_l421_3_1.vehiculeLeger({
      dateAppreciationIn: date(asOf),
      categorieIn: Environnement_l224_6_2.Categorie.M1(UNIT),
      immatriculeWltpIn: wltp,
      emissionsCo2In: integer(wltp ? (v.co2GramsPerKm ?? 0) : 0, 'co2GramsPerKm'),
      polluantsAuPlus80PourCentIn: pollutantsWithin80Percent,
      releveDuReglement715_2007In: true,
      sourceDEnergieIn: (electric ? Environnement_l224_6_2.SourceDEnergie.ElectriciteEtHydrogene : Environnement_l224_6_2.SourceDEnergie.AutreSource)(UNIT),
    }).faiblesEmissions
  const lowEmission = ask(v.pollutantsWithin80Percent ?? electric)
  // Not said: would the car be low-emission were its pollutants within the limit (then the company is asked)
  const unsaid = v.pollutantsWithin80Percent === undefined && !electric && !lowEmission ? ask(true) : false
  return { lowEmission, pollutantsUnsaid: unsaid, sources: textSources(asOf, [['CIBS, art. L421-3-1', Cibs_l421_3_1], ['C. env., art. L224-6-2', Environnement_l224_6_2], ['C. env., art. L224-6-4', Environnement_l224_6_4]]) }
}

/** The qualification of a vehicle of the fleet tax: the one the company gave, else low-emission from the register. */
const qualificationOf = (v: FleetVehicle, asOf: string): { qualification: FleetQualification; read: ReturnType<typeof lowEmission> | undefined } => {
  if (v.qualification) return { qualification: v.qualification, read: undefined }
  const read = lowEmission(v, asOf)
  return { qualification: read?.lowEmission ? 'low-emission' : 'other', read }
}

/**
 * The tax on printed advertising of the expenses of `expensesYear` (printedAdvertisingTaxOf, printed-advertising.ts): the
 * expenses of 6236 of that year, the turnover of that year (CGI art. 302 bis MA) and of the year before (CIBS art.
 * L454-36). Null when there are no expenses or the company is exempt; 'not-applicable' when the law holds no version.
 * Also read by the VAT return that carries it (lib/vat-returns/annexes.ts, line 47 of the annex 3310-A).
 */
export function printedAdvertisingOfYear(f: { expensesYear: number; salesCentsByYear: Record<number, number>; printedAdvertisingCentsByYear: Record<number, number>; vatRegistered: boolean }): (PrintedAdvertisingOfYear & { marchReturnOf: string | null }) | 'not-applicable' | null {
  const expenses = f.printedAdvertisingCentsByYear[f.expensesYear] ?? 0
  if (expenses <= 0) return null
  const law = printedAdvertisingTaxOf({ expensesYear: f.expensesYear, expensesCents: expenses, turnoverExpensesYearCents: f.salesCentsByYear[f.expensesYear] ?? 0, turnoverYearBeforeCents: f.salesCentsByYear[f.expensesYear - 1] ?? 0, vatRegistered: f.vatRegistered })
  if (law === null) return 'not-applicable'
  if (!law.liable || law.taxCents === 0) return null
  return { expensesYear: f.expensesYear, baseCents: expenses, taxCents: law.taxCents, sources: law.sources, marchReturnOf: law.marchReturnOf }
}

export function otherTaxesYear(f: OtherTaxesFacts): OtherTaxesYear {
  const { year } = f
  const out: OtherTaxesYear = { year, items: [], deadlines: [], cryptoQuestions: [], foreignInsurers: [], fleet: { year: year - 1, vehicles: [] }, notices: [], sources: [] }
  const sources = new Map<string, TextSource>()
  const cite = (list: TextSource[]) => list.forEach((s) => sources.set(s.url + s.label, s))
  const notice = (text: string) => {
    if (!out.notices.includes(text)) out.notices.push(text)
  }

  // C3S of the year, on the turnover of the year before; the form of CSS art. L137-30 the legal type falls under (c3sOf)
  const previousTurnover = f.salesCentsByYear[year - 1] ?? 0
  const legalForm = legalFormOf(f.legalType)
  const c3s = c3sOf(year, legalForm, previousTurnover)
  if (c3s === null) notice(`C3S ${year} : @kledg/law ne tient pas de version des articles L137-30 et suivants du code de la sécurité sociale pour cette année.`)
  else if (legalForm === null && previousTurnover > c3s.allowanceCents) notice(`C3S ${year} : la forme juridique de la société n’est pas renseignée ; Kledg ne sait pas si elle doit la contribution sur un chiffre d’affaires ${year - 1} de ${euros(previousTurnover)}. Renseignez-la dans les paramètres de la société.`)
  else if (c3s.liableForm && c3s.declarationRequired) {
    cite(c3s.sources)
    out.items.push({
      id: `c3s:${year}`,
      kind: 'c3s',
      title: `Contribution sociale de solidarité des sociétés (C3S) ${year}`,
      form: 'C3S',
      dueDate: c3s.deadline,
      dueLabel: `Déclaration et paiement en ligne (net-entreprises.fr) au plus tard le ${formatIsoDateFr(c3s.deadline)}.`,
      amountCents: c3s.contributionCents,
      amountLabel: `${(c3s.rateBp / 100).toLocaleString('fr-FR')} % de ${euros(c3s.baseCents)}`,
      detail: `Chiffre d’affaires ${year - 1} des comptes 70 de ${euros(previousTurnover)}, au-delà de l’abattement de ${euros(c3s.allowanceCents)}.`,
      toConfirm: 'Le chiffre d’affaires de la C3S est celui de l’article L137-33 du code de la sécurité sociale : Kledg lit les comptes 70 de l’année civile précédente.',
      sources: c3s.sources,
    })
    out.deadlines.push({ key: `${year}`, ruleId: 'c3s', legalDate: c3s.deadline, postpone: true, label: `Contribution sociale de solidarité des sociétés (C3S) ${year}`, note: `${euros(c3s.contributionCents)} sur un chiffre d’affaires ${year - 1} de ${euros(previousTurnover)}, à déclarer et payer en ligne.` })
  }

  // Tax on printed advertising: the expenses of the year before, declared in the year
  const expensesYear = year - 1
  const printed = printedAdvertisingOfYear({ expensesYear, salesCentsByYear: f.salesCentsByYear, printedAdvertisingCentsByYear: f.printedAdvertisingCentsByYear, vatRegistered: f.vatRegistered })
  if (printed === 'not-applicable') notice(`Taxe sur les imprimés publicitaires des dépenses ${expensesYear} : @kledg/law ne tient pas de version du texte pour cette année.`)
  else if (printed) {
    const expenses = printed.baseCents
    cite(printed.sources)
    const annex = annex3310ALine47(year, expenses)
    const line47 = annex ? annex.line47 : null
    if (annex) cite(annex.sources)
    else notice(`Annexe 3310-A : Kledg ne connaît pas le millésime ${year} du formulaire ; la ligne 47 n’est pas calculée.`)
    // The return that carries it and its due date (printedAdvertisingReturn), by the VAT regime of the company
    const filing = f.printedAdvertisingFiling?.(expensesYear) ?? null
    const ret = filing === null
      ? printedAdvertisingReturnOf({ expensesYear, vatRegime: 'monthly' })
      : filing.vatRegime === 'simplified'
        ? printedAdvertisingReturnOf({ expensesYear, vatRegime: 'simplified', ...(filing.exerciceEnd ? { exerciceEnd: filing.exerciceEnd } : {}) })
        : printedAdvertisingReturnOf({ expensesYear, vatRegime: filing.vatRegime, filingDay: filing.filingDay })
    if (ret === null) notice(`Taxe sur les imprimés publicitaires des dépenses ${expensesYear} : @kledg/law ne dit pas sur quelle déclaration la porter.`)
    else cite(ret.sources)
    const where = ret !== null && ret.line !== null ? ` (ligne ${ret.line}, code ${ret.code}, base ${euros(expenses)})` : ` (base ${euros(expenses)})`
    const estimated = filing !== null && filing.vatRegime !== 'simplified' && filing.estimated
    const dueDate = ret !== null && filing !== null ? ret.dueDate : null
    const carried = 'Kledg la porte sur cette déclaration : ne la saisissez pas dans ses montants hors comptabilité.'
    let dueLabel: string
    if (ret === null || filing === null) {
      dueLabel = `Sur l’annexe 3310-A de la déclaration de TVA de mars ou du 1er trimestre ${year}, déposée en avril${where}, ou sur la CA12 au régime simplifié. ${carried} Le régime de TVA de la société n’est pas renseigné : Kledg ne date pas cette déclaration.`
    } else if (ret.return === 'CA12') {
      dueLabel = `Sur la CA12${ret.returnPeriodEnd ? ` de l’exercice clos le ${formatIsoDateFr(ret.returnPeriodEnd)}` : ` de l’exercice qui comprend le ${formatIsoDateFr(ret.exerciceHolding ?? `${expensesYear}-12-31`)}`}${where}${dueDate ? `, au plus tard le ${formatIsoDateFr(dueDate)}` : ''}. ${carried}`
    } else {
      dueLabel = `Sur l’annexe ${ret.annex} de la déclaration de TVA ${ret.return === 'CA3-march' ? `de mars ${year}` : `du 1er trimestre ${year}`}${where}${dueDate ? `, au plus tard le ${formatIsoDateFr(dueDate)}` : ''}. ${carried}${estimated ? ' Jour de dépôt de la CA3 indicatif : indiquez le vôtre dans les paramètres des échéances.' : ''}`
    }
    const itemSources = unique([...printed.sources, ...(annex ? annex.sources : []), ...(ret !== null ? ret.sources : [])])
    const title = `Taxe sur les imprimés publicitaires, dépenses ${expensesYear}`
    const amountCents = line47 !== null ? line47 * 100 : printed.taxCents
    out.items.push({
      id: `printed-advertising:${expensesYear}`,
      kind: 'printed-advertising',
      title,
      form: ret !== null ? `${ret.annex ?? ret.form}${ret.line !== null ? ` ligne ${ret.line}` : ''}` : '3310-A',
      dueDate,
      dueLabel,
      amountCents,
      amountLabel: `1 % des dépenses${line47 !== null ? `, ligne 47 : ${line47.toLocaleString('fr-FR')} €` : ''}`,
      detail: `Dépenses ${expensesYear} de catalogues et imprimés (compte 6236) de ${euros(expenses)} ; chiffre d’affaires au-delà du seuil de l’exonération.`,
      toConfirm: 'Seules les dépenses d’imprimés publicitaires et de journaux gratuits distribués en France entrent dans la base : Kledg lit le compte 6236.',
      sources: itemSources,
    })
    if (ret !== null && dueDate !== null) {
      out.deadlines.push({
        key: `${expensesYear}`,
        ruleId: 'imprimes-publicitaires',
        legalDate: dueDate,
        postpone: true,
        estimated: estimated || undefined,
        label: title,
        note: `${euros(amountCents)} sur ${ret.annex ? `l’annexe ${ret.annex} de la ${ret.return === 'CA3-march' ? 'CA3 de mars' : 'CA3 du 1er trimestre'}` : 'la CA12'} ${ret.line !== null ? ` (ligne ${ret.line})` : ''}, payée avec la déclaration de TVA.`,
      })
    }
  }

  // Insurance premium tax paid by the insured: premiums of the year booked with a supplier established abroad
  const premiums = f.insurancePremiums.filter((p) => p.date.startsWith(`${year}-`))
  const recordedOf = new Map(f.insurers.map((i) => [i.tiersId, i]))
  const bySupplier = new Map<string, { name: string; country: string | null; cents: number }>()
  for (const p of premiums) {
    const s = bySupplier.get(p.tiersId) ?? { name: p.supplier, country: p.country, cents: 0 }
    s.cents += p.cents
    bySupplier.set(p.tiersId, s)
  }
  out.foreignInsurers = [...bySupplier.entries()].map(([tiersId, s]) => ({ tiersId, name: s.name, country: s.country, premiumsCents: s.cents, recorded: recordedOf.get(tiersId) ?? null }))
  const byMonth = new Map<string, { taxCents: number; deadline: string; premiums: Array<InsurancePremium & { ratePercent: number; taxCents: number; recorded: boolean }>; sources: TextSource[] }>()
  for (const p of premiums) {
    const recorded = recordedOf.get(p.tiersId) ?? null
    // A supplier whose country Kledg cannot read counts once the company says it is established abroad
    if (p.country === null && !recorded?.establishedAbroad) continue
    const category: InsuranceCategory = recorded?.category ?? 'other'
    const law = insurancePremiumTaxOf({ premiumDueDate: p.date, category, premiumsCents: p.cents, riskLocation: recorded?.riskLocation ?? 'france', insurerPays: recorded?.insurerPays ?? false, intermediaryPays: recorded?.intermediaryPays ?? false })
    if (law === null) {
      notice(`Taxe sur les conventions d’assurances : @kledg/law ne tient pas de version des articles 1000 et 1001 du CGI au ${formatIsoDateFr(p.date)}.`)
      continue
    }
    if (law.exempt || !law.paidByInsured || law.taxCents === 0) continue
    cite(law.sources)
    const month = p.date.slice(0, 7)
    const m = byMonth.get(month) ?? { taxCents: 0, deadline: law.paymentDeadline, premiums: [], sources: law.sources }
    m.taxCents += law.taxCents
    m.premiums.push({ ...p, ratePercent: law.ratePercent, taxCents: law.taxCents, recorded: recorded !== null })
    byMonth.set(month, m)
  }
  // A supplier without known country is listed (foreignInsurers, country null) without a notice: most are French insurers whose address Kledg lacks
  for (const [month, m] of [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const unconfirmed = m.premiums.filter((p) => !p.recorded)
    const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    const lines = m.premiums.map((p) => `${p.supplier} (${p.country ?? 'hors de France'}), ${euros(p.cents)} au ${p.account} : ${p.ratePercent} %, ${euros(p.taxCents)}`).join(' ; ')
    const toConfirm = unconfirmed.length > 0 ? `Kledg suppose que ${[...new Set(unconfirmed.map((p) => p.supplier))].join(', ')} n’a pas de représentant fiscal en France et que le contrat relève du taux général : précisez-le sur cette page.` : null
    out.items.push({
      id: `insurance-premium:${month}`,
      kind: 'insurance-premium',
      title: `Taxe sur les conventions d’assurances, primes de ${label}`,
      form: '2787',
      dueDate: m.deadline,
      dueLabel: `Déclaration 2787 et paiement au plus tard le ${formatIsoDateFr(m.deadline)}.`,
      amountCents: m.taxCents,
      amountLabel: `${m.premiums.length} prime${m.premiums.length > 1 ? 's' : ''}`,
      detail: lines,
      toConfirm,
      sources: m.sources,
    })
    out.deadlines.push({ key: month, ruleId: 'tsca-2787', legalDate: m.deadline, postpone: true, label: `Taxe sur les conventions d’assurances (2787), primes de ${label}`, condition: toConfirm ? 'Sauf si l’assureur étranger a un représentant fiscal en France ou qu’un intermédiaire verse la taxe.' : undefined, note: `${euros(m.taxCents)} : ${lines}.` })
  }

  // Incentive tax of the large fleets: the vehicles of the year before, declared in January of the year
  const fleetYear = year - 1
  const used = f.vehicles.filter((v) => v.holding !== 'reimbursed' && daysIn(fleetYear, v.usedFrom, v.usedTo) > 0)
  // A car of the register without a qualification given is classed by Cibs_l421_3_1.vehiculeLeger on the last day of the year
  const classed = used.map((v) => ({ v, ...qualificationOf(v, `${fleetYear}-12-31`) }))
  const fleet = classed.map(({ v, qualification }) => ({ v, category: v.category ?? 'tourist', qualification, shortLease: v.shortLease === true }))
  const lowEmissionSources = unique(classed.flatMap((c) => c.read?.sources ?? []))
  if (classed.some((c) => c.read === null)) notice(`Taxe incitative des flottes ${fleetYear} : @kledg/law ne tient pas de version de l’article L224-6-2 du code de l’environnement à cette date ; les véhicules du registre sont comptés sans faibles émissions.`)
  out.fleet = {
    year: fleetYear,
    vehicles: fleet.map(({ v, category, qualification, shortLease }) => ({ id: v.id, category, registration: v.registration ?? v.id, usedFrom: v.usedFrom, usedTo: v.usedTo, qualification, shortLease, readFromRegister: category === 'tourist' && v.qualification === undefined })),
  }
  if (used.length > 0) {
    const asOf = `${fleetYear}-12-31`
    const taxeFlotte = textInForce(Cibs_l421_94, asOf) ? Cibs_l421_94.taxeFlotte({ dateAppreciationIn: date(asOf), vehiculesIn: integer(used.length, 'vehicles') }) : null
    if (taxeFlotte?.soumise) {
      const threshold = { thresholdVehicles: int(taxeFlotte.seuilVehicules), sources: textSources(asOf, [['CIBS, art. L421-94', Cibs_l421_94]]) }
      const daysInYear = daysIn(fleetYear, `${fleetYear}-01-01`, `${fleetYear}-12-31`)
      type Counted = (typeof fleet)[number]
      const size = (list: Counted[]) => list.reduce((s, x) => s + daysIn(fleetYear, x.v.usedFrom, x.v.usedTo), 0) / daysInYear
      // L421-132-4: only the vehicles that joined the fleet at the earliest in the third calendar year before count for the gap
      const recent = fleet.filter((x) => x.v.usedFrom >= `${fleetYear - 3}-01-01`)
      const of = (category: 'tourist' | 'van', qualification: FleetQualification) => size(recent.filter((x) => x.category === category && x.qualification === qualification))
      // L421-132-6: the taxable vehicles that are not low-emission, joined in the year and held or leased a year or more; the days of those leased for less
      const highEmitters = fleet.filter((x) => x.qualification === 'other')
      const integrated = highEmitters.filter((x) => !x.shortLease && x.v.usedFrom >= `${fleetYear}-01-01` && x.v.usedFrom <= asOf)
      const shortLeaseDays = highEmitters.filter((x) => x.shortLease).reduce((s, x) => s + daysIn(fleetYear, x.v.usedFrom, x.v.usedTo), 0)
      // The threshold of CIBS art. L421-94 is met (Cibs_l421_94.taxeFlotte above): the tax of L421-132-2, with L421-132-3 to L421-132-6
      const fleetTax = textInForce(Cibs_l421_132_2, asOf)
        ? Cibs_l421_132_2.taxe({
            dateAppreciationIn: date(asOf),
            tailleFlotteIn: decimal(size(recent)),
            tourismeFaiblesEmissionsIn: decimal(of('tourist', 'low-emission')),
            tourismeFaibleEmpreinteIn: decimal(of('tourist', 'low-carbon')),
            autreFaiblesEmissionsIn: decimal(of('van', 'low-emission')),
            autreFaibleEmpreinteIn: decimal(of('van', 'low-carbon')),
            vehiculesIntegresIn: integer(integrated.length),
            joursLocationsCourtesIn: decimal(shortLeaseDays),
            tailleFlotteRenouvellementIn: decimal(size(fleet)),
          })
        : null
      const law = fleetTax && {
        tariffCents: cents(fleetTax.tarif),
        gap: decimalOf(fleetTax.ecart),
        renewalRate: decimalOf(fleetTax.tauxRenouvellement),
        taxCents: cents(fleetTax.taxe),
        sources: textSources(asOf, [['CIBS, art. L421-132-2', Cibs_l421_132_2], ['CIBS, art. L421-132-3', Cibs_l421_132_3], ['CIBS, art. L421-132-4', Cibs_l421_132_4], ['CIBS, art. L421-132-5', Cibs_l421_132_5], ['CIBS, art. L421-132-6', Cibs_l421_132_6]]),
      }
      if (!law) notice(`Taxe incitative des flottes ${fleetYear} : @kledg/law ne tient pas de version des articles L421-132-2 et suivants du CIBS pour cette année.`)
      else {
        cite([...threshold.sources, ...law.sources, ...lowEmissionSources])
        const declaration = f.vehicleDeclaration(fleetYear)
        const cars = fleet.filter((x) => x.category === 'tourist').length
        const vans = fleet.length - cars
        const low = fleet.filter((x) => x.qualification !== 'other').length
        const lowCarbon = fleet.filter((x) => x.qualification === 'low-carbon').length
        const unreviewed = fleet.filter((x) => x.category === 'tourist' && x.v.qualification === undefined && x.v.shortLease === undefined).length
        // Cars read low-emission but for the pollutant condition the company has not confirmed
        const pollutantsUnsaid = classed.filter((c) => c.read?.pollutantsUnsaid).length
        out.items.push({
          id: `fleet:${fleetYear}`,
          kind: 'fleet',
          title: `Taxe incitative à l’acquisition de véhicules à faibles émissions ${fleetYear}`,
          form: '3310-A',
          dueDate: null,
          dueLabel: `${declaration.label} Avec les taxes sur les véhicules du registre.`,
          amountCents: law.taxCents,
          amountLabel: `tarif de ${euros(law.tariffCents)} × écart de ${law.gap.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} × taux de renouvellement de ${(law.renewalRate * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`,
          detail: `${fleet.length} véhicules légers utilisés en ${fleetYear} (seuil de ${threshold.thresholdVehicles}) : ${cars} véhicule${cars > 1 ? 's' : ''} de tourisme du registre et ${vans} camionnette${vans > 1 ? 's' : ''}, dont ${low} à faibles émissions (${lowCarbon} à faible empreinte carbone) ; ${integrated.length} autres entrés dans l’année et ${shortLeaseDays} jours de locations de moins d’un an. Écart sur les ${recent.length} véhicules entrés depuis ${fleetYear - 3}.`,
          toConfirm:
            [
              unreviewed > 0
                ? `${unreviewed} véhicule${unreviewed > 1 ? 's' : ''} du registre sans précision : Kledg les classe à faibles émissions ou non selon l’article L224-6-2 du code de l’environnement, sans faible empreinte carbone, loués un an au moins. Précisez-le et ajoutez les camionnettes dans la section Flotte de cette page.`
                : null,
              pollutantsUnsaid > 0
                ? `${pollutantsUnsaid} véhicule${pollutantsUnsaid > 1 ? 's' : ''} du registre, ni électrique${pollutantsUnsaid > 1 ? 's' : ''} ni à hydrogène, dont le CO2 permet les faibles émissions : comptés sans tant que vous n’indiquez pas, dans la section Flotte, que leurs polluants respectent la condition de l’article L224-6-2 (certificat de conformité).`
                : null,
            ]
              .filter((t) => t !== null)
              .join(' ') || null,
          sources: unique([...threshold.sources, ...law.sources, ...lowEmissionSources]),
        })
      }
    }
  }

  // Crypto-asset accounts abroad: the 3916-bis with the return of results due in the year
  for (const ex of f.exercices.filter((e) => e.returnDueDate.startsWith(`${year}-`))) {
    const facts = f.crypto.find((c) => c.exerciceEnd === ex.endDate) ?? null
    out.cryptoQuestions.push({ exerciceEnd: ex.endDate, returnDueDate: ex.returnDueDate, answer: facts })
    if (!facts || facts.foreignAccounts === 0) continue
    // A commercial company established in France that held accounts abroad (CGI art. 1649 bis C)
    const law = cryptoDeclarationOf(ex.returnDueDate)
    if (law === null) {
      notice(`3916-bis de l’exercice clos le ${formatIsoDateFr(ex.endDate)} : @kledg/law ne tient pas de version de l’article 1649 bis C du CGI à cette date.`)
      continue
    }
    if (!law.required) continue
    cite(law.sources)
    const late = !facts.declared && f.today > ex.returnDueDate
    const fine = late || (facts.omissions ?? 0) > 0 ? cryptoFineOf({ asOf: addIsoDays(ex.returnDueDate, 1), undeclared: late ? facts.foreignAccounts : 0, omissions: facts.omissions ?? 0, highestValueCents: facts.highestValueCents ?? 0 }) : null
    if (fine) cite(fine.sources)
    const fineCents = fine ? fine.fineCents : 0
    out.items.push({
      id: `crypto:${ex.endDate}`,
      kind: 'crypto',
      title: `Comptes d’actifs numériques à l’étranger (3916-bis), exercice clos le ${formatIsoDateFr(ex.endDate)}`,
      form: '3916-bis',
      dueDate: ex.returnDueDate,
      dueLabel: facts.declared ? 'Déclarés avec la déclaration de résultat.' : `Avec la déclaration de résultat, au plus tard le ${formatIsoDateFr(ex.returnDueDate)}.`,
      amountCents: fineCents > 0 ? fineCents : null,
      amountLabel: fineCents > 0 ? `amende de ${euros(fineCents)}` : 'aucun montant à payer',
      detail: `${facts.foreignAccounts} compte${facts.foreignAccounts > 1 ? 's' : ''} ou portefeuille${facts.foreignAccounts > 1 ? 's' : ''} auprès de prestataires établis à l’étranger.${fineCents > 0 ? ` L’amende (CGI, art. 1736, X) est de ${euros(fine ? fine.perUndeclaredCents : 0)} par compte non déclaré, dans la limite de ${euros(fine ? fine.capCents : 0)}.` : ''}`,
      toConfirm: facts.highestValueCents === null || facts.highestValueCents === undefined ? 'Indiquez la valeur la plus haute atteinte dans l’année : au-delà de 50 000 €, l’amende double.' : null,
      sources: [...law.sources, ...(fine ? fine.sources : [])],
    })
    if (!facts.declared) out.deadlines.push({ key: ex.endDate, ruleId: '3916-bis', legalDate: ex.returnDueDate, label: `Déclaration 3916-bis des comptes d’actifs numériques à l’étranger, exercice clos le ${formatIsoDateFr(ex.endDate)}`, note: `${facts.foreignAccounts} compte${facts.foreignAccounts > 1 ? 's' : ''} à déclarer avec la déclaration de résultat.` })
  }

  out.sources = [...sources.values()]
  return out
}
