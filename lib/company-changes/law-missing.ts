/**
 * The figures and rules of the changes of a company and of the paying up of
 * its cash capital that @kledg/law does not give yet (0.15.0). Each one is
 * isolated here, behind a function shaped like the law function expected
 * from kledghq/law, with a LAW-MISSING note: swapping a provisional value
 * for the law is a change of this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: whether the company
 * has an associé unique (soleAssociate), the minimum capital of an SAS
 * (minimumShareCapital: none, L227-1), the labels of the accounts (pcgAccount)
 * and the bank account (bankBalances), the capital conditions of the reduced
 * corporate tax rate that read 109 and 4562 (reducedRateCapitalConditions).
 */

import type { LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

/** Articles the changes cite, with their Légifrance ids (versions read in the DILA LEGI extract, December 2026). */
export const CHANGE_SOURCES = {
  R123_54: source('C. com., art. R123-54', 'LEGIARTI000054032138'),
  R123_66: source('C. com., art. R123-66', 'LEGIARTI000043292382'),
  R123_72: source('C. com., art. R123-72', 'LEGIARTI000043292292'),
  R123_105: source('C. com., art. R123-105', 'LEGIARTI000026251163'),
  A123_45: source('C. com., art. A123-45', 'LEGIARTI000020165199'),
  R210_3: source('C. com., art. R210-3', 'LEGIARTI000041564093'),
  R210_9: source('C. com., art. R210-9', 'LEGIARTI000006260074'),
  L225_3: source('C. com., art. L225-3', 'LEGIARTI000006223427'),
  L225_36: source('C. com., art. L225-36', 'LEGIARTI000049720640'),
  L225_131: source('C. com., art. L225-131', 'LEGIARTI000039260253'),
  L225_144: source('C. com., art. L225-144', 'LEGIARTI000006225207'),
  L225_204: source('C. com., art. L225-204', 'LEGIARTI000038610466'),
  L225_205: source('C. com., art. L225-205', 'LEGIARTI000006225909'),
  R225_152: source('C. com., art. R225-152', 'LEGIARTI000006261604'),
  L227_1: source('C. com., art. L227-1', 'LEGIARTI000048535177'),
  L227_6: source('C. com., art. L227-6', 'LEGIARTI000006227034'),
  L227_9: source('C. com., art. L227-9', 'LEGIARTI000051322706'),
} as const

/** A calendar day `months` months after `day`, the same day of the month or the last one when shorter (31 January + 1 month: 28 or 29 February). */
export function addCalendarMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10)
}

/**
 * Last day to file a change on the guichet unique: the acts and decisions
 * modifying the documents filed at the incorporation are filed "dans le
 * délai d'un mois à compter de leur date", after the legal notice, with the
 * updated statuts (C. com. R123-105, al. 1 and 2), and the inscription
 * modificative is asked "dans le mois de tout fait ou acte" (R123-66).
 * Counted from the day of the decision, the stricter reading of the two;
 * kept as written, not postponed.
 */
// LAW-MISSING: delay of the filing of a change (expected from kledghq/law as "changeFilingDeadline", C. com. R123-66, R123-105): provisional, one calendar month after the decision, not postponed
export function changeFilingDeadline(input: { decidedOn: string }): { dueDate: string; months: number; sources: LawSource[] } {
  const PROVISIONAL_MONTHS = 1
  return { dueDate: addCalendarMonths(input.decidedOn, PROVISIONAL_MONTHS), months: PROVISIONAL_MONTHS, sources: [CHANGE_SOURCES.R123_66, CHANGE_SOURCES.R123_105] }
}

/**
 * What the legal notice of a change states (C. com. R210-9): the name, the
 * form, the capital, the seat, the SIREN with the RCS and its city
 * (R123-237, 1° and 2°), and the changes, "reproduisant l'ancienne mention à
 * côté de la nouvelle". Published in a medium authorised for legal notices
 * of the department of the seat (R210-3, al. 1), signed by the legal
 * representatives (R210-9, al. 2). A seat moved to another department is
 * published in the department of the new seat; the notice in the former
 * one is a practice of the greffes that no article of the code states.
 */
// LAW-MISSING: contents and medium of the legal notice of a change (expected from kledghq/law as "changeNoticeContents", C. com. R210-9, R210-3): provisional list of 1° to 6°, department of the seat, both departments on a transfer
export function changeNoticeContents(): { mentions: string[]; signedBy: string; formerDepartmentToo: boolean; sources: LawSource[] } {
  return {
    mentions: ['Dénomination sociale', 'Forme de la société', 'Montant du capital social', 'Adresse du siège social', 'SIREN et mention RCS suivie de la ville du greffe', 'Modifications intervenues, l’ancienne mention à côté de la nouvelle'],
    signedBy: 'le représentant légal de la société',
    formerDepartmentToo: true,
    sources: [CHANGE_SOURCES.R210_9, CHANGE_SOURCES.R210_3],
  }
}

export type FilingDocumentKind = 'president' | 'seat' | 'capital-increase' | 'capital-reduction' | 'name' | 'purpose' | 'statutes'

/**
 * The documents filed with the change on the guichet unique: a copy of the
 * decision certified by the legal representative, the statuts updated and
 * certified (C. com. R123-105, al. 2), the proof of the legal notice (filed
 * "après publication de l'avis", al. 1), and the pieces justifying the
 * mentions (A123-45 and its annexe 1-1): for a new président the identity
 * the register holds (R123-54, 2°) and the sworn statement of no
 * conviction; for a cash capital increase the certificate of the
 * depositary of the funds (L225-146 by L225-144); for a transfer of the seat
 * the right to occupy the premises.
 */
// LAW-MISSING: list of the documents of an inscription modificative (expected from kledghq/law as "changeFilingDocuments", C. com. R123-105, A123-45 and annexe 1-1): provisional list by kind of change
export function changeFilingDocuments(input: { kind: FilingDocumentKind; repaymentReduction?: boolean }): { documents: string[]; sources: LawSource[] } {
  const common = ['Copie de la décision, certifiée conforme par le président', 'Attestation de parution de l’annonce légale']
  const statutes = 'Statuts mis à jour, certifiés conformes par le président'
  const byKind: Record<FilingDocumentKind, string[]> = {
    president: [
      ...common,
      'Pièce d’identité du nouveau président (nom, prénoms, date et lieu de naissance, domicile, nationalité)',
      'Déclaration sur l’honneur de non-condamnation et attestation de filiation du nouveau président',
    ],
    seat: [...common, statutes, 'Justificatif de jouissance des nouveaux locaux (bail, contrat de domiciliation ou attestation d’occupation)'],
    'capital-increase': [...common, statutes, 'Certificat du dépositaire des fonds (banque ou notaire)', 'Bulletins de souscription des actions nouvelles'],
    'capital-reduction': [...common, statutes, ...(input.repaymentReduction ? ['Certificat de non-opposition des créanciers délivré par le greffe, ou décision de justice'] : [])],
    name: [...common, statutes],
    purpose: [...common, statutes],
    statutes: [...common, statutes],
  }
  return { documents: byKind[input.kind], sources: [CHANGE_SOURCES.R123_105, CHANGE_SOURCES.A123_45, CHANGE_SOURCES.R123_54] }
}

/**
 * Whether the président may decide a transfer of the seat in France: the
 * board of an SA may, subject to the ratification of the next ordinary
 * meeting (C. com. L225-36, al. 1), and its powers are exercised in an SAS
 * by the président the statuts designate (L227-1, al. 3). Kledg asks
 * whether the statuts give the président that power.
 */
// LAW-MISSING: transfer of the seat of an SAS by its président (expected from kledghq/law as "seatTransferByPresident", C. com. L225-36 by L227-1): provisional, allowed in France when the statuts say so, ratification required
export function seatTransferByPresident(input: { statutesAllow: boolean; withinFrance: boolean }): { allowed: boolean; ratificationRequired: boolean; sources: LawSource[] } {
  return { allowed: input.statutesAllow && input.withinFrance, ratificationRequired: true, sources: [CHANGE_SOURCES.L225_36, CHANGE_SOURCES.L227_1] }
}

/**
 * Seat transferred to the area of another tribunal de commerce: a new
 * registration (or the transformation of a secondary one) is asked within
 * one month of the transfer, through the guichet unique (C. com. R123-72).
 */
// LAW-MISSING: transfer of the seat to another greffe (expected from kledghq/law as "seatTransferRegistration", C. com. R123-72): provisional, one month after the transfer
export function seatTransferRegistration(input: { transferredOn: string; otherGreffe: boolean }): { newRegistration: boolean; dueDate: string; sources: LawSource[] } {
  return { newRegistration: input.otherGreffe, dueDate: addCalendarMonths(input.transferredOn, 1), sources: [CHANGE_SOURCES.R123_72] }
}

export type SubscriptionOrigin = 'incorporation' | 'increase'

/**
 * The paying up of shares subscribed in cash, in a société par actions
 * (rules of the SA applied to the SAS by C. com. L227-1, al. 3, the
 * président exercising the powers of the board):
 * - at the incorporation, half of their nominal value at least when
 *   subscribed, the rest in one or several times on decision of the board
 *   (the président), within five years of the registration (L225-3, al. 2);
 * - at a capital increase, a quarter of the nominal at least and the whole
 *   issue premium when subscribed, the rest within five years of the day
 *   the increase became definitive (L225-144, al. 1).
 * The minimum is a fraction of the nominal: numerator / denominator.
 */
// LAW-MISSING: paying up of cash shares (expected from kledghq/law as "cashSharesPayUp", C. com. L225-3, L225-144, L227-1): provisional, 1/2 at the incorporation, 1/4 and the whole premium at an increase, five years
export function cashSharesPayUp(input: { origin: SubscriptionOrigin; startsOn: string }): {
  minimumNumerator: number
  minimumDenominator: number
  premiumInFull: boolean
  years: number
  deadline: string
  calledBy: 'president'
  sources: LawSource[]
} {
  const PROVISIONAL_YEARS = 5
  const incorporation = input.origin === 'incorporation'
  return {
    minimumNumerator: 1,
    minimumDenominator: incorporation ? 2 : 4,
    premiumInFull: !incorporation,
    years: PROVISIONAL_YEARS,
    deadline: addCalendarMonths(input.startsOn, 12 * PROVISIONAL_YEARS),
    calledBy: 'president',
    sources: incorporation ? [CHANGE_SOURCES.L225_3, CHANGE_SOURCES.L227_1] : [CHANGE_SOURCES.L225_144, CHANGE_SOURCES.L227_1],
  }
}

/**
 * New shares to pay up in cash are issued only once the capital is fully
 * paid up (C. com. L225-131, al. 1, by L227-1).
 */
// LAW-MISSING: capital fully paid up before a cash increase (expected from kledghq/law as "cashIncreaseAllowed", C. com. L225-131): provisional, refused while any subscribed capital is unpaid
export function cashIncreaseAllowed(input: { unpaidCapitalCents: number }): { allowed: boolean; sources: LawSource[] } {
  return { allowed: input.unpaidCapitalCents <= 0, sources: [CHANGE_SOURCES.L225_131, CHANGE_SOURCES.L227_1] }
}

/**
 * A capital reduction not motivated by losses opens to the creditors whose
 * claim predates the filing of the decision at the greffe a delay of
 * opposition of twenty days from that filing; the reduction cannot be
 * carried out during that delay (C. com. L225-205, R225-152).
 */
// LAW-MISSING: creditors' opposition to a capital reduction (expected from kledghq/law as "capitalReductionOpposition", C. com. L225-205, R225-152): provisional, 20 calendar days after the filing, only when not motivated by losses
export function capitalReductionOpposition(input: { reason: 'losses' | 'repayment'; filedOn: string | null }): { applies: boolean; days: number; earliestRealisation: string | null; sources: LawSource[] } {
  const PROVISIONAL_DAYS = 20
  const applies = input.reason !== 'losses'
  let earliest: string | null = null
  if (applies && input.filedOn) {
    const [y, m, d] = input.filedOn.split('-').map(Number)
    earliest = new Date(Date.UTC(y, m - 1, d + PROVISIONAL_DAYS)).toISOString().slice(0, 10)
  }
  return { applies, days: PROVISIONAL_DAYS, earliestRealisation: earliest, sources: [CHANGE_SOURCES.L225_205, CHANGE_SOURCES.R225_152] }
}
