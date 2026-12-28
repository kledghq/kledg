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

/** The situation of a new président, natural person, for the pieces of annexe 1-1, annexe III, 1.2.1 (C. com. A123-45). */
export const PRESIDENT_SITUATIONS = ['rcs-registered', 'rcs-director', 'french-eu', 'eea-agreement', 'foreign-non-resident', 'foreign-resident'] as const
export type PresidentSituation = (typeof PRESIDENT_SITUATIONS)[number]
// LABELS: the cases of annexe 1-1, annexe III, 1.2.1.1 to 1.2.1.3.3.2 of the Code de commerce (Ccom_annexe_iii.SituationDuDirigeant)
export const PRESIDENT_SITUATION_LABELS: Record<PresidentSituation, string> = {
  'rcs-registered': 'Immatriculé au RCS à titre personnel',
  'rcs-director': 'Mentionné au RCS comme dirigeant d’une personne morale',
  'french-eu': 'Français ou ressortissant de l’Union européenne, non immatriculé au RCS',
  'eea-agreement': 'Ressortissant de l’Espace économique européen ou d’un État lié par un accord, non immatriculé au RCS',
  'foreign-non-resident': 'Étranger ne résidant pas en France',
  'foreign-resident': 'Étranger résidant en France',
}

/** The premises of the new seat, for the pieces of annexe 1-1, annexe IV, 2.1.1 (C. com. A123-45). */
export const SEAT_PREMISES = ['company', 'representative-home', 'domiciliation'] as const
export type SeatPremises = (typeof SEAT_PREMISES)[number]
// LABELS: the cases of annexe 1-1, annexe IV, 2.1.1.1 to 2.1.1.3 of the Code de commerce (Ccom_annexe_iv.LocauxDuSiege)
export const SEAT_PREMISES_LABELS: Record<SeatPremises, string> = {
  company: 'Locaux dont la société a la jouissance',
  'representative-home': 'Domicile du représentant légal (pour une durée limitée)',
  domiciliation: 'Locaux occupés en commun (contrat de domiciliation)',
}
