/**
 * What the archive of the ledger (ledger-archive.service.ts) needs and
 * @kledg/law 0.36.0 does not give: the obligation of CGI art. 286, I, 3° bis
 * (CIBS art. L216-40 from 2027-01-01) for the software that records sales
 * to customers without an invoice, the conditions the doctrine sets for it
 * and the model of the publisher's attestation. Each piece carries its
 * LAW-MISSING note: swapping it for a law function is a change of this file
 * only. Pure and client-safe.
 */

import type { LawSource } from '@kledg/law'

export const CGI_286_I_3_BIS: LawSource = { label: 'CGI, art. 286, I, 3° bis', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054337091' }
export const CIBS_L216_40: LawSource = { label: 'CIBS, art. L216-40 (à partir du 1er janvier 2027)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525377' }
export const CGI_1770_DUODECIES: LawSource = { label: 'CGI, art. 1770 duodecies', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054567638' }
export const BOI_ANTI_FRAUD: LawSource = {
  label: 'BOI-TVA-DECLA-30-10-30, § 220 à 260',
  url: 'https://bofip.impots.gouv.fr/bofip/10691-PGP.html/identifiant=BOI-TVA-DECLA-30-10-30-20260325',
}
export const BOI_ATTESTATION_MODEL: LawSource = {
  label: 'BOI-LETTRE-000242 (modèle d’attestation individuelle de l’éditeur)',
  url: 'https://bofip.impots.gouv.fr/bofip/10692-PGP.html/identifiant=BOI-LETTRE-000242-20260325',
}

// LAW-MISSING: the fine for not producing the certificate or the attestation (CGI art. 1770 duodecies: 7 500 € per software, sixty days to comply), not in @kledg/law 0.36.0
export const MISSING_ATTESTATION_FINE_CENTS = 750_000
export const COMPLY_WITHIN_DAYS = 60

/**
 * The four conditions of CGI art. 286, I, 3° bis as the doctrine reads them
 * (BOI-TVA-DECLA-30-10-30, § 220 to 260), each with what Kledg does.
 */
// LAW-MISSING: the conditions of inaltérabilité, sécurisation, conservation and archivage (CGI art. 286, I, 3° bis; BOI-TVA-DECLA-30-10-30 § 220 to 260), not in @kledg/law 0.36.0
export const ANTI_FRAUD_CONDITIONS: ReadonlyArray<{ id: 'inalterability' | 'security' | 'conservation' | 'archiving'; label: string; kledg: string }> = [
  {
    id: 'inalterability',
    label: 'Inaltérabilité',
    kledg: 'Une écriture validée ne se modifie ni ne se supprime (déclencheurs de la base) ; elle se corrige par une contre-passation, qui garde la trace de l’opération initiale.',
  },
  {
    id: 'security',
    label: 'Sécurisation',
    kledg: 'Chaque écriture validée porte l’empreinte SHA-256 de son contenu ; chaque clôture de période et d’exercice scelle les écritures (empreinte chaînée, en ajout seul) ; la vérification recalcule les deux.',
  },
  {
    id: 'conservation',
    label: 'Conservation',
    kledg: 'Les écritures de chaque période close restent dans la base, consultables et exportables (FEC), pendant toute la durée de conservation ; une société qui tient des livres ne se supprime pas.',
  },
  {
    id: 'archiving',
    label: 'Archivage',
    kledg: 'Chaque période close s’archive une fois : FEC de la période, notice et manifeste dans un ZIP dont l’empreinte est gardée, en ajout seul ; l’archive se vérifie contre les écritures et le scellement.',
  },
]

/** What stays for the publisher of Kledg before an attestation can be given: never done by Kledg itself. */
export const PUBLISHER_TODO: readonly string[] = [
  'Désigner l’éditeur responsable (personne morale ou physique) et son représentant légal, seul habilité à signer le volet 1 de l’attestation.',
  'Vérifier, version par version, que les conditions d’inaltérabilité, de sécurisation, de conservation et d’archivage sont remplies par la version livrée (code source public, tests des déclencheurs, des empreintes et des archives).',
  'Fixer la racine de la version majeure couverte par l’attestation et le périmètre des fonctions qui enregistrent les encaissements.',
  'Décider si Kledg demande une certification (NF525 ou équivalent) par un organisme accrédité (C. consom., art. L433-4), qui remplace l’attestation.',
  'Signer, dater et remettre l’attestation à chaque utilisateur qui la demande ; Kledg n’envoie ni ne signe aucune attestation.',
]
