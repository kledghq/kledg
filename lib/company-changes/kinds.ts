/**
 * Kinds of the changes of the company (lib/company-changes,
 * docs/modifications-societe.md) and their French titles; no server import,
 * the page reads them too.
 */

export const CHANGE_KINDS = ['president', 'seat', 'capital-increase', 'capital-reduction', 'name', 'purpose', 'statutes'] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]

export const CHANGE_LABELS: Record<ChangeKind, string> = {
  president: 'Changement de président',
  seat: 'Transfert du siège social',
  'capital-increase': 'Augmentation du capital en numéraire',
  'capital-reduction': 'Réduction du capital',
  name: 'Changement de dénomination',
  purpose: 'Modification de l’objet social',
  statutes: 'Autre modification des statuts',
}

/** Where a change stands, in the order of the steps. */
export const CHANGE_STEPS = ['decided', 'applied', 'published', 'filed'] as const
export type ChangeStep = (typeof CHANGE_STEPS)[number]

export const CHANGE_STEP_LABELS: Record<ChangeStep, string> = {
  decided: 'Décision inscrite',
  applied: 'Données de la société à jour',
  published: 'Annonce légale publiée',
  filed: 'Déposée au guichet unique',
}

export const REDUCTION_REASONS = ['losses', 'repayment'] as const
export const REDUCTION_REASON_LABELS: Record<(typeof REDUCTION_REASONS)[number], string> = {
  losses: 'Pour cause de pertes (imputées sur le report à nouveau)',
  repayment: 'Par remboursement aux associés',
}
