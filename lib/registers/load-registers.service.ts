/**
 * The registers page (lib/registers, docs/registres.md) for one company:
 * the register of the movements of registered shares and the account of
 * each holder (C. com. R228-8, CMF R211-3), the beneficial owners derived
 * from them with their history and the deadline of each change (CMF
 * R561-55), the register of decisions (C. com. L227-9) with the approvals
 * and distributions still to inscribe, and the checks that the capital
 * table, the share register and the decisions agree. Read by the page, the
 * API, the MCP tool and the exports.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import type { Block } from '@/lib/approval/documents/model'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { CONTROL_LABELS, type BeneficialOwner } from './beneficial-owners'
import * as Ccom_l227_10 from '@kledg/law/Ccom_l227_10'
import * as Ccom_r227_1_1 from '@kledg/law/Ccom_r227_1_1'
import * as Ccom_r228_8 from '@kledg/law/Ccom_r228_8'
import * as Monetaire_et_financier_l211_3 from '@kledg/law/Monetaire_et_financier_l211_3'
import * as Monetaire_et_financier_r561_1 from '@kledg/law/Monetaire_et_financier_r561_1'
import * as Monetaire_et_financier_r561_55 from '@kledg/law/Monetaire_et_financier_r561_55'
import * as Monetaire_et_financier_r561_56 from '@kledg/law/Monetaire_et_financier_r561_56'
import { date, decimal, integer, int, isoDate } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { addressText, isSoleAssociate, loadRegisterData, ownerPeriods, type ControlRow, type HolderRow, type MovementRow } from './register-data'
import { MOVEMENT_LABELS, holdingsAt, openPledge, percentagesOf, totalShares } from './share-ledger'
import { DECISION_LABELS, type DecisionKind } from './schemas'

export interface RegistersCompany {
  id: string
  name: string
  siren: string | null
  legalType: string | null
  address: string | null
  shareCapitalCents: number | null
  nominalCents: number | null
  totalShares: number | null
  /** City of the greffe (Company.rcsCity), null when not recorded. */
  rcsCity: string | null
}

/** Identity of a beneficial owner, for the declaration (CMF R561-56, 2°, a). */
export interface OwnerIdentity {
  lastName: string
  usualName: string | null
  firstNames: string
  birthDate: string | null
  birthPlace: string | null
  address: string | null
}

export interface MovementView extends MovementRow {
  label: string
  fromName: string | null
  toName: string | null
  /** For a pledge: whether it is released. */
  released: boolean
  /** The movement may be cancelled (the last one). */
  last: boolean
}

export interface AccountLine {
  movementId: string
  number: number
  date: string
  label: string
  /** Shares in (+) or out (-) of the account; 0 for a pledge. */
  delta: number
  balance: number
  counterparty: string | null
}

export interface AccountView {
  shareholderId: string
  name: string
  kind: 'natural' | 'legal'
  identity: string[]
  shares: number
  pledged: number
  percentHundredths: number
  lines: AccountLine[]
}

export type DeclarationState = 'initial' | 'declared' | 'due' | 'late'

export interface OwnerPeriodView {
  effectiveOn: string
  endsOn: string | null
  owners: Array<BeneficialOwner & { since: string }>
  fallback: boolean
  gaps: string[]
  /** The first period is the declaration made at incorporation (or before Kledg kept the register). */
  initial: boolean
  dueDate: string | null
  declaredOn: string | null
  declarationNote: string | null
  state: DeclarationState
}

export interface DecisionView {
  id: string
  number: number
  decidedOn: string
  kind: DecisionKind
  kindLabel: string
  title: string
  blocks: Block[]
  fiscalYearId: string | null
  distributionId: string | null
  last: boolean
}

export interface RegistersView {
  company: RegistersCompany
  today: string
  soleAssociate: boolean
  /** The company inscribes its shares in account, kept by itself (Monetaire_et_financier_l211_3.inscriptionEnCompte of @kledg/law, CMF L211-3): a société par actions. */
  shareRegisterRequired: boolean
  opened: boolean
  holders: Array<{ id: string; name: string; kind: 'natural' | 'legal'; personId: string | null; numberOfShares: number | null; percentHundredths: number }>
  persons: Array<{ id: string; name: string }>
  movements: MovementView[]
  accounts: AccountView[]
  /** Pledges not yet released, for the release form. */
  openPledges: Array<{ id: string; number: number; shareholderId: string; holderName: string; shares: number; pledgee: string | null }>
  beneficialOwners: {
    thresholdBp: number
    delayDays: number
    current: OwnerPeriodView | null
    history: OwnerPeriodView[]
    /** Identity of the persons named in the history, by person id. */
    identities: Record<string, OwnerIdentity>
    controls: ControlRow[]
    /** The fields of the declaration, in the order of CMF R561-56 in force (Monetaire_et_financier_r561_56.declaration of @kledg/law). */
    contents: { company: Array<{ id: BeneficialOwnerCompanyField; label: string }>; owner: Array<{ id: BeneficialOwnerPersonField; label: string }> }
  }
  decisions: DecisionView[]
  /** Approvals and distributions recorded on their pages and not yet inscribed. */
  toInscribe: {
    approvals: Array<{ fiscalYearId: string; year: number; approvedOn: string }>
    distributions: Array<{ id: string; decidedOn: string; totalCents: number; year: number }>
  }
  /**
   * How the registers may be kept: the register of decisions numbered and
   * initialled (no text for an SAS), its minutes signed with an advanced
   * electronic signature and time-stamped when the statuts provide for an
   * electronic register without setting its terms (R227-1-1), the agreements
   * only mentioned in it with one associé (L227-10); the share register kept
   * by the company, chronologically and on a durable medium as R228-8 allows.
   */
  register: {
    numberedAndInitialledRequired: boolean
    electronicRequiresAdvancedSignature: boolean
    electronicRequiresTimestamp: boolean
    agreementsInRegister: boolean
    shareRegisterKeptByCompany: boolean
    shareRegisterChronologicalAllowed: boolean
    shareRegisterDurableMediumAllowed: boolean
  }
  warnings: string[]
  sources: LawSource[]
}

type LawSource = TextSource

export type BeneficialOwnerCompanyField = 'name' | 'legalForm' | 'seat' | 'registration'
export type BeneficialOwnerPersonField = 'surname' | 'usageName' | 'pseudonym' | 'firstNames' | 'birth' | 'nationality' | 'address' | 'control' | 'since'

/** Kledg's ids and labels of the fields of the declaration (CMF R561-56), by the enum of Monetaire_et_financier_r561_56. */
const COMPANY_FIELDS: Record<Monetaire_et_financier_r561_56.InformationSurLaSociete['tag'], { id: BeneficialOwnerCompanyField; label: string }> = {
  DenominationOuRaisonSociale: { id: 'name', label: 'Dénomination ou raison sociale' },
  FormeJuridique: { id: 'legalForm', label: 'Forme juridique' },
  AdresseDuSiegeSocial: { id: 'seat', label: 'Adresse du siège social' },
  NumeroUniqueDIdentificationRcsEtVilleDuGreffe: { id: 'registration', label: "Numéro unique d'identification complété par la mention RCS suivie du nom de la ville où se trouve le greffe" },
}

const PERSON_FIELDS: Record<Monetaire_et_financier_r561_56.InformationSurLeBeneficiaire['tag'], { id: BeneficialOwnerPersonField; label: string }> = {
  Nom: { id: 'surname', label: 'Nom' },
  NomDUsage: { id: 'usageName', label: "Nom d'usage" },
  Pseudonyme: { id: 'pseudonym', label: 'Pseudonyme' },
  Prenoms: { id: 'firstNames', label: 'Prénoms' },
  DateEtLieuDeNaissance: { id: 'birth', label: 'Date et lieu de naissance' },
  Nationalite: { id: 'nationality', label: 'Nationalité' },
  AdressePersonnelle: { id: 'address', label: 'Adresse personnelle' },
  NatureModalitesEtEtendueDuControle: { id: 'control', label: 'Nature, modalités et étendue du contrôle exercé sur la société' },
  DateALaquelleLaPersonneEstDevenueBeneficiaireEffectif: { id: 'since', label: 'Date à laquelle la personne est devenue bénéficiaire effectif' },
}

/** Forms whose capital is made of actions, titres financiers (CMF L211-1). */
const SHARE_FORMS: readonly string[] = ['SA', 'SAS', 'SASU', 'SELAS', 'SCA']

/** A rule the page needs on `day`: the law holds a version of it, else the page cannot be built. */
function held<T extends { applicable: boolean }>(r: T, rule: string, day: string): T {
  if (!r.applicable) throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
  return r
}

const sourcesOf = (...s: (TextSource | null)[]): TextSource[] => s.filter((x): x is TextSource => x !== null)

const pct = (h: number) => `${(h / 100).toFixed(2).replace('.', ',')} %`

function identityOf(h: HolderRow): string[] {
  const lines: string[] = []
  if (h.person) {
    if (h.person.birthDate) lines.push(`Né(e) le ${formatIsoDateFr(h.person.birthDate)}${h.person.birthCity ? ` à ${h.person.birthCity}` : ''}${h.person.birthDepartment ? ` (${h.person.birthDepartment})` : ''}`)
    if (h.person.address) lines.push(`Domicile : ${h.person.address}`)
  }
  const id = h.companySiren ?? h.siret
  if (id) lines.push(`${id.length === 14 ? 'SIRET' : 'SIREN'} ${id}`)
  return lines
}

function accountsOf(movements: readonly MovementRow[], holders: readonly HolderRow[]): AccountView[] {
  const names = new Map(holders.map((h) => [h.id, h.name]))
  const holdings = holdingsAt(movements)
  const percents = percentagesOf(new Map(holders.map((h) => [h.id, Math.max(0, holdings.get(h.id)?.shares ?? 0)])))
  return holders
    .filter((h) => movements.some((m) => m.fromId === h.id || m.toId === h.id))
    .map((h) => {
      let balance = 0
      const lines: AccountLine[] = []
      for (const m of movements) {
        if (m.fromId !== h.id && m.toId !== h.id) continue
        const pledgeKind = m.kind === 'pledge' || m.kind === 'pledge-release'
        const delta = pledgeKind ? 0 : m.toId === h.id ? m.shares : -m.shares
        balance += delta
        const other = m.toId === h.id ? m.fromId : m.toId
        lines.push({
          movementId: m.id,
          number: m.number,
          date: m.date,
          label: pledgeKind ? `${MOVEMENT_LABELS[m.kind]} de ${m.shares} action(s)${m.pledgee ? ` au profit de ${m.pledgee}` : ''}` : MOVEMENT_LABELS[m.kind],
          delta,
          balance,
          counterparty: other && other !== h.id ? (names.get(other) ?? null) : null,
        })
      }
      const holding = holdings.get(h.id)
      return { shareholderId: h.id, name: h.name, kind: h.kind, identity: identityOf(h), shares: holding?.shares ?? 0, pledged: holding?.pledged ?? 0, percentHundredths: percents.get(h.id) ?? 0, lines }
    })
}

export async function loadRegisters(companyId: string, options: { now?: Date } = {}): Promise<RegistersView> {
  const today = todayParis(options.now)
  const [company, data, persons, approvals, distributions] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, siren: true, legalType: true, rcsCity: true, shareCapital: true, shareNominalValue: true, totalShares: true, address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } } }),
    loadRegisterData(prisma, companyId, today),
    prisma.person.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' }, take: 500, select: { id: true, firstName: true, name: true, usualName: true, birthDate: true, birthCity: true, birthDepartment: true, birthCountry: true, address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } } }),
    prisma.accountsApproval.findMany({ where: { companyId, approvedOn: { not: null } }, take: 200, select: { fiscalYearId: true, approvedOn: true, fiscalYear: { select: { year: true } } } }),
    prisma.dividendDistribution.findMany({ where: { companyId }, orderBy: { decidedOn: 'asc' }, take: 500, select: { id: true, decidedOn: true, totalAmount: true, fiscalYear: { select: { year: true } } } }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const cents = (v: { toString(): string } | null) => (v === null ? null : parseCents(v.toString()))
  const registersCompany: RegistersCompany = {
    id: company.id,
    name: company.name,
    siren: company.siren,
    legalType: company.legalType,
    address: addressText(company.address),
    shareCapitalCents: cents(company.shareCapital),
    nominalCents: cents(company.shareNominalValue),
    totalShares: company.totalShares,
    rcsCity: company.rcsCity,
  }
  const { movements, holders, decisions } = data
  const names = new Map(holders.map((h) => [h.id, h.name]))
  const lastMovement = movements[movements.length - 1]?.id
  const released = new Set(movements.flatMap((m) => (m.kind === 'pledge' && openPledge(movements, m.id) <= 0 ? [m.id] : [])))
  const movementViews: MovementView[] = movements.map((m) => ({
    ...m,
    label: MOVEMENT_LABELS[m.kind],
    fromName: m.fromId ? (names.get(m.fromId) ?? null) : null,
    toName: m.toId ? (names.get(m.toId) ?? null) : null,
    released: released.has(m.id),
    last: m.id === lastMovement,
  }))
  const openPledges = movements.flatMap((m) => {
    if (m.kind !== 'pledge' || released.has(m.id) || !m.fromId) return []
    return [{ id: m.id, number: m.number, shareholderId: m.fromId, holderName: names.get(m.fromId) ?? '', shares: openPledge(movements, m.id), pledgee: m.pledgee }]
  })

  // Beneficial owners
  const threshold = held(
    Monetaire_et_financier_r561_1.parDetention({ dateAppreciationIn: date(today), partDuCapitalIn: decimal(0), partDesDroitsDeVoteIn: decimal(0), controleParToutAutreMoyenIn: false }),
    'Seuil des bénéficiaires effectifs (CMF, art. R561-1)',
    today,
  )
  const periods = ownerPeriods(data, today)
  const history: OwnerPeriodView[] = periods.map((p, i) => {
    const initial = i === 0
    // A change before the versions of R561-55 @kledg/law holds (2023) has no day
    const update = initial ? null : Monetaire_et_financier_r561_55.inscriptionModificative({ dateAppreciationIn: date(p.effectiveOn) })
    const dueDate = update?.applicable ? isoDate(update.dateLimite) : null
    const state: DeclarationState = initial ? 'initial' : p.declaredOn ? 'declared' : dueDate !== null && dueDate < today ? 'late' : 'due'
    return { effectiveOn: p.effectiveOn, endsOn: p.endsOn, owners: p.owners, fallback: p.fallback, gaps: p.gaps, initial, dueDate, declaredOn: p.declaredOn, declarationNote: p.declarationNote, state }
  })

  const ownerIds = new Set(history.flatMap((p) => p.owners.flatMap((o) => (o.personId ? [o.personId] : []))))
  const identities: Record<string, OwnerIdentity> = {}
  for (const p of persons) {
    if (!ownerIds.has(p.id)) continue
    const birthPlace = [p.birthCity, p.birthDepartment ? `(${p.birthDepartment})` : null, p.birthCountry && p.birthCountry !== 'FR' ? p.birthCountry : null].filter(Boolean).join(' ') || null
    identities[p.id] = { lastName: p.name, usualName: p.usualName || null, firstNames: p.firstName, birthDate: calendarDayOf(p.birthDate), birthPlace, address: addressText(p.address) }
  }

  // Register of decisions
  const lastDecision = decisions[decisions.length - 1]?.id
  const decisionViews: DecisionView[] = decisions.map((d) => ({
    id: d.id,
    number: d.number,
    decidedOn: d.decidedOn,
    kind: d.kind,
    kindLabel: DECISION_LABELS[d.kind] ?? d.kind,
    title: d.title,
    blocks: Array.isArray(d.blocks) ? (d.blocks as Block[]) : [],
    fiscalYearId: d.fiscalYearId,
    distributionId: d.distributionId,
    last: d.id === lastDecision,
  }))
  const inscribedYears = new Set(decisions.flatMap((d) => (d.fiscalYearId ? [d.fiscalYearId] : [])))
  const inscribedDistributions = new Set(decisions.flatMap((d) => (d.distributionId ? [d.distributionId] : [])))
  const toInscribe = {
    approvals: approvals
      .filter((a) => !inscribedYears.has(a.fiscalYearId))
      .map((a) => ({ fiscalYearId: a.fiscalYearId, year: a.fiscalYear.year, approvedOn: calendarDayOf(a.approvedOn) as string }))
      .sort((a, b) => a.approvedOn.localeCompare(b.approvedOn)),
    distributions: distributions
      .filter((d) => !inscribedDistributions.has(d.id))
      .map((d) => ({ id: d.id, decidedOn: calendarDayOf(d.decidedOn) as string, totalCents: parseCents(d.totalAmount.toString()) ?? 0, year: d.fiscalYear.year })),
  }

  // Consistency between the capital table, the share register and the decisions
  const sole = isSoleAssociate(data, today)
  const day = date(today)
  const registerRule = 'Registre des titres (CMF, art. L211-3 ; C. com., art. R228-8)'
  const account = held(Monetaire_et_financier_l211_3.inscriptionEnCompte({ dateAppreciationIn: day, emisEnFranceSousLaLoiFrancaiseIn: company.legalType !== null && SHARE_FORMS.includes(company.legalType) }), registerRule, today)
  const registers = held(Ccom_r228_8.registres({ dateAppreciationIn: day }), registerRule, today)
  const warnings: string[] = []
  const holdings = holdingsAt(movements)
  const associates = [...holdings.values()].filter((h) => h.shares > 0).length
  if (movements.length > 0) {
    if (company.legalType === 'SASU' && associates > 1) warnings.push(`La société est une SASU mais le registre compte ${associates} associés : elle est devenue une SAS pluripersonnelle, mettez à jour sa forme et ses statuts.`)
    if ((company.legalType === 'SAS' || company.legalType === 'SELAS') && associates === 1) warnings.push('Un seul associé détient toutes les actions : la société est unipersonnelle (associé unique, décisions répertoriées au registre).')
    const total = totalShares(holdings)
    if (registersCompany.totalShares !== null && registersCompany.totalShares !== total) warnings.push(`Le capital indique ${registersCompany.totalShares} actions, le registre en compte ${total}.`)
    if (registersCompany.nominalCents === null) warnings.push('La valeur nominale des actions est inconnue : le capital ne suit pas le registre. Indiquez-la sur la page Informations.')
    const capitalKinds = new Set(['subscription', 'cancellation'])
    for (const m of movements) {
      if (capitalKinds.has(m.kind) && m.number > 1 && !m.decisionId && movements[0].kind !== 'subscription') warnings.push(`Le mouvement n° ${m.number} (${MOVEMENT_LABELS[m.kind].toLowerCase()}) n’est rattaché à aucune décision de modification du capital.`)
    }
  } else if (account.inscriptionEnCompte) {
    const table = holders.filter((h) => h.sharePercentHundredths > 0)
    const sum = table.reduce((s, h) => s + h.sharePercentHundredths, 0)
    if (table.length > 0 && sum !== 10_000) warnings.push(`La répartition du capital totalise ${pct(sum)} : complétez-la avant d’ouvrir le registre.`)
  }
  for (const d of decisionViews) {
    if (d.kind === 'capital-increase' || d.kind === 'capital-reduction') {
      if (!movements.some((m) => m.decisionId === d.id) && movements.length > 0) warnings.push(`La décision n° ${d.number} (${d.kindLabel.toLowerCase()}) n’a pas encore son mouvement au registre des titres.`)
    }
  }
  if (toInscribe.approvals.length > 0) warnings.push(`Approbation des comptes à inscrire au registre des décisions : exercice${toInscribe.approvals.length > 1 ? 's' : ''} ${toInscribe.approvals.map((a) => a.year).join(', ')}.`)
  if (toInscribe.distributions.length > 0) warnings.push(`${toInscribe.distributions.length} distribution(s) de dividendes à inscrire au registre des décisions.`)
  const late = history.filter((p) => p.state === 'late')
  if (late.length > 0) warnings.push(`Déclaration modificative des bénéficiaires effectifs en retard : changement du ${late.map((p) => formatIsoDateFr(p.effectiveOn)).join(', ')}.`)

  // The register of decisions kept electronically under statuts that set no terms (R227-1-1); on paper, no form the law imposes on an SAS
  const form = held(Ccom_r227_1_1.procesVerbauxElectroniques({ dateAppreciationIn: day, formeElectroniquePrevueParLesStatutsIn: true, modalitesPreciseesParLesStatutsIn: false }), 'Registre des décisions de la SAS (C. com., art. R227-1-1)', today)
  // L227-10 tells one associé from several: past one, the count does not matter
  const agreements = held(Ccom_l227_10.conventions({ dateAppreciationIn: day, nombreDAssociesIn: integer(sole ? 1 : Math.max(2, associates)) }), 'Conventions réglementées de la SAS (C. com., art. L227-10)', today)
  const contents = held(Monetaire_et_financier_r561_56.declaration({ dateAppreciationIn: day }), 'Déclaration des bénéficiaires effectifs (CMF, art. R561-56)', today)
  const delay = held(Monetaire_et_financier_r561_55.inscriptionModificative({ dateAppreciationIn: day }), 'Délai de la déclaration modificative (CMF, art. R561-55)', today)
  // LAW-IN-KLEDG: the articles the register page cites besides those of its scopes (C. com. L227-9 with R227-1-1, CMF L561-2-2 with R561-1)
  const sources = sourcesOf(
    textSource('CMF, art. L211-3', Monetaire_et_financier_l211_3, today),
    textSource('C. com., art. R228-8', Ccom_r228_8, today),
    textSource('CMF, art. R561-1', Monetaire_et_financier_r561_1, today),
    { label: 'CMF, art. L561-2-2', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033517537' },
    textSource('C. com., art. R227-1-1', Ccom_r227_1_1, today),
    { label: 'C. com., art. L227-9', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051322706' },
    textSource('C. com., art. L227-10', Ccom_l227_10, today),
    textSource('CMF, art. R561-56', Monetaire_et_financier_r561_56, today),
    textSource('CMF, art. R561-55', Monetaire_et_financier_r561_55, today),
  )
  return {
    company: registersCompany,
    today,
    soleAssociate: sole,
    shareRegisterRequired: account.inscriptionEnCompte,
    opened: movements.length > 0,
    holders: holders.map((h) => ({ id: h.id, name: h.name, kind: h.kind, personId: h.personId, numberOfShares: h.numberOfShares, percentHundredths: h.sharePercentHundredths })),
    persons: persons.map((p) => ({ id: p.id, name: `${p.firstName} ${p.usualName || p.name}`.trim() })),
    movements: movementViews,
    accounts: accountsOf(movements, holders),
    openPledges,
    beneficialOwners: {
      thresholdBp: Number((threshold.seuil.num * BigInt(10_000)) / threshold.seuil.den),
      delayDays: int(delay.jours),
      current: history[history.length - 1] ?? null,
      history,
      identities,
      controls: data.controls,
      contents: { company: contents.societe.map((x) => COMPANY_FIELDS[x.tag]), owner: contents.beneficiaire.map((x) => PERSON_FIELDS[x.tag]) },
    },
    decisions: decisionViews,
    toInscribe,
    register: {
      // No text extends to the SAS the numbered and initialled register of R221-3
      numberedAndInitialledRequired: false,
      electronicRequiresAdvancedSignature: form.signatureElectroniqueAvanceeExigee,
      electronicRequiresTimestamp: form.horodatageExige,
      agreementsInRegister: agreements.mentionAuRegistreDesDecisions,
      shareRegisterKeptByCompany: account.compteTenuParLEmetteurPermis && registers.etablisParLaSocieteOuUnePersonneHabilitee,
      shareRegisterChronologicalAllowed: registers.tenueChronologiquePermise,
      shareRegisterDurableMediumAllowed: registers.supportPapierOuDurablePermis,
    },
    warnings,
    sources: sources.filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i),
  }
}

/** Plain label of a control criterion, for the page and the exports. */
export const controlLabel = (c: ControlRow) => CONTROL_LABELS[c.criterion]
