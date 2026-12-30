/**
 * The beneficial owners of a company as plain values (CMF L561-2-2,
 * R561-1; docs/registres.md): the natural persons who hold, directly or
 * indirectly, more than the threshold of the capital or of the votes
 * (Monetaire_et_financier_r561_1.parDetention of @kledg/law, strictly above 25 %), or control the company by other means (C.
 * com. L233-3, I, 3° and 4°); when there is none, its legal
 * representatives (R561-1, al. 2, Monetaire_et_financier_r561_1.representantsLegaux). Pure and
 * client-safe.
 *
 * Kledg reads:
 * - the direct holdings from the share register, one share one vote;
 * - what the user adds, dated (BeneficialOwnerControl): votes other than
 *   one share one vote, indirect holdings (the page suggests them from the
 *   capital table of a holder company of the instance, multiplied along the
 *   chain: 60 % of a holding that holds 50 % is 30 %; the user confirms them,
 *   so the history and the deadlines never move with another company's
 *   table), control by other means, the legal representative of a président
 *   that is a legal person.
 * The history is every change of the persons or of the extent of their
 * control: each one is a modification to declare within the delay of
 * Monetaire_et_financier_r561_55.inscriptionModificative (R561-55).
 */

import * as Ccom_l233_16 from '@kledg/law/Ccom_l233_16'
import * as Monetaire_et_financier_r561_1 from '@kledg/law/Monetaire_et_financier_r561_1'
import { date, Decimal, textInForce } from '@kledg/law/valeurs'
import { bpRate } from '@/lib/law/numbers'
import { addIsoDays } from '@/lib/utils/date'
import { holdingsAt, totalShares, type LedgerMovement } from './share-ledger'

export const CONTROL_CRITERIA = ['votes', 'indirect-capital', 'de-facto-control', 'appointment-power', 'legal-representative', 'identity'] as const
export type ControlCriterion = (typeof CONTROL_CRITERIA)[number]

export const CONTROL_LABELS: Record<ControlCriterion, string> = {
  votes: 'Droits de vote (hors une action une voix)',
  'indirect-capital': 'Détention indirecte du capital',
  'de-facto-control': 'Contrôle de fait des décisions (C. com. L233-3, I, 3°)',
  'appointment-power': 'Pouvoir de nommer ou révoquer la majorité des dirigeants (C. com. L233-3, I, 4°)',
  'legal-representative': 'Représentant légal',
  identity: 'Complément d’identité',
}

export interface BoPerson {
  /** Same person across the chains: the person id, else the name. */
  key: string
  personId: string | null
  name: string
}

export interface BoHolder {
  shareholderId: string
  name: string
  kind: 'natural' | 'legal'
  /** The natural person, for a natural holder. */
  person: BoPerson | null
}

export interface BoControl {
  id: string
  person: BoPerson
  criterion: ControlCriterion
  percentBp: number | null
  description: string | null
  nationality: string | null
  startedOn: string
  endedOn: string | null
}

/** A legal representative from the register of decisions (appointment of the président). */
export interface BoRepresentative {
  person: BoPerson
  title: string
  legalPerson: boolean
  from: string
  to: string | null
}

export type CriterionKind = 'capital' | 'votes' | 'control' | 'legal-representative'

export interface OwnerCriterion {
  kind: CriterionKind
  /** Capital or votes held, basis points (rounded for display). */
  bp: number | null
  directBp: number | null
  indirectBp: number | null
  text: string
  /**
   * Votes only: the person controls the company within C. com. L233-16 II
   * (Ccom_l233_16.controle of @kledg/law): more than half the votes (1°). The presumption
   * of 2° needs two successive years and is not read. Absent on the other
   * criteria.
   */
  controlsCompany?: 'majority'
}

export interface BeneficialOwner {
  key: string
  personId: string | null
  name: string
  criteria: OwnerCriterion[]
  nationality: string | null
}

export interface OwnersAt {
  owners: BeneficialOwner[]
  /** No one qualified by holding or control: the legal representatives. */
  fallback: boolean
  /** What Kledg could not read and the user should complete. */
  gaps: string[]
}

export interface BoInput {
  movements: readonly LedgerMovement[]
  holders: readonly BoHolder[]
  controls: readonly BoControl[]
  representatives: readonly BoRepresentative[]
  /** Day of the threshold read (Monetaire_et_financier_r561_1.parDetention): the rule of today, applied to the whole history. */
  lawAsOf: string
}

/** A share between 0 and 1 as a Catala decimal, to the millionth. */
function fraction(n: number, name: string): Decimal {
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new RangeError(`${name} must be a fraction between 0 and 1, got ${n}`)
  return new Decimal(BigInt(Math.round(n * 1_000_000)), BigInt(1_000_000))
}

/** Whether a share of the capital or of the votes (fractions) passes the threshold of CMF R561-1 (Monetaire_et_financier_r561_1.parDetention of @kledg/law). */
function aboveThreshold(asOf: string, share: { capitalShare?: number; votingShare?: number }): boolean {
  const r = Monetaire_et_financier_r561_1.parDetention({
    dateAppreciationIn: date(asOf),
    partDuCapitalIn: fraction(share.capitalShare ?? 0, 'capitalShare'),
    partDesDroitsDeVoteIn: fraction(share.votingShare ?? 0, 'votingShare'),
    controleParToutAutreMoyenIn: false,
  })
  if (!r.applicable) throw new Error(`Seuil des bénéficiaires effectifs (CMF, art. R561-1): aucune règle de @kledg/law au ${asOf}`)
  return r.beneficiaireEffectif
}

const pct = (bp: number) => `${(bp / 100).toFixed(2).replace('.', ',').replace(/,00$/, '')} %`
const active = (from: string, to: string | null, day: string) => from <= day && (to === null || day <= to)

/** The beneficial owners on `day`. */
export function ownersAt(input: BoInput, day: string): OwnersAt {
  const holdings = holdingsAt(input.movements, day)
  const total = totalShares(holdings)
  const gaps: string[] = []
  const byKey = new Map<string, { person: BoPerson; directShares: number; indirect: number; votesBp: number | null; control: string[]; nationality: string | null }>()
  const entry = (person: BoPerson) => {
    let e = byKey.get(person.key)
    if (!e) {
      e = { person, directShares: 0, indirect: 0, votesBp: null, control: [], nationality: null }
      byKey.set(person.key, e)
    }
    return e
  }
  const holderById = new Map(input.holders.map((h) => [h.shareholderId, h]))
  for (const [id, h] of holdings) {
    if (h.shares <= 0) continue
    const holder = holderById.get(id)
    if (!holder) continue
    if (holder.kind === 'natural' && holder.person) entry(holder.person).directShares += h.shares
    else if (holder.kind === 'legal' && total > 0 && aboveThreshold(input.lawAsOf, { capitalShare: h.shares / total })) {
      // The persons behind a legal holder are dated entries of the user (indirect holding or control)
      const known = input.controls.some((c) => ['indirect-capital', 'de-facto-control', 'appointment-power'].includes(c.criterion) && active(c.startedOn, c.endedOn, day))
      if (!known) gaps.push(`${holder.name} détient ${pct(Math.round((h.shares * 10_000) / total))} du capital : indiquez les personnes physiques qui la détiennent (détention indirecte) ou la contrôlent.`)
    }
  }
  for (const c of input.controls) {
    if (!active(c.startedOn, c.endedOn, day)) continue
    const e = entry(c.person)
    if (c.nationality) e.nationality = c.nationality
    if (c.criterion === 'votes' && c.percentBp !== null) e.votesBp = Math.max(e.votesBp ?? 0, c.percentBp)
    else if (c.criterion === 'indirect-capital' && c.percentBp !== null) e.indirect += c.percentBp / 10_000
    else if (c.criterion === 'de-facto-control' || c.criterion === 'appointment-power') e.control.push(c.description ? `${CONTROL_LABELS[c.criterion]} : ${c.description}` : CONTROL_LABELS[c.criterion])
  }

  const owners: BeneficialOwner[] = []
  for (const e of byKey.values()) {
    const criteria: OwnerCriterion[] = []
    // An indirect share is a product of fractions: rounded to 1e-9 so a sum like 5 % + 20 % is 0.25 exactly, which the law does not count (strictly above)
    const capital = Math.round((total > 0 ? e.directShares / total + e.indirect : e.indirect) * 1e9) / 1e9
    const capitalAbove = capital > 0 && aboveThreshold(input.lawAsOf, { capitalShare: capital })
    const directBp = total > 0 && e.directShares > 0 ? Math.round((e.directShares * 10_000) / total) : null
    const indirectBp = e.indirect > 0 ? Math.round(e.indirect * 10_000) : null
    if (capitalAbove) {
      const parts = [directBp !== null ? `${pct(directBp)} directement` : null, indirectBp !== null ? `${pct(indirectBp)} indirectement` : null].filter(Boolean).join(', ')
      criteria.push({ kind: 'capital', bp: Math.round(capital * 10_000), directBp, indirectBp, text: `Détient ${pct(Math.round(capital * 10_000))} du capital (${parts})` })
    }
    // Votes: one share one vote unless the user gave the votes held
    const votesBp = e.votesBp ?? (capital > 0 ? Math.round(capital * 10_000) : null)
    const votesAbove = e.votesBp !== null ? aboveThreshold(input.lawAsOf, { votingShare: e.votesBp / 10_000 }) : capitalAbove
    if (votesAbove && votesBp !== null) {
      const others = [...byKey.values()].filter((o) => o !== e).map((o) => o.votesBp ?? (total > 0 ? Math.round((o.directShares / total + o.indirect) * 10_000) : Math.round(o.indirect * 10_000)))
      const legalHolders = [...holdings].filter(([id, h]) => h.shares > 0 && holderById.get(id)?.kind === 'legal').map(([, h]) => (total > 0 ? Math.round((h.shares * 10_000) / total) : 0))
      const largestOther = Math.max(0, ...others, ...legalHolders)
      const law = textInForce(Ccom_l233_16, day)
        ? Ccom_l233_16.controle({ dateAppreciationIn: date(day), fractionDesDroitsDeVoteIn: bpRate(votesBp, 'votesBp'), fractionDuPremierAutreAssocieIn: bpRate(largestOther, 'largestOtherHolderBp'), detenueDeuxExercicesSuccessifsIn: false, majoriteDesOrganesDesigneeIn: false, influenceDominanteIn: false, controleConjointIn: false })
        : null
      const controls = law?.majoriteDesDroitsDeVote ? ('majority' as const) : undefined
      criteria.push({
        kind: 'votes',
        bp: votesBp,
        directBp: e.votesBp === null ? directBp : null,
        indirectBp: e.votesBp === null ? indirectBp : null,
        text: `Détient ${pct(votesBp)} des droits de vote`,
        ...(controls ? { controlsCompany: controls } : {}),
      })
    }
    for (const text of e.control) criteria.push({ kind: 'control', bp: null, directBp: null, indirectBp: null, text })
    if (criteria.length > 0) owners.push({ key: e.person.key, personId: e.person.personId, name: e.person.name, criteria, nationality: e.nationality })
  }

  if (owners.length > 0) return { owners: sortOwners(owners), fallback: false, gaps }
  // No one above the threshold nor in control: the legal representatives (R561-1, al. 2)
  const fallback: BeneficialOwner[] = []
  const seen = new Set<string>()
  const add = (person: BoPerson, title: string) => {
    if (seen.has(person.key)) return
    seen.add(person.key)
    const nationality = byKey.get(person.key)?.nationality ?? null
    fallback.push({ key: person.key, personId: person.personId, name: person.name, criteria: [{ kind: 'legal-representative', bp: null, directBp: null, indirectBp: null, text: `Représentant légal (${title})` }], nationality })
  }
  for (const r of input.representatives) {
    if (!active(r.from, r.to, day)) continue
    if (r.legalPerson) {
      const named = input.controls.some((c) => c.criterion === 'legal-representative' && active(c.startedOn, c.endedOn, day))
      if (!named) gaps.push(`Le ${r.title}, ${r.person.name}, est une personne morale : indiquez la personne physique qui la représente légalement.`)
      continue
    }
    add(r.person, r.title)
  }
  for (const c of input.controls) {
    if (c.criterion === 'legal-representative' && active(c.startedOn, c.endedOn, day)) add(c.person, c.description ?? 'représentant légal')
  }
  if (fallback.length === 0) gaps.push('Aucun bénéficiaire effectif identifié : inscrivez la nomination du président au registre des décisions ou indiquez le représentant légal.')
  return { owners: sortOwners(fallback), fallback: true, gaps }
}

function sortOwners(owners: BeneficialOwner[]): BeneficialOwner[] {
  return owners.sort((a, b) => a.name.localeCompare(b.name, 'fr') || a.key.localeCompare(b.key))
}

/** What a declaration states: the persons and the nature and extent of their control (R561-56, 2°, b). */
export function fingerprintOf(owners: readonly BeneficialOwner[]): string {
  return JSON.stringify(owners.map((o) => [o.key, o.criteria.map((c) => [c.kind, c.bp, c.text])]))
}

export interface OwnerPeriod {
  /** First day of these beneficial owners: the change to declare. */
  effectiveOn: string
  /** Last day, null while current. */
  endsOn: string | null
  owners: Array<BeneficialOwner & { since: string }>
  fallback: boolean
  gaps: string[]
  fingerprint: string
}

/** Every day the beneficial owners may change: a movement, the start or the end of a control or of a mandate. */
function changeDays(input: BoInput): string[] {
  const days = new Set<string>()
  for (const m of input.movements) days.add(m.date)
  for (const c of input.controls) {
    days.add(c.startedOn)
    if (c.endedOn) days.add(addIsoDays(c.endedOn, 1))
  }
  for (const r of input.representatives) {
    days.add(r.from)
    if (r.to) days.add(addIsoDays(r.to, 1))
  }
  return [...days].sort()
}

/**
 * The periods of the beneficial owners up to `today`, oldest first: a new
 * period at every change of the persons or of their control, with the day
 * each person became a beneficial owner (R561-56, 2°, c).
 */
export function ownerHistory(input: BoInput, today: string): OwnerPeriod[] {
  const periods: OwnerPeriod[] = []
  for (const day of changeDays(input).filter((d) => d <= today)) {
    const at = ownersAt(input, day)
    if (at.owners.length === 0 && periods.length === 0) continue
    const fingerprint = fingerprintOf(at.owners)
    const last = periods[periods.length - 1]
    if (last && last.fingerprint === fingerprint) {
      last.gaps = at.gaps
      continue
    }
    if (last) last.endsOn = addIsoDays(day, -1)
    const since = new Map(last?.owners.map((o) => [o.key, o.since]) ?? [])
    periods.push({ effectiveOn: day, endsOn: null, owners: at.owners.map((o) => ({ ...o, since: since.get(o.key) ?? day })), fallback: at.fallback, gaps: at.gaps, fingerprint })
  }
  return periods
}
