/**
 * Kinds of the decisions of the register of decisions (C. com. L227-9) and
 * their titles; no server import, the registers page reads them too.
 */

export const DECISION_KINDS = [
  'accounts-approval',
  'dividend-distribution',
  'capital-increase',
  'capital-reduction',
  'capital-call',
  'president-appointment',
  'president-revocation',
  'regulated-agreement',
  'seat-transfer',
  'name-change',
  'purpose-change',
  'statutes-amendment',
  'share-transfer-approval',
  'other',
] as const
export type DecisionKind = (typeof DECISION_KINDS)[number]

export const DECISION_LABELS: Record<DecisionKind, string> = {
  'accounts-approval': 'Approbation des comptes et affectation du résultat',
  'dividend-distribution': 'Distribution de dividendes',
  'capital-increase': 'Augmentation du capital',
  'capital-reduction': 'Réduction du capital',
  'capital-call': 'Appel du capital non libéré',
  'president-appointment': 'Nomination du président',
  'president-revocation': 'Fin des fonctions du président',
  'regulated-agreement': 'Convention entre la société et son dirigeant ou son associé',
  'seat-transfer': 'Transfert du siège social',
  'name-change': 'Changement de dénomination sociale',
  'purpose-change': 'Modification de l’objet social',
  'statutes-amendment': 'Modification des statuts',
  'share-transfer-approval': 'Agrément d’une cession d’actions',
  other: 'Autre décision',
}

/**
 * Kinds written by the page Modifications de la société (lib/company-changes)
 * and its capital section, which also update the company data and track the
 * formalities: the registers page does not offer them on their own.
 */
export const CHANGE_FLOW_KINDS: ReadonlySet<DecisionKind> = new Set(['capital-call', 'name-change', 'purpose-change', 'statutes-amendment'])
