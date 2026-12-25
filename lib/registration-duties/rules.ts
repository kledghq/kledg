/**
 * Registration duties (droits d'enregistrement) on the events of a company
 * and the VAT on a sale or cessation of its activity, from @kledg/law
 * (enregistrement.ts): a transfer of shares inscribed in the share register
 * (shareTransferDuty, registrationDutyPayer: CGI art. 726, 635, 639, 674,
 * 675, 1705, 1712), a change of the company recorded in Kledg
 * (corporateActRegistration: CGI art. 635, 638 A, 810 to 816), the purchase
 * of a fonds de commerce or a lease right recorded as a fixed asset
 * (businessPurchaseDuty: CGI art. 719, 722 bis, 1584, 1595, 1595 bis, 638)
 * and the last VAT return after a cessation (vatCessation: CGI art. 286, I,
 * 1° and 287, 4). Pure, client-safe: every rate, minimum, delay and form
 * comes from the law; this file builds the French text and the deadlines.
 * Kledg never files: it says what is due, by when and by whom.
 */

import { businessPurchaseDuty, corporateActRegistration, registrationDutyPayer, shareTransferDuty, vatCessation, type BusinessPurchaseDuty, type CorporateAct, type LawSource, type ShareTransferDuty } from '@kledg/law'
import { AutreImpot, autresImpots } from '@kledg/law/Pcg_1214_44'
import { UNIT } from '@kledg/law/valeurs'
import { listed, pcgCitation } from '@/lib/accounting/pcg-labels'
import { formatIsoDateFr } from '@/lib/utils/date'
import { SHARE_TRANSFER_CASE_LABELS, type Article809, type BusinessRegistrationFacts, type RegistrableAct, type ShareRegistrationFacts } from './schemas'
import { formatEuros, formatPercent } from '@/lib/utils/law-format'

/** The rule ids of the deadline calendar these deadlines belong to (lib/deadlines/rules.ts). */
export type RegistrationRuleId = 'enregistrement-cession-titres' | 'enregistrement-acte' | 'enregistrement-fonds'

/** A deadline of a registration, dated by @kledg/law, as the calendar engine takes it. */
export interface RegistrationDeadline {
  key: string
  ruleId: RegistrationRuleId
  legalDate: string
  label: string
  form?: string
  note: string
}

const BEARER: Record<ShareTransferDuty['borneBy'], string> = {
  'new-owner': 'à la charge du cessionnaire, sauf stipulation contraire de l’acte (CGI, art. 1712)',
  'party-benefiting': 'à la charge de la partie à qui l’acte profite (CGI, art. 1712)',
  'as-stipulated': 'à la charge de la partie que l’acte désigne (CGI, art. 1712)',
}

const noRule = (what: string, day: string) => `Kledg ne connaît pas la règle ${what} en vigueur le ${formatIsoDateFr(day)} : vérifiez-la avec votre conseil.`

// ---------------------------------------------------------------- transfer of shares

export interface ShareTransferFacts {
  /** Day of the transfer: the ordre de mouvement signed, else the inscription in the register. */
  date: string
  /** Price of the transfer, in cents; null when not entered. */
  priceCents: number | null
  /** Legal form of the company whose shares are transferred: parts sociales for an SARL, an EURL or an SNC, actions otherwise. */
  legalType: string | null
  shares: number
  /** Shares of the company before the transfer (the allowance of the parts sociales is prorated to them). */
  totalShares: number
  /** The case of CGI art. 726, II and a real-estate company, as recorded with the transfer; null: not said (a taxable transfer). */
  registration?: ShareRegistrationFacts | null
}

export type ShareTransferRegistration =
  | { status: 'no-rule'; message: string }
  | { status: 'no-price'; deadline: string; form: string | null; message: string; sources: LawSource[] }
  | { status: 'computed'; duty: ShareTransferDuty; deadline: string; form: string | null; message: string; sources: LawSource[] }

const PARTS_FORMS = new Set(['SARL', 'EURL', 'SNC'])

/**
 * The registration of a transfer of shares: the duty of CGI art. 726 on the
 * price, the declaration (form 2759 without a deed, art. 639) or the
 * registration of the deed (art. 635) within one month, who bears and who
 * pays the duty. The ordre de mouvement Kledg prepares is not a deed: the
 * declaration is the case Kledg dates. The case of art. 726, II (same
 * group, safeguard, buyback for a savings plan, repo) and a real-estate
 * company of art. 726, I, 2° are the ones recorded with the transfer.
 */
export function shareTransferRegistration(facts: ShareTransferFacts): ShareTransferRegistration {
  const parts = facts.legalType !== null && PARTS_FORMS.has(facts.legalType)
  const recorded = facts.registration ?? null
  const shares = recorded?.realEstateCompany ? { kind: 'real-estate-company' as const } : parts ? { kind: 'parts' as const, transferred: facts.shares, total: Math.max(facts.totalShares, facts.shares) } : { kind: 'shares' as const }
  const transferCase = recorded?.case ?? 'taxable'
  const ask = (priceCents: number, byAct: boolean) => shareTransferDuty({ asOf: facts.date, shares, case: transferCase, priceCents, byAct })
  const declaration = ask(facts.priceCents ?? 0, false)
  const payer = registrationDutyPayer({ asOf: facts.date, form: 'private' })
  if (!declaration.applicable || !payer.applicable) return { status: 'no-rule', message: noRule('des droits sur les cessions de titres (CGI, art. 726)', facts.date) }
  const deed = ask(facts.priceCents ?? 0, true)
  const deadline = declaration.filing.deadline
  const form = declaration.filing.form
  const filing = `Sans acte, la cession se déclare${form ? ` sur le formulaire ${form}` : ''} au plus tard le ${formatIsoDateFr(deadline)} (CGI, art. 639)${deed.applicable && deed.filing.required ? ` ; constatée par un acte, celui-ci s’enregistre au plus tard le ${formatIsoDateFr(deed.filing.deadline)} (CGI, art. 635)` : ''}.`
  const paidBy = payer.payer === 'parties' ? ' Les parties paient les droits d’un acte sous signature privée (CGI, art. 1705).' : ''
  const exemptions = recorded
    ? ` Cas retenu : ${SHARE_TRANSFER_CASE_LABELS[transferCase].toLowerCase()}${recorded.realEstateCompany ? ', société à prépondérance immobilière (CGI, art. 726, I, 2°)' : ''}. Kledg ne dépose rien.`
    : ' Si la cession relève d’un cas de l’article 726, II du CGI (même groupe, sauvegarde ou redressement, rachat en vue d’une augmentation de capital) ou si la société est à prépondérance immobilière, indiquez-le avec la cession au registre. Kledg ne dépose rien.'
  const sources = [...declaration.sources, ...payer.sources].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  if (facts.priceCents === null) {
    return { status: 'no-price', deadline, form, sources, message: `Droit d’enregistrement de la cession (CGI, art. 726) : indiquez le prix au registre pour que Kledg le calcule. ${filing}${paidBy}${exemptions}` }
  }
  const d = declaration
  const base = d.allowanceCents > 0 ? `${formatEuros(d.baseCents)} moins l’abattement de ${formatEuros(d.allowanceCents)}` : formatEuros(d.baseCents)
  const amount = !d.levied
    ? 'aucun droit n’est perçu'
    : d.amountDueCents > d.dutyCents
      ? `${formatPercent(d.ratePercent)} de ${base}, soit ${formatEuros(d.dutyCents)}, porté au minimum de perception de ${formatEuros(d.amountDueCents)} (CGI, art. 674)`
      : `${formatPercent(d.ratePercent)} de ${base}, soit ${formatEuros(d.amountDueCents)}`
  return { status: 'computed', duty: d, deadline, form, sources, message: `Droit d’enregistrement de la cession (CGI, art. 726) : ${amount}, ${BEARER[d.borneBy]}. ${filing}${paidBy}${exemptions}` }
}

// ---------------------------------------------------------------- acts of the company

/** The change kinds of lib/company-changes that are corporate acts of CGI art. 635 and 810 to 816 (a cash increase, a reduction by cancellation of shares). */
const ACTS: Partial<Record<string, CorporateAct>> = {
  'capital-increase': 'capital-increase-cash',
  'capital-reduction': 'capital-reduction',
}

export interface CorporateActView {
  /** The act must be registered (CGI art. 635, 1, 5°), by `deadline`. */
  required: boolean
  deadline: string | null
  /** French sentence shown with the change. */
  message: string
  sources: LawSource[]
}

/**
 * The act of corporateActRegistration a change of kind « statutes » records
 * (details.registrableAct: a transformation, an increase by contribution in
 * kind with its contribution of CGI art. 809, an increase by incorporation of
 * reserves); null for any other change or when none is recorded.
 */
function registrableActOf(change: { kind: string; details?: unknown }): { act: RegistrableAct; article809: Article809 | null } | null {
  if (change.kind !== 'statutes' || typeof change.details !== 'object' || change.details === null) return null
  const d = change.details as { registrableAct?: unknown; article809?: unknown }
  if (d.registrableAct !== 'transformation' && d.registrableAct !== 'capital-increase-in-kind' && d.registrableAct !== 'capital-increase-reserves') return null
  const a = d.article809 as Article809 | null | undefined
  return { act: d.registrableAct, article809: d.registrableAct === 'capital-increase-in-kind' && a && typeof a === 'object' ? a : null }
}

/**
 * The registration of a change of the company (corporateActRegistration):
 * whether its act (the decision inscribed in the register, an act under
 * private signature) must be registered within one month, and its duty
 * (free in most cases since 2019). Null for a change that is not a corporate
 * act of those articles (président, seat, name, purpose, statuts that record
 * no registrable act).
 */
export function corporateActOf(change: { kind: string; decidedOn: string; details?: unknown }): CorporateActView | null {
  const recorded = registrableActOf(change)
  const act = recorded?.act ?? ACTS[change.kind]
  if (!act) return null
  const law = corporateActRegistration({ asOf: change.decidedOn, act, byAct: true, ...(recorded?.article809 ? { article809: recorded.article809 } : {}) })
  if (!law.applicable) return { required: false, deadline: null, message: noRule('de l’enregistrement des actes de société (CGI, art. 635)', change.decidedOn), sources: [] }
  const duty = law.duty
  const dutyText =
    duty.kind === 'free'
      ? 'gratuitement'
      : duty.kind === 'rate'
        ? `au droit de ${formatPercent(duty.ratePercent)}`
        : duty.kind === 'business-scale'
          ? 'au tarif des cessions de fonds de commerce (CGI, art. 719)'
          : null
  const where = law.sources.filter((s) => s.label !== 'CGI, art. 635').map((s) => s.label.replace('CGI, ', '')).join(', ')
  const dutySentence = dutyText ? `il est enregistré ${dutyText}${where ? ` (CGI, ${where})` : ''}` : 'Kledg ne connaît pas le droit de cet acte : vérifiez-le avec votre conseil'
  const message = law.filing.required
    ? `L’acte doit être enregistré au service de l’enregistrement au plus tard le ${formatIsoDateFr(law.filing.deadline)} (CGI, art. 635) ; ${dutySentence}. Kledg ne dépose rien.`
    : `L’acte n’est pas soumis à l’enregistrement obligatoire (CGI, art. 635) ; présenté volontairement, ${dutySentence}.`
  return { required: law.filing.required, deadline: law.filing.required ? law.filing.deadline : null, message, sources: law.sources }
}

// ---------------------------------------------------------------- purchase of a fonds de commerce

/** Accounts of a fonds commercial (207) or a droit au bail (206): the elements of a business CGI art. 719 taxes (PCG art. 1121-1 list). */
export function isBusinessAccount(code: string): boolean {
  return code.startsWith('207') || code.startsWith('206')
}

export interface BusinessPurchaseLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
}

export type BusinessPurchaseView =
  | { status: 'no-rule'; message: string }
  | { status: 'computed'; duty: BusinessPurchaseDuty; deadline: string; form: string | null; lines: BusinessPurchaseLine[]; message: string; sources: LawSource[] }

/**
 * The duties on the purchase of a fonds de commerce or a lease right
 * (businessPurchaseDuty) on the price recorded as the fixed asset: state
 * duty, departmental and communal taxes, the 25 € minimum, the registration
 * of the deed within one month or, without one, the declaration 2672 within
 * the month of the entry into possession, borne by the buyer; and the entry
 * of the duty, 6354 Droits d'enregistrement to 447 (Pcg_1214_44.autresImpots), or
 * the asset when the company adds its acquisition costs to the cost (PCG
 * art. 213-8). The commune and the zone of CGI art. 722 bis are the ones
 * recorded on the fixed asset; without them, a commune of more than 5 000
 * inhabitants and no zone, the smaller commune shown beside.
 */
export function businessPurchaseOf(facts: { date: string; valueCents: number; assetAccountCode: string; registration?: BusinessRegistrationFacts | null }): BusinessPurchaseView {
  const recorded = facts.registration ?? null
  const zone = recorded?.zone ? { zone: recorded.zone, fiveYearUndertaking: recorded.fiveYearUndertaking, deMinimisRespected: recorded.deMinimisRespected } : {}
  const ask = (byAct: boolean, communeOver5000: boolean) => businessPurchaseDuty({ asOf: facts.date, taxableValueCents: facts.valueCents, communeOver5000, byAct, ...zone })
  const over5000 = recorded?.communeOver5000 ?? true
  const declaration = ask(false, over5000)
  const deed = ask(true, over5000)
  const small = ask(false, false)
  if (!declaration.applicable || !deed.applicable || !small.applicable) return { status: 'no-rule', message: noRule('des droits sur les cessions de fonds de commerce (CGI, art. 719)', facts.date) }
  const d = declaration
  const duties = autresImpots({ impotIn: AutreImpot.DroitsDEnregistrementEtDeTimbre(UNIT) })
  const accounts = { charge: listed(duties.compteDeCharge), credit: listed(duties.compteCredite), sources: [pcgCitation('1214-44', 167), pcgCitation('1121-1', 133)] }
  const lines: BusinessPurchaseLine[] = d.amountDueCents > 0
    ? [
        { code: accounts.charge.number, label: accounts.charge.label, debitCents: d.amountDueCents, creditCents: 0 },
        { code: accounts.credit.number, label: accounts.credit.label, debitCents: 0, creditCents: d.amountDueCents },
      ]
    : []
  const detail = `droit de l’État ${formatEuros(d.stateDutyCents)} (CGI, art. 719), taxe départementale ${formatEuros(d.departmentalTaxCents)} (art. 1595), taxe communale ${formatEuros(d.communalTaxCents)} (art. 1584)`
  const total = d.amountDueCents > d.totalCents ? `${formatEuros(d.totalCents)}, porté au minimum de perception de ${formatEuros(d.amountDueCents)} (CGI, art. 674)` : formatEuros(d.amountDueCents)
  const commune = recorded
    ? ` Commune ${recorded.communeOver5000 ? 'de plus de 5 000 habitants ou station classée (CGI, art. 1584)' : 'de 5 000 habitants au plus (CGI, art. 1595 bis)'}${recorded.zone ? `, ${d.reducedRate ? 'taux réduit de la zone appliqué' : 'taux réduit non appliqué : la zone n’y ouvre pas droit à cette date, ou l’engagement de cinq ans ou le plafond de minimis manque'} (CGI, art. 722 bis)` : ''}.`
    : small.amountDueCents !== d.amountDueCents
      ? ` Dans une commune de 5 000 habitants au plus, le total est de ${formatEuros(small.amountDueCents)} (CGI, art. 1595 bis) : précisez la commune et la zone éventuelle sur l’immobilisation.`
      : ''
  const filing = `L’acte de cession s’enregistre au plus tard le ${formatIsoDateFr(deed.filing.deadline)} (CGI, art. 635) ; sans acte, la mutation se déclare${d.filing.form ? ` sur le formulaire ${d.filing.form}` : ''} au plus tard le ${formatIsoDateFr(d.filing.deadline)}, un mois après l’entrée en possession (CGI, art. 638).`
  const entry = lines.length > 0
    ? ` Écriture des droits : débit ${accounts.charge.number} ${accounts.charge.label}, crédit ${accounts.credit.number} ${accounts.credit.label}, ${formatEuros(d.amountDueCents)} ; au débit du compte ${facts.assetAccountCode} si la société incorpore les frais d’acquisition au coût de l’immobilisation (PCG, art. 213-8).`
    : ''
  const message = `Droits d’enregistrement de l’acquisition (base : ${formatEuros(facts.valueCents)}, prix du fonds, du droit au bail et des objets mobiliers qui en dépendent) : ${detail}, soit ${total}, à la charge de l’acquéreur (CGI, art. 1712).${commune} ${filing}${entry} Kledg ne dépose rien.`
  const sources = [...d.sources, ...deed.sources, ...accounts.sources].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  return { status: 'computed', duty: d, deadline: d.filing.deadline, form: d.filing.form, lines, message, sources }
}

// ---------------------------------------------------------------- VAT on a cessation

export type VatCessationView =
  | { status: 'no-rule'; message: string }
  | { status: 'computed'; returnDays: number; returnDeadline: string; cessationDeclarationRequired: boolean; message: string; sources: LawSource[] }

/**
 * The VAT on a sale or cessation of the activity (vatCessation): the
 * cessation declared, and the last return filed within thirty days, sixty
 * at the simplified regime (CGI art. 287, 4), the day of the cessation not
 * counted.
 */
export function vatCessationOf(facts: { ceasedOn: string; simplifiedRegime: boolean }): VatCessationView {
  const law = vatCessation({ asOf: facts.ceasedOn, simplifiedRegime: facts.simplifiedRegime })
  if (!law.applicable) return { status: 'no-rule', message: noRule('de la TVA en cas de cessation (CGI, art. 287, 4)', facts.ceasedOn) }
  const message = `Cessation de l’activité le ${formatIsoDateFr(facts.ceasedOn)} : ${law.cessationDeclarationRequired ? 'déclarez la cessation au service des impôts (CGI, art. 286, I, 1°) et ' : ''}déposez la dernière déclaration de TVA dans les ${law.returnDays} jours, au plus tard le ${formatIsoDateFr(law.returnDeadline)} (CGI, art. 287, 4${facts.simplifiedRegime ? ', régime simplifié' : ''}), avec les régularisations de la TVA déduite sur les biens détenus.`
  return { status: 'computed', returnDays: law.returnDays, returnDeadline: law.returnDeadline, cessationDeclarationRequired: law.cessationDeclarationRequired, message, sources: law.sources }
}
