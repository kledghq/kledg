/**
 * The agreements of an SASU with its président or its associé unique that
 * the books reveal (docs/registres.md): "lorsque la société ne comprend
 * qu'un seul associé, il est seulement fait mention au registre des
 * décisions des conventions intervenues directement ou par personnes
 * interposées entre la société et son dirigeant, son associé unique" (C. com.
 * L227-10, al. 4), except "les conventions portant sur des opérations
 * courantes et conclues à des conditions normales" (L227-11). And the
 * président who is a natural person may not borrow from the company nor be
 * granted an overdraft "en compte courant ou autrement" (L227-12, applying
 * L225-43), on pain of nullity.
 *
 * Kledg reads, over an exercice:
 * - the current account of the associé (455, PCG art. 1214-45): advances
 *   credited to it, a candidate agreement; a debit balance on any day, a
 *   forbidden loan when the associé is the président and a natural person;
 * - the interest charged on it (6615, "intérêts des comptes courants et des
 *   dépôts créditeurs"), the agreement on its rate;
 * - the purchases from a supplier whose name is the président's or the
 *   associé's (rent of a home office, services billed by the président
 *   personally).
 * Each candidate says whether a mention of the register (decision
 * 'regulated-agreement') of the exercice already covers it, and gives the
 * mention to inscribe otherwise. Whether an operation is "courante et
 * conclue à des conditions normales" is the user's judgment: Kledg says so.
 *
 * Pure: no database, no clock.
 */

import * as Ccom_l227_10 from '@kledg/law/Ccom_l227_10'
import * as Ccom_l225_43 from '@kledg/law/Ccom_l225_43'
import * as Ccom_l227_12 from '@kledg/law/Ccom_l227_12'
import { UNIT, date, integer, textInForce } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

export interface RelatedParty {
  name: string
  role: 'president' | 'sole-associate'
  naturalPerson: boolean
}

export interface BookLine {
  date: string
  accountCode: string
  debitCents: number
  creditCents: number
}

export interface RelatedPurchase {
  tiersName: string
  date: string
  totalInclTaxCents: number
}

export interface RegisteredAgreement {
  number: number
  decidedOn: string
  counterparty: string
  description: string
}

export type AgreementCandidateKind = 'current-account' | 'current-account-interest' | 'related-supplier'

export interface AgreementCandidate {
  kind: AgreementCandidateKind
  counterparty: string
  relation: 'president' | 'sole-associate'
  label: string
  amountCents: number
  firstDate: string
  /** The mention of the register that covers it (number), null when none does. */
  coveredBy: number | null
  /** The body of POST /api/companies/[id]/registers/decisions inscribing the mention, when not covered. */
  draft: { kind: 'regulated-agreement'; decidedOn: string; counterparty: string; relation: 'president' | 'sole-associate'; description: string; agreementDate: string; amountCents: number } | null
}

export interface ForbiddenLoan {
  /** First day the current account of the associé-président stood in debit. */
  from: string
  /** Largest debit balance reached. */
  maxDebitCents: number
  /** Debit balance at the end of the exercice (0 when repaid). */
  closingDebitCents: number
  counterparty: string
}

export interface AgreementsReview {
  /** The agreements are only mentioned in the register (one associé), not reported to the associés. */
  mentionInRegister: boolean
  candidates: AgreementCandidate[]
  forbiddenLoan: ForbiddenLoan | null
  notes: string[]
  sources: TextSource[]
}

const CURRENT_ACCOUNT = '455'
const CURRENT_ACCOUNT_INTEREST = '6615'

const normalise = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** A supplier named as the person: the same words, in any order ("Martin Claire" for "Claire Martin"). */
export function namesMatch(tiersName: string, personName: string): boolean {
  const a = normalise(tiersName).split(' ').filter(Boolean).sort().join(' ')
  const b = normalise(personName).split(' ').filter(Boolean).sort().join(' ')
  return a.length > 0 && a === b
}

const covers = (decision: RegisteredAgreement, kind: AgreementCandidateKind, counterparty: string) => {
  const text = normalise(`${decision.counterparty} ${decision.description}`)
  if (kind === 'related-supplier') return namesMatch(decision.counterparty, counterparty) || text.includes(normalise(counterparty))
  return text.includes('compte courant')
}

/** Whether the SAS may let its président's current account go into debit (C. com. L227-12 with L225-43, `Ccom_l227_12.operationInterdite`). */
function presidentOverdraftForbidden(asOf: string, naturalPerson: boolean): boolean {
  if (!textInForce(Ccom_l227_12, asOf)) throw new Error(`Prêts et découverts au président de la SAS (C. com., art. L227-12): aucune règle de @kledg/law au ${asOf}`)
  return Ccom_l227_12.operationInterdite({ dateAppreciationIn: date(asOf), personneMoraleIn: !naturalPerson, lienIn: Ccom_l225_43.Lien.LuiMeme(UNIT), operationIn: Ccom_l225_43.Operation.Decouvert(UNIT), operationCouranteBancaireIn: false }).interdite
}

export function reviewAgreements(input: {
  soleAssociate: boolean
  fiscalYear: { startDate: string; endDate: string }
  parties: readonly RelatedParty[]
  lines: readonly BookLine[]
  purchases: readonly RelatedPurchase[]
  decisions: readonly RegisteredAgreement[]
}): AgreementsReview {
  // Ccom_l227_10.conventions of @kledg/law (L227-10) tells one associé (a mention in the register) from several (a report): the count past one does not matter
  const asOf = input.fiscalYear.endDate
  const rule = Ccom_l227_10.conventions({ dateAppreciationIn: date(asOf), nombreDAssociesIn: integer(input.soleAssociate ? 1 : 2) })
  const l227_10 = textSource('C. com., art. L227-10', Ccom_l227_10, asOf)
  if (!rule.applicable || !l227_10) throw new Error(`Conventions réglementées de la SAS (C. com., art. L227-10): aucune règle de @kledg/law au ${asOf}`)
  const sources = [l227_10, AGREEMENT_SOURCES.L227_11, AGREEMENT_SOURCES.L227_12, AGREEMENT_SOURCES.L225_43]
  const associate = input.parties.find((p) => p.role === 'sole-associate') ?? input.parties[0]
  const president = input.parties.find((p) => p.role === 'president') ?? null
  const inYear = (d: string) => d >= input.fiscalYear.startDate && d <= input.fiscalYear.endDate
  const decisions = input.decisions.filter((d) => d.decidedOn >= input.fiscalYear.startDate)
  const candidates: AgreementCandidate[] = []
  const candidate = (kind: AgreementCandidateKind, party: RelatedParty, label: string, amountCents: number, firstDate: string, description: string) => {
    const coveredBy = decisions.find((d) => covers(d, kind, party.name))?.number ?? null
    candidates.push({
      kind,
      counterparty: party.name,
      relation: party.role,
      label,
      amountCents,
      firstDate,
      coveredBy,
      draft: coveredBy === null ? { kind: 'regulated-agreement', decidedOn: input.fiscalYear.endDate, counterparty: party.name, relation: party.role, description, agreementDate: firstDate, amountCents } : null,
    })
  }
  const lines = input.lines.filter((l) => inYear(l.date)).sort((a, b) => a.date.localeCompare(b.date))
  const current = lines.filter((l) => l.accountCode.startsWith(CURRENT_ACCOUNT))
  const advances = current.filter((l) => l.creditCents > 0)
  if (associate && advances.length > 0) {
    candidate(
      'current-account',
      associate,
      'Avances en compte courant d’associé',
      advances.reduce((s, l) => s + l.creditCents, 0),
      advances[0].date,
      'Avances consenties à la société en compte courant d’associé (compte 455), remboursables à première demande sauf convention de blocage, et leurs conditions de rémunération.',
    )
  }
  const interest = lines.filter((l) => l.accountCode.startsWith(CURRENT_ACCOUNT_INTEREST) && l.debitCents > 0)
  if (associate && interest.length > 0) {
    candidate(
      'current-account-interest',
      associate,
      'Intérêts du compte courant d’associé',
      interest.reduce((s, l) => s + l.debitCents - l.creditCents, 0),
      interest[0].date,
      'Rémunération du compte courant d’associé (intérêts au compte 6615) : taux convenu et modalités de calcul.',
    )
  }
  const byTiers = new Map<string, RelatedPurchase[]>()
  for (const p of input.purchases.filter((p) => inYear(p.date))) byTiers.set(p.tiersName, [...(byTiers.get(p.tiersName) ?? []), p])
  for (const [tiersName, purchases] of byTiers) {
    const party = input.parties.find((p) => namesMatch(tiersName, p.name))
    if (!party) continue
    const sorted = [...purchases].sort((a, b) => a.date.localeCompare(b.date))
    candidate(
      'related-supplier',
      party,
      `Achats auprès de ${tiersName}`,
      sorted.reduce((s, p) => s + p.totalInclTaxCents, 0),
      sorted[0].date,
      `Prestations ou fournitures facturées à la société par ${tiersName} (loyer, honoraires ou autres), et leurs conditions.`,
    )
  }
  // Running balance of 455 (credit positive): a debit balance is a loan to the associé
  let balance = 0
  let from: string | null = null
  let maxDebit = 0
  for (const l of current) {
    balance += l.creditCents - l.debitCents
    if (balance < 0) {
      from ??= l.date
      maxDebit = Math.max(maxDebit, -balance)
    }
  }
  // An overdraft of the président's current account, on the day it went into debit (C. com. L227-12 with L225-43)
  const overdraft = (asOf: string) =>
    president ? presidentOverdraftForbidden(asOf, president.naturalPerson) : false
  const forbiddenParty = president && from !== null && overdraft(from) && associate && namesMatch(associate.name, president.name) ? president : null
  const forbiddenLoan = from !== null && forbiddenParty ? { from, maxDebitCents: maxDebit, closingDebitCents: Math.max(0, -balance), counterparty: forbiddenParty.name } : null
  const notes = [
    rule.mentionAuRegistreDesDecisions
      ? 'Associé unique : les conventions conclues avec le président ou l’associé unique sont seulement mentionnées au registre des décisions, sans rapport (C. com., art. L227-10, al. 4).'
      : 'Plusieurs associés : le président présente un rapport sur les conventions, sur lequel les associés statuent (C. com., art. L227-10, al. 1 et 2). Kledg ne rédige pas ce rapport.',
    'Les opérations courantes conclues à des conditions normales ne sont pas concernées (C. com., art. L227-11) : à vous d’en juger pour chaque convention.',
    ...(forbiddenLoan
      ? [
          `Le compte courant de ${forbiddenLoan.counterparty} est débiteur depuis le ${forbiddenLoan.from} : il est interdit au président personne physique de se faire consentir un prêt ou un découvert par la société, à peine de nullité du contrat (C. com., art. L227-12 et L225-43). Régularisez le solde.`,
        ]
      : []),
  ]
  return { mentionInRegister: rule.mentionAuRegistreDesDecisions, candidates, forbiddenLoan, notes, sources }
}

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
export const AGREEMENT_SOURCES = {
  L227_11: { label: 'C. com., art. L227-11', url: `${LEGIFRANCE}LEGIARTI000024039876` },
  L227_12: { label: 'C. com., art. L227-12', url: `${LEGIFRANCE}LEGIARTI000006227093` },
  L225_43: { label: 'C. com., art. L225-43', url: `${LEGIFRANCE}LEGIARTI000020465599` },
} as const
