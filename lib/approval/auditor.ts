/**
 * Whether a SAS or SASU must appoint a commissaire aux comptes at the
 * closing of an exercice (C. com. L227-9-1 with D227-1 and D221-5, the small
 * groups of L821-43, the mandate of L821-44 and L821-46), from the figures
 * Kledg holds: the balance sheet total and the net turnover of the books,
 * the average headcount of the payroll (else the one entered on the
 * approval form), the control links of the share register and of the stakes
 * entered (exclusive control by the majority of the voting rights,
 * @kledg/law `control`), and what only the user knows (the cumulated figures
 * of the group, whether the controlling company must itself appoint one,
 * the request of a third of the capital).
 *
 * The rule is @kledg/law `auditorRequired`, named import (the approval page
 * bundles it). A fact Kledg does not know is never guessed: the rule is
 * read with its lowest and highest values, and when the two answers differ
 * the obligation is said to depend on it (`required` null, `unknown` names
 * the fact). Pure and client-safe.
 */

import { auditorRequired, control, type AuditorFigures, type AuditorGround, type AuditorRequired, type CompanyLegalForm, type LawSource } from '@kledg/law'
import { formatCentsFr } from '@/lib/utils/money'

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

/** The companies of `links` held by the majority of the voting rights (C. com. L233-16 II 1°, @kledg/law `control`), read on `asOf`. */
export function controlledLinks(links: readonly ControlLink[], asOf: string): ControlLink[] {
  return links.filter((l) => {
    const law = control({ asOf, votingRightsBasisPoints: l.ownershipBp, largestOtherHolderBasisPoints: 0, heldTwoSuccessiveYears: false })
    return law.applicable && law.majorityOfVotingRights
  })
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
  const form = (facts.legalType === 'SELAS' ? 'SELAS' : facts.legalType) as CompanyLegalForm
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
          const law = auditorRequired({
            asOf,
            fiscalYearStart: facts.fiscalYear.startDate,
            form,
            balanceSheetTotalCents: own.balanceSheetTotalCents,
            turnoverCents: own.turnoverCents,
            averageHeadcount,
            ...(facts.previous && previousHeadcount !== null
              ? { previousExercice: { balanceSheetTotalCents: facts.previous.balanceSheetTotalCents, turnoverCents: facts.previous.turnoverCents, averageHeadcount: previousHeadcount } }
              : {}),
            ...(controls.length > 0
              ? { controls: { group: group ?? { balanceSheetTotalCents: own.balanceSheetTotalCents, turnoverCents: own.turnoverCents, averageHeadcount } } }
              : {}),
            ...(head !== null ? { controlledBy: { groupHeadRequired: head } } : {}),
            associatesRequest: facts.associatesRequest,
          })
          if (!law.applicable) {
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
