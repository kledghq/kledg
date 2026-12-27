/**
 * The rule of the changes of a company that @kledg/law does not give
 * (0.19.0): the list of the documents filed with an inscription
 * modificative, behind a function shaped like a law function, with a
 * LAW-MISSING note. Pure and client-safe.
 *
 * Everything else comes from @kledg/law: the delays of the filing
 * (Ccom_r123_66.inscriptionModificative, Ccom_r123_105.depotDesActesModificatifs), the legal notice (Ccom_r210_9.avisDeModification), the
 * transfer of the seat (Ccom_l227_1.regleDesSocietesAnonymes, Ccom_r123_66.inscriptionModificative, Ccom_r123_72.transfertDansUnAutreRessort),
 * the paying up of the cash shares (cashSharesPayUp, cashIncreaseAllowed),
 * the creditors' opposition to a reduction (capitalReductionOpposition), the
 * associé unique (soleAssociate) and the accounts (pcgAccount, Pcg_1215_51.soldesBancaires).
 */

import type { TextSource } from '@/lib/law/text-source'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

/** Articles the list cites, with their Légifrance ids (versions read in the DILA LEGI extract, December 2026). */
export const CHANGE_SOURCES = {
  R123_54: source('C. com., art. R123-54', 'LEGIARTI000054032138'),
  R123_105: source('C. com., art. R123-105', 'LEGIARTI000026251163'),
  A123_45: source('C. com., art. A123-45', 'LEGIARTI000020165199'),
} as const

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
// LAW-MISSING: list of the documents of an inscription modificative by kind of change (C. com. A123-45 and annex IV of its annexe 1-1): Ccom_r123_105.depotDesActesModificatifs holds R123-105 (the statuts updated, the filing after the legal notice), the annex is not compiled yet (a filing bug of the law tools blocks it): provisional list
export function changeFilingDocuments(input: { kind: FilingDocumentKind; repaymentReduction?: boolean }): { documents: string[]; sources: TextSource[] } {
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
