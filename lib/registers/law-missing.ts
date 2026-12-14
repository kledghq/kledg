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
