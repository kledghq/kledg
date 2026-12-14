/**
 * The rule of the registers of a share company that @kledg/law does not
 * give (0.19.0): the prohibition of loans to the président of an SAS,
 * behind a function shaped like a law function, with a LAW-MISSING note.
 * Pure and client-safe.
 *
 * Everything else comes from @kledg/law: the associé unique
 * (soleAssociate) and the form of the decisions (sasDecisionFormAllowed),
 * the share register (shareRegister), the agreements (sasRegulatedAgreements)
 * and the electronic register of decisions (sasDecisionRegisterForm), the
 * beneficial owners (beneficialOwnerThreshold, beneficialOwnerFallback,
 * beneficialOwnerUpdateDeadline, beneficialOwnerDeclarationContents).
 */

import type { LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

/**
 * Loans to the président of an SAS: "Les interdictions prévues à l'article
 * L. 225-43 s'appliquent [...] au président et aux dirigeants de la
 * société" (C. com. L227-12): a natural person may not borrow from the
 * company, nor be granted an overdraft "en compte courant ou autrement", on
 * pain of nullity of the contract (L225-43, al. 1); a legal person président
 * is not concerned.
 */
// LAW-MISSING: prohibition of loans to the président of an SAS (expected from kledghq/law as "officerLoanProhibited", C. com. L227-12, L225-43): provisional, prohibited for a natural person, nullity
export function presidentLoanProhibited(input: { naturalPerson: boolean }): { prohibited: boolean; sanction: 'nullity'; sources: LawSource[] } {
  return {
    prohibited: input.naturalPerson,
    sanction: 'nullity',
    sources: [source('C. com., art. L227-12', 'LEGIARTI000006227093'), source('C. com., art. L225-43', 'LEGIARTI000020465599')],
  }
}

/**
 * CGI ann. III art. 46 AI bis, I, 1: the company whose shares a natural
 * person subscribed in cash under the A and C of CGI art. 199 terdecies-0 A
 * (IR-PME reduction) delivers to the subscriber an état individuel giving
 * its object (application of art. 199 terdecies-0 A), the name, purpose and
 * seat of the company, the identity and address of the subscriber, the
 * number of shares, the amount and day of the subscription, the day and
 * amount of each payment, and for each condition of the A and C whether it
 * is met. The texts set no day to deliver it: the subscriber needs it to
 * claim the reduction on the income tax return of the year of the payment,
 * filed in the spring of the next year; Kledg proposes 15 April of that
 * year.
 */
// LAW-MISSING: the état individuel of an IR-PME subscription (CGI ann. III art. 46 AI bis, LEGIARTI000051762587; CGI art. 199 terdecies-0 A, LEGIARTI000053543691; expected from kledghq/law as "smeSubscriptionStatement"): provisional, contents of I, 1, conditions A 1° a to c and C 1° to 10°, delivered by 15 April of the year after the payment (no day in the texts).
export function smeSubscriptionStatement(input: { paidOn: string }): {
  contents: readonly ['object', 'company', 'subscriber', 'subscription', 'payments', 'conditions']
  conditions: ReadonlyArray<{ id: string; label: string }>
  deliverBy: string
  deliverByIsLegal: false
  sources: LawSource[]
} {
  return {
    contents: ['object', 'company', 'subscriber', 'subscription', 'payments', 'conditions'],
    conditions: [
      { id: 'A1a', label: 'Souscription en numéraire au capital initial de la société (A, 1°, a)' },
      { id: 'A1b', label: 'Souscription à une augmentation de capital d’une société dont le souscripteur n’était ni associé ni actionnaire (A, 1°, b)' },
      { id: 'A1c', label: 'Investissement de suivi d’un associé déjà bénéficiaire de la réduction, prévu au plan d’entreprise (A, 1°, c)' },
      { id: 'C1', label: 'Petite ou moyenne entreprise au sens de l’annexe I du règlement (UE) n° 651/2014 (C, 1°)' },
      { id: 'C2', label: 'Pas une entreprise en difficulté (C, 2°)' },
      { id: 'C3', label: 'Activité industrielle, commerciale, artisanale, agricole ou libérale, hors activités exclues (C, 3°)' },
      { id: 'C4', label: 'Aucun marché, ou moins de dix ans depuis l’enregistrement ou sept ans depuis la première vente commerciale, ou besoin d’investissement initial (C, 4°)' },
      { id: 'C5', label: 'Actifs non constitués principalement de métaux précieux, œuvres d’art, objets de collection, vins ou alcools (C, 5°)' },
      { id: 'C6', label: 'Siège de direction effective dans l’Union européenne ou l’Espace économique européen (C, 6°)' },
      { id: 'C7', label: 'Titres non admis aux négociations sur un marché réglementé ou un système multilatéral de négociation (C, 7°)' },
      { id: 'C8', label: 'Soumise à l’impôt sur les bénéfices dans les conditions de droit commun (C, 8°)' },
      { id: 'C9', label: 'Au moins deux salariés à la clôture de l’exercice qui suit la souscription, un si inscrite à la chambre des métiers (C, 9°)' },
      { id: 'C10', label: 'Versements reçus au titre de ces souscriptions et aides au financement des risques n’excédant pas 16,5 millions d’euros (C, 10°)' },
    ],
    deliverBy: `${Number(input.paidOn.slice(0, 4)) + 1}-04-15`,
    deliverByIsLegal: false,
    sources: [source('CGI, annexe III, art. 46 AI bis', 'LEGIARTI000051762587'), source('CGI, art. 199 terdecies-0 A', 'LEGIARTI000053543691')],
  }
}
