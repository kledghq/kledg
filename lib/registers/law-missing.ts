/**
 * What the registers of a share company need and @kledg/law (0.26.0) does
 * not give, each with a LAW-MISSING note: the conditions of the A and C of
 * CGI art. 199 terdecies-0 A an état individuel IR-PME answers, and the day
 * Kledg proposes to deliver it. When the état is due, what it mentions and
 * that no text sets its day come from smeSubscriptionStatement of
 * @kledg/law (sme-statement.ts); the prohibition of loans to the président from
 * isForbiddenDirectorLoan. Pure and client-safe.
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
 * CGI art. 199 terdecies-0 A, I, A and C: the conditions the état
 * individuel of CGI ann. III art. 46 AI bis, I, 1 says are met or not, for
 * each one (smeSubscriptionStatement gives certifiesEachCondition, not the
 * list). The labels are Kledg's summary of each condition.
 */
// LAW-MISSING: the conditions of CGI art. 199 terdecies-0 A, I, A 1° a to c and C 1° to 10° (LEGIARTI000053543691) that the état individuel certifies (smeSubscriptionStatement: "The conditions themselves and their numbering on the forms (A1a to C10) are not in this article"): provisional list
export function smeSubscriptionConditions(): { conditions: ReadonlyArray<{ id: string; label: string }>; sources: LawSource[] } {
  return {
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
    sources: [source('CGI, art. 199 terdecies-0 A', 'LEGIARTI000053543691')],
  }
}

/**
 * The texts set no day to deliver the état (smeSubscriptionStatement:
 * deadlineSetByLaw false): the subscriber needs it to claim the reduction
 * on the income tax return of the year of the payment, filed in the spring
 * of the next year; Kledg proposes 15 April of that year.
 */
// LAW-MISSING: no day in the texts to deliver the état individuel IR-PME (CGI ann. III art. 46 AI bis; smeSubscriptionStatement gives deadlineSetByLaw: false): Kledg's proposal, 15 April of the year after the payment
export function smeStatementProposedDay(paidOn: string): string {
  return `${Number(paidOn.slice(0, 4)) + 1}-04-15`
}
