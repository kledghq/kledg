/**
 * Whether a SAS or SASU must appoint a commissaire aux comptes at the
 * closing of an exercice (C. com. L227-9-1 with D227-1 and D221-5, the small
 * groups of L821-43, the mandate of L821-44 and L821-46), from the figures
 * Kledg holds: the balance sheet total and the net turnover of the books,
 * the average headcount of the payroll (else the one entered on the
 * approval form), the control links of the share register and of the stakes
 * entered (exclusive control by the majority of the voting rights,
 * `Ccom_l233_16.controle`), and what only the user knows (the cumulated figures
 * of the group, whether the controlling company must itself appoint one,
 * the request of a third of the capital).
 *
 * The rule is the Catala of @kledg/law, module subpaths (the approval page
 * bundles it): `Ccom_l227_9_1.designation` with the thresholds of R227-1,
 * D227-1 and D221-5, the small groups of L823-2-2 then L821-43, the end of
 * the obligation (R227-1, D227-1, D823-1-1, D821-172), the mandate (L823-3
 * then L821-44, L823-3-2 then L821-46), composed in `auditorLaw`. A fact Kledg does not know is never guessed: the rule is
 * read with its lowest and highest values, and when the two answers differ
 * the obligation is said to depend on it (`required` null, `unknown` names
 * the fact). Pure and client-safe.
 */

import * as Ccom_l227_9_1 from '@kledg/law/Ccom_l227_9_1'
import * as Ccom_r227_1 from '@kledg/law/Ccom_r227_1'
import * as Ccom_d227_1 from '@kledg/law/Ccom_d227_1'
import * as Ccom_d221_5 from '@kledg/law/Ccom_d221_5'
import * as Ccom_l823_2_2 from '@kledg/law/Ccom_l823_2_2'
import * as Ccom_l821_43 from '@kledg/law/Ccom_l821_43'
import * as Ccom_d823_1 from '@kledg/law/Ccom_d823_1'
import * as Ccom_d823_1_1 from '@kledg/law/Ccom_d823_1_1'
import * as Ccom_d821_171 from '@kledg/law/Ccom_d821_171'
import * as Ccom_d821_172 from '@kledg/law/Ccom_d821_172'
import * as Ccom_l823_3 from '@kledg/law/Ccom_l823_3'
import * as Ccom_l821_44 from '@kledg/law/Ccom_l821_44'
import * as Ccom_l823_3_2 from '@kledg/law/Ccom_l823_3_2'
import * as Ccom_l821_46 from '@kledg/law/Ccom_l821_46'
import * as Ccom_l233_16 from '@kledg/law/Ccom_l233_16'
import { cents, date, decimalOf, money, textInForce, UNIT, type CDate } from '@kledg/law/valeurs'
import { bpRate, quantity } from '@/lib/law/numbers'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { formatCentsFr } from '@/lib/utils/money'

/** A legal source shown to the user: a label and its Légifrance link. */
type LawSource = TextSource

/** Balance sheet total, net turnover excluding tax and average headcount of an exercice (computed as D123-200 says). */
export interface AuditorFigures {
  balanceSheetTotalCents: number
  turnoverCents: number
  averageHeadcount: number
}

/** Why the auditor is required. */
export type AuditorGround =
  /** Two of the three thresholds exceeded at the closing (L227-9-1, al. 2). */
  | 'thresholds'
  /** Until the exercices closed on 27 May 2019: the SAS controls or is controlled (L227-9-1, al. 3 of 2008). */
  | 'control'
  /** Head of a small group above two of the thresholds (L823-2-2, then L821-43, al. 1). */
  | 'group-head'
  /** Controlled by such a head and above two of its own thresholds (L823-2-2, then L821-43, last al.). */
  | 'controlled-company'
  /** Since 21 July 2019: associés holding at least a third of the capital ask for one (L227-9-1, last al.). */
  | 'associates-request'

interface AuditorLawInput {
  asOf: string
  fiscalYearStart: string
  figures: AuditorFigures
  previousExercice?: AuditorFigures
  /** The company controls others: the cumulated figures of the group. */
  controls?: { group: AuditorFigures }
  /** The company is controlled: whether its head must appoint one as head of a small group. */
  controlledBy?: { groupHeadRequired: boolean }
  associatesRequest: boolean
}

interface AuditorRequired {
  thresholds: AuditorFigures
  thresholdsExceeded: boolean
  required: boolean
  grounds: AuditorGround[]
  voluntaryAppointmentPossible: boolean
  courtAppointmentPossible: boolean
  mandateExercices: number
  threeExerciceMandate: boolean
  threeExerciceMandatePossible: boolean
  /** The company and, for a controlled company, its own thresholds stay below two of three this exercice and the one before; null without the previous figures or, for a group head, without the group's previous figures. */
  noLongerRequiredAtMandateExpiry: boolean | null
  sources: LawSource[]
}

const chiffres = (f: AuditorFigures) => ({ totalBilan: money(f.balanceSheetTotalCents, 'balanceSheetTotalCents'), chiffreAffaires: money(f.turnoverCents, 'turnoverCents'), salaries: quantity(f.averageHeadcount, 'averageHeadcount') })
const heldOn = (module: Parameters<typeof textInForce>[0], d: CDate) => textInForce(module, d) !== null

/**
 * Whether a SAS or SASU must appoint a statutory auditor at the closing of
 * an exercice, on which grounds, for how long, and whether the obligation
 * ends at the expiry of the mandate; null on a day no version of L227-9-1
 * is held. The Pacte thresholds apply to the exercices closed after 27 May
 * 2019, those of 2024 to the exercices opened since 1 January 2024.
 */
// LAW-IN-KLEDG: the auditor of a SAS, combining C. com. L227-9-1 with R227-1, D227-1, D221-5, the small groups of L823-2-2
// then L821-43 (end: D823-1-1 then D821-172), the mandate of L823-3 then L821-44 and the three-exercice mandate of L823-3-2
// then L821-46, choosing each article by the version in force
function auditorLaw(input: AuditorLawInput): AuditorRequired | null {
  const asOf = date(input.asOf)
  const opening = date(input.fiscalYearStart)
  const { texte } = Ccom_l227_9_1.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return null
  const own = chiffres(input.figures)
  const pre2019 = texte.tag === 'Ccoml22791_2009_01_01'
  const d = Ccom_l227_9_1.designation({
    dateAppreciationIn: asOf,
    ouvertureDeLExerciceIn: opening,
    chiffresIn: own,
    controleOuControleeIn: input.controls !== undefined || input.controlledBy !== undefined,
    demandeDuTiersDuCapitalIn: input.associatesRequest,
  })
  const cited: Array<readonly [string, Parameters<typeof textInForce>[0]]> = [['C. com., art. L227-9-1', Ccom_l227_9_1]]
  if (pre2019) cited.push(['C. com., art. R227-1', Ccom_r227_1])
  const grounds: AuditorGround[] = []
  if (d.obligationParLesSeuils) grounds.push('thresholds')
  if (d.obligationParLeControle) grounds.push('control')

  // Small groups (Pacte law): L823-2-2 until 2023, L821-43 since 2024
  let groupHead = false
  let controlled = false
  let grouped = false
  if (!pre2019 && (input.controls !== undefined || input.controlledBy !== undefined)) {
    const groupIn = {
      dateAppreciationIn: asOf,
      ouvertureDeLExerciceIn: opening,
      controleDesSocietesIn: input.controls !== undefined,
      comptesConsolidesOuEntiteDInteretPublicIn: false,
      controleeParUneEntiteAyantUnCommissaireIn: false,
      ensembleIn: chiffres(input.controls?.group ?? { balanceSheetTotalCents: 0, turnoverCents: 0, averageHeadcount: 0 }),
      controleeParUneTeteDeGroupeTenueIn: input.controlledBy?.groupHeadRequired ?? false,
      chiffresIn: own,
    }
    const group = heldOn(Ccom_l821_43, asOf) ? Ccom_l821_43 : heldOn(Ccom_l823_2_2, asOf) ? Ccom_l823_2_2 : null
    if (group) {
      const g = group.designationGroupe(groupIn)
      groupHead = g.designationParLaTeteDeGroupe
      controlled = g.designationParLaSocieteControlee
      grouped = true
      cited.push(group === Ccom_l821_43 ? ['C. com., art. L821-43', Ccom_l821_43] : ['C. com., art. L823-2-2', Ccom_l823_2_2])
    }
  }
  if (groupHead) grounds.push('group-head')
  if (controlled) grounds.push('controlled-company')
  if (d.obligationParLaDemande) grounds.push('associates-request')

  // Thresholds of the decree
  const r2271 = Ccom_r227_1.seuilsCommissaire({ dateAppreciationIn: asOf })
  if (heldOn(Ccom_d227_1, asOf)) cited.push(['C. com., art. D227-1', Ccom_d227_1], ['C. com., art. D221-5', Ccom_d221_5])

  // End of the obligation at the expiry of the mandate; a group head needs the previous figures of the group, which Kledg does not hold
  let ends: boolean | null = null
  if (input.previousExercice !== undefined) {
    const previous = chiffres(input.previousExercice)
    let ownEnds = r2271.applicable
      ? Ccom_r227_1.finDeLObligation({ dateAppreciationIn: asOf, dernierExerciceIn: own, exercicePrecedentIn: previous }).plusTenue
      : Ccom_d227_1.finDeLObligation({ dateAppreciationIn: asOf, ouvertureDeLExerciceIn: opening, dernierExerciceIn: own, exercicePrecedentIn: previous }).plusTenue
    let controlledEnds = true
    if (controlled) {
      const finIn = { dateAppreciationIn: asOf, ouvertureDeLExerciceIn: opening, dernierExerciceIn: own, exercicePrecedentIn: previous }
      const n = Ccom_d821_172.finDeLObligation(finIn)
      controlledEnds = n.applicable ? n.plusTenue : Ccom_d823_1_1.finDeLObligation(finIn).plusTenue
    }
    if (d.obligationParLeControle || d.obligationParLaDemande) ownEnds = false
    ends = groupHead ? null : ownEnds && controlledEnds
  }
  if (grouped) {
    const h1 = heldOn(Ccom_d821_171, asOf)
    const h2 = heldOn(Ccom_d821_172, asOf)
    if (h1) cited.push(['C. com., art. D821-171', Ccom_d821_171])
    if (h2) cited.push(['C. com., art. D821-172', Ccom_d821_172])
    if (!h1) cited.push(['C. com., art. D823-1', Ccom_d823_1])
    if (!h2) cited.push(['C. com., art. D823-1-1', Ccom_d823_1_1])
  }

  // Mandate
  const mandatIn = { dateAppreciationIn: asOf, enRemplacementIn: false, exercicesRestantsDuPredecesseurIn: BigInt(0) }
  const m2 = Ccom_l821_44.mandat(mandatIn)
  const mandate = m2.applicable ? m2 : Ccom_l823_3.mandat(mandatIn)
  if (heldOn(Ccom_l821_44, asOf)) cited.push(['C. com., art. L821-44', Ccom_l821_44])
  else cited.push(['C. com., art. L823-3', Ccom_l823_3])
  const required = d.designationObligatoire || groupHead || controlled
  const kind = groupHead ? 'TeteDeGroupe' : controlled ? 'SocieteControlee' : required ? 'AutreDesignation' : 'Volontaire'
  let threePossible = false
  if (heldOn(Ccom_l821_46, asOf)) {
    threePossible = Ccom_l821_46.mandatDeTroisExercices({ dateAppreciationIn: asOf, designationIn: Ccom_l821_46.Designation[kind](UNIT) }).limitationPossible
    cited.push(['C. com., art. L821-46', Ccom_l821_46])
  } else if (heldOn(Ccom_l823_3_2, asOf)) {
    threePossible = Ccom_l823_3_2.mandatDeTroisExercices({ dateAppreciationIn: asOf, designationIn: Ccom_l823_3_2.Designation[kind](UNIT) }).limitationPossible
    cited.push(['C. com., art. L823-3-2', Ccom_l823_3_2])
  }

  return {
    sources: textSources(input.asOf, cited),
    thresholds: { balanceSheetTotalCents: cents(d.seuils.totalBilan), turnoverCents: cents(d.seuils.chiffreAffaires), averageHeadcount: decimalOf(d.seuils.salaries) },
    thresholdsExceeded: d.seuilsDepasses,
    required,
    grounds,
    voluntaryAppointmentPossible: d.nominationVolontairePossible,
    courtAppointmentPossible: d.nominationEnJusticePossible && !groupHead && !controlled,
    mandateExercices: Number(mandate.dureeEnExercices),
    threeExerciceMandate: d.mandatDeTroisExercices,
    threeExerciceMandatePossible: threePossible,
    noLongerRequiredAtMandateExpiry: ends,
  }
}

/** A company on the other side of a control link, with the share of the capital held. */
export interface ControlLink {
  name: string
  ownershipBp: number
}

export interface AuditorFacts {
  /** Company.legalType: the rule is held for the SAS and SASU only. */
  legalType: string | null
  fiscalYear: { startDate: string; endDate: string }
  /** The figures of the exercice; `averageHeadcount` null when Kledg cannot tell. */
  figures: { balanceSheetTotalCents: number; turnoverCents: number; averageHeadcount: number | null }
  /** The same for the exercice before, null when Kledg does not hold it. */
  previous: { balanceSheetTotalCents: number; turnoverCents: number; averageHeadcount: number | null } | null
  /** Companies the company holds a share of (register of the group, stakes entered): the controlled ones are kept. */
  holdings: ControlLink[]
  /** Holders of the company that are companies (share register). */
  corporateHolders: ControlLink[]
  /** Cumulated figures of the company and the companies it controls, entered; null: not entered. */
  groupFigures: AuditorFigures | null
  /** The controlling company must itself appoint an auditor as head of a small group; null: not answered. */
  groupHeadRequired: boolean | null
  /** Associés holding at least a third of the capital asked for an auditor. */
  associatesRequest: boolean
  /** The approval form: the company has an auditor; null: not answered. */
  hasAuditor: boolean | null
  auditorName: string | null
}

export interface AuditorView {
  /** Null: it depends on a fact Kledg does not know (`unknown`). */
  required: boolean | null
  /** What Kledg does not know and the answer depends on, in French. */
  unknown: string[]
  grounds: Array<{ id: AuditorGround; label: string }>
  thresholds: AuditorFigures
  thresholdsExceeded: boolean
  mandateExercices: number
  threeExerciceMandate: boolean
  threeExerciceMandatePossible: boolean
  noLongerRequiredAtMandateExpiry: boolean | null
  /** The figures the rule was read with. */
  figures: { balanceSheetTotalCents: number; turnoverCents: number; averageHeadcount: number | null }
  /** The controlled companies and the controlling ones Kledg found. */
  controls: ControlLink[]
  controlledBy: ControlLink[]
  /** The answer in French, for the approval page and the company checks. */
  summary: string
  /** Required and no auditor recorded: what to do, in French; null otherwise. */
  warning: string | null
  sources: LawSource[]
}

/** What the rule is read with when a figure is not known: far above every threshold. */
const HIGH: AuditorFigures = { balanceSheetTotalCents: 1e14, turnoverCents: 1e14, averageHeadcount: 1e6 }

const SAS_FORMS = new Set<string>(['SAS', 'SASU', 'SELAS'])

/** Kledg holds the rule of the commissaire aux comptes for this form (SAS, SASU, SELAS: L227-9-1). */
export const auditorRuleHeldFor = (legalType: string | null): boolean => legalType !== null && SAS_FORMS.has(legalType)

const euros = (cents: number) => formatCentsFr(cents)
const headcount = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
const join = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`)

/** The companies of `links` held by the majority of the voting rights (C. com. L233-16 II 1°, `Ccom_l233_16.controle`), read on `asOf`. */
export function controlledLinks(links: readonly ControlLink[], asOf: string): ControlLink[] {
  if (!textInForce(Ccom_l233_16, asOf)) return []
  const day = date(asOf)
  return links.filter(
    (l) =>
      Ccom_l233_16.controle({
        dateAppreciationIn: day,
        fractionDesDroitsDeVoteIn: bpRate(l.ownershipBp, 'ownershipBp'),
        fractionDuPremierAutreAssocieIn: bpRate(0),
        detenueDeuxExercicesSuccessifsIn: false,
        majoriteDesOrganesDesigneeIn: false,
        influenceDominanteIn: false,
        controleConjointIn: false,
      }).majoriteDesDroitsDeVote,
  )
}

function groundLabel(ground: AuditorGround, r: AuditorRequired, facts: AuditorFacts, controls: ControlLink[], controlledBy: ControlLink[]): string {
  switch (ground) {
    case 'thresholds':
      return `elle dépasse à la clôture deux des trois seuils (total du bilan ${euros(r.thresholds.balanceSheetTotalCents)}, chiffre d’affaires hors taxes ${euros(r.thresholds.turnoverCents)}, effectif moyen ${headcount(r.thresholds.averageHeadcount)} salariés)`
    case 'control':
      return 'elle contrôle une société ou est contrôlée par une société (règle des exercices clos jusqu’au 27\u00a0mai 2019)'
    case 'group-head':
      return `elle contrôle ${join(controls.map((c) => c.name)) || 'des sociétés'} et l’ensemble dépasse deux des trois seuils des petits groupes`
    case 'controlled-company':
      return `elle est contrôlée par ${join(controlledBy.map((c) => c.name)) || 'une société'}, tenue d’en désigner un comme tête de groupe, et dépasse deux des seuils qui la concernent`
    case 'associates-request':
      return `des associés détenant au moins le tiers du capital l’ont demandé`
  }
}

/**
 * The obligation of the exercice, or null when the form is not a SAS or
 * SASU (@kledg/law holds the rule of L227-9-1 only); a SAS on a day the
 * library holds no version of gets `required` null with a notice.
 */
export function auditorObligation(facts: AuditorFacts): AuditorView | null {
  if (!auditorRuleHeldFor(facts.legalType)) return null
  const asOf = facts.fiscalYear.endDate
  const controls = controlledLinks(facts.holdings, asOf)
  const controlledBy = controlledLinks(facts.corporateHolders, asOf)
  const unknown: string[] = []
  const own = facts.figures
  const headcounts = own.averageHeadcount === null ? [0, HIGH.averageHeadcount] : [own.averageHeadcount]
  if (own.averageHeadcount === null) unknown.push('l’effectif moyen de l’exercice (aucune paie dans Kledg\u00a0: saisissez-le dans la taille de la société)')
  const previousHeadcounts = facts.previous ? (facts.previous.averageHeadcount === null ? [0, HIGH.averageHeadcount] : [facts.previous.averageHeadcount]) : [null]
  const groups: Array<AuditorFigures | null> = controls.length === 0 ? [null] : facts.groupFigures ? [facts.groupFigures] : [null, HIGH]
  if (controls.length > 0 && !facts.groupFigures) unknown.push(`les chiffres cumulés de la société et de ${join(controls.map((c) => c.name))}, qu’elle contrôle`)
  const heads: Array<boolean | null> = controlledBy.length === 0 ? [null] : facts.groupHeadRequired === null ? [false, true] : [facts.groupHeadRequired]
  if (controlledBy.length > 0 && facts.groupHeadRequired === null) unknown.push(`si ${join(controlledBy.map((c) => c.name))}, qui contrôle la société, doit elle-même désigner un commissaire aux comptes comme tête de groupe`)

  const results: AuditorRequired[] = []
  let sources: LawSource[] = []
  for (const averageHeadcount of headcounts)
    for (const previousHeadcount of previousHeadcounts)
      for (const group of groups)
        for (const head of heads) {
          // Kledg reads L227-9-1 for the SAS and SASU: a SELAS gets the notice below, as with the former API of @kledg/law
          const law = facts.legalType === 'SELAS' ? null : auditorLaw({
            asOf,
            fiscalYearStart: facts.fiscalYear.startDate,
            figures: { balanceSheetTotalCents: own.balanceSheetTotalCents, turnoverCents: own.turnoverCents, averageHeadcount },
            ...(facts.previous && previousHeadcount !== null
              ? { previousExercice: { balanceSheetTotalCents: facts.previous.balanceSheetTotalCents, turnoverCents: facts.previous.turnoverCents, averageHeadcount: previousHeadcount } }
              : {}),
            ...(controls.length > 0
              ? { controls: { group: group ?? { balanceSheetTotalCents: own.balanceSheetTotalCents, turnoverCents: own.turnoverCents, averageHeadcount } } }
              : {}),
            ...(head !== null ? { controlledBy: { groupHeadRequired: head } } : {}),
            associatesRequest: facts.associatesRequest,
          })
          if (!law) {
            return {
              required: null,
              unknown: [],
              grounds: [],
              thresholds: { balanceSheetTotalCents: 0, turnoverCents: 0, averageHeadcount: 0 },
              thresholdsExceeded: false,
              mandateExercices: 0,
              threeExerciceMandate: false,
              threeExerciceMandatePossible: false,
              noLongerRequiredAtMandateExpiry: null,
              figures: own,
              controls,
              controlledBy,
              summary: `Kledg ne connaît pas la rédaction de l’article L227-9-1 du Code de commerce applicable à l’exercice clos le ${asOf.split('-').reverse().join('/')}\u00a0: vérifiez si la société doit désigner un commissaire aux comptes.`,
              warning: null,
              sources: [],
            }
          }
          results.push(law)
          sources = law.sources
        }

  const first = results[0]
  const same = <T>(pick: (r: AuditorRequired) => T): T | null => (results.every((r) => pick(r) === pick(first)) ? pick(first) : null)
  const required = same((r) => r.required)
  const end = same((r) => r.noLongerRequiredAtMandateExpiry)
  // The grounds every reading gives: those that hold whatever Kledg does not know
  const grounds = first.grounds.filter((g) => results.every((r) => r.grounds.includes(g))).map((id) => ({ id, label: groundLabel(id, first, facts, controls, controlledBy) }))

  const parts: string[] = []
  if (required === true) {
    parts.push(`La société doit désigner un commissaire aux comptes\u00a0: ${join(grounds.map((g) => g.label))}.`)
    const mandate = first.threeExerciceMandate
      ? `Le mandat est de trois exercices, à la demande d’associés détenant le tiers du capital.`
      : `Le mandat est de ${first.mandateExercices} exercices${first.threeExerciceMandatePossible ? ', ou de trois exercices si la société le limite' : ''}.`
    parts.push(mandate)
    if (end === true) parts.push('Les chiffres de cet exercice et du précédent restent sous deux des trois seuils\u00a0: l’obligation cesse à l’expiration du mandat en cours.')
    else if (end === false) parts.push('L’obligation ne cesse pas à l’expiration du mandat en cours.')
    else parts.push('Sans les chiffres de l’exercice précédent, Kledg ne peut dire si l’obligation cesse à l’expiration du mandat en cours.')
  } else if (required === false) {
    parts.push(
      `La société n’est pas tenue de désigner un commissaire aux comptes\u00a0: elle ne dépasse pas deux des trois seuils (total du bilan ${euros(first.thresholds.balanceSheetTotalCents)}, chiffre d’affaires hors taxes ${euros(first.thresholds.turnoverCents)}, effectif moyen ${headcount(first.thresholds.averageHeadcount)} salariés)${controls.length > 0 || controlledBy.length > 0 ? ', ni au titre du groupe' : ''}.`,
    )
    if (first.voluntaryAppointmentPossible) parts.push(`Les associés peuvent en désigner un${first.courtAppointmentPossible ? '\u00a0; des associés détenant au moins le dixième du capital peuvent en demander la désignation en justice' : ''}.`)
    if (facts.hasAuditor && end === true) parts.push('La société a un commissaire aux comptes\u00a0: les chiffres de cet exercice et du précédent restent sous les seuils, l’obligation cesse à l’expiration de son mandat.')
  } else {
    parts.push(`Kledg ne peut dire si la société doit désigner un commissaire aux comptes sans ${join(unknown)}.`)
  }

  const none = facts.hasAuditor !== true
  const warning =
    required === true && none
      ? `La société doit désigner un commissaire aux comptes pour l’exercice clos le ${asOf.split('-').reverse().join('/')} (C. com., art. L227-9-1) et aucun n’est enregistré\u00a0: faites-le nommer par décision des associés, puis indiquez-le dans l’approbation des comptes. Les comptes sont certifiés avant leur approbation.`
      : null

  return {
    required,
    unknown: required === null ? unknown : [],
    grounds,
    thresholds: first.thresholds,
    thresholdsExceeded: first.thresholdsExceeded,
    mandateExercices: first.mandateExercices,
    threeExerciceMandate: first.threeExerciceMandate,
    threeExerciceMandatePossible: first.threeExerciceMandatePossible,
    noLongerRequiredAtMandateExpiry: end,
    figures: own,
    controls,
    controlledBy,
    summary: parts.join(' '),
    warning,
    sources,
  }
}
