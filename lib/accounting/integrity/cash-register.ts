/**
 * The obligation of the software that records sales to customers without
 * an invoice (CGI art. 286, I, 3° bis and II, 2; CIBS art. L216-40 from
 * 2027-01-01), as @kledg/law answers it: whether the company must use a
 * software meeting the four conditions (`cashRegisterSoftware`), how this
 * is proved (certificate, publisher's attestation), the fine for not
 * proving it (`cashRegisterSoftwareFine`, CGI art. 1770 duodecies) and the
 * model of the publisher's attestation (`CASH_REGISTER_ATTESTATION_MODEL`,
 * BOI-LETTRE-000242). What Kledg does for each condition and what stays
 * for its publisher are Kledg's own statements, not law. Pure and
 * client-safe.
 */

import { CASH_REGISTER_ATTESTATION_MODEL, cashRegisterSoftware, cashRegisterSoftwareFine, type CashRegisterCondition, type LawSource } from '@kledg/law'

/** The doctrine on the four conditions (citation; @kledg/law cites the code articles). */
export const BOI_ANTI_FRAUD: LawSource = {
  label: 'BOI-TVA-DECLA-30-10-30, § 220 à 260',
  url: 'https://bofip.impots.gouv.fr/bofip/10691-PGP.html/identifiant=BOI-TVA-DECLA-30-10-30-20260325',
}

/** The article named when @kledg/law holds no version on a day (citation only, never a rule). */
const CGI_286_I_3_BIS: LawSource = { label: 'CGI, art. 286, I, 3° bis', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054337091' }

/** The model of the publisher's attestation Kledg's draft follows (@kledg/law). */
export const ATTESTATION_MODEL = CASH_REGISTER_ATTESTATION_MODEL

/** What Kledg does for each condition the law names. */
const KLEDG_MEASURES: Record<CashRegisterCondition, { label: string; kledg: string }> = {
  inalterability: {
    label: 'Inaltérabilité',
    kledg: 'Une écriture validée ne se modifie ni ne se supprime (déclencheurs de la base) ; elle se corrige par une contre-passation, qui garde la trace de l’opération initiale.',
  },
  security: {
    label: 'Sécurisation',
    kledg: 'Chaque écriture validée porte l’empreinte SHA-256 de son contenu ; chaque clôture de période et d’exercice scelle les écritures (empreinte chaînée, en ajout seul) ; la vérification recalcule les deux.',
  },
  conservation: {
    label: 'Conservation',
    kledg: 'Les écritures de chaque période close restent dans la base, consultables et exportables (FEC), pendant toute la durée de conservation ; une société qui tient des livres ne se supprime pas.',
  },
  archiving: {
    label: 'Archivage',
    kledg: 'Chaque période close s’archive une fois : FEC de la période, notice et manifeste dans un ZIP dont l’empreinte est gardée, en ajout seul ; l’archive se vérifie contre les écritures et le scellement.',
  },
}

/** What stays for the publisher of Kledg before an attestation can be given: never done by Kledg itself. */
export const PUBLISHER_TODO: readonly string[] = [
  'Désigner l’éditeur responsable (personne morale ou physique) et son représentant légal, seul habilité à signer le volet 1 de l’attestation.',
  'Vérifier, version par version, que les conditions d’inaltérabilité, de sécurisation, de conservation et d’archivage sont remplies par la version livrée (code source public, tests des déclencheurs, des empreintes et des archives).',
  'Fixer la racine de la version majeure couverte par l’attestation et le périmètre des fonctions qui enregistrent les encaissements.',
  'Décider si Kledg demande une certification (NF525 ou équivalent) par un organisme accrédité (C. consom., art. L433-4), qui remplace l’attestation.',
  'Signer, dater et remettre l’attestation à chaque utilisateur qui la demande ; Kledg n’envoie ni ne signe aucune attestation.',
]

export interface CashRegisterConditionView {
  id: CashRegisterCondition
  label: string
  kledg: string
}

export interface CashRegisterProof {
  certificateAccepted: boolean
  publisherAttestationAccepted: boolean
  sources: LawSource[]
}

export type CashRegisterStatus =
  | { asOf: string; applicable: false }
  | {
      asOf: string
      applicable: true
      /** The company is under the franchise en base on `asOf`. */
      franchise: boolean
      /** Exempted by CGI art. 286, II, 2 (franchise): nothing to prove. */
      exempt: boolean
      /** The four conditions a software recording sales without an invoice must meet, with what Kledg does. */
      conditions: CashRegisterConditionView[]
      /** How a company that records such sales proves it, on `asOf`. */
      proof: CashRegisterProof
      /** From 27 June 2026, archived data are given back in the format of the administration. */
      archivedDataInAdministrationFormat: boolean
      /** The fine per software or system without the proof, the days to comply; null when @kledg/law holds none. */
      fine: { perSoftwareCents: number; complyWithinDays: number; newFineIfNotComplied: boolean; sources: LawSource[] } | null
      /** The rule of 1 January next year when the proof or the exemption changes then. */
      upcoming: (CashRegisterProof & { asOf: string; exempt: boolean }) | null
      sources: LawSource[]
    }

const recorded = (asOf: string, franchise: boolean) => cashRegisterSoftware({ asOf, salesWithoutInvoice: true, recordedBySoftware: true, franchise293B: franchise })

/**
 * The obligation on `asOf` for a company that records in Kledg sales to
 * customers without an invoice, with its franchise en base on that day.
 * Not applicable when @kledg/law holds no version on `asOf`: the page says
 * so, nothing is assumed.
 */
export function cashRegisterStatus(input: { asOf: string; franchise: boolean }): CashRegisterStatus {
  const { asOf, franchise } = input
  const own = recorded(asOf, franchise)
  const liable = recorded(asOf, false)
  if (!own.applicable || !liable.applicable) return { asOf, applicable: false }
  const fineLaw = cashRegisterSoftwareFine({ asOf, unjustifiedSoftware: 1, from: asOf })
  const next = `${Number(asOf.slice(0, 4)) + 1}-01-01`
  const nextLaw = recorded(next, franchise)
  const upcoming =
    nextLaw.applicable && (nextLaw.publisherAttestationAccepted !== own.publisherAttestationAccepted || nextLaw.certificateAccepted !== own.certificateAccepted || nextLaw.exempt !== own.exempt)
      ? { asOf: next, exempt: nextLaw.exempt, certificateAccepted: nextLaw.certificateAccepted, publisherAttestationAccepted: nextLaw.publisherAttestationAccepted, sources: nextLaw.sources }
      : null
  return {
    asOf,
    applicable: true,
    franchise,
    exempt: own.exempt,
    conditions: liable.conditions.map((id) => ({ id, ...KLEDG_MEASURES[id] })),
    proof: { certificateAccepted: liable.certificateAccepted, publisherAttestationAccepted: liable.publisherAttestationAccepted, sources: liable.sources },
    archivedDataInAdministrationFormat: liable.archivedDataInAdministrationFormat,
    fine: fineLaw.applicable ? { perSoftwareCents: fineLaw.finePerSoftwareCents, complyWithinDays: fineLaw.complyWithinDays, newFineIfNotComplied: fineLaw.newFineIfNotComplied, sources: fineLaw.sources } : null,
    upcoming,
    sources: own.sources,
  }
}

/** The texts an archive of a period ending on `periodEnd` rests on: those @kledg/law gives that day, else the article of the code, and the doctrine. */
export function archiveLegalBasis(periodEnd: string): LawSource[] {
  const law = recorded(periodEnd, false)
  return [...(law.applicable ? law.sources : [CGI_286_I_3_BIS]), BOI_ANTI_FRAUD]
}
