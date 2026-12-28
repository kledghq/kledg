/**
 * The rule of the changes of a company that @kledg/law does not give
 * (0.68.0): the pieces of a transfer of the seat to the area of another
 * greffe, behind a function shaped like a law input, with a LAW-MISSING
 * note. Pure and client-safe.
 *
 * Everything else comes from @kledg/law: the documents of an inscription
 * modificative (Ccom_a123_45.documentsDeLInscriptionModificative,
 * filing-documents.ts), the delays of the filing
 * (Ccom_r123_66.inscriptionModificative, Ccom_r123_105.depotDesActesModificatifs), the legal notice (Ccom_r210_9.avisDeModification), the
 * transfer of the seat (Ccom_l227_1.regleDesSocietesAnonymes, Ccom_r123_66.inscriptionModificative, Ccom_r123_72.transfertDansUnAutreRessort),
 * the paying up of the cash shares (cashSharesPayUp, cashIncreaseAllowed),
 * the creditors' opposition to a reduction (capitalReductionOpposition), the
 * associé unique (soleAssociate) and the accounts (pcgAccount, Pcg_1215_51.soldesBancaires).
 */

import * as Ccom_a123_45 from '@kledg/law/Ccom_a123_45'
import * as Ccom_annexe_iv from '@kledg/law/Ccom_annexe_iv'

// LAW-MISSING: the pieces of a transfer of the seat to the area of another greffe (C. com. annexe 1-1, annexe V): not written yet in @kledg/law (Ccom_a123_45 and Ccom_annexe_iv read a transfer within the same greffe); provisional, the pieces of annexe IV, 2.1.1 for the premises of the new seat
export function otherGreffeSeatChange(premises: Ccom_annexe_iv.LocauxDuSiege): Ccom_a123_45.ChangementDeLaSociete {
  return Ccom_a123_45.ChangementDeLaSociete.TransfertDuSiege(premises)
}
