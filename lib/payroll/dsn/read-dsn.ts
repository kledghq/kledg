/**
 * Reads a DSN mensuelle (norm NEODeS, codes in ./codes.ts) to bring a past
 * month into Kledg: the declaration month and SIREN, and for each
 * individual (S21.G00.30) the identity, the contracts (S21.G00.40, their end
 * S21.G00.62) and the payment of the month (S21.G00.50 with its
 * remunerations 51, bonuses 52, benefits in kind 54, other net amounts 58,
 * bases 78 and individual contributions 81).
 *
 * Pure: no database. What the file says is taken as declared; nothing is
 * recomputed here.
 */

import { ValidationError } from '@/lib/accounting/errors'
import type { ContractKind } from '../compute-payslip'
import { BASE, BENEFIT_IN_KIND, BONUS, CONTRACT, NET_ELEMENT, PENSION_CODES, REMUNERATION, URSSAF_CODES, WITHHOLDING_TYPE, lawUrssafIndividualCodes } from './codes'
import { centsFromDsnAmount, dsnBlocks, isoFromDsnDate, parseDsnRubrics, type DsnBlock } from './format'

export interface ReadEmployee {
  nir: string | null
  firstName: string
  lastName: string
  usageName: string | null
  birthDate: string | null
  birthPlace: string | null
  birthDepartment: string | null
  birthCountry: string | null
  addressLine: string | null
  postalCode: string | null
  city: string | null
  employeeNumber: string | null
  jobTitle: string | null
}

export interface ReadContract {
  number: string | null
  kind: ContractKind
  executive: boolean
  startDate: string
  /** The end declared in S21.G00.62, else the planned end of a CDD (S21.G00.40.010). */
  endDate: string | null
  workingTimeShare: number
  conventionalStatus: string | null
  pcsEse: string | null
  idcc: string | null
  endReason: string | null
  fixedTermReason: string | null
}

export interface ReadContribution {
  code: string
  collector: 'urssaf' | 'retraite' | 'autre'
  baseCents: number | null
  amountCents: number
  rateBp: number | null
}

export interface ReadPayment {
  /** Number of the contract the payment refers to (S21.G00.51.010), when given. */
  contractNumber: string | null
  grossCents: number
  basePayCents: number
  restoredPayCents: number
  overtimeHours: number
  overtimePayCents: number
  bonusCents: number
  endIndemnityCents: number
  benefitsInKindCents: number
  overtimeExemptCents: number
  /** Montant net social (S21.G00.58 type 03), null when the DSN does not declare it. */
  socialNetCents: number | null
  cappedBaseCents: number
  /** Réduction générale of the month (individual codes 018 and 106), positive when it lowers the contributions. */
  reductionCents: number
  taxableCents: number
  netPayCents: number
  withholdingCents: number
  /** The rate sent by the DGFiP (S21.G00.50.007 = 01), else null. */
  transmittedRateBp: number | null
  /** Identifier of the transmitted rate (S21.G00.50.008), when the DGFiP sent one. */
  transmittedRateId: string | null
  withholdingRateBp: number
  contributions: ReadContribution[]
}

export interface ReadIndividual {
  employee: ReadEmployee
  contracts: ReadContract[]
  payments: ReadPayment[]
}

export interface ReadDsn {
  month: string
  siren: string
  test: boolean
  individuals: ReadIndividual[]
  warnings: string[]
}

const URSSAF_INDIVIDUAL = new Set(Object.values(URSSAF_CODES).flatMap((codes) => codes.map((c) => c.individual)))
const PENSION_INDIVIDUAL = new Set<string>([...Object.values(PENSION_CODES), '142', '146'])
const REDUCTION_CODES = new Set(['018', PENSION_CODES.reduction])

const text = (v: string | undefined) => (v && v.trim() ? v.trim() : null)
const amount = (v: string | undefined) => centsFromDsnAmount(v) ?? 0
const rateBp = (v: string | undefined) => {
  const n = v === undefined ? NaN : Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

/** MARIE-CLAIRE to Marie-Claire: the norm declares names in upper case. */
export function displayName(value: string): string {
  return value.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())
}

function emptyPayment(): ReadPayment {
  return {
    contractNumber: null,
    grossCents: 0,
    basePayCents: 0,
    restoredPayCents: 0,
    overtimeHours: 0,
    overtimePayCents: 0,
    bonusCents: 0,
    endIndemnityCents: 0,
    benefitsInKindCents: 0,
    overtimeExemptCents: 0,
    socialNetCents: null,
    cappedBaseCents: 0,
    reductionCents: 0,
    taxableCents: 0,
    netPayCents: 0,
    withholdingCents: 0,
    transmittedRateBp: null,
    transmittedRateId: null,
    withholdingRateBp: 0,
    contributions: [],
  }
}

function readEmployee(v: DsnBlock['values']): ReadEmployee {
  const nir = text(v['001'])
  return {
    nir: nir && /^[12378][0-9]{4}(2A|2B|[0-9]{2})[0-9]{6}$/.test(nir) ? nir : null,
    lastName: displayName(text(v['002']) ?? 'Inconnu'),
    usageName: text(v['003']) ? displayName(v['003']) : null,
    firstName: displayName(text(v['004']) ?? 'Inconnu'),
    birthDate: isoFromDsnDate(v['006']),
    birthPlace: text(v['007']) ? displayName(v['007']).slice(0, 60) : null,
    addressLine: text(v['008'])?.slice(0, 120) ?? null,
    postalCode: text(v['009'])?.slice(0, 10) ?? null,
    city: text(v['010']) ? displayName(v['010']).slice(0, 60) : null,
    birthDepartment: text(v['014']) && /^([0-9]{2,3}|2A|2B)$/.test(v['014']) ? v['014'] : null,
    birthCountry: text(v['015']) && /^[A-Z]{2}$/.test(v['015']) ? v['015'] : null,
    employeeNumber: text(v['019'])?.slice(0, 30) ?? null,
    jobTitle: null,
  }
}

function readContract(v: DsnBlock['values']): ReadContract | null {
  const startDate = isoFromDsnDate(v['001'])
  if (!startDate) return null
  const reference = Number(v['012'])
  const contractual = Number(v['013'])
  const share = reference > 0 && contractual > 0 ? Math.min(Math.round((contractual / reference) * 10_000) / 10_000, 1) : 1
  const kind: ContractKind = v['007'] === CONTRACT.nature.fixed_term ? 'fixed_term' : v['007'] === CONTRACT.nature.corporate_officer ? 'corporate_officer' : 'permanent'
  return {
    number: text(v['009']),
    kind,
    executive: kind === 'corporate_officer' || v['003'] === '01' || v['003'] === '02',
    startDate,
    endDate: kind === 'fixed_term' ? isoFromDsnDate(v['010']) : null,
    workingTimeShare: share,
    conventionalStatus: text(v['002']) && /^[0-9]{2}$/.test(v['002']) ? v['002'] : null,
    pcsEse: text(v['004']) && /^[0-9]{3}[a-zA-Z]$/.test(v['004']) ? v['004'].toLowerCase() : null,
    idcc: text(v['017']) && /^[0-9A-Z]{4}$/.test(v['017']) ? v['017'] : null,
    endReason: null,
    fixedTermReason: text(v['021']) && /^[0-9]{2}$/.test(v['021']) ? v['021'] : null,
  }
}

export function readDsn(content: string): ReadDsn {
  const blocks = dsnBlocks(parseDsnRubrics(content))
  const warnings: string[] = []
  const first = (id: string) => blocks.find((b) => b.id === id)?.values ?? {}

  const declaration = first('S20.G00.05')
  if (declaration['001'] && declaration['001'] !== '01') throw new ValidationError('Kledg importe les DSN mensuelles (nature 01) : ce fichier est d’une autre nature.')
  const monthStart = isoFromDsnDate(declaration['005'])
  if (!monthStart) throw new ValidationError('Mois principal déclaré (S20.G00.05.005) absent ou illisible : ce fichier n’est pas une DSN mensuelle.')
  // The URSSAF individual codes of the table, and those @kledg/law gives for the period (forfait social at 20 %, L137-12).
  const urssafIndividual = new Set([...URSSAF_INDIVIDUAL, ...lawUrssafIndividualCodes(monthStart.slice(0, 7))])
  if (declaration['002'] && declaration['002'] !== '01') warnings.push('DSN annule et remplace ou de type autre que normal : Kledg la lit comme la déclaration du mois.')
  const siren = text(first('S21.G00.06')['001']) ?? text(first('S10.G00.01')['001'])
  if (!siren) throw new ValidationError('SIREN de l’entreprise (S21.G00.06.001) absent du fichier DSN.')

  const individuals: ReadIndividual[] = []
  let individual: ReadIndividual | null = null
  let contract: ReadContract | null = null
  let payment: ReadPayment | null = null
  let base: string | null = null
  const unknownCodes = new Set<string>()

  for (const block of blocks) {
    const v = block.values
    switch (block.id) {
      case 'S21.G00.30':
        individual = { employee: readEmployee(v), contracts: [], payments: [] }
        individuals.push(individual)
        contract = null
        payment = null
        base = null
        break
      case 'S21.G00.40':
        if (!individual) break
        contract = readContract(v)
        if (contract) {
          individual.contracts.push(contract)
          individual.employee.jobTitle ??= text(v['006'])?.slice(0, 120) ?? null
        }
        break
      case 'S21.G00.62':
        if (contract) {
          contract.endDate = isoFromDsnDate(v['001']) ?? contract.endDate
          contract.endReason = text(v['002']) && /^[0-9]{3}$/.test(v['002']) ? v['002'] : null
        }
        break
      case 'S21.G00.50':
        if (!individual) break
        payment = emptyPayment()
        payment.taxableCents = amount(v['002'])
        payment.netPayCents = amount(v['004'])
        payment.withholdingRateBp = rateBp(v['006']) ?? 0
        payment.transmittedRateBp = v['007'] === WITHHOLDING_TYPE.transmitted ? payment.withholdingRateBp : null
        // 0 and -1 are not identifiers of a rate (CT, S21.G00.50.008).
        payment.transmittedRateId = v['007'] === WITHHOLDING_TYPE.transmitted && /^[1-9][0-9]{0,17}$/.test(v['008'] ?? '') ? (v['008'] as string) : null
        payment.withholdingCents = amount(v['009'])
        individual.payments.push(payment)
        base = null
        break
      case 'S21.G00.51': {
        if (!payment) break
        const cents = amount(v['013'])
        payment.contractNumber ??= text(v['010'])
        if (v['011'] === REMUNERATION.gross) payment.grossCents += cents
        else if (v['011'] === REMUNERATION.base) payment.basePayCents += cents
        else if (v['011'] === REMUNERATION.restored) payment.restoredPayCents += cents
        else if (v['011'] === REMUNERATION.overtime || v['011'] === '018') {
          payment.overtimePayCents += cents
          payment.overtimeHours += Number(v['012']) || 0
        }
        break
      }
      case 'S21.G00.52':
        if (!payment) break
        if (v['001'] === BONUS.endOfContract) payment.endIndemnityCents += amount(v['002'])
        else payment.bonusCents += amount(v['002'])
        break
      case 'S21.G00.54':
        if (payment) payment.benefitsInKindCents += amount(v['002'])
        if (payment && v['001'] !== BENEFIT_IN_KIND && !['02', '03', '04', '05'].includes(v['001'] ?? '')) warnings.push(`Avantage en nature de type ${v['001']} repris comme un avantage en nature.`)
        break
      case 'S21.G00.58':
        if (payment && v['003'] === NET_ELEMENT.exemptOvertime) payment.overtimeExemptCents += amount(v['004'])
        if (payment && v['003'] === NET_ELEMENT.netSocial) payment.socialNetCents = (payment.socialNetCents ?? 0) + amount(v['004'])
        break
      case 'S21.G00.78':
        base = v['001'] ?? null
        if (payment && base === BASE.capped) payment.cappedBaseCents += amount(v['004'])
        break
      case 'S21.G00.81': {
        if (!payment || !v['001']) break
        const code = v['001']
        const cents = amount(v['004'])
        if (REDUCTION_CODES.has(code)) payment.reductionCents += Math.abs(cents)
        const collector = urssafIndividual.has(code) ? 'urssaf' : PENSION_INDIVIDUAL.has(code) ? 'retraite' : 'autre'
        if (collector === 'autre') unknownCodes.add(code)
        payment.contributions.push({ code, collector, baseCents: v['003'] === undefined ? null : amount(v['003']), amountCents: REDUCTION_CODES.has(code) ? -Math.abs(cents) : cents, rateBp: rateBp(v['007']) })
        break
      }
    }
  }
  if (!individuals.length) throw new ValidationError('Aucun salarié (bloc S21.G00.30) dans le fichier DSN.')
  if (unknownCodes.size) warnings.push(`Cotisations individuelles de codes ${[...unknownCodes].sort().join(', ')} reprises sans leur organisme (prévoyance, mutuelle ou autre).`)
  return { month: monthStart.slice(0, 7), siren, test: first('S10.G00.00')['005'] === '01', individuals, warnings }
}
