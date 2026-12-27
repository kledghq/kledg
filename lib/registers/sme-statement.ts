/**
 * The état individuel IR-PME (CGI ann. III art. 46 AI bis, I, 1; CGI art.
 * 199 terdecies-0 A) of one cash subscription of a natural person, as data
 * and as a document (lib/approval/documents/model.ts). Pure.
 *
 * - A subscription is a movement of the share register: a subscription to
 *   a capital increase, or the opening of the register on the creation day
 *   (the capital initial). Its payments come from the cash capital Kledg
 *   follows (lib/company-changes): the part paid at the subscription, then
 *   each call paid, shared between the subscribers of the same operation
 *   by their shares; without such a record the whole amount is paid on the
 *   day of the movement.
 * - When the état is due and what it mentions: Cgian3_46_ai_bis.etatIndividuel of
 *   @kledg/law, for the shares of an SAS, on no market.
 * - The conditions of the A and C of art. 199 terdecies-0 A in force on the
 *   day of the payment are listed by Cgi_199_terdecies_0_a.conditionsCertifiees of
 *   @kledg/law; the statement says for each one whether it is met, so the
 *   company answers every one. Kledg pre-fills what its records tell, as
 *   Cgi_199_terdecies_0_a.conditionsDeLaSouscription answers it from those facts:
 *   capital initial or increase, the subscriber already associé before an
 *   increase (A, 1°, b not met: only a follow-on investment, A, 1°, c,
 *   opens the reduction), an SAS whose shares are not offered on a market
 *   (C, 7°), a company at the impôt sur les sociétés (C, 8°).
 * - The texts set no day to deliver it (delaiFixeParLeTexte of
 *   Cgian3_46_ai_bis.etatIndividuel): the day shown is Kledg's own proposal,
 *   smeStatementProposedDay, before the subscriber's income tax return.
 */

import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { formatIsoDateFr } from '@/lib/utils/date'
import type { TextSource } from '@/lib/law/text-source'
import * as Cgi_199_terdecies_0_a from '@kledg/law/Cgi_199_terdecies_0_a'
import * as Cgian3_46_ai_bis from '@kledg/law/Cgian3_46_ai_bis'
import { UNIT, cents, date, integer, money, textInForce } from '@kledg/law/valeurs'

export interface SmePayment {
  date: string
  amountCents: number
}

/** The cash capital record of the operation (lib/company-changes), whole, before the share of one subscriber. */
export interface SmeCapitalRecord {
  startsOn: string
  nominalCents: number
  paidAtSubscriptionCents: number
  calls: Array<{ amountCents: number; paidOn: string | null }>
}

export type SmeOrigin = 'incorporation' | 'increase'

export interface SmeConditionAnswer {
  id: string
  label: string
  /** null: Kledg cannot tell, the company answers. */
  met: boolean | null
  /** Why Kledg pre-filled it. */
  reason: string | null
}

export interface SmeStatementView {
  movementId: string
  number: number
  /** Day of the inscription of the subscription. */
  date: string
  origin: SmeOrigin
  subscriber: { shareholderId: string; name: string; address: string | null; birthDate: string | null; birthPlace: string | null }
  shares: number
  /** Price of the subscription (nominal and premium); null when neither the movement nor the nominal tells it. */
  amountCents: number | null
  payments: SmePayment[]
  /** Part of the subscription still to pay up (calls not decided or not paid). */
  unpaidCents: number
  /** Shares the subscriber held before the movement. */
  sharesHeldBefore: number
  conditions: SmeConditionAnswer[]
  deliverBy: string
  /** Whether a text sets deliverBy (Cgian3_46_ai_bis.etatIndividuel): none does, the day is Kledg's proposal. */
  deliverByIsLegal: boolean
  warnings: string[]
}

/** A condition of CGI 199 terdecies-0 A, I, A, 1° (a to c) and C (1° to 10°), as the état individuel lists them. */
export type SmeSubscriptionCondition = Cgi_199_terdecies_0_a.Condition['tag']

// LAW-IN-KLEDG: the short labels of the conditions of CGI art. 199 terdecies-0 A, I, A and C, after the text (not in the Catala).
const CONDITION_LABELS: Record<SmeSubscriptionCondition, string> = {
  A1a: 'Souscription en numéraire au capital initial de la société (A, 1°, a)',
  A1b: 'Souscription à une augmentation de capital d’une société dont le souscripteur n’est ni associé ni actionnaire (A, 1°, b)',
  A1c: 'Investissement de suivi d’un associé ou actionnaire, dans les conditions cumulatives du A, 1°, c',
  C1: 'Petite ou moyenne entreprise au sens de l’annexe I du règlement (UE) n° 651/2014 (C, 1°)',
  C2: 'Pas qualifiable d’entreprise en difficulté (C, 2°)',
  C3: 'Activité industrielle, commerciale, artisanale, agricole ou libérale, hors activités exclues (C, 3°)',
  C4: 'Au moment de l’investissement initial : aucun marché, ou moins de dix ans depuis l’enregistrement ou sept ans depuis la première vente commerciale, ou investissement initial supérieur à 50 % du chiffre d’affaires annuel moyen (C, 4°)',
  C5: 'Actifs non constitués de façon prépondérante de métaux précieux, œuvres d’art, objets de collection, antiquités, chevaux de course ou de concours, vins ou alcools (C, 5°)',
  C6: 'Siège de direction effective dans l’Union européenne ou l’Espace économique européen (C, 6°)',
  C7: 'Titres non admis aux négociations sur un marché réglementé ou un système multilatéral de négociation, sauf système multilatéral de PME (C, 7°)',
  C8: 'Soumise à l’impôt sur les bénéfices dans les conditions de droit commun (C, 8°)',
  C9: 'Au moins deux salariés à la clôture de l’exercice qui suit la souscription, un si inscrite à la chambre des métiers et de l’artisanat (C, 9°)',
  C10: 'Versements reçus au titre des souscriptions et aides au financement des risques n’excédant pas le plafond du C, 10°',
}

/** The état individuel of CGI ann. III 46 AI bis, I for shares on no market and an eligible subscription (`etatIndividuel`). */
const statementOf = (paidOn: string) =>
  Cgian3_46_ai_bis.etatIndividuel({ dateAppreciationIn: date(paidOn), admissionIn: Cgian3_46_ai_bis.Admission.AucuneAdmission(UNIT), souscriptionEligibleIn: true, societeDuDIn: false, prospectusAvecEngagementIn: false, souscripteurAInformeIn: false })

/** The article `label` at its page on Légifrance, when the module gives one. */
const cite = (label: string, url: string | null | undefined): TextSource[] => (url ? [{ label, url }] : [])

/**
 * The état individuel of CGI ann. III 46 AI bis, I (`Cgian3_46_ai_bis.etatIndividuel`)
 * for a cash subscription paid on `paidOn`: the shares of an SAS are on no
 * market (C. com. L227-2), and the état is the one due when the subscription
 * meets the A and C, which its conditions answer. null when @kledg/law holds
 * no version that day.
 */
export function smeStatementRule(paidOn: string): { required: boolean; sources: TextSource[] } | null {
  const text = textInForce(Cgian3_46_ai_bis, paidOn)
  if (!text) return null
  return { required: statementOf(paidOn).etatRequis, sources: cite('CGI, annexe III, art. 46 AI bis, I', text.text?.url) }
}

/**
 * The conditions of CGI art. 199 terdecies-0 A, I, A and C in force on the
 * day of the payment (`Cgi_199_terdecies_0_a.conditionsCertifiees`), the
 * ceiling of C, 10° and whether a text sets the day to deliver the état
 * (`Cgian3_46_ai_bis.etatIndividuel`). null when @kledg/law holds no
 * version of art. 199 terdecies-0 A that day.
 */
export function smeConditionsRule(paidOn: string): { conditions: { id: SmeSubscriptionCondition; label: string }[]; paymentsCeilingCents: number; deliveryDaySetByLaw: boolean; sources: TextSource[] } | null {
  const text = textInForce(Cgi_199_terdecies_0_a, paidOn)
  if (!text) return null
  const r = Cgi_199_terdecies_0_a.conditionsCertifiees({ dateAppreciationIn: date(paidOn) })
  const statement = textInForce(Cgian3_46_ai_bis, paidOn)
  return {
    conditions: r.conditions.map((c) => ({ id: c.tag, label: CONDITION_LABELS[c.tag] })),
    paymentsCeilingCents: cents(r.plafondDesVersements),
    deliveryDaySetByLaw: statement ? statementOf(paidOn).delaiFixeParLeTexte : false,
    sources: [...cite('CGI, art. 199 terdecies-0 A', text.text?.url), ...cite('CGI, annexe III, art. 46 AI bis, I', statement?.text?.url)],
  }
}

/**
 * Kledg's own proposal for the day to deliver the état, not a legal date
 * (Cgian3_46_ai_bis.etatIndividuel: delaiFixeParLeTexte false): 15 April of the
 * year after the payment, before the subscriber's income tax return of the
 * year of the payment.
 */
export function smeStatementProposedDay(paidOn: string): string {
  return `${Number(paidOn.slice(0, 4)) + 1}-04-15`
}

/** The day to deliver the état: Kledg's proposal (smeStatementProposedDay), legal only if a text sets one (deliveryDaySetByLaw). */
export function smeStatementDeliverBy(paidOn: string): { deliverBy: string; deliverByIsLegal: boolean } {
  return { deliverBy: smeStatementProposedDay(paidOn), deliverByIsLegal: smeConditionsRule(paidOn)?.deliveryDaySetByLaw ?? false }
}

/**
 * The payments of one subscriber: the part paid at the subscription on the
 * day the record starts, then each call paid, his share being his shares
 * over the shares of the operation (`share`), rounded to the cent; the
 * premium is paid in full at the subscription (C. com. L225-144), so the
 * first payment is the price less his share of the nominal not paid up.
 */
export function subscriberPayments(input: { amountCents: number | null; date: string; record: SmeCapitalRecord | null; share: { shares: number; total: number } }): { payments: SmePayment[]; unpaidCents: number } {
  if (input.amountCents === null) return { payments: [], unpaidCents: 0 }
  if (!input.record || input.share.total <= 0) return { payments: [{ date: input.date, amountCents: input.amountCents }], unpaidCents: 0 }
  const part = (cents: number) => Math.round((cents * input.share.shares) / input.share.total)
  const unpaidAtStart = part(input.record.nominalCents - input.record.paidAtSubscriptionCents)
  const payments: SmePayment[] = [{ date: input.record.startsOn, amountCents: input.amountCents - unpaidAtStart }]
  let paidLater = 0
  for (const call of [...input.record.calls].sort((a, b) => (a.paidOn ?? '9999').localeCompare(b.paidOn ?? '9999'))) {
    if (!call.paidOn) continue
    const cents = Math.min(part(call.amountCents), unpaidAtStart - paidLater)
    if (cents <= 0) continue
    paidLater += cents
    payments.push({ date: call.paidOn, amountCents: cents })
  }
  return { payments: payments.filter((p) => p.amountCents > 0), unpaidCents: unpaidAtStart - paidLater }
}

const SAS_FORMS = new Set(['SAS', 'SASU', 'SELAS'])

/**
 * The conditions of smeConditionsRule in force on the day of the payment,
 * pre-filled from what Kledg knows: Cgi_199_terdecies_0_a.conditionsDeLaSouscription
 * answers A, 1°, a and b from the origin and the shares held
 * before, C, 7° from the shares of an SAS on no market, C, 8° from the
 * impôt sur les sociétés; Kledg keeps only those answers, the facts of the
 * other conditions being the company's. The label of C, 10° carries the
 * ceiling in force. Empty when @kledg/law holds no version that day.
 */
export function prefilledConditions(input: { origin: SmeOrigin; sharesHeldBefore: number; legalType: string | null; corporateTax: boolean; paidOn: string }): SmeConditionAnswer[] {
  const rule = smeConditionsRule(input.paidOn)
  if (!rule) return []
  const sas = input.legalType !== null && SAS_FORMS.has(input.legalType)
  // Facts Kledg does not hold are given as not met: only the answers of KNOWN_FROM_RECORDS are kept
  const S = Cgi_199_terdecies_0_a.Souscription
  const eligibility = Cgi_199_terdecies_0_a.conditionsDeLaSouscription({
    dateAppreciationIn: date(input.paidOn),
    souscriptionIn: input.origin === 'incorporation' ? S.CapitalInitial(UNIT) : S.AugmentationDeCapital(UNIT),
    souscripteurDejaAssocieIn: input.sharesHeldBefore > 0,
    premierInvestissementAvecReductionIn: false,
    suiviPrevuAuPlanDEntrepriseIn: false,
    societeNonDevenueLieeIn: false,
    petiteOuMoyenneEntrepriseIn: false,
    pasEnDifficulteIn: false,
    activiteEligibleIn: false,
    aucunMarcheIn: false,
    marcheDepuisMoinsDeDixOuSeptAnsIn: false,
    investissementInitialSuperieurALaMoitieDuChiffreDAffairesIn: false,
    actifsNonPreponderantsIn: false,
    siegeDansLUnionOuLEeeIn: false,
    titresNonAdmisIn: sas,
    impotSurLesBeneficesDeDroitCommunIn: input.corporateTax,
    salariesALaClotureIn: integer(0),
    inscriteALaChambreDesMetiersIn: false,
    versementsEtAidesRecusIn: money(0),
  })
  const metByLaw = new Map<string, boolean>(eligibility.conditions.map((c) => [c.conditionDuTexte.tag, c.remplie]))
  const known: Record<string, { met: boolean; reason: string }> = {}
  const answer = (id: string, reason: (met: boolean) => string) => {
    const met = metByLaw.get(id)
    if (met !== undefined) known[id] = { met, reason: reason(met) }
  }
  if (input.origin === 'incorporation') {
    answer('A1a', () => 'Souscription au capital initial (ouverture du registre à la création).')
    answer('A1b', () => 'Souscription au capital initial, pas à une augmentation de capital.')
  } else {
    answer('A1a', () => 'Souscription à une augmentation de capital.')
    answer('A1b', () => (input.sharesHeldBefore > 0 ? `Le souscripteur détenait déjà ${input.sharesHeldBefore} actions avant la souscription.` : 'Le souscripteur ne détenait aucune action avant la souscription.'))
  }
  if (sas) answer('C7', () => 'Société par actions simplifiée : ses titres ne sont pas admis aux négociations sur un marché.')
  if (input.corporateTax) answer('C8', () => 'Société soumise à l’impôt sur les sociétés.')
  return rule.conditions.map((c) => ({
    id: c.id,
    label: c.id === 'C10' ? `${c.label} : ${eur(rule.paymentsCeilingCents)}` : c.label,
    met: known[c.id]?.met ?? null,
    reason: known[c.id]?.reason ?? null,
  }))
}

/** The warnings of a subscription: an associé who subscribes to an increase only gets the reduction for a follow-on investment. */
export function smeWarnings(view: Pick<SmeStatementView, 'origin' | 'sharesHeldBefore' | 'subscriber' | 'amountCents' | 'unpaidCents'>): string[] {
  const out: string[] = []
  if (view.origin === 'increase' && view.sharesHeldBefore > 0)
    out.push(`${view.subscriber.name} était déjà associé avant cette augmentation de capital : la réduction IR-PME ne lui est ouverte que pour un investissement de suivi (CGI, art. 199 terdecies-0 A, I, A, 1°, c), s’il en a bénéficié pour son premier investissement et que le plan d’entreprise le prévoyait.`)
  if (view.amountCents === null) out.push('Le montant de la souscription n’est pas connu : indiquez le prix au registre ou la valeur nominale des actions dans la fiche de la société.')
  if (!view.subscriber.address) out.push(`L’adresse de ${view.subscriber.name} n’est pas renseignée : l’état doit la mentionner (fiche de la personne).`)
  if (view.unpaidCents > 0) out.push(`${eur(view.unpaidCents)} restent à libérer : un nouvel état est à remettre pour les versements de l’année où ils seront faits.`)
  return out
}

/** The answers given: every condition answered once, yes or no. */
export function answeredConditions(conditions: readonly SmeConditionAnswer[], answers: { yes: readonly string[]; no: readonly string[] }): { answered: Array<SmeConditionAnswer & { met: boolean }>; missing: string[]; unknown: string[] } {
  const ids = new Set(conditions.map((c) => c.id))
  const unknown = [...answers.yes, ...answers.no].filter((id) => !ids.has(id))
  const both = answers.yes.filter((id) => answers.no.includes(id))
  const yes = new Set(answers.yes)
  const no = new Set(answers.no)
  const missing = conditions.filter((c) => (!yes.has(c.id) && !no.has(c.id)) || both.includes(c.id)).map((c) => c.id)
  return { answered: conditions.map((c) => ({ ...c, met: yes.has(c.id) && !no.has(c.id) })), missing, unknown }
}

export interface SmeCompany {
  name: string
  legalType: string | null
  siren: string | null
  address: string | null
  shareCapitalCents: number | null
  purpose: string | null
  president: string | null
}

const fileSafe = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')
const toComplete = 'à compléter'

export const SME_STATEMENT_TITLE = 'État individuel : réduction d’impôt sur le revenu au titre des souscriptions en numéraire au capital de PME (CGI, art. 199 terdecies-0 A ; annexe III, art. 46 AI bis)'

/** The état individuel as a document, from the view and every condition answered. */
export function smeStatementDocument(company: SmeCompany, view: SmeStatementView, conditions: ReadonlyArray<SmeConditionAnswer & { met: boolean }>, today: string): GeneratedDocument {
  const blocks: Block[] = [
    { kind: 'paragraph', text: 'Objet : application de l’article 199 terdecies-0 A du code général des impôts (réduction d’impôt sur le revenu au titre des souscriptions en numéraire au capital de petites et moyennes entreprises).' },
    { kind: 'heading', text: 'Société bénéficiaire de la souscription' },
    {
      kind: 'table',
      columns: ['', ''],
      rows: [
        ['Raison sociale', company.name],
        ['Forme', company.legalType ?? toComplete],
        ['SIREN', company.siren ? company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : toComplete],
        ['Objet social', company.purpose ?? toComplete],
        ['Siège social', company.address ?? toComplete],
      ],
    },
    { kind: 'heading', text: 'Souscripteur' },
    {
      kind: 'table',
      columns: ['', ''],
      rows: [
        ['Nom et prénom', view.subscriber.name],
        ['Né le', view.subscriber.birthDate ? `${formatIsoDateFr(view.subscriber.birthDate)}${view.subscriber.birthPlace ? ` à ${view.subscriber.birthPlace}` : ''}` : toComplete],
        ['Adresse', view.subscriber.address ?? toComplete],
      ],
    },
    { kind: 'heading', text: 'Souscription' },
    {
      kind: 'table',
      columns: ['', ''],
      rows: [
        ['Nature', view.origin === 'incorporation' ? 'Souscription en numéraire au capital initial' : 'Souscription en numéraire à une augmentation de capital'],
        ['Nombre de titres souscrits', String(view.shares)],
        ['Montant de la souscription (nominal et prime)', view.amountCents !== null ? eur(view.amountCents) : toComplete],
        ['Date de la souscription', formatIsoDateFr(view.date)],
        ['Inscription au registre des mouvements de titres', `n° ${view.number}`],
      ],
    },
    { kind: 'heading', text: 'Versements effectués au titre de la souscription' },
  ]
  if (view.payments.length === 0) blocks.push({ kind: 'note', text: 'Aucun versement connu de Kledg : à compléter.' })
  else blocks.push({ kind: 'table', columns: ['Date du versement', 'Montant'], rows: view.payments.map((p) => [formatIsoDateFr(p.date), eur(p.amountCents)]), numeric: [1] })
  if (view.unpaidCents > 0) blocks.push({ kind: 'note', text: `Reste à libérer à la date de l’état : ${eur(view.unpaidCents)}.` })
  blocks.push(
    { kind: 'heading', text: 'Conditions prévues aux A et C du I de l’article 199 terdecies-0 A' },
    { kind: 'table', columns: ['Condition', 'Satisfaite'], rows: conditions.map((c) => [c.label, c.met ? 'Oui' : 'Non']) },
    { kind: 'note', text: `État à remettre au souscripteur, qui le produit à la demande de l’administration (annexe III, art. 46 AI bis, II). Date proposée : avant le ${formatIsoDateFr(view.deliverBy)}, pour sa déclaration de revenus de l’année du versement ; les textes ne fixent pas de date. Kledg ne transmet rien.` },
    { kind: 'signatures', place: null, date: formatIsoDateFr(today), signers: [{ name: company.president ?? '', role: 'Pour la société, le président' }] },
  )
  return {
    header: [company.name, `${company.legalType ?? 'Société'}${company.shareCapitalCents !== null ? ` au capital de ${eur(company.shareCapitalCents)}` : ''}`, ...(company.address ? [`Siège social : ${company.address}`] : [])],
    title: SME_STATEMENT_TITLE,
    subtitle: `Souscripteur : ${view.subscriber.name}`,
    blocks,
    footer: `${company.name}, état individuel IR-PME de ${view.subscriber.name}`,
    fileName: `Etat_IR-PME_${fileSafe(view.subscriber.name)}_${view.date}`,
  }
}
