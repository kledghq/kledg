/**
 * "Détermination des effectifs et de la valeur ajoutée": form 2033-E-SD
 * (régime simplifié) and form 2059-E-SD (régime normal), 2026, on plain
 * values (pure; inputs in cents, boxes in whole euros, the totals and
 * the value added from `valeurAjoutee` of the 2033-E and 2059-E modules,
 * which add the rounded lines). Same lines on both forms, different box codes.
 *
 * Read in the balances of the income statement accounts of the year
 * (closing entry excluded). The box of each account comes from
 * `casesDuCompte` of the 2033-E and 2059-E modules (notices 2033-NOT-SD and 2032-NOT-SD of the
 * millésime, BOI-CVAE-BASE-20): an account the notice gives to one box
 * without condition is read in that box (ventes 108 / OA, redevances
 * 118 / OK, autres produits de gestion courante 115 / OH with 7583,
 * subventions 113 / OF, achats 121 / ON, services extérieurs 125 / OR,
 * autres charges de gestion courante 148 / OW...); the balance of 603 and
 * 713 taken together goes to 111 / OD when credit, 145 / OQ when debit. An
 * account the notice gives under a condition the account number does not
 * tell (757 to OL or OH, 613 to OR or OS, 742, 63 to OZ, 657 to OY on the
 * 2059-E, 681 to O9, 675 and 775 on the 2033-E...) is never added: its
 * balance is a hint on each box it may go to, and the box says which
 * accounts to check. The headcount, the CVAE frame and the boxes no account
 * feeds are to fill by hand.
 *
 * The headcount (376 / YP) is the average of the headcounts at the end of
 * each quarter (notice 2033-NOT-SD): the one answered on the annexe or the
 * approval of the accounts, else to fill by hand.
 *
 * The form is due when the chiffre d'affaires of the year, ramené à douze
 * mois, exceeds the CVAE threshold of CGI art. 1586 ter (152 500 € HT,
 * Cgi_1586_ter.assujettissement of @kledg/law; notice 2033-NOT-SD, "Les informations du
 * formulaire n° 2033-E-SD doivent être fournies lorsque le chiffre
 * d'affaires [...] est supérieur à 152 500 € HT").
 *
 * The forms of the millésime 2025 (exercices closed before 31 December
 * 2025) have two more lines, read in the comptes 791 to 797 of the PCG
 * before règlement ANC n° 2022-06: the refacturations de frais (105 / OT,
 * total 1) and the transferts de charges deductible from the value added
 * (116 / OI, total 2); both to fill by hand, with the balance of 79 as a
 * hint (the accounts do not say which transfer re-invoices a charge,
 * `casesDuCompte` gives them under a condition).
 */

import type { FiscalYearDuration } from '@/lib/corporate-tax/rules'
import { cvaeYearStatus } from '@/lib/local-taxes/cvae'
import { cvaeTurnoverFullYear } from '@/lib/local-taxes/period'
import type { AccountTotals } from '@/lib/reports/statements/allocation'
import { formatCentsFr } from '@/lib/utils/money'
import * as Cgi1586ter from '@kledg/law/Cgi_1586_ter'
import * as F2033E2025 from '@kledg/law/F2033_2025_2033_e'
import * as F2033E2026 from '@kledg/law/F2033_2026_2033_e'
import * as F2059E2025 from '@kledg/law/F2050_2025_2059_e'
import * as F2059E2026 from '@kledg/law/F2050_2026_2059_e'
import { cents as centsOf, date, decimal, decimalOf, integer, money, textInForce } from '@kledg/law/valeurs'
import { addIsoDays, addIsoMonths } from '@/lib/utils/date'
import { amount, cell, count, accountStarts, eurosAmount, field, lawEuros, lawModule, manual, months, sumCells, text, type LiasseCell, type LiasseForm, type LiasseRow } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2033-E-SD and 2059-E-SD held (2025 and 2026), each to its module
const F2033E = { 2025: { casesDuCompte: F2033E2025.casesDuCompte, effectifsEtMonoEtablissement: F2033E2025.effectifsEtMonoEtablissement, valeurAjoutee: F2033E2025.valeurAjoutee }, 2026: { casesDuCompte: F2033E2026.casesDuCompte, effectifsEtMonoEtablissement: F2033E2026.effectifsEtMonoEtablissement, valeurAjoutee: F2033E2026.valeurAjoutee } }
const F2059E = { 2025: { casesDuCompte: F2059E2025.casesDuCompte, effectifsEtMonoEtablissement: F2059E2025.effectifsEtMonoEtablissement, valeurAjoutee: F2059E2025.valeurAjoutee }, 2026: { casesDuCompte: F2059E2026.casesDuCompte, effectifsEtMonoEtablissement: F2059E2026.effectifsEtMonoEtablissement, valeurAjoutee: F2059E2026.valeurAjoutee } }

// LAW-IN-KLEDG: the boxes of the totals 1, 2 and 3 of the 2033-E-SD and 2059-E-SD in the order `valeurAjoutee` takes them, millésimes 2025 (with 105 / OT and 116 / OI) and 2026 (liasse 2033 cerfa 15948, liasse 2050 cerfa 15949); the modules do not list them
const VALUE_ADDED_LISTS = {
  '2033-E': {
    2025: { turnover: ['108', '118', '119', '105'], other: ['115', '143', '113', '111', '116', '153'] },
    2026: { turnover: ['108', '118', '119'], other: ['115', '143', '113', '111', '153'] },
    charges: ['121', '145', '125', '310', '133', '148', '128', '135', '150'],
  },
  '2059-E': {
    2025: { turnover: ['OA', 'OK', 'OL', 'OT'], other: ['OH', 'OE', 'OF', 'OD', 'OI', 'XT'] },
    2026: { turnover: ['OA', 'OK', 'OL'], other: ['OH', 'OE', 'OF', 'OD', 'XT'] },
    charges: ['ON', 'OQ', 'OR', 'OS', 'OZ', 'OW', 'OU', 'O9', 'OY'],
  },
} as const

/** The totals 1, 2, 3 lists of a form and millésime, read from `cents` (zero when absent). */
function valueAddedInput(form: '2033-E' | '2059-E', millesime: number, cents: Readonly<Record<string, number>>) {
  const lists = VALUE_ADDED_LISTS[form]
  const held = lists[millesime as 2025 | 2026]
  if (!held) throw new Error(`Kledg ne connaît pas les règles du formulaire ${form}-SD (millésime ${millesime}).`)
  const read = (boxes: readonly string[]) => boxes.map((box) => money(cents[box] ?? 0, `${form}-SD ${box}`))
  return { chiffreDAffairesIn: read(held.turnover), autresProduitsIn: read(held.other), chargesIn: read(lists.charges) }
}

/** The conditions of the waiver of form 1330-CVAE-SD, none of which Kledg holds: all false, as the scopes take them. */
const NO_WAIVER = {
  unSeulEtablissementAuSensDeLaCfeIn: false,
  salariesPlusDeTroisMoisHorsDeLEntrepriseIn: false,
  societeCivileDeMoyensIn: false,
  plusieursActivitesDeNaturesDifferentesIn: false,
  plusieursExercicesClosDansLaPeriodeIn: false,
  fusionDansLaPeriodeIn: false,
  immeublesSansSalarieNiEtablissementEnFranceIn: false,
  exerciceDePlusDe12MoisHorsCreationIn: false,
  regimeDesMicroEntreprisesIn: false,
}

export interface ValueAddedCodes {
  employees: string
  apprentices: string
  disabled: string
  craft: string
  sales: string
  royalties: string
  gains: string
  /** Millésime 2025 only: refacturations de frais inscrites au compte de transfert de charges (total 1). */
  chargeRebilling: string
  total1: string
  otherIncome: string
  capitalized: string
  subsidies: string
  stockIncrease: string
  /** Millésime 2025 only: transferts de charges déductibles de la valeur ajoutée (total 2). */
  chargeTransfers: string
  recoveries: string
  total2: string
  purchases: string
  stockDecrease: string
  external: string
  rents: string
  taxes: string
  otherCharges: string
  capitalizedCharges: string
  leasedDepreciation: string
  losses: string
  total3: string
  valueAdded: string
  cvae: string
  mono: string
  turnover12: string
  cvaeEmployees: string
  groupTurnover: string
  periodStart: string
  periodEnd: string
  /** Date de cessation: printed without a code on 2033-E-SD. */
  cessation: string | null
}

/** 2059-E-SD 2026. */
export const VALUE_ADDED_CODES_2059E: ValueAddedCodes = {
  employees: 'YP',
  apprentices: 'YF',
  disabled: 'YG',
  craft: 'RL',
  sales: 'OA',
  royalties: 'OK',
  gains: 'OL',
  chargeRebilling: 'OT',
  total1: 'OX',
  otherIncome: 'OH',
  capitalized: 'OE',
  subsidies: 'OF',
  stockIncrease: 'OD',
  chargeTransfers: 'OI',
  recoveries: 'XT',
  total2: 'OM',
  purchases: 'ON',
  stockDecrease: 'OQ',
  external: 'OR',
  rents: 'OS',
  taxes: 'OZ',
  otherCharges: 'OW',
  capitalizedCharges: 'OU',
  leasedDepreciation: 'O9',
  losses: 'OY',
  total3: 'OJ',
  valueAdded: 'OG',
  cvae: 'SA',
  mono: 'EV',
  turnover12: 'GX',
  cvaeEmployees: 'EY',
  groupTurnover: 'HX',
  periodStart: 'GY',
  periodEnd: 'GZ',
  cessation: 'HR',
}

export const VALUE_ADDED_CODES_2033E: ValueAddedCodes = {
  employees: '376',
  apprentices: '657',
  disabled: '651',
  craft: '861',
  sales: '108',
  royalties: '118',
  gains: '119',
  chargeRebilling: '105',
  total1: '106',
  otherIncome: '115',
  capitalized: '143',
  subsidies: '113',
  stockIncrease: '111',
  chargeTransfers: '116',
  recoveries: '153',
  total2: '144',
  purchases: '121',
  stockDecrease: '145',
  external: '125',
  rents: '310',
  taxes: '133',
  otherCharges: '148',
  capitalizedCharges: '128',
  leasedDepreciation: '135',
  losses: '150',
  total3: '152',
  valueAdded: '137',
  cvae: '117',
  mono: '020',
  turnover12: '022',
  cvaeEmployees: '023',
  groupTurnover: '026',
  periodStart: '024',
  periodEnd: '016',
  cessation: null,
}

export interface ValueAddedInput {
  form: { id: string; number: string }
  /** Notice of the liasse, named in the explanations: 2033-NOT-SD or 2032-NOT-SD. */
  notice: string
  codes: ValueAddedCodes
  fiscalYear: { startDate: string; endDate: string }
  duration: FiscalYearDuration
  /** Balances of the year, closing entry excluded. */
  accounts: readonly AccountTotals[]
  /** Average headcount answered on the annexe or the approval, and where. */
  employees: { value: number; from: 'annexe' | 'approval' } | null
  /** Headcount at the end of each quarter of the exercice, read in the employment contracts of the payroll (quarterEndHeadcounts); null when Kledg cannot tell. */
  quarterEnds?: { days: string[]; headcounts: number[] } | null
  /** Millésime of the liasse (`liasseMillesimeOf` of the closing, the nearest held by @kledg/law). */
  millesime: number
}

interface BoxReading {
  /** Balance of the accounts the notice gives to the box without condition, in the sense of the box. */
  cents: number
  accounts: string[]
  /** Balance of the accounts the notice gives to the box under a condition (a hint only). */
  conditionalCents: number
  conditionalAccounts: string[]
}

/**
 * The accounts of the year read box by box with `casesDuCompte` of the
 * 2033-E or 2059-E module. `incomeBoxes` are read credit minus debit, the others debit
 * minus credit; 603 and 713 are read together (the notice takes their
 * joint balance).
 */
function readBoxes(accounts: readonly AccountTotals[], form: '2059-E' | '2033-E', millesime: number, incomeBoxes: ReadonlySet<string>): Map<string, BoxReading> {
  const boxes = new Map<string, BoxReading>()
  const add = (codes: string[], account: string, debitCents: number, creditCents: number) => {
    const net = creditCents - debitCents
    if (net === 0) return
    const args = { debutsDuNumeroIn: accountStarts(account), soldeDebiteurIn: net < 0 }
    const found = form === '2059-E' ? lawModule(F2059E, millesime, '2059-E-SD').casesDuCompte(args).cases : lawModule(F2033E, millesime, '2033-E-SD').casesDuCompte(args).cases
    for (const { box, conditional } of found.map((c) => ({ box: c.caseDuTableau.tag.replace(/^Case/, ''), conditional: c.sousCondition }))) {
      const r = boxes.get(box) ?? { cents: 0, accounts: [], conditionalCents: 0, conditionalAccounts: [] }
      const value = incomeBoxes.has(box) ? net : -net
      if (conditional) {
        r.conditionalCents += value
        r.conditionalAccounts.push(...codes)
      } else {
        r.cents += value
        r.accounts.push(...codes)
      }
      boxes.set(box, r)
    }
  }
  const isStock = (code: string) => code.startsWith('603') || code.startsWith('713')
  const stock = accounts.filter((a) => isStock(a.code) && (a.debitCents !== 0 || a.creditCents !== 0))
  add(
    stock.map((a) => a.code),
    '603',
    stock.reduce((sum, a) => sum + a.debitCents, 0),
    stock.reduce((sum, a) => sum + a.creditCents, 0),
  )
  for (const a of accounts) if (!isStock(a.code) && /^[67]/.test(a.code)) add([a.code], a.code, a.debitCents, a.creditCents)
  return boxes
}

const frDay = (iso: string) => iso.split('-').reverse().join('/')

export function buildValueAddedForm(input: ValueAddedInput): LiasseForm {
  const form = valueAddedForm(input)
  if (input.notice === '2033-NOT-SD') return form
  const swap = (t: string) => t.replaceAll('notice 2033-NOT-SD', `notice ${input.notice}`)
  return {
    ...form,
    sections: form.sections.map((sec) => ({ ...sec, rows: sec.rows.map((r) => ({ ...r, cells: r.cells.map((c) => (c.note ? { ...c, note: swap(c.note) } : c)) })) })),
    required: { ...form.required, reason: form.required.reason ? swap(form.required.reason) : null },
  }
}

/** A contract of the payroll: its kind (corporate_officer, a mandat social, is not a contrat de travail) and its days. */
export interface ContractSpan {
  kind: string
  startDate: string
  endDate: string | null
}

/**
 * The headcount at the end of each quarter of the exercice: the persons
 * holding a contrat de travail that day (notice 2033-NOT-SD, 376: « l'ensemble
 * des personnes, titulaires d'un contrat de travail, rémunérées directement
 * par l'entreprise »; « la moyenne arithmétique des effectifs à la fin de
 * chacun des trimestres de l'exercice comptable »), the officers on a
 * mandat social left out. Null when salaries are booked and the payroll holds
 * no contract of the exercice: Kledg cannot tell.
 */
// LAW-MISSING: the quarter ends of an exercice that is not a whole number of quarters, notice 2033-NOT-SD (376) and 2032-NOT-SD (YP): Kledg takes the ends of the whole quarters from its first day, and the closing day of an exercice shorter than a quarter
export function quarterEndHeadcounts(fiscalYear: { startDate: string; endDate: string }, contracts: readonly ContractSpan[], salariesBooked: boolean): { days: string[]; headcounts: number[] } | null {
  const employees = contracts.filter((c) => c.kind !== 'corporate_officer' && c.startDate <= fiscalYear.endDate && (c.endDate === null || c.endDate >= fiscalYear.startDate))
  if (employees.length === 0 && salariesBooked) return null
  const days: string[] = []
  for (let k = 1; ; k++) {
    const day = addIsoDays(addIsoMonths(fiscalYear.startDate, 3 * k), -1)
    if (day > fiscalYear.endDate) break
    days.push(day)
  }
  if (days.length === 0) days.push(fiscalYear.endDate)
  return { days, headcounts: days.map((day) => employees.filter((c) => c.startDate <= day && (c.endDate === null || c.endDate >= day)).length) }
}

interface LawValueAdded {
  total1: number
  total2: number
  total3: number
  valueAdded: number
  /** The declaration of the workforce, when the quarter-end headcounts are known: the average (376 / YP) and the turnover brought to twelve months (022 / GX). */
  workforce: { average: number; turnover12: number } | null
}

/**
 * Totals 1, 2, 3 and the value added of the 2033-E-SD or the 2059-E-SD (`valeurAjoutee`), and with
 * the quarter-end headcounts `effectifsEtMonoEtablissement` (the box EV / 020 unticked, no waiver, nothing else typed). Box EV / 020 is not known to Kledg: given unticked, the waiver of the
 * 1330-CVAE-SD it decides is not read; 023 / EY, 026 / HX, 657 / YF, 651 / YG and 861 / RL stay to fill by hand.
 */
function lawValueAdded(input: ValueAddedInput, cents: Record<string, number>): LawValueAdded {
  const { codes, millesime } = input
  const q = input.quarterEnds
  const months = input.duration.months
  const workforce =
    q && months !== null
      ? {
          effectifsALaFinDesTrimestresIn: q.headcounts.map((n, i) => integer(n, `quarterEndHeadcounts[${i}]`)),
          ...NO_WAIVER,
          dureeMoisIn: integer(months, 'months'),
          dateAppreciationIn: date(`${input.fiscalYear.endDate.slice(0, 4)}-01-01`),
          chiffreAffairesDuGroupeIn: money(0),
        }
      : null
  if (codes.valueAdded === 'OG') {
    const m = lawModule(F2059E, millesime, '2059-E-SD')
    const r = m.valeurAjoutee({ ...valueAddedInput('2059-E', millesime, cents), ligneSaIn: money(cents.SA ?? 0) })
    const w = workforce
      ? m.effectifsEtMonoEtablissement({ ...workforce, ligneYfIn: decimal(0), ligneYgIn: decimal(0), ligneRlIn: decimal(0), ligneEvIn: false, ligneOxIn: r.ligneOx, ligneEyIn: integer(0) })
      : null
    return { total1: lawEuros(r.ligneOx), total2: lawEuros(r.ligneOm), total3: lawEuros(r.ligneOj), valueAdded: lawEuros(r.ligneOg), workforce: w ? { average: decimalOf(w.ligneYp), turnover12: lawEuros(w.ligneGx) } : null }
  }
  const m = lawModule(F2033E, millesime, '2033-E-SD')
  const r = m.valeurAjoutee({ ...valueAddedInput('2033-E', millesime, cents), ligne117In: money(cents['117'] ?? 0) })
  const w = workforce
    ? m.effectifsEtMonoEtablissement({
        ...workforce,
        ligne657In: decimal(0),
        ligne651In: decimal(0),
        ligne861In: decimal(0),
        ligne020In: false,
        ligne106In: r.ligne106,
        ligne023In: integer(0),
        debutDeLaPeriodeDeReferenceIn: date(input.fiscalYear.startDate),
        finDeLaPeriodeDeReferenceIn: date(input.fiscalYear.endDate),
      })
    : null
  return { total1: lawEuros(r.ligne106), total2: lawEuros(r.ligne144), total3: lawEuros(r.ligne152), valueAdded: lawEuros(r.ligne137), workforce: w ? { average: decimalOf(w.ligne376), turnover12: lawEuros(w.ligne022) } : null }
}

function valueAddedForm(input: ValueAddedInput): LiasseForm {
  const { accounts, codes } = input
  const income = [codes.sales, codes.royalties, codes.gains, codes.chargeRebilling, codes.otherIncome, codes.capitalized, codes.subsidies, codes.stockIncrease, codes.chargeTransfers, codes.recoveries]
  const read = readBoxes(accounts, codes.valueAdded === 'OG' ? '2059-E' : '2033-E', input.millesime, new Set(income))
  const none: BoxReading = { cents: 0, accounts: [], conditionalCents: 0, conditionalAccounts: [] }
  const readOf = (box: string) => read.get(box) ?? none
  const hintNote = (r: BoxReading) =>
    r.conditionalAccounts.length > 0
      ? `Selon les cas, ajoutez tout ou partie des comptes ${r.conditionalAccounts.join(', ')} (${formatCentsFr(r.conditionalCents)}) : la notice les rattache à cette case sous une condition que les comptes ne disent pas.`
      : undefined
  /** Cents of the computed boxes, for `valeurAjoutee`. */
  const cents: Record<string, number> = {}
  /** A box the accounts feed: the accounts the notice gives to it without condition, the others named in the note. */
  const books = (box: string, label: string) => {
    const r = readOf(box)
    cents[box] = r.cents
    const note = hintNote(r)
    return cell(box, label, amount(r.cents, input.fiscalYear.endDate), 'books', { accounts: r.accounts, ...(note ? { note } : {}) })
  }
  /** A box to fill by hand, with the balance of the accounts the notice may give to it as a hint. */
  const manualBox = (box: string, label: string, note: string) => {
    const r = readOf(box)
    const listed = [...r.accounts, ...r.conditionalAccounts]
    const total = r.cents + r.conditionalCents
    return manual(box, label, listed.length > 0 ? `${note} Comptes à examiner : ${listed.join(', ')}.` : note, total !== 0 ? amount(total, input.fiscalYear.endDate) : undefined)
  }

  // Header and headcount
  const header: LiasseCell[] = [
    cell(null, 'Exercice ouvert le', text(frDay(input.fiscalYear.startDate)), 'record'),
    cell(null, 'Et clos le', text(frDay(input.fiscalYear.endDate)), 'record'),
    input.duration.months !== null
      ? cell(null, 'Données en nombre de mois', months(input.duration.months), 'record')
      : manual(null, 'Données en nombre de mois', `L'exercice ne couvre pas des mois entiers (${input.duration.days} jours) : indiquez sa durée en mois.`),
  ]
  const headcount: LiasseCell[] = [
    input.employees
      ? cell(codes.employees, 'Effectif moyen du personnel', count(input.employees.value), 'answer', {
          note: input.employees.from === 'annexe' ? "Effectif répondu dans l'annexe." : 'Effectif répondu sur la page Approbation des comptes.',
        })
      : manual(codes.employees, 'Effectif moyen du personnel', "Moyenne des effectifs à la fin de chaque trimestre de l'exercice (notice 2033-NOT-SD) : indiquez-le dans l'annexe ou sur la page Approbation des comptes."),
    manual(codes.apprentices, 'Dont apprentis', 'Kledg ne connaît pas les contrats de travail.'),
    manual(codes.disabled, 'Dont handicapés', 'Personnes reconnues par la CDAPH : Kledg ne les connaît pas.'),
    manual(codes.craft, "Effectifs affectés à l'activité artisanale", 'Utile à une exonération ou une réduction de CFE (notice 2033-NOT-SD).'),
  ]

  // I. Chiffre d'affaires de référence CVAE
  const sales = books(codes.sales, 'Ventes de produits fabriqués, prestations de services et marchandises')
  const royalties = books(codes.royalties, 'Redevances pour concessions, brevets, licences et assimilées')
  const gains = manualBox(
    codes.gains,
    "Plus-values de cession d'immobilisations corporelles ou incorporelles si rattachées à une activité normale et courante",
    'Seules les cessions qui entrent dans le cycle de production comptent ici : Kledg ne peut pas le savoir.',
  )
  // Millésime 2025: the transfers of the comptes 791 to 797, which re-invoice charges (total 1) or not (total 2)
  const with2025 = input.millesime === 2025
  const chargeRebilling = manualBox(
    codes.chargeRebilling,
    'Refacturations de frais inscrites au compte de transfert de charges',
    'Les produits des comptes 791 à 797 qui refacturent des frais engagés par l’entreprise (charges externes, impôts et taxes, charges de personnel) : les comptes ne disent pas lesquels.',
  )
  const chargeTransfers = manualBox(
    codes.chargeTransfers,
    'Transferts de charges déductibles de la valeur ajoutée',
    'Les produits des comptes 791 à 797, sauf les refacturations de frais (déjà dans le total 1) et les transferts de charges non déductibles de la valeur ajoutée (charges financières, 796).',
  )
  const turnoverLines = with2025 ? [sales, royalties, gains, chargeRebilling] : [sales, royalties, gains]
  const total1 = sumCells(codes.total1, 'Total 1', turnoverLines)

  // II. Autres produits
  const otherIncome = books(
    codes.otherIncome,
    "Autres produits de gestion courante (hors quotes-parts de résultat sur opérations faites en commun), y compris les plus-values de cession non rattachées à une activité normale et courante",
  )
  const capitalized = manualBox(
    codes.capitalized,
    'Production immobilisée à hauteur des seules charges déductibles ayant concouru à sa formation',
    'Seules les charges déductibles de la valeur ajoutée comptent : le compte 72 seul ne le dit pas.',
  )
  const subsidies = books(codes.subsidies, "Subventions d'exploitation reçues et certains abandons de créances à caractère commercial")
  const stockIncrease = books(codes.stockIncrease, 'Variation positive des stocks')
  const recoveries = manualBox(
    codes.recoveries,
    "Rentrées sur créances amorties lorsqu'elles se rapportent au résultat d'exploitation",
    "La notice range les rentrées sur créances amorties (7583) dans les autres produits de gestion courante : reportez ici seulement celles qu'elle vise pour cette ligne.",
  )
  const otherIncomeLines = with2025 ? [otherIncome, capitalized, subsidies, stockIncrease, chargeTransfers, recoveries] : [otherIncome, capitalized, subsidies, stockIncrease, recoveries]
  const total2 = sumCells(codes.total2, 'Total 2', otherIncomeLines)

  // III. Charges
  const purchases = books(codes.purchases, 'Achats')
  const stockDecrease = books(codes.stockDecrease, 'Variation négative des stocks')
  const external = books(codes.external, "Services extérieurs, à l'exception des loyers et des redevances")
  const rents = manualBox(
    codes.rents,
    "Loyers et redevances, à l'exception de ceux afférents à des immobilisations corporelles mises à disposition dans le cadre d'une convention de location-gérance ou de crédit-bail ou encore d'une convention de location de plus de 6 mois",
    'Les loyers de biens corporels pris en location pour plus de six mois, en crédit-bail ou en location-gérance ne se déduisent pas : Kledg ne connaît pas la durée des contrats.',
  )
  const taxes = manualBox(
    codes.taxes,
    'Taxes déductibles de la valeur ajoutée',
    "Parmi les impôts et taxes (631 à 638), seules les taxes sur le chiffre d'affaires et assimilées et les contributions indirectes se déduisent.",
  )
  const otherCharges = books(codes.otherCharges, 'Autres charges de gestion courante (hors quotes-parts de résultat sur opérations faites en commun)')
  const capitalizedCharges = manualBox(codes.capitalizedCharges, 'Charges déductibles de la valeur ajoutée afférente à la production immobilisée déclarée', 'Va avec la ligne de la production immobilisée.')
  const leasedDepreciation = manualBox(
    codes.leasedDepreciation,
    "Fraction déductible de la valeur ajoutée des dotations aux amortissements afférentes à des immobilisations corporelles mises à disposition dans le cadre d'une convention de location-gérance ou de crédit-bail ou encore d'une convention de location de plus de 6 mois",
    'Seulement pour les biens donnés en location plus de six mois, en crédit-bail ou en location-gérance.',
  )
  const losses = manualBox(
    codes.losses,
    "Moins-values de cession d'immobilisations corporelles ou incorporelles rattachées ou non à une activité normale et courante",
    'Différence entre la valeur comptable et le prix de chaque cession : Kledg ne rapproche pas les cessions une à une.',
  )
  const total3 = sumCells(codes.total3, 'Total 3', [purchases, stockDecrease, external, rents, taxes, otherCharges, capitalizedCharges, leasedDepreciation, losses])

  // IV. Valeur ajoutée: the totals and the value added from `valeurAjoutee`
  const law = lawValueAdded(input, cents)
  // The average headcount from the payroll contracts, through the law, in place of an answer
  const warnings: string[] = []
  if (law.workforce && input.quarterEnds) {
    const days = input.quarterEnds.days.map(frDay).join(', ')
    headcount[0] = cell(codes.employees, 'Effectif moyen du personnel', count(law.workforce.average), 'record', {
      note: `Moyenne des effectifs à la fin des trimestres de l'exercice (${days} : ${input.quarterEnds.headcounts.join(', ')}), lus dans les contrats de travail de la paie, hors mandataires sociaux.`,
    })
    if (input.employees && input.employees.value !== law.workforce.average) {
      warnings.push(`L'effectif moyen répondu ${input.employees.from === 'annexe' ? "dans l'annexe" : 'sur la page Approbation des comptes'} (${input.employees.value.toLocaleString('fr-FR')}) diffère de celui des contrats de travail de la paie (${law.workforce.average.toLocaleString('fr-FR')}) : le tableau retient celui des contrats.`)
    }
  }
  const headcountValue = law.workforce ? law.workforce.average : input.employees?.value
  total1.value = eurosAmount(law.total1)
  total2.value = eurosAmount(law.total2)
  total3.value = eurosAmount(law.total3)
  const [t1, t2, t3] = [law.total1, law.total2, law.total3]
  const pending = [...(total1.pending ?? []), ...(total2.pending ?? []), ...(total3.pending ?? [])]
  const valueAdded: LiasseCell = { box: codes.valueAdded, label: 'Calcul de la valeur ajoutée (total 1 + total 2 - total 3)', value: eurosAmount(law.valueAdded), source: 'books', ...(pending.length ? { pending } : {}) }

  // V. CVAE: left out for a year the CVAE no longer exists (abolished from 2030, CGI art. 1586 ter to 1586 septies: no text of
  // @kledg/law after its last year)
  const year = Number(input.fiscalYear.endDate.slice(0, 4))
  const abolished = cvaeYearStatus(year) === 'abolished'
  const cvae = abolished ? [] : [
    // The value added computed above, as a hint: only the company knows whether it has an exemption of CFE to take off
    manual(codes.cvae, 'Valeur ajoutée assujettie à la CVAE', 'La valeur ajoutée diminuée des exonérations de plein droit de CFE (articles 1449 à 1463 B du CGI) ; 0 si elle est négative. Sans exonération, c’est la valeur ajoutée calculée.', eurosAmount(Math.max(law.valueAdded, 0))),
    manual(codes.mono, 'Mono-établissement au sens de la CVAE (case à cocher)', 'Conditions de la notice 1330-CVAE-SD.'),
    {
      ...cell(
        codes.turnover12,
        "Chiffre d'affaires de référence CVAE (report de la ligne du total 1, le cas échéant ajusté à 12 mois)",
        law.workforce ? eurosAmount(law.workforce.turnover12) : amount(cvaeTurnoverFullYear(year, t1 * 100, input.duration), input.fiscalYear.endDate),
        'books',
      ),
      ...(total1.pending ? { pending: total1.pending } : {}),
    },
    // No employee answered: no salarié to spread among the establishments (notice 1330-CVAE-SD)
    headcountValue === 0
      ? law.workforce
        ? cell(codes.cvaeEmployees, 'Effectifs au sens de la CVAE', count(0), 'record', { note: 'Aucun salarié, d’après les contrats de travail de la paie.' })
        : cell(codes.cvaeEmployees, 'Effectifs au sens de la CVAE', count(0), 'answer', { note: 'Aucun salarié, d’après l’effectif répondu.' })
      : manual(codes.cvaeEmployees, 'Effectifs au sens de la CVAE', 'Notice 1330-CVAE-SD, répartition des salariés.'),
    manual(codes.groupTurnover, "Chiffre d'affaires du groupe économique (entreprises répondant aux conditions de détention fixées à l'article 223 A du CGI)", "Somme des chiffres d'affaires des sociétés du groupe économique."),
    cell(codes.periodStart, 'Période de référence : début', text(frDay(input.fiscalYear.startDate)), 'record', { note: "L'exercice de douze mois clos au cours de l'année d'imposition (notice 2033-NOT-SD)." }),
    cell(codes.periodEnd, 'Période de référence : fin', text(frDay(input.fiscalYear.endDate)), 'record'),
    manual(codes.cessation, 'Date de cessation', "Seulement en cas de cessation d'activité."),
  ]

  const turnover = readOf(codes.sales).cents
  // Due above the CVAE threshold (CGI art. 1586 ter) of the year of the closing, on the turnover brought to a full year (art. 1586 quinquies, II, `cvaeFullYearTurnover`)
  const annual = abolished ? 0 : cvaeTurnoverFullYear(year, Math.max(turnover, 0), input.duration)
  const yearStart = `${year}-01-01`
  const cvaeLaw = abolished || !textInForce(Cgi1586ter, yearStart) ? null : Cgi1586ter.assujettissement({ dateAppreciationIn: date(yearStart), chiffreAffairesIn: money(annual, 'turnoverCents') })
  const required = !cvaeLaw || cvaeLaw.soumise
  const fields = (prefix: string, list: LiasseCell[]): LiasseRow[] => list.map((c, i) => ({ ...field(`${prefix}-${i}`, c), total: c.label.startsWith('Total') || c === valueAdded }))
  return {
    id: input.form.id,
    number: input.form.number,
    title: 'Détermination des effectifs et de la valeur ajoutée',
    sections: [
      { id: 'header', title: 'Exercice', columns: null, rows: fields('header', header) },
      { id: 'headcount', title: 'Déclaration des effectifs', columns: null, rows: fields('headcount', headcount) },
      { id: 'turnover', title: "I. Chiffre d'affaires de référence CVAE", columns: null, rows: fields('turnover', [...turnoverLines, total1]) },
      { id: 'other-income', title: 'II. Autres produits à retenir pour le calcul de la valeur ajoutée', columns: null, rows: fields('other-income', [...otherIncomeLines, total2]) },
      {
        id: 'charges',
        title: 'III. Charges à retenir pour le calcul de la valeur ajoutée',
        columns: null,
        rows: fields('charges', [purchases, stockDecrease, external, rents, taxes, otherCharges, capitalizedCharges, leasedDepreciation, losses, total3]),
      },
      { id: 'value-added', title: 'IV. Valeur ajoutée produite', columns: null, rows: fields('value-added', [valueAdded]) },
      ...(abolished ? [] : [{ id: 'cvae', title: 'V. Cotisation sur la valeur ajoutée des entreprises', columns: null, rows: fields('cvae', cvae) }]),
    ],
    checks: [],
    warnings: [
      ...warnings,
      ...(t1 + t2 - t3 < 0 ? ['La valeur ajoutée calculée est négative : la valeur ajoutée assujettie à la CVAE se déclare alors pour 0.'] : []),
      ...(abolished ? [`La CVAE n’existe plus pour ${year} (CGI, art. 1586 ter et suivants) : le cadre V de la cotisation sur la valeur ajoutée est sans objet.`] : []),
      ...(abolished || cvaeLaw ? [] : [`Kledg ne connaît pas de seuil de CVAE (article 1586 ter du CGI) pour ${year} : le tableau est présenté comme exigé.`]),
    ],
    required: required
      ? { value: true, reason: null }
      : {
          value: false,
          reason: `Chiffre d'affaires ramené à douze mois de ${formatCentsFr(annual)}, inférieur ou égal à ${cvaeLaw ? formatCentsFr(centsOf(cvaeLaw.seuil)) : ''} : les informations de ce tableau ne sont pas exigées (notice 2033-NOT-SD).`,
        },
  }
}
