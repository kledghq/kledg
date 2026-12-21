/**
 * The signalements d'évènement of the DSN (norm NEODeS, codes in ./codes.ts):
 * a work stoppage (nature 04), an early return to work (05) and the end of a
 * contract (fin du contrat de travail unique, 07), normal, replacing an
 * earlier one (annule et remplace intégral) or, for an end of contract only,
 * cancelling it (CT §1.4.3.4, CCH-13 of S20.G00.05.002).
 *
 * The blocks and rubrics are those of the models of the cahier technique
 * (CT p. 120 to 122) and of their columns of the usage table (CT p. 363 and
 * following). The end of a contract carries the blocks of the employee as in
 * the DSN mensuelle of its month (writeDsn), without what the model leaves
 * out. Pure: the caller gives the date of the file and its order number. The
 * deadlines of the signalements are not here: they come from @kledg/law.
 */

import { ValidationError } from '@/lib/accounting/errors'
import { ACCIDENT_REASONS, CONTACT_TYPE, DEATH_COVER, DECLARATION, DECLARATION_TYPE, END_OF_CONTRACT, NATURE, NORM_BY_YEAR, NOTICE_TYPES, RETURN_REASONS, SENDING, SOFTWARE, STOPPAGE_REASONS, SUBROGATION, BASE } from './codes'
import { dsnBlocks, dsnDate, serializeDsn, type DsnRubric } from './format'
import { contractNumberOf, declarationIdOf, latin1, plainText, writeDsn, type DsnDeclarationId, type DsnEmployee, type DsnEmployer, type DsnInput } from './write-dsn'

export interface WorkStoppageFacts {
  reason: string
  lastWorkedDay: string
  expectedEndDate: string
  accidentDate: string | null
  subrogation: boolean
  subrogationStartDate: string | null
  subrogationEndDate: string | null
  returnDate: string | null
  returnReason: string | null
}

interface SignalCommon {
  test: boolean
  orderNumber: number
  createdOn: string
  /** The signalement this one replaces (type 03) or, for an end of contract, cancels (type 04). */
  replaces?: DsnDeclarationId | null
  cancel?: boolean
  employer: DsnEmployer
}

export interface WorkStoppageSignalInput extends SignalCommon {
  nature: 'work_stoppage' | 'work_return'
  employee: DsnEmployee
  contract: { id: string; contractNumber: string | null; startDate: string; covered: boolean }
  stoppage: WorkStoppageFacts
}

export interface EndOfContractSignalInput extends SignalCommon {
  /** The DSN mensuelle of the month of the end, with the one payslip of the contract. */
  monthly: Omit<DsnInput, 'test' | 'orderNumber' | 'createdOn' | 'replaces' | 'employer'>
  end: { noticeType: string | null; noticeStartDate: string | null; noticeEndDate: string | null; notifiedOn: string | null; lastPaidDay: string | null }
}

export interface SignalOutput {
  content: string
  fileName: string
  warnings: string[]
}

const typeOf = (input: SignalCommon) => (input.cancel ? DECLARATION_TYPE.cancel : input.replaces ? DECLARATION_TYPE.replace : DECLARATION_TYPE.normal)

function normOf(day: string) {
  const norm = NORM_BY_YEAR[Number(day.slice(0, 4))]
  if (!norm) throw new ValidationError(`Kledg écrit la DSN selon la norme P26V01, celle de 2026 : pas encore pour ${day.slice(0, 4)}.`)
  return norm
}

function checkType(input: SignalCommon, endOfContract: boolean) {
  if (input.cancel && !endOfContract) throw new ValidationError('Un signalement d’arrêt ou de reprise ne s’annule pas : il se remplace (annule et remplace intégral).')
  if (input.cancel && !input.replaces) throw new ValidationError('Il n’y a pas de signalement de fin de contrat déposé à annuler.')
}

/** The signalement of a work stoppage (04) or of an early return (05). */
export function writeWorkStoppageSignal(input: WorkStoppageSignalInput): SignalOutput {
  checkType(input, false)
  const e = input.employer
  const p = input.employee
  const s = input.stoppage
  const returning = input.nature === 'work_return'
  const missing: string[] = []
  if (!e.establishment) missing.push('l’établissement employeur (SIRET)')
  if (!e.contact.name || !e.contact.email || !e.contact.phone) missing.push('le nom, l’e-mail et le téléphone du contact DSN')
  if (!p.nir) missing.push(`${p.firstName} ${p.lastName} : NIR`)
  if (!p.birthDate) missing.push(`${p.firstName} ${p.lastName} : date de naissance`)
  if (!STOPPAGE_REASONS[s.reason]) missing.push('le motif de l’arrêt')
  if (ACCIDENT_REASONS.includes(s.reason) && !s.accidentDate) missing.push('la date de l’accident ou de la première constatation médicale')
  if (returning && (!s.returnDate || !s.returnReason || !RETURN_REASONS[s.returnReason])) missing.push('la date et le motif de la reprise')
  if (s.subrogation && !s.subrogationStartDate) missing.push('la date de début de la subrogation')
  if (s.lastWorkedDay > s.expectedEndDate) missing.push('une date de fin prévisionnelle postérieure au dernier jour travaillé')
  if (missing.length) throw new ValidationError(`Le signalement ne peut pas être produit. À renseigner : ${missing.join(' ; ')}.`)
  if (returning && s.returnDate && s.returnDate > s.expectedEndDate) throw new ValidationError('La reprise n’est pas anticipée : le signalement de reprise ne se fait que pour une reprise avant la fin prévisionnelle de l’arrêt.')

  const establishment = e.establishment as NonNullable<DsnEmployer['establishment']>
  const out: DsnRubric[] = []
  const put = (block: string, rubrics: Array<[string, string | null | undefined]>) => {
    for (const [n, value] of rubrics) if (value !== null && value !== undefined && value !== '') out.push({ id: `${block}.${n}`, value })
  }
  const contactName = plainText(e.contact.name as string, 80)
  const phone = (e.contact.phone as string).replace(/[^0-9+]/g, '').slice(0, 20)
  const head = e.headOffice ?? establishment.address
  put('S10.G00.00', [['001', SOFTWARE.name], ['002', SOFTWARE.editor], ['005', input.test ? SENDING.test : SENDING.real], ['006', normOf(input.createdOn)], ['007', '01'], ['008', '01']])
  put('S10.G00.01', [['001', e.siren], ['002', establishment.siret.slice(9)], ['003', latin1(e.name, 60)], ['004', head ? latin1(head.street, 50) : null], ['005', head?.postalCode.replace(/\s/g, '').slice(0, 5)], ['006', head ? plainText(head.city, 50) : null]])
  put('S10.G00.02', [['002', contactName], ['004', e.contact.email], ['005', phone]])
  put('S20.G00.05', [
    ['001', returning ? NATURE.workReturn : NATURE.workStoppage],
    ['002', typeOf(input)],
    ['003', DECLARATION.fraction],
    ['004', String(input.orderNumber)],
    ['006', input.replaces ? declarationIdOf(input.replaces) : null],
    ['007', dsnDate(input.createdOn)],
  ])
  put('S20.G00.07', [['001', contactName], ['002', phone], ['003', e.contact.email], ['004', CONTACT_TYPE]])
  put('S21.G00.06', [['001', e.siren]])
  const place = establishment.address
  put('S21.G00.11', [['001', establishment.siret.slice(9)], ['003', place ? latin1(place.street, 50) : null], ['004', place?.postalCode.replace(/\s/g, '').slice(0, 5)], ['005', place ? plainText(place.city, 50) : null]])
  // The insurer of a covered employee receives the signalement too (model, S21.G00.15 0,*; 004 forbidden).
  const cover = input.contract.covered && e.deathCover?.contractRef && e.deathCover.insurerCode ? e.deathCover : null
  if (cover) put('S21.G00.15', [['001', latin1(cover.contractRef as string, 30)], ['002', cover.insurerCode], ['003', cover.delegateCode], ['005', DEATH_COVER.adhesionId]])
  put('S21.G00.30', [['001', p.nir], ['002', plainText(p.lastName, 80)], ['003', p.usageName ? plainText(p.usageName, 80) : null], ['004', plainText(p.firstName, 80)], ['006', dsnDate(p.birthDate as string)], ['019', p.employeeNumber]])
  put('S21.G00.40', [['001', dsnDate(input.contract.startDate)], ['009', contractNumberOf(input.contract)], ['019', establishment.siret]])
  const early = s.returnDate !== null && s.returnDate <= s.expectedEndDate
  put('S21.G00.60', [
    ['001', s.reason],
    ['002', dsnDate(s.lastWorkedDay)],
    ['003', dsnDate(s.expectedEndDate)],
    // Subrogation: required in a signalement of nature 04, forbidden in a 05 (usage table).
    ['004', returning ? null : s.subrogation ? SUBROGATION.yes : SUBROGATION.no],
    ['005', !returning && s.subrogation && s.subrogationStartDate ? dsnDate(s.subrogationStartDate) : null],
    ['006', !returning && s.subrogation && s.subrogationEndDate ? dsnDate(s.subrogationEndDate) : null],
    // The return day only for an early return (S21.G00.60.010).
    ['010', early ? dsnDate(s.returnDate as string) : null],
    ['011', early ? s.returnReason : null],
    ['012', ACCIDENT_REASONS.includes(s.reason) && s.accidentDate ? dsnDate(s.accidentDate) : null],
  ])
  out.push({ id: 'S90.G00.90.001', value: String(out.length + 2) }, { id: 'S90.G00.90.002', value: '1' })
  const warnings = s.subrogation && !returning ? ['Subrogation : le signalement ne porte pas l’IBAN de l’employeur (S21.G00.60.007) ; l’assurance maladie verse les indemnités sur le compte qu’elle connaît.'] : []
  return {
    content: serializeDsn(out),
    fileName: `DSN_${returning ? 'reprise' : 'arret'}_${s.lastWorkedDay}_${e.siren}${input.test ? '_test' : ''}.dsn`,
    warnings,
  }
}

/** The signalement of the end of a contract (FCTU, nature 07), from the DSN mensuelle of the month it ends. */
export function writeEndOfContractSignal(input: EndOfContractSignalInput): SignalOutput {
  checkType(input, true)
  const [one] = input.monthly.payslips
  if (input.monthly.payslips.length !== 1 || !one) throw new ValidationError('Un signalement de fin de contrat porte un seul contrat.')
  const c = one.contract
  if (!c.endDate || !c.endDate.startsWith(input.monthly.month)) throw new ValidationError(`Le contrat ne finit pas en ${input.monthly.month} : le signalement se fait avec la paie du mois de la fin du contrat.`)
  if (c.kind === 'corporate_officer') throw new ValidationError('La fin d’un mandat social ne se signale pas à France Travail : elle se déclare dans la DSN mensuelle.')
  const missing: string[] = []
  if (!input.end.noticeType || !NOTICE_TYPES[input.end.noticeType]) missing.push('le préavis (effectué, non effectué, payé ou pas)')
  if (input.end.noticeStartDate && !input.end.noticeEndDate) missing.push('la date de fin du préavis')
  if (missing.length) throw new ValidationError(`Le signalement de fin de contrat ne peut pas être produit. À renseigner : ${missing.join(' ; ')}.`)

  const monthly = writeDsn({ ...input.monthly, test: input.test, orderNumber: input.orderNumber, createdOn: input.createdOn, employer: input.employer })
  const blocks = dsnBlocks(monthly.rubrics.filter((r) => !r.id.startsWith('S90')))
  const out: DsnRubric[] = []
  const emit = (id: string, values: Record<string, string>) => {
    for (const n of Object.keys(values).sort()) {
      const rubric = `${id}.${n}`
      if (!END_OF_CONTRACT.forbidden.has(rubric)) out.push({ id: rubric, value: values[n] })
    }
  }
  let skipDeathCoverContribution = false
  for (const b of blocks) {
    if (!END_OF_CONTRACT.blocks.includes(b.id as (typeof END_OF_CONTRACT.blocks)[number])) continue
    // The death-cover base needs its affiliation (S21.G00.78.005), which the model forbids: base 31 and code 059 stay in the DSN mensuelle.
    if (b.id === 'S21.G00.78') skipDeathCoverContribution = b.values['001'] === BASE.deathCover
    if (b.id === 'S21.G00.78' && skipDeathCoverContribution) continue
    if (b.id === 'S21.G00.81' && skipDeathCoverContribution && b.values['001'] === DEATH_COVER.individual) continue
    if (b.id === 'S20.G00.05') {
      emit(b.id, { ...b.values, '001': NATURE.endOfContract, '002': typeOf(input), ...(input.replaces ? { '006': declarationIdOf(input.replaces) } : {}) })
      continue
    }
    if (b.id === 'S21.G00.62') {
      const end = input.end
      emit(b.id, {
        ...b.values,
        ...(end.notifiedOn ? { '003': dsnDate(end.notifiedOn) } : {}),
        '006': dsnDate(end.lastPaidDay ?? (c.endDate as string)),
        '008': END_OF_CONTRACT.noTransaction,
        '020': dsnDate(`${input.monthly.month}-01`),
      })
      const notice: Record<string, string> = { '001': end.noticeType as string }
      if (end.noticeStartDate) notice['002'] = dsnDate(end.noticeStartDate)
      if (end.noticeEndDate) notice['003'] = dsnDate(end.noticeEndDate)
      emit('S21.G00.63', notice)
      continue
    }
    if (b.id === 'S21.G00.50') {
      emit(b.id, { ...b.values, '020': END_OF_CONTRACT.monthElements })
      continue
    }
    emit(b.id, b.values)
  }
  // The model puts the blocks of the contract (60 to 71) before the payment (50): writeDsn already writes them so.
  out.push({ id: 'S90.G00.90.001', value: String(out.length + 2) }, { id: 'S90.G00.90.002', value: '1' })
  const who = `${one.employee.firstName} ${one.employee.lastName}`
  return {
    content: serializeDsn(out),
    fileName: `DSN_fin_contrat_${c.endDate}_${input.employer.siren}${input.test ? '_test' : ''}.dsn`,
    warnings: [
      `${who} : le signalement reprend la paie de ${input.monthly.month} ; la même paie se déclare aussi dans la DSN mensuelle du mois. Toute correction de ces données dans la DSN mensuelle demande un signalement annule et remplace.`,
      ...monthly.warnings.filter((w) => w.startsWith(who)),
    ],
  }
}
