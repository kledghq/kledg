/**
 * Draft of the publisher's individual attestation (CGI art. 286, I, 3° bis;
 * model of BOI-LETTRE-000242, volets 1 and 2): a working document, marked
 * as a draft, that is never signed nor sent by Kledg. It fills in what the
 * software knows (name, version, the functions covered and not covered) and
 * leaves blank what only the publisher's legal representative (volet 1) and
 * the user company (volet 2) can state and sign. A false attestation is an
 * offence (C. pén. art. 441-1): the draft says so, as the model does.
 * Pure and client-safe.
 */

import { BOI_ATTESTATION_MODEL, CGI_286_I_3_BIS, PUBLISHER_TODO } from './anti-fraud-law-missing'

export const DRAFT_BANNER = 'PROJET NON SIGNÉ : ce document ne vaut pas attestation. Kledg ne le signe ni ne l’envoie.'

const BLANK = '[à compléter]'

/** Functions of Kledg the attestation would cover: those that record, freeze and archive the entries. */
export const COVERED_FUNCTIONS: readonly string[] = [
  'validation et numérotation des écritures comptables, empreinte SHA-256 de chaque écriture validée',
  'correction des écritures validées par contre-passation uniquement',
  'clôture des périodes et de l’exercice, scellement chaîné du grand livre',
  'archivage des périodes closes (FEC de la période, notice, manifeste, empreinte), vérification des archives',
  'export du fichier des écritures comptables (LPF, art. A47 A-1)',
]

/** Functions left out: Kledg is an accounting software, not a till. */
export const UNCOVERED_FUNCTIONS: readonly string[] = [
  'encaissement au comptoir (ticket de caisse, grand total et total perpétuel de caisse) : Kledg n’est pas un système de caisse',
  'brouillons d’écritures et de factures, qui ne sont pas des enregistrements définitifs',
  'modules d’import dont les données proviennent d’un autre logiciel ou système de caisse',
]

export interface AttestationDraftInput {
  /** Version of the running instance (package version). */
  version: string
  /** Company that uses the software, for volet 2. */
  companyName: string
  /** Day the draft was produced (yyyy-mm-dd). */
  today: string
}

/** Root of the major version (e.g. "0" for 0.12.3), as the optional mention of the model expects. */
export function majorRoot(version: string): string {
  return version.split(/[.-]/)[0] || version
}

/** The draft, as plain text (CRLF line ends). */
export function attestationDraft(input: AttestationDraftInput): string {
  const root = majorRoot(input.version)
  const lines = [
    DRAFT_BANNER,
    `Modèle : ${BOI_ATTESTATION_MODEL.label}. Base légale : ${CGI_286_I_3_BIS.label}. Projet produit le ${input.today}.`,
    '',
    'Volet 1 : partie à remplir par l’éditeur du logiciel',
    '',
    `Je soussigné, ${BLANK} (nom et prénom), représentant légal de la société ${BLANK} (raison sociale), éditeur du logiciel Kledg (logiciel de comptabilité libre), atteste que les fonctionnalités d’enregistrement de ce logiciel, mises sur le marché à compter du ${BLANK}, dans sa version n° ${input.version}, satisfont aux conditions d’inaltérabilité, de sécurisation, de conservation et d’archivage des données en vue du contrôle de l’administration fiscale, prévues au 3° bis du I de l’article 286 du code général des impôts.`,
    '',
    `[Mention facultative] J’atteste que la dernière version majeure de ce logiciel est identifiée avec la racine suivante : ${root} et que les versions mineures développées ultérieurement à cette version majeure sont ou seront identifiées par les subdivisions suivantes de cette racine : ${root}.x. Je m’engage à ce que ces subdivisions ne soient utilisées que pour l’identification des versions mineures ultérieures, à l’exclusion de toute version majeure.`,
    '',
    'Le périmètre couvert par cette attestation concerne les fonctionnalités suivantes :',
    ...COVERED_FUNCTIONS.map((f) => `- ${f}`),
    '',
    'Les fonctionnalités suivantes ne sont pas couvertes par cette attestation :',
    ...UNCOVERED_FUNCTIONS.map((f) => `- ${f}`),
    '',
    `Fait à ${BLANK}, le ${BLANK}.`,
    `Signature du représentant légal de l’éditeur : ${BLANK}`,
    '',
    'Rappel : l’établissement d’une fausse attestation est un délit puni de trois ans d’emprisonnement et de 45 000 € d’amende (C. pén., art. 441-1) ; l’usage d’une fausse attestation est puni des mêmes peines.',
    '',
    'Volet 2 : partie à remplir par l’entreprise qui utilise le logiciel',
    '',
    `Je soussigné, ${BLANK} (nom et prénom), représentant légal de la société ${input.companyName}, certifie avoir acquis ou téléchargé le ${BLANK}, auprès de ${BLANK}, le logiciel mentionné au volet 1 de cette attestation. J’atteste utiliser ce logiciel pour enregistrer les règlements de mes clients particuliers, conformément à la réglementation fiscale en vigueur, depuis le ${BLANK}.`,
    '',
    `Fait à ${BLANK}, le ${BLANK}.`,
    `Signature du représentant légal : ${BLANK}`,
    '',
    'Rappel : l’établissement d’une fausse attestation est un délit puni de trois ans d’emprisonnement et de 45 000 € d’amende (C. pén., art. 441-1).',
    '',
    'Ce qui reste à faire par l’éditeur avant toute attestation',
    ...PUBLISHER_TODO.map((t) => `- ${t}`),
    '',
  ]
  return lines.join('\r\n')
}
