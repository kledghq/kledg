/**
 * The DSN mensuelle of a month (norm NEODeS, codes in ./codes.ts) written
 * from the payslips Kledg computed: the sending and the declaration, the
 * company and its establishment, the payments to the URSSAF, the AGIRC-ARRCO
 * group and the DGFiP when an IBAN is given, the URSSAF bordereau by CTP, and
 * for each employee the individual, the contract, the payment with its
 * remunerations, bonuses, benefits in kind, bases and individual
 * contributions.
 *
 * Pure: the caller gives the date of the file and its order number. What a
 * DSN needs and Kledg does not hold is refused with the list of what to fill
 * in (French 400); what Kledg leaves out comes back as warnings.
 */

import { ValidationError } from '@/lib/accounting/errors'
import { lastDayOfMonth } from '@/lib/utils/date'
import type { ContractKind, PayslipLine } from '../compute-payslip'
import type { PayslipView } from '../pay-period.service'
import { ACTIVITY, APPRENTICESHIP_BALANCE, BASE, BENEFIT_IN_KIND, BONUS, CONTACT_TYPE, CONTRACT, DEATH_COVER, DECLARATION, DECLARATION_TYPE, END_OF_FIXED_TERM, NET_ELEMENT, NORM_BY_YEAR, PAYMENT, PENSION_CODES, PENSION_SCHEME, QUALIFIER, REMUNERATION, SENDING, SOFTWARE, URSSAF_CODES, WITHHOLDING_TYPE, lawUrssafCodes, type UrssafCode } from './codes'
import { dsnAmount, dsnDate, dsnRate, serializeDsn, type DsnRubric } from './format'

export interface DsnAddress {
  street: string
  postalCode: string
  city: string
}

export interface DsnEmployer {
  siren: string
  name: string
  /** APE code of the company, 62.01Z or 6201Z. */
  activityCode: string | null
  headOffice: DsnAddress | null
  establishment: { siret: string; activityCode: string | null; address: DsnAddress | null } | null
  contact: { name: string | null; email: string | null; phone: string | null }
  urssafId: string | null
  pensionId: string | null
  paymentIban: string | null
  accidentRiskCode: string | null
  accidentRateBp: number | null
  /** INSEE code of the commune of the establishment, for the versement mobilité. */
  inseeCode?: string | null
  /** The death-cover contract of cadres (S21.G00.15). */
  deathCover?: { contractRef: string | null; insurerCode: string | null; delegateCode: string | null } | null
}

export interface DsnEmployee {
  firstName: string
  lastName: string
  usageName: string | null
  jobTitle: string | null
  employeeNumber: string | null
  nir: string | null
  birthDate: string | null
  birthPlace: string | null
  birthDepartment: string | null
  birthCountry: string | null
  addressLine: string | null
  postalCode: string | null
  city: string | null
}

export interface DsnContract {
  id: string
  kind: ContractKind
  executive: boolean
  startDate: string
  endDate: string | null
  workingTimeShare: number
  contractNumber: string | null
  conventionalStatus: string | null
  pcsEse: string | null
  idcc: string | null
  endReason: string | null
  fixedTermReason: string | null
  /** Identifier of the withholding rate sent by the DGFiP (S21.G00.50.008). */
  withholdingRateId?: string | null
}

export interface DsnInput {
  month: string
  /** Date the pay is paid (S21.G00.50.001), yyyy-mm-dd; null or absent: the last day of the month. */
  paymentDate?: string | null
  test: boolean
  /** Order number of the declaration (S20.G00.05.004), unique for the company. */
  orderNumber: number
  /** Day the file is made, yyyy-mm-dd. */
  createdOn: string
  /** The declaration this one replaces (annule et remplace intégral, S20.G00.05.002 type 03, .006 its identifier). */
  replaces?: DsnDeclarationId | null
  employer: DsnEmployer
  /** Solde of the taxe d'apprentissage of the previous year, as @kledg/law gives it (declared base and amount), for the DSN of April. */
  apprenticeshipBalance?: { year: number; baseCents: number; amountCents: number } | null
  payslips: Array<{ employee: DsnEmployee; contract: DsnContract; payslip: PayslipView }>
}

/** A declaration sent: the day its file was made and its order number (S20.G00.05.007 and .004). */
export interface DsnDeclarationId {
  createdOn: string
  orderNumber: number
}

/** S20.G00.05.006: the day the replaced or cancelled file was made, JJMMAAAA, then its order number. */
export const declarationIdOf = (id: DsnDeclarationId) => `${dsnDate(id.createdOn)}${id.orderNumber}`

export interface DsnOutput {
  /** The rubrics written, in order (the signalement of an end of contract is made from them). */
  rubrics: DsnRubric[]
  content: string
  fileName: string
  /** What the file leaves out, in French. */
  warnings: string[]
  urssafTotalCents: number
  withholdingTotalCents: number
}

/** Upper case without diacritics nor characters outside letters, digits, space and hyphen (CT §3.6, §3.7). */
export function plainText(value: string, max: number): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, max)
}

/** Free text of Latin-1 (CT §3.5), without apostrophes nor line breaks. */
export const latin1 = (value: string, max: number) =>
  value
    .replace(/[’']/g, ' ')
    .replace(/[^ -ÿ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

const apeCode = (code: string | null) => (code ? code.replace(/[.\s]/g, '').toUpperCase() : null)
const hours = (n: number) => n.toFixed(2)
const sumOf = (values: number[]) => values.reduce((s, v) => s + v, 0)
const euroRounded = (cents: number) => Math.round(cents / 100) * 100

/** Number of the contract (S21.G00.40.009, 5 to 20 characters): the one given, else made from its id. */
export const contractNumberOf = (c: Pick<DsnContract, 'id' | 'contractNumber'>) => (c.contractNumber && c.contractNumber.length >= 5 ? c.contractNumber : `K${c.id.replace(/[^A-Za-z0-9]/g, '').slice(-12).toUpperCase()}`)

const CSG_LINES = new Set(['csg-deductible', 'csg-non-deductible', 'crds'])

/** The URSSAF codes of a payslip line in the DSN of `month`: the FNAL and formation by the case that applied, the forfait social at 20 % and the L137-12 contribution from @kledg/law. */
function urssafCodes(line: PayslipLine, month: string): UrssafCode[] | null {
  if (line.collector !== 'urssaf') return null
  const law = lawUrssafCodes(line.key, month)
  if (law !== undefined) return law
  if (line.key === 'fnal') return URSSAF_CODES[line.variant === 'totalite' ? 'fnal-totalite' : 'fnal-plafonne']
  if (line.key === 'formation') return URSSAF_CODES[line.variant === '11' ? 'formation-11' : 'formation-moins-11']
  return URSSAF_CODES[line.key] ?? null
}

/** The withholding rate applied is one the DGFiP sent (not the neutral grid). */
const transmittedRate = (payslip: PayslipView) => payslip.withholdingKind === 'pas' && payslip.withholdingRateBp !== null && !payslip.notes.some((n) => n.includes('taux neutre'))

/** The prélèvement à la source the DSN declares: none for an employee domiciled abroad, whose withholding of CGI art. 182 A goes on the 2494-SD (CGI art. 1671 A). */
const pasOf = (payslip: PayslipView) => (payslip.withholdingKind === 'non-resident' ? { rateBp: 0, cents: 0 } : { rateBp: payslip.withholdingRateBp ?? 0, cents: payslip.withholdingCents })

/** What the DSN needs and is missing, by person: a French 400 listing it. */
function checkInput(input: DsnInput) {
  const missing: string[] = []
  const e = input.employer
  if (!e.establishment) missing.push('l’établissement employeur (SIRET)')
  if (!apeCode(e.activityCode) && !apeCode(e.establishment?.activityCode ?? null)) missing.push('le code APE de la société')
  if (!e.contact.name || !e.contact.email || !e.contact.phone) missing.push('le nom, l’e-mail et le téléphone du contact DSN')
  if (!e.urssafId) missing.push('le SIRET de l’URSSAF')
  if (!e.accidentRiskCode) missing.push('le code risque accident du travail')
  const lines = input.payslips.flatMap((p) => p.payslip.lines)
  if (lines.some((l) => l.key === 'versement-mobilite') && !e.inseeCode) missing.push('le code INSEE de la commune de l’établissement, pour le versement mobilité (réglages de la paie)')
  if (lines.some((l) => l.collector === 'prevoyance') && (!e.deathCover?.contractRef || !e.deathCover.insurerCode)) missing.push('la référence du contrat de prévoyance des cadres et le code de l’organisme assureur (réglages de la paie)')
  for (const { employee: p, contract: c, payslip } of input.payslips) {
    const who = `${p.firstName} ${p.lastName}`
    const lacks = [
      !p.nir && 'NIR',
      !p.birthDate && 'date de naissance',
      !p.birthDepartment && 'département de naissance',
      !p.birthCountry && 'pays de naissance',
      !p.jobTitle && 'emploi',
      !c.pcsEse && 'PCS-ESE',
      c.kind === 'fixed_term' && !c.fixedTermReason && 'motif de recours du CDD',
      c.endDate && c.endDate.startsWith(input.month) && c.kind !== 'fixed_term' && !c.endReason && (c.kind === 'corporate_officer' ? 'motif de fin du mandat' : 'motif de fin du contrat'),
      transmittedRate(payslip) && !c.withholdingRateId && 'identifiant du taux de prélèvement à la source (compte rendu de la DGFiP)',
    ].filter(Boolean)
    if (lacks.length) missing.push(`${who} : ${lacks.join(', ')}`)
    if (payslip.source !== 'kledg') missing.push(`${who} : bulletin importé d’une DSN, qui ne se déclare pas de nouveau`)
  }
  if (missing.length) throw new ValidationError(`La DSN ne peut pas être produite. À renseigner : ${missing.join(' ; ')}.`)
  // A contribution collected by the URSSAF that Kledg has no DSN code for would be left out of the bordereau: refused.
  const undeclared = [...new Set(lines.filter((l) => l.collector === 'urssaf' && !urssafCodes(l, input.month)).map((l) => l.label))]
  if (undeclared.length) throw new ValidationError(`La DSN de Kledg ne déclare pas encore\u00a0: ${undeclared.join(', ')}. Déposez la DSN de ce mois avec un autre logiciel ou sur net-entreprises.fr.`)
}

export function writeDsn(input: DsnInput): DsnOutput {
  const year = Number(input.month.slice(0, 4))
  const norm = NORM_BY_YEAR[year]
  if (!norm) throw new ValidationError(`Kledg écrit la DSN selon la norme P26V01, celle des mois de 2026 : pas encore pour ${year}.`)
  if (!input.payslips.length) throw new ValidationError(`Aucun bulletin en ${input.month} : une DSN sans salarié se dépose sur net-entreprises.fr.`)
  checkInput(input)

  const e = input.employer
  const establishment = e.establishment as NonNullable<DsnEmployer['establishment']>
  const monthStart = `${input.month}-01`
  const monthEnd = `${input.month}-${String(lastDayOfMonth(year, Number(input.month.slice(5, 7)))).padStart(2, '0')}`
  const first = dsnDate(monthStart)
  const last = dsnDate(monthEnd)
  const warnings: string[] = []
  const out: DsnRubric[] = []
  const put = (block: string, rubrics: Array<[string, string | null | undefined]>) => {
    for (const [n, value] of rubrics) if (value !== null && value !== undefined && value !== '') out.push({ id: `${block}.${n}`, value })
  }
  const address = (a: DsnAddress | null) => (a ? { street: latin1(a.street, 50), postalCode: a.postalCode.replace(/\s/g, '').slice(0, 5), city: plainText(a.city, 50) } : null)

  // Sending, sender and its contact (S10).
  put('S10.G00.00', [['001', SOFTWARE.name], ['002', SOFTWARE.editor], ['005', input.test ? SENDING.test : SENDING.real], ['006', norm], ['007', '01'], ['008', '01']])
  const head = address(e.headOffice ?? establishment.address)
  put('S10.G00.01', [['001', e.siren], ['002', establishment.siret.slice(9)], ['003', latin1(e.name, 60)], ['004', head?.street], ['005', head?.postalCode], ['006', head?.city]])
  const contactName = plainText(e.contact.name as string, 80)
  const phone = (e.contact.phone as string).replace(/[^0-9+]/g, '').slice(0, 20)
  put('S10.G00.02', [['002', contactName], ['004', e.contact.email], ['005', phone]])

  // Declaration and its contact (S20).
  const replaces = input.replaces ?? null
  put('S20.G00.05', [
    ['001', DECLARATION.nature],
    ['002', replaces ? DECLARATION_TYPE.replace : DECLARATION.type],
    ['003', DECLARATION.fraction],
    ['004', String(input.orderNumber)],
    ['005', first],
    ['006', replaces ? declarationIdOf(replaces) : null],
    ['007', dsnDate(input.createdOn)],
    ['008', DECLARATION.scope],
    ['010', DECLARATION.currency],
  ])
  put('S20.G00.07', [['001', contactName], ['002', phone], ['003', e.contact.email], ['004', CONTACT_TYPE]])

  // Company and establishment (S21.G00.06, S21.G00.11).
  const ape = apeCode(e.activityCode) ?? apeCode(establishment.activityCode)
  put('S21.G00.06', [['001', e.siren], ['003', ape], ['004', head?.street], ['005', head?.postalCode], ['006', head?.city]])
  const place = address(establishment.address) ?? head
  const agreements = input.payslips.map((p) => p.contract.idcc ?? CONTRACT.noAgreement)
  const mainAgreement = agreements.sort((a, b) => agreements.filter((x) => x === b).length - agreements.filter((x) => x === a).length)[0]
  put('S21.G00.11', [['001', establishment.siret.slice(9)], ['002', apeCode(establishment.activityCode) ?? ape], ['003', place?.street], ['004', place?.postalCode], ['005', place?.city], ['022', mainAgreement]])

  // Amounts due to each collector.
  const allLines = input.payslips.flatMap((p) => p.payslip.lines)
  // The solde of the taxe d'apprentissage of the previous year is declared with the DSN of April (C. trav. art. L6241-2, II).
  const balance = input.month.endsWith('-04') ? (input.apprenticeshipBalance ?? null) : null
  const urssafTotalCents = sumOf(allLines.filter((l) => l.collector === 'urssaf').map((l) => l.employeeCents + l.employerCents)) + (balance?.amountCents ?? 0)
  const pensionTotalCents = sumOf(allLines.filter((l) => l.collector === 'retraite').map((l) => l.employeeCents + l.employerCents))
  const withholdingTotalCents = sumOf(input.payslips.map((p) => pasOf(p.payslip).cents))
  const abroad = input.payslips.filter((p) => p.payslip.withholdingKind === 'non-resident' && p.payslip.withholdingCents > 0)
  if (abroad.length) warnings.push(`Retenue à la source des salariés domiciliés hors de France (CGI, art. 182 A)\u00a0: ${abroad.map((p) => `${p.employee.firstName} ${p.employee.lastName}, ${dsnAmount(p.payslip.withholdingCents).replace('.', ',')}\u00a0€`).join('\u00a0; ')}. Elle ne se déclare pas comme prélèvement à la source dans la DSN mais sur la 2494-SD du trimestre (page Échéances).`)
  if (input.month.endsWith('-04') && !balance && allLines.some((l) => l.key === 'taxe-apprentissage')) warnings.push(`Taxe d’apprentissage : aucun bulletin de ${Number(input.month.slice(0, 4)) - 1} dans Kledg, le solde de cette année-là (0,09 % de la masse salariale) n’est pas déclaré ; importez ses DSN ou déclarez-le vous-même.`)
  if (balance) warnings.push(`Taxe d’apprentissage : le solde de ${balance.year} (${dsnAmount(balance.amountCents).replace('.', ',')} €) est déclaré dans cette DSN ; il n’est pas dans l’écriture de paie du mois, comptabilisez-le (6333 et 431).`)
  if (allLines.some((l) => l.key === 'maladie' || l.key === 'allocations-familiales')) warnings.push('Maladie et allocations familiales : le bordereau déclare les assiettes des CTP 635 et 430, mais chaque salarié porte la cotisation entière sous les codes 075 et 074 ; vérifiez avec DSN-val la répartition avec les codes 907 et 102.')

  // Adhésion to the death-cover contract (S21.G00.15), when a payslip of the month carries it.
  const deathCover = allLines.some((l) => l.collector === 'prevoyance') ? (e.deathCover ?? null) : null
  if (deathCover) {
    put('S21.G00.15', [['001', latin1(deathCover.contractRef as string, 30)], ['002', deathCover.insurerCode], ['003', deathCover.delegateCode], ['004', DEATH_COVER.covered], ['005', DEATH_COVER.adhesionId]])
    warnings.push('Prévoyance des cadres : la DSN déclare l’affiliation et la cotisation ; le versement à l’organisme assureur reste à faire selon votre contrat.')
  }

  // Cotisation établissement (S21.G00.82): the solde of the taxe d'apprentissage, attached to the previous year.
  if (balance) put('S21.G00.82', [['001', dsnAmount(balance.amountCents)], ['002', APPRENTICESHIP_BALANCE.establishmentCode], ['003', dsnDate(`${balance.year}-01-01`)], ['004', dsnDate(`${balance.year}-12-31`)], ['005', e.urssafId]])

  // Payments (S21.G00.20), when an IBAN is given.
  if (e.paymentIban) {
    put('S21.G00.20', [['001', e.urssafId], ['004', e.paymentIban], ['005', dsnAmount(Math.max(euroRounded(urssafTotalCents), 0))], ['006', first], ['007', last], ['010', PAYMENT.sepa]])
    if (pensionTotalCents > 0) {
      if (e.pensionId) put('S21.G00.20', [['001', e.pensionId], ['004', e.paymentIban], ['005', dsnAmount(pensionTotalCents)], ['006', first], ['007', last], ['010', PAYMENT.sepa]])
      else warnings.push('Retraite complémentaire : sans SIRET du groupe AGIRC-ARRCO, son paiement n’est pas écrit.')
    }
    if (withholdingTotalCents > 0) put('S21.G00.20', [['001', PAYMENT.dgfip], ['002', PAYMENT.dgfipEntity], ['004', e.paymentIban], ['005', dsnAmount(euroRounded(withholdingTotalCents))], ['006', first], ['007', last], ['010', PAYMENT.sepa]])
  } else {
    warnings.push('Aucun IBAN prélevé dans les réglages : la DSN n’ordonne aucun paiement (blocs S21.G00.20).')
  }

  // URSSAF bordereau (S21.G00.22) and its contributions by CTP (S21.G00.23).
  put('S21.G00.22', [['001', e.urssafId], ['003', first], ['004', last], ['005', dsnAmount(urssafTotalCents)]])
  type Aggregate = { ctp: string; qualifier: string; deduction: boolean; baseCents: number; amountCents: number; rateBp: number | null; commune: string | null }
  const aggregates = new Map<string, Aggregate>()
  const aggregate = (code: UrssafCode, baseCents: number, amountCents: number, rateBp: number | null = null) => {
    // The versement mobilité is declared by commune and rate (DIDA, CTP 900); the establishment has one commune.
    const key = code.byCommune ? `${code.ctp}-${code.qualifier}-${rateBp}` : `${code.ctp}-${code.qualifier}`
    const a = aggregates.get(key) ?? { ctp: code.ctp, qualifier: code.qualifier, deduction: code.deduction ?? false, baseCents: 0, amountCents: 0, rateBp: code.byCommune ? rateBp : null, commune: code.byCommune ? (e.inseeCode ?? null) : null }
    a.baseCents += baseCents
    a.amountCents += amountCents
    aggregates.set(key, a)
  }
  for (const { payslip } of input.payslips) {
    const capped = payslip.lines.find((l) => l.key === 'vieillesse-plafonnee')?.baseCents ?? 0
    // CTP 100 is declared once per base, whatever the lines it gathers.
    aggregate(URSSAF_CODES['vieillesse-plafonnee'][0], capped, 0)
    aggregate(URSSAF_CODES['vieillesse-deplafonnee'][0], payslip.grossCents, 0)
    const seen = new Set<string>()
    for (const line of payslip.lines) {
      for (const code of urssafCodes(line, input.month) ?? []) {
        if (code.ctp === '100') continue
        const key = `${code.ctp}-${code.qualifier}`
        // CSG and CRDS share CTP 260 and its base, counted once; the forfait social at 20 % of the intéressement and of
        // the participation add their bases under CTP 012.
        const shared = CSG_LINES.has(line.key)
        const base = shared && seen.has(key) ? 0 : (line.baseCents ?? 0)
        if (shared) seen.add(key)
        aggregate(code, code.deduction ? 0 : base, line.employeeCents + line.employerCents, line.employerRateBp)
      }
    }
  }
  if (balance) aggregate({ ctp: APPRENTICESHIP_BALANCE.ctp, qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '' }, balance.baseCents, balance.amountCents)
  for (const a of [...aggregates.values()].sort((x, y) => x.ctp.localeCompare(y.ctp) || y.qualifier.localeCompare(x.qualifier))) {
    if (a.deduction) {
      if (a.amountCents !== 0) put('S21.G00.23', [['001', a.ctp], ['002', a.qualifier], ['005', dsnAmount(Math.abs(a.amountCents))]])
      continue
    }
    const rate = a.ctp === '100' && a.qualifier === QUALIFIER.other && e.accidentRateBp !== null ? dsnRate(e.accidentRateBp) : a.rateBp !== null ? dsnRate(a.rateBp) : null
    put('S21.G00.23', [['001', a.ctp], ['002', a.qualifier], ['003', rate], ['004', dsnAmount(a.baseCents)], ['006', a.commune]])
  }

  // Individuals (S21.G00.30) with their contract (40, 62, 71) and payment (50 and below).
  for (const { employee: p, contract: c, payslip } of input.payslips) {
    const number = contractNumberOf(c)
    const from = c.startDate > monthStart ? c.startDate : monthStart
    const to = c.endDate && c.endDate < monthEnd ? c.endDate : monthEnd
    const country = (p.birthCountry as string).toUpperCase()
    const department = (p.birthDepartment as string).toUpperCase()
    put('S21.G00.30', [
      ['001', p.nir],
      ['002', plainText(p.lastName, 80)],
      ['003', p.usageName ? plainText(p.usageName, 80) : null],
      ['004', plainText(p.firstName, 80)],
      ['006', dsnDate(p.birthDate as string)],
      ['007', p.birthPlace ? plainText(p.birthPlace, 30) : null],
      ['008', p.addressLine ? latin1(p.addressLine, 50) : null],
      ['009', p.addressLine && p.postalCode ? p.postalCode.replace(/\s/g, '').slice(0, 5) : null],
      ['010', p.addressLine && p.city ? plainText(p.city, 50) : null],
      ['013', country === 'FR' ? '01' : '04'],
      ['014', country === 'FR' ? department.slice(0, 2) : '99'],
      ['015', country],
      ['019', p.employeeNumber],
    ])
    if (country !== 'FR') warnings.push(`${p.firstName} ${p.lastName} : codification UE déclarée « reste du monde » (04) ; corrigez-la pour un salarié né dans l’Union européenne.`)

    const officer = c.kind === 'corporate_officer'
    const fullTimeHours = payslip.contractHours !== null && c.workingTimeShare > 0 ? payslip.contractHours / c.workingTimeShare : null
    put('S21.G00.40', [
      ['001', dsnDate(c.startDate)],
      ['002', c.conventionalStatus ?? (officer ? CONTRACT.defaultConventionalStatus.officer : c.executive ? CONTRACT.defaultConventionalStatus.executive : CONTRACT.defaultConventionalStatus.other)],
      ['003', c.executive || officer ? CONTRACT.pensionCategory.executive : CONTRACT.pensionCategory.other],
      ['004', c.pcsEse],
      ['006', latin1(p.jobTitle as string, 120)],
      ['007', CONTRACT.nature[c.kind]],
      ['008', CONTRACT.publicScheme],
      ['009', number],
      ['010', c.kind === 'fixed_term' && c.endDate ? dsnDate(c.endDate) : null],
      ['011', officer ? CONTRACT.noUnit : CONTRACT.hourUnit],
      ['012', officer ? hours(0) : fullTimeHours === null ? null : hours(fullTimeHours)],
      ['013', officer ? hours(0) : payslip.contractHours === null ? null : hours(payslip.contractHours)],
      ['014', officer ? CONTRACT.noWorkingTime : c.workingTimeShare < 1 ? CONTRACT.partTime : CONTRACT.fullTime],
      ['016', CONTRACT.baseComplement],
      ['017', c.idcc ?? CONTRACT.noAgreement],
      ['018', CONTRACT.generalScheme],
      ['019', establishment.siret],
      ['020', CONTRACT.generalScheme],
      ['021', c.kind === 'fixed_term' ? c.fixedTermReason : null],
      ['024', CONTRACT.notConcerned],
      ['026', CONTRACT.notConcerned],
      ['036', CONTRACT.unknownSituation],
      ['037', CONTRACT.unknownSituation],
      ['039', CONTRACT.generalScheme],
      ['040', e.accidentRiskCode],
      ['043', e.accidentRateBp === null ? null : dsnRate(e.accidentRateBp)],
    ])
    if (c.endDate && c.endDate >= monthStart && c.endDate <= monthEnd) {
      put('S21.G00.62', [['001', dsnDate(c.endDate)], ['002', c.endReason ?? END_OF_FIXED_TERM]])
    }
    // Affiliation of the contract to the death-cover contract (S21.G00.70), linked to the adhésion.
    const cover = payslip.lines.find((l) => l.collector === 'prevoyance')
    if (cover && deathCover) put('S21.G00.70', [['012', DEATH_COVER.affiliationId], ['013', DEATH_COVER.adhesionId]])
    put('S21.G00.71', [['002', PENSION_SCHEME]])

    // Payment of the month.
    const transmitted = transmittedRate(payslip)
    put('S21.G00.50', [
      ['001', input.paymentDate ? dsnDate(input.paymentDate) : last],
      ['002', dsnAmount(payslip.taxableCents)],
      ['004', dsnAmount(payslip.netPayCents)],
      ['006', dsnRate(pasOf(payslip).rateBp)],
      ['007', transmitted ? WITHHOLDING_TYPE.transmitted : WITHHOLDING_TYPE.grid],
      ['008', transmitted ? c.withholdingRateId : null],
      ['009', dsnAmount(pasOf(payslip).cents)],
      ['013', dsnAmount(payslip.taxableCents)],
    ])

    const item = (key: string) => sumOf(payslip.items.filter((i) => i.key === key).map((i) => i.amountCents))
    const basePay = item('salaire-base') + item('remuneration-mandat') + item('absence')
    const overtime = item('heures-supplementaires') + item('heures-complementaires')
    const remuneration = (type: string, amountCents: number, hoursValue: number | null = null) =>
      put('S21.G00.51', [['001', dsnDate(from)], ['002', dsnDate(to)], ['010', number], ['011', type], ['012', hoursValue === null ? null : hours(hoursValue)], ['013', dsnAmount(amountCents)]])
    // Types 001, 002, 003 and 010 are required for every contract (CCH-11 of S21.G00.51.011), without hours
    // (SIG-13 of .012). A corporate officer is not covered by unemployment insurance: its 002 is 0.00.
    remuneration(REMUNERATION.gross, payslip.grossCents)
    remuneration(REMUNERATION.unemploymentGross, officer ? 0 : payslip.grossCents)
    if (!officer) {
      const absentHours = sumOf(payslip.items.filter((i) => i.key === 'absence').map((i) => i.quantity ?? 0))
      put('S21.G00.53', [['001', ACTIVITY.paidWork], ['002', hours((payslip.workedHours ?? 0) + payslip.overtimeHours)]])
      if (absentHours > 0) put('S21.G00.53', [['001', ACTIVITY.unpaidAbsence], ['002', hours(absentHours)]])
    }
    remuneration(REMUNERATION.restored, payslip.grossCents - item('absence'))
    remuneration(REMUNERATION.base, basePay)
    if (overtime > 0) remuneration(REMUNERATION.overtime, overtime, payslip.overtimeHours)

    if (item('prime') > 0) put('S21.G00.52', [['001', BONUS.bonus], ['002', dsnAmount(item('prime'))], ['003', first], ['004', last], ['006', number]])
    if (item('indemnite-fin-cdd') > 0) put('S21.G00.52', [['001', BONUS.endOfContract], ['002', dsnAmount(item('indemnite-fin-cdd'))], ['006', number]])
    if (payslip.benefitsInKindCents > 0) put('S21.G00.54', [['001', BENEFIT_IN_KIND], ['002', dsnAmount(payslip.benefitsInKindCents)], ['005', number]])
    if (payslip.overtimeExemptCents > 0) put('S21.G00.58', [['001', first], ['002', last], ['003', NET_ELEMENT.exemptOvertime], ['004', dsnAmount(payslip.overtimeExemptCents)]])
    // Montant net social, required for the month of the pay (CCH-14 of S21.G00.58.003).
    if (payslip.socialNetCents !== null) put('S21.G00.58', [['001', first], ['002', last], ['003', NET_ELEMENT.netSocial], ['004', dsnAmount(payslip.socialNetCents)]])
    else warnings.push(`${p.firstName} ${p.lastName} : montant net social (S21.G00.58 type 03) absent du bulletin ; recalculez le mois avant le dépôt.`)

    // Bases (S21.G00.78) and the individual contributions declared on each (S21.G00.81).
    const line = (key: string) => payslip.lines.find((l) => l.key === key)
    const bases: Array<[string, number | null]> = [
      [BASE.capped, line('vieillesse-plafonnee')?.baseCents ?? null],
      [BASE.uncapped, payslip.grossCents],
      [BASE.csg, line('csg-deductible')?.baseCents ?? null],
      [BASE.unemployment, line('chomage')?.baseCents ?? null],
      [BASE.forfaitSocial, line('forfait-social')?.baseCents ?? null],
      [BASE.mobility, line('versement-mobilite')?.baseCents ?? null],
    ]
    // The base @kledg/law gives for the forfait social at 20 % (14), the sum of its lines.
    for (const l of payslip.lines) {
      const code = lawUrssafCodes(l.key, input.month)?.[0]
      if (!code || bases.some(([b]) => b === code.base)) continue
      const sumCents = payslip.lines.filter((o) => lawUrssafCodes(o.key, input.month)?.[0]?.base === code.base).reduce((s, o) => s + (o.baseCents ?? 0), 0)
      bases.push([code.base, sumCents])
    }
    for (const [base, amount] of bases) {
      if (amount === null) continue
      put('S21.G00.78', [['001', base], ['002', dsnDate(from)], ['003', dsnDate(to)], ['004', dsnAmount(amount)], ['006', number]])
      for (const l of payslip.lines) {
        const individual = (code: string, organism: string | null, rateBp: number | null, amountCents: number, commune: string | null = null) =>
          put('S21.G00.81', [['001', code], ['002', organism], ['003', l.baseCents === null ? null : dsnAmount(l.baseCents)], ['004', dsnAmount(amountCents)], ['005', commune], ['007', rateBp === null ? null : dsnRate(rateBp)]])
        const codes = urssafCodes(l, input.month)
        if (codes && codes[0].base === base) {
          const rate = l.employeeRateBp !== null && l.employerRateBp !== null ? l.employeeRateBp + l.employerRateBp : (l.employerRateBp ?? l.employeeRateBp)
          individual(codes[0].individual, e.urssafId, codes[0].deduction ? null : rate, l.employeeCents + l.employerCents, codes[0].byCommune ? (e.inseeCode ?? null) : null)
        }
        if (l.collector === 'retraite') {
          const t1 = l.key.endsWith('-t1')
          const code = l.key === 'apec' ? PENSION_CODES.apec : l.key === 'reduction-generale-retraite' ? PENSION_CODES.reduction : PENSION_CODES.contribution
          if ((t1 ? BASE.capped : BASE.uncapped) === base) individual(code, null, null, l.employeeCents + l.employerCents)
        }
      }
    }
    // The death-cover contribution: base 31 at 0.00 linked to the affiliation, and code 059 with the amount only
    // (CCH-11 of S21.G00.78.004 and of S21.G00.78.005, CCH-12 of S21.G00.81.002 and .003, CCH-11 of .004).
    if (cover && deathCover) {
      put('S21.G00.78', [['001', BASE.deathCover], ['002', dsnDate(from)], ['003', dsnDate(to)], ['004', dsnAmount(0)], ['005', DEATH_COVER.affiliationId], ['006', number]])
      put('S21.G00.81', [['001', DEATH_COVER.individual], ['004', dsnAmount(cover.employeeCents + cover.employerCents)]])
    }
  }

  out.push({ id: 'S90.G00.90.001', value: String(out.length + 2) }, { id: 'S90.G00.90.002', value: '1' })
  return {
    rubrics: out,
    content: serializeDsn(out),
    fileName: `DSN_${input.month}_${e.siren}${input.test ? '_test' : ''}.dsn`,
    warnings: [...new Set(warnings)],
    urssafTotalCents,
    withholdingTotalCents,
  }
}
