/**
 * The changes of a company as plain values (lib/company-changes,
 * docs/modifications-societe.md): the decision each change inscribes in the
 * register of decisions (C. com. L227-9), the text of its legal notice
 * (R210-9), the documents to file and the deadline (R123-66, R123-105), the
 * state of the cash capital not fully paid up (L225-3, L225-144) and the
 * lines of its entries. Pure; the delays, the notice, the paying up and the
 * opposition come from the modules of @kledg/law (Ccom_r123_66,
 * Ccom_r123_105, Ccom_r210_9, Ccom_l225_3, Ccom_l225_144, Ccom_l225_131,
 * Ccom_l225_205, Ccom_r225_152), as the accounts and their labels; the list
 * of the documents to file from law-missing.ts. The module follows an SAS
 * (a SASU included): the rules of the SA reach it through C. com. L227-1,
 * al. 3, as Ccom_l227_1.regleDesSocietesAnonymes decides.
 *
 * Entries of the capital (PCG art. 1121-1 list: 1011 capital souscrit non
 * appelé, 1012 appelé non versé, 1013 appelé versé, 109 actionnaires
 * capital souscrit non appelé, 4562 apporteurs capital appelé non versé,
 * 1041 primes d'émission, 4567 associés capital à rembourser, 119 report à
 * nouveau débiteur; bank 512 by Pcg_1215_51.soldesBancaires, PCG art. 1215-51):
 * - a cash increase on the day it becomes definitive: debit 512 with what
 *   was paid (nominal paid up and premium), debit 109 with the nominal not
 *   called; credit 1013 the nominal paid, 1011 the nominal not called, 1041
 *   the premium;
 * - a call of the président: debit 4562 credit 109, and 1011 to 1012;
 * - its payment: debit 512 credit 4562, and 1012 to 1013;
 * - a reduction: debit 1013, credit 119 (losses) or 4567 (repayment).
 * The two accounts reducedRateCapitalConditions of @kledg/law reads for the
 * reduced corporate tax rate (109 and 4562) carry the unpaid capital.
 */

import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { soldesBancaires } from '@kledg/law/Pcg_1215_51'
import * as Ccom_l225_131 from '@kledg/law/Ccom_l225_131'
import * as Ccom_l225_144 from '@kledg/law/Ccom_l225_144'
import * as Ccom_l225_205 from '@kledg/law/Ccom_l225_205'
import * as Ccom_l225_3 from '@kledg/law/Ccom_l225_3'
import * as Ccom_l227_1 from '@kledg/law/Ccom_l227_1'
import * as Ccom_r123_105 from '@kledg/law/Ccom_r123_105'
import * as Ccom_r123_66 from '@kledg/law/Ccom_r123_66'
import * as Ccom_r210_9 from '@kledg/law/Ccom_r210_9'
import * as Ccom_r225_152 from '@kledg/law/Ccom_r225_152'
import { cents, date, int, isoDate, money, textInForce, UNIT } from '@kledg/law/valeurs'
import { listLabel, listed, subdivisionIn } from '@/lib/accounting/pcg-labels'
import { eur, type Block } from '@/lib/approval/documents/model'
import type { WrittenDecision } from '@/lib/registers/schemas'
import { formatIsoDateFr } from '@/lib/utils/date'
import { CHANGE_LABELS, type ChangeKind, type ChangeStep } from './kinds'
import { changeFilingDocuments } from './law-missing'
import type { ChangeBody } from './schemas'

/** Where the cash capital subscribed comes from: the incorporation (C. com. L225-3) or an increase (L225-144). */
export type SubscriptionOrigin = 'incorporation' | 'increase'

// LAW-IN-KLEDG: whether a rule of the SA reaches an SAS on a day (C. com. L227-1, al. 3), read before the article of the SA itself (L225-3, L225-131, L225-144, L225-205)
/** The rule of the SA `disposition` reaches an SAS on `day` (Ccom_l227_1.regleDesSocietesAnonymes); false when L227-1 has no version then. */
function reachesSas(day: string, disposition: Ccom_l227_1.RegleSocieteAnonyme): boolean {
  return textInForce(Ccom_l227_1, day) !== null && Ccom_l227_1.regleDesSocietesAnonymes({ dateAppreciationIn: date(day), dispositionIn: disposition }).applicable
}

/** The paying up of shares subscribed in cash. */
export interface CashSharesPayUp {
  /** Minimum part of the nominal paid at the subscription: 1/2 at the incorporation, 1/4 at an increase. */
  minimumNumerator: number
  minimumDenominator: number
  /** The whole issue premium is paid at the subscription (increase only). */
  premiumInFull: boolean
  /** Minimum paid at the subscription, rounded up to the cent. */
  minimumCents: number
  /** Last day to pay the rest: five years after the registration (incorporation) or after the increase became definitive. */
  deadline: string
  years: 5
  /** Who calls the rest: the président of an SAS (L227-1, al. 3). */
  calledBy: 'president'
}

/**
 * The paying up of cash shares of an SAS (Ccom_l225_3.liberationALaConstitution
 * or Ccom_l225_144.liberationALAugmentation of @kledg/law, by L227-1): the
 * minimum at the subscription, rounded up to the cent, and the last day to
 * pay the rest; null on a day the law holds no version of.
 */
export function payUpLaw(input: { origin: SubscriptionOrigin; subscribedOn: string; startsOn: string; nominalCents: number; premiumCents?: number }): CashSharesPayUp | null {
  const day = date(input.subscribedOn)
  const nominal = money(input.nominalCents, 'nominalCents')
  if (input.origin === 'incorporation') {
    if (!reachesSas(input.subscribedOn, Ccom_l227_1.RegleSocieteAnonyme.ArticleL225_3(UNIT))) return null
    const r = Ccom_l225_3.liberationALaConstitution({ dateAppreciationIn: day, dateDImmatriculationIn: date(input.startsOn), valeurNominaleSouscriteIn: nominal })
    if (!r.applicable) return null
    return { minimumNumerator: 1, minimumDenominator: 2, premiumInFull: false, minimumCents: cents(r.liberationMinimale), deadline: isoDate(r.dateLimiteDuSurplus), years: 5, calledBy: 'president' }
  }
  if (!reachesSas(input.subscribedOn, Ccom_l227_1.RegleSocieteAnonyme.ArticleL225_144(UNIT))) return null
  const r = Ccom_l225_144.liberationALAugmentation({ dateAppreciationIn: day, dateAugmentationDefinitiveIn: date(input.startsOn), valeurNominaleSouscriteIn: nominal, primeDEmissionIn: money(input.premiumCents ?? 0, 'premiumCents') })
  if (!r.applicable) return null
  return { minimumNumerator: 1, minimumDenominator: 4, premiumInFull: r.primeIntegralementLiberee, minimumCents: cents(r.liberationMinimale), deadline: isoDate(r.dateLimiteDuSurplus), years: 5, calledBy: 'president' }
}

/** The same once a subscription is recorded: its day was checked against the law then. */
export function payUpOf(input: Parameters<typeof payUpLaw>[0]): CashSharesPayUp {
  const law = payUpLaw(input)
  if (!law) throw new Error(`Libération des actions de numéraire (C. com., art. L225-3 et L225-144): aucune règle de @kledg/law au ${input.subscribedOn}`)
  return law
}

/** The legal notice of a change decided on `decidedOn` (Ccom_r210_9.avisDeModification, the mention lapsed, not notarial); null on a day the law holds no version of. */
function changeNotice(decidedOn: string): Ccom_r210_9.AvisDeModification | null {
  const r = Ccom_r210_9.avisDeModification({ dateAppreciationIn: date(decidedOn), mentionCaduqueIn: true, acteNotarieIn: false })
  return r.applicable ? r : null
}

/**
 * The creditors' opposition to a capital reduction of an SAS whose minutes
 * were filed on `filedOn` (Ccom_l225_205.opposition, Ccom_r225_152.delaiDOpposition,
 * by L227-1); null on a day the law holds no version of.
 */
function reductionOpposition(reason: 'losses' | 'repayment', filedOn: string): { applies: boolean; days: number; lastDay: string; earliestRealisation: string } | null {
  if (!reachesSas(filedOn, Ccom_l227_1.RegleSocieteAnonyme.ArticleL225_205(UNIT))) return null
  const day = date(filedOn)
  const r = Ccom_l225_205.opposition({ dateAppreciationIn: day, motiveeParDesPertesIn: reason === 'losses' })
  if (!r.applicable) return null
  return {
    applies: r.oppositionOuverte,
    days: r.oppositionOuverte ? int(Ccom_r225_152.delaiDOpposition({ dateAppreciationIn: day }).jours) : 0,
    lastDay: isoDate(r.dernierJourDOpposition),
    earliestRealisation: isoDate(r.operationsPossiblesACompterDu),
  }
}

/** The French refusal of a day @kledg/law holds no version of the rule for: Kledg does not guess an older text. */
function noRule(rule: string, day: string): string {
  return `Kledg ne connaît pas la règle de ${rule} en vigueur le ${formatIsoDateFr(day)} : il ne peut pas suivre une opération à cette date.`
}

export interface AddressFields {
  street: string
  street2?: string | null
  postalCode: string
  city: string
  country?: string | null
}

/** "12 rue X, Bât. B, 75001 Paris" (the country when not France). */
export function addressLine(a: AddressFields | null | undefined): string | null {
  if (!a) return null
  return [a.street, a.street2, `${a.postalCode} ${a.city}`, a.country && a.country !== 'FR' ? a.country : null].filter(Boolean).join(', ')
}

/** The mentions a change replaces, read before it (for the notice and the decision). */
export interface PreviousMentions {
  name?: string | null
  address?: string | null
  capitalCents?: number | null
  shares?: number | null
  president?: string | null
  purpose?: string | null
  /** Nominal value of a share, in cents, on the day of the decision. */
  nominalCents?: number | null
}

/** What a change needs to know of the company on the day it is decided. */
export interface ChangeContext {
  nominalCents: number | null
  previous: PreviousMentions
  presidentName: string | null
}

/** The decision a change inscribes in the register (its text is written by lib/registers/decision-text.ts). */
export function decisionOf(body: ChangeBody, ctx: ChangeContext): WrittenDecision {
  const effectiveOn = body.effectiveOn ?? body.decidedOn
  const text = body.text
  switch (body.kind) {
    case 'president':
      return {
        kind: 'president-appointment',
        decidedOn: body.decidedOn,
        personId: body.personId,
        name: [body.firstName, body.name].filter(Boolean).join(' '),
        legalPerson: body.legalPerson,
        startsOn: effectiveOn,
        term: body.term,
        remuneration: body.remuneration,
        replaces: body.previousPresident ?? ctx.previous.president ?? null,
        text,
      }
    case 'seat':
      return {
        kind: 'seat-transfer',
        decidedOn: body.decidedOn,
        newAddress: addressLine(body.address) as string,
        effectiveOn,
        previousAddress: ctx.previous.address ?? null,
        decider: body.decider,
        presidentName: body.decider === 'president' ? ctx.presidentName : null,
        text,
      }
    case 'capital-increase':
      return {
        kind: 'capital-increase',
        decidedOn: body.decidedOn,
        newShares: body.newShares,
        nominalCents: ctx.nominalCents as number,
        premiumCents: body.premiumCents,
        means: 'cash',
        paidPerShareCents: body.paidPerShareCents,
        text,
      }
    case 'capital-reduction':
      return { kind: 'capital-reduction', decidedOn: body.decidedOn, cancelledShares: body.cancelledShares, nominalCents: ctx.nominalCents as number, reason: body.reason, text }
    case 'name':
      return { kind: 'name-change', decidedOn: body.decidedOn, previousName: ctx.previous.name ?? '', newName: body.newName, effectiveOn, text }
    case 'purpose':
      return { kind: 'purpose-change', decidedOn: body.decidedOn, newPurpose: body.newPurpose, effectiveOn, text }
    case 'statutes':
      return { kind: 'statutes-amendment', decidedOn: body.decidedOn, articles: body.articles, description: body.description, effectiveOn, text }
  }
}

/** The French reason a change cannot be recorded, before anything is written, or null. */
export function changeError(body: ChangeBody, ctx: ChangeContext & { today: string; unpaidCapitalCents: number; soleAssociate: boolean }): string | null {
  const effectiveOn = body.effectiveOn ?? body.decidedOn
  if (effectiveOn < body.decidedOn) return 'La date d’effet ne peut pas précéder la décision.'
  if (!changeNotice(body.decidedOn)) return noRule('l’annonce légale (C. com., art. R210-9)', body.decidedOn)
  if ((body.kind === 'capital-increase' || body.kind === 'capital-reduction') && ctx.nominalCents === null) {
    return 'Indiquez la valeur nominale des actions sur la page Informations de la société (ou le capital social et le nombre d’actions) : la modification du capital en dépend.'
  }
  if (body.kind === 'capital-increase') {
    const allowed = reachesSas(body.decidedOn, Ccom_l227_1.RegleSocieteAnonyme.ArticleL225_131(UNIT))
      ? Ccom_l225_131.emissionEnNumeraire({ dateAppreciationIn: date(body.decidedOn), capitalNonLibereIn: money(ctx.unpaidCapitalCents, 'unpaidCapitalCents') })
      : null
    if (!allowed?.applicable) return noRule('l’augmentation en numéraire (C. com., art. L225-131)', body.decidedOn)
    if (!allowed.emissionPermise) {
      return `Le capital n’est pas entièrement libéré (${eur(ctx.unpaidCapitalCents)} restent à verser) : une augmentation en numéraire n’est possible qu’une fois le capital intégralement libéré (C. com., art. L225-131). Appelez et encaissez d’abord le solde.`
    }
    const nominal = ctx.nominalCents as number
    const law = payUpLaw({ origin: 'increase', subscribedOn: body.decidedOn, startsOn: effectiveOn, nominalCents: nominal })
    if (!law) return noRule('la libération des actions (C. com., art. L225-144)', body.decidedOn)
    if (body.paidPerShareCents !== null) {
      if (body.paidPerShareCents > nominal) return 'Le montant libéré par action dépasse la valeur nominale.'
      if (body.paidPerShareCents < law.minimumCents) {
        return `Les actions souscrites en numéraire sont libérées d’au moins ${law.minimumNumerator}/${law.minimumDenominator} de leur valeur nominale lors de la souscription, soit ${eur(law.minimumCents)} par action, et de la totalité de la prime (C. com., art. L225-144).`
      }
    }
    if (body.subscribers.length > 0 && body.subscribers.reduce((s, a) => s + a.shares, 0) !== body.newShares) return 'La répartition entre les souscripteurs ne correspond pas au nombre d’actions nouvelles.'
    if (body.subscribers.length === 0 && !ctx.soleAssociate) return 'Indiquez combien d’actions nouvelles chaque associé souscrit.'
  }
  if (body.kind === 'capital-reduction') {
    if (!reductionOpposition(body.reason, effectiveOn)) return noRule('l’opposition des créanciers (C. com., art. L225-205)', body.decidedOn)
    if (ctx.previous.shares !== null && ctx.previous.shares !== undefined && body.cancelledShares >= ctx.previous.shares) return 'La réduction ne peut pas annuler toutes les actions de la société.'
    if (body.holders.length > 0 && body.holders.reduce((s, a) => s + a.shares, 0) !== body.cancelledShares) return 'La répartition entre les associés ne correspond pas au nombre d’actions annulées.'
    if (body.holders.length === 0 && !ctx.soleAssociate) return 'Indiquez combien d’actions de chaque associé sont annulées.'
  }
  // The président transfers the seat under the statuts: L227-1 holds a version that day (it excludes L225-36, Ccom_l227_1.regleDesSocietesAnonymes)
  if (body.kind === 'seat' && body.decider === 'president' && !textInForce(Ccom_l227_1, body.decidedOn)) return noRule('la société par actions simplifiée (C. com., art. L227-1)', body.decidedOn)
  if (body.kind === 'seat' && body.decider === 'president' && !ctx.presidentName) return 'Le registre des décisions ne connaît pas le président : inscrivez sa nomination ou faites décider le transfert par l’associé unique.'
  if (body.kind === 'name' && ctx.previous.name && body.newName === ctx.previous.name) return 'La nouvelle dénomination est celle de la société.'
  return null
}

/** One sentence of the notice: the old mention next to the new one (R210-9, 6°). */
function mentionLine(label: string, before: string | null | undefined, after: string): string {
  return before ? `${label} : ancienne mention : ${before} ; nouvelle mention : ${after}.` : `${label} : ${after}.`
}

export interface StoredChange {
  id: string
  kind: ChangeKind
  decidedOn: string
  effectiveOn: string
  details: ChangeBody
  previous: PreviousMentions
  decisionNumber: number | null
  appliedOn: string | null
  noticePublishedOn: string | null
  noticeMedium: string | null
  filedOn: string | null
}

export interface NoticeCompany {
  name: string
  legalType: string | null
  capitalCents: number | null
  address: string | null
  siren: string | null
  rcsCity: string | null
}

const LEGAL_FORMS: Record<string, string> = {
  SASU: 'Société par actions simplifiée unipersonnelle',
  SAS: 'Société par actions simplifiée',
  SA: 'Société anonyme',
  SARL: 'Société à responsabilité limitée',
  EURL: 'Société à responsabilité limitée unipersonnelle',
}

/** The changes of the notice, one sentence each. */
export function noticeChanges(change: Pick<StoredChange, 'details' | 'previous' | 'effectiveOn'>, after: { capitalCents: number | null }): string[] {
  const d = change.details
  const p = change.previous
  switch (d.kind) {
    case 'president':
      return [mentionLine('Président', p.president ?? d.previousPresident, [d.firstName, d.name].filter(Boolean).join(' '))]
    case 'seat':
      return [mentionLine('Siège social', p.address, addressLine(d.address) as string)]
    case 'capital-increase':
    case 'capital-reduction':
      return [mentionLine('Capital social', p.capitalCents !== null && p.capitalCents !== undefined ? eur(p.capitalCents) : null, after.capitalCents !== null ? eur(after.capitalCents) : '[nouveau capital]')]
    case 'name':
      return [mentionLine('Dénomination', p.name, d.newName)]
    case 'purpose':
      return [mentionLine('Objet social', d.previousPurpose ?? p.purpose, d.newPurpose)]
    case 'statutes':
      return [`Modification des statuts (${d.articles}) : ${d.description}`]
  }
}

const NOTICE_SIGNERS = { 'legal-representatives': 'le représentant légal de la société', notary: 'le notaire' } as const

/** The legal notice of a change decided on `decidedOn` (Ccom_r210_9.avisDeModification of @kledg/law, C. com. R210-9, R210-3). */
export function noticeLawOf(decidedOn: string): Ccom_r210_9.AvisDeModification {
  const law = changeNotice(decidedOn)
  if (!law) throw new Error(`Annonce légale d’une modification (C. com., art. R210-9): aucune règle de @kledg/law au ${decidedOn}`)
  return law
}

/**
 * The legal notice of a change (C. com. R210-9): the company as it is
 * after the change (1° to 5°), the decision and the changes, the old
 * mention next to the new one (6°), the mention of the filing; to publish
 * in a medium of the department of the seat after the change (R210-3),
 * signed by the legal representatives.
 */
export function noticeText(change: Pick<StoredChange, 'kind' | 'details' | 'previous' | 'decidedOn' | 'effectiveOn'>, company: NoticeCompany, soleAssociate: boolean): string[] {
  const law = noticeLawOf(change.decidedOn)
  const d = change.details
  const decider = d.kind === 'seat' && d.decider === 'president' ? 'du président' : soleAssociate ? 'de l’associé unique' : 'des associés'
  const rcs = company.rcsCity ? `RCS ${company.rcsCity}` : 'RCS [ville du greffe]'
  const header = [
    company.name,
    `${company.legalType ? (LEGAL_FORMS[company.legalType] ?? company.legalType) : '[forme]'}${company.capitalCents !== null ? ` au capital de ${eur(company.capitalCents)}` : ''}`,
    `Siège social : ${company.address ?? '[adresse du siège]'}`,
    `${company.siren ? company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : '[SIREN]'} ${rcs}`,
  ]
  const lines = [
    ...header,
    `Aux termes d’une décision ${decider} du ${formatIsoDateFr(change.decidedOn)}, il a été décidé, à compter du ${formatIsoDateFr(change.effectiveOn)} :`,
    ...noticeChanges(change, { capitalCents: company.capitalCents }),
  ]
  if (d.kind === 'seat' && d.otherGreffe) lines.push(`La société sera immatriculée au registre du commerce et des sociétés du greffe du nouveau siège et radiée de celui de ${company.rcsCity ?? '[ancienne ville du greffe]'}.`)
  else lines.push(`Mention en sera faite au ${rcs}.`)
  lines.push(`Pour avis, ${NOTICE_SIGNERS[law.signataire.tag === 'Notaire' ? 'notary' : 'legal-representatives']}.`)
  return lines
}

/**
 * The documents to file with a change (law-missing.ts, R123-105, A123-45).
 * A seat moved to another department publishes its notice in the
 * department of the new seat only: no text asks for one in the former
 * (Ccom_r210_9.avisDeModification names only the department of the seat).
 */
export function filingChecklist(change: Pick<StoredChange, 'kind' | 'details' | 'decidedOn'>): string[] {
  const d = change.details
  const docs = changeFilingDocuments({ kind: change.kind, repaymentReduction: d.kind === 'capital-reduction' && d.reason === 'repayment' }).documents
  const notice = changeNotice(change.decidedOn)
  if (d.kind === 'seat' && d.otherGreffe && notice?.publieDansLeDepartementDuSiege) return [...docs, 'Annonce légale dans un support habilité du département du nouveau siège']
  return docs
}

/**
 * Last day to register and file the change (Ccom_r123_66.inscriptionModificative
 * and Ccom_r123_105.depotDesActesModificatifs of @kledg/law): the earlier of
 * the two, one month, the month end when the day is missing, not postponed;
 * null for a decision before the versions the law holds (R123-66 from
 * 2023-01-01).
 */
export function filingDeadlineOf(change: Pick<StoredChange, 'decidedOn' | 'kind'>): string | null {
  const day = date(change.decidedOn)
  const registration = Ccom_r123_66.inscriptionModificative({ dateAppreciationIn: day })
  const filing = Ccom_r123_105.depotDesActesModificatifs({ dateAppreciationIn: day, modifieLesStatutsIn: change.kind !== 'president' })
  if (!registration.applicable || !filing.applicable) return null
  const [a, b] = [isoDate(registration.dateLimite), isoDate(filing.dateLimite)]
  return a < b ? a : b
}

/** The step a change has reached. */
export function stepOf(change: Pick<StoredChange, 'appliedOn' | 'noticePublishedOn' | 'filedOn'>): ChangeStep {
  if (change.filedOn) return 'filed'
  if (change.noticePublishedOn) return 'published'
  if (change.appliedOn) return 'applied'
  return 'decided'
}

/**
 * Why the company data cannot follow the change yet, or null: not before
 * its effective day, and a reduction by repayment not during the twenty
 * days of opposition from the filing (L225-205, R225-152): the day after
 * the last day of the delay at the earliest (reductionOpposition).
 */
export function applyBlocker(change: Pick<StoredChange, 'details' | 'effectiveOn' | 'filedOn' | 'appliedOn'>, today: string): string | null {
  if (change.appliedOn) return 'Les données de la société suivent déjà cette modification.'
  if (change.effectiveOn > today) return `La modification prend effet le ${formatIsoDateFr(change.effectiveOn)} : les données de la société la suivront à cette date.`
  const d = change.details
  if (d.kind === 'capital-reduction') {
    // Whether the opposition is open does not depend on the day of the filing: before it, asked on the effective day
    const law = reductionOpposition(d.reason, change.filedOn ?? change.effectiveOn)
    if (!law) throw new Error(`Opposition des créanciers à une réduction du capital (C. com., art. L225-205): aucune règle de @kledg/law au ${change.filedOn ?? change.effectiveOn}`)
    if (law.applies && !change.filedOn) return `Une réduction du capital non motivée par des pertes ne se réalise qu’après le délai d’opposition des créanciers de ${law.days} jours suivant le dépôt de la décision au greffe (C. com., art. L225-205 et R225-152) : notez d’abord la date du dépôt.`
    if (law.applies && today < law.earliestRealisation) return `Le délai d’opposition des créanciers court jusqu’au ${formatIsoDateFr(law.lastDay)} : la réduction se réalise à partir du ${formatIsoDateFr(law.earliestRealisation)}.`
  }
  return null
}

export const changeTitle = (change: Pick<StoredChange, 'kind'>) => CHANGE_LABELS[change.kind]

// ------------------------------------------------------------------ capital paid up

export interface SubscriptionRow {
  id: string
  origin: SubscriptionOrigin
  changeId: string | null
  startsOn: string
  nominalCents: number
  paidAtSubscriptionCents: number
  note: string | null
}

export interface CallRow {
  id: string
  subscriptionId: string
  decidedOn: string
  amountCents: number
  payBy: string
  paidOn: string | null
  decisionNumber: number | null
}

export interface SubscriptionState extends SubscriptionRow {
  calledCents: number
  paidCents: number
  /** Not called yet (account 109). */
  uncalledCents: number
  /** Called and not paid (account 4562). */
  calledUnpaidCents: number
  /** Still to pay: not called and called not paid. */
  unpaidCents: number
  /** Last day to pay up the whole (five years). */
  deadline: string
  calls: CallRow[]
}

/** Where each subscription stands, from the amounts recorded and the calls. */
export function subscriptionStates(subscriptions: readonly SubscriptionRow[], calls: readonly CallRow[]): SubscriptionState[] {
  return subscriptions.map((s) => {
    const own = calls.filter((c) => c.subscriptionId === s.id).sort((a, b) => a.decidedOn.localeCompare(b.decidedOn))
    const calledCents = own.reduce((t, c) => t + c.amountCents, 0)
    const paidCents = own.filter((c) => c.paidOn).reduce((t, c) => t + c.amountCents, 0)
    const unpaidAtStart = s.nominalCents - s.paidAtSubscriptionCents
    return {
      ...s,
      calledCents,
      paidCents,
      uncalledCents: unpaidAtStart - calledCents,
      calledUnpaidCents: calledCents - paidCents,
      unpaidCents: unpaidAtStart - paidCents,
      deadline: payUpOf({ origin: s.origin, subscribedOn: s.startsOn, startsOn: s.startsOn, nominalCents: s.nominalCents }).deadline,
      calls: own,
    }
  })
}

/** The French reason the paid part declared at the incorporation is below the legal minimum, or null (L225-3: half). */
export function incorporationPaidUpError(nominalCents: number, paidCents: number, startsOn: string): string | null {
  if (paidCents > nominalCents) return 'Le montant libéré dépasse le capital souscrit.'
  if (paidCents === nominalCents) return 'Le capital est entièrement libéré : il n’y a rien à suivre.'
  const law = payUpOf({ origin: 'incorporation', subscribedOn: startsOn, startsOn, nominalCents })
  if (paidCents < law.minimumCents) {
    return `À la constitution, les actions de numéraire sont libérées d’au moins ${law.minimumNumerator}/${law.minimumDenominator} de leur valeur nominale lors de la souscription, soit ${eur(law.minimumCents)} (C. com., art. L225-3) : vérifiez les montants.`
  }
  return null
}

export interface EntryLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
}

function account(code: string, asOf: string): { code: string; label: string } {
  // Its label in the list of PCG art. 1121-1 when the list holds it on `asOf` (Pcg_1131_1.compteDivisionnaire)
  const law = compteDivisionnaire(subdivisionIn(code, asOf))
  return { code, label: (law.applicable && law.dansLaListe ? listLabel(code) : null) ?? code }
}

function lines(asOf: string, parts: Array<[string, 'D' | 'C', number]>): EntryLine[] {
  const bank = listed(soldesBancaires({ soldesIn: [] }).compte)
  return parts
    .filter(([, , cents]) => cents > 0)
    .map(([code, side, cents]) => {
      const a = code === 'bank' ? { code: bank.number, label: bank.label } : account(code, asOf)
      return { code: a.code, label: a.label, debitCents: side === 'D' ? cents : 0, creditCents: side === 'C' ? cents : 0 }
    })
}

/** The cash capital increase on the day it is definitive: what was paid to the bank, the rest not called (109). */
export function increaseEntryLines(asOf: string, input: { nominalCents: number; paidNominalCents: number; premiumCents: number }): EntryLine[] {
  const uncalled = input.nominalCents - input.paidNominalCents
  return lines(asOf, [
    ['bank', 'D', input.paidNominalCents + input.premiumCents],
    ['109', 'D', uncalled],
    ['1013', 'C', input.paidNominalCents],
    ['1011', 'C', uncalled],
    ['1041', 'C', input.premiumCents],
  ])
}

/** A call of the président: the amount moves from not called (109, 1011) to called and not paid (4562, 1012). */
export function callEntryLines(asOf: string, amountCents: number): EntryLine[] {
  return lines(asOf, [
    ['4562', 'D', amountCents],
    ['109', 'C', amountCents],
    ['1011', 'D', amountCents],
    ['1012', 'C', amountCents],
  ])
}

/** The payment of a call: the bank, and the capital called becomes paid (1012 to 1013). */
export function callPaymentEntryLines(asOf: string, amountCents: number): EntryLine[] {
  return lines(asOf, [
    ['bank', 'D', amountCents],
    ['4562', 'C', amountCents],
    ['1012', 'D', amountCents],
    ['1013', 'C', amountCents],
  ])
}

/** A capital reduction: losses absorbed by the report à nouveau (119), or capital to repay to the associés (4567). */
export function reductionEntryLines(asOf: string, input: { amountCents: number; reason: 'losses' | 'repayment' }): EntryLine[] {
  return lines(asOf, [
    ['1013', 'D', input.amountCents],
    [input.reason === 'losses' ? '119' : '4567', 'C', input.amountCents],
  ])
}

/** The paragraphs of a decision as inscribed, for the dossier. */
export function decisionBlocks(blocks: unknown): Block[] {
  return Array.isArray(blocks) ? (blocks as Block[]) : []
}
