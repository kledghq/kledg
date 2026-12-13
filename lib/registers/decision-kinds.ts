/**
 * Kinds of the decisions of the register of decisions (C. com. L227-9) and
 * their titles; no server import, the registers page reads them too.
 */

export const DECISION_KINDS = [
  'accounts-approval',
  'dividend-distribution',
  'capital-increase',
  'capital-reduction',
  'president-appointment',
  'president-revocation',
  'regulated-agreement',
  'seat-transfer',
  'share-transfer-approval',
  'other',
] as const
export type DecisionKind = (typeof DECISION_KINDS)[number]

export const DECISION_LABELS: Record<DecisionKind, string> = {
  'accounts-approval': 'Approbation des comptes et affectation du résultat',
  'dividend-distribution': 'Distribution de dividendes',
  'capital-increase': 'Augmentation du capital',
  'capital-reduction': 'Réduction du capital',
  'president-appointment': 'Nomination du président',
  'president-revocation': 'Fin des fonctions du président',
  'regulated-agreement': 'Convention entre la société et son dirigeant ou son associé',
  'seat-transfer': 'Transfert du siège social',
  'share-transfer-approval': 'Agrément d’une cession d’actions',
  other: 'Autre décision',
}
