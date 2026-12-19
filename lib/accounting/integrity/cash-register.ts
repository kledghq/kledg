/**
 * The obligation of the company's own cash system (the till or the software
 * where it records sales to customers without an invoice): CGI art. 286, I,
 * 3° bis and II, 2, CIBS art. L216-40 from 2027-01-01, as @kledg/law answers
 * it. Whether that system must meet the four conditions
 * (`cashRegisterSoftware`), how the company proves it (the attestation of
 * its cash-system publisher, the certificate of an accredited body), the
 * fine for not proving it (`cashRegisterSoftwareFine`, CGI art. 1770
 * duodecies) and what the publisher's attestation must hold, for the
 * company to check the one it is given (`CASH_REGISTER_ATTESTATION_MODEL`,
 * BOI-LETTRE-000242).
 *
 * Kledg is accounting software, not a cash system: it gives no attestation
 * nor certificate. Kledg does not know whether the company makes such
 * sales, so the obligation is stated as conditional. The inalterability of
 * Kledg's own books (validation, FEC, ledger archives) is another duty,
 * handled in ledger-archive.service.ts. Pure and client-safe.
 */

import { CASH_REGISTER_ATTESTATION_MODEL, cashRegisterSoftware, cashRegisterSoftwareFine, type CashRegisterCondition, type LawSource } from '@kledg/law'

/** The doctrine on cash systems (citation; @kledg/law cites the code articles). */
export const BOI_ANTI_FRAUD: LawSource = {
  label: 'BOI-TVA-DECLA-30-10-30, § 220 à 260',
  url: 'https://bofip.impots.gouv.fr/bofip/10691-PGP.html/identifiant=BOI-TVA-DECLA-30-10-30-20260325',
}

/** The article named when @kledg/law holds no version on a day (citation only, never a rule). */
const CGI_286_I_3_BIS: LawSource = { label: 'CGI, art. 286, I, 3° bis', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054337091' }

/** Names of the four conditions the law lists (labels only). */
const CONDITION_LABELS: Record<CashRegisterCondition, string> = {
  inalterability: 'Inaltérabilité',
  security: 'Sécurisation',
  conservation: 'Conservation',
  archiving: 'Archivage',
}

export interface CashRegisterConditionView {
  id: CashRegisterCondition
  label: string
}

export interface CashRegisterProof {
  certificateAccepted: boolean
  publisherAttestationAccepted: boolean
  sources: LawSource[]
}

/** What the attestation of the company's cash-system publisher must hold (BOI-LETTRE-000242, @kledg/law), for the company to check it. */
export interface PublisherAttestationCheck {
  /** Part 1, filled and signed by the publisher of the cash system: the fields to find in it. */
  publisherFields: { label: string; optional: boolean }[]
  publisherSignedBy: string
  /** Part 2, filled and signed by the company: the fields it completes. */
  companyFields: { label: string; optional: boolean }[]
  companySignedBy: string
  /** The attestation is valid only with part 2 completed and signed. */
  validOnlyWithPart2: boolean
  /** The penalty of a false attestation or of its use. */
  falseAttestationPenalty: { prisonYears: number; fineCents: number; source: LawSource }
  source: LawSource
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
      /** The four conditions the company's cash system must meet. */
      conditions: CashRegisterConditionView[]
      /** How the company proves that its cash system meets them, on `asOf`. */
      proof: CashRegisterProof
      /** What the publisher's attestation must hold, while it is accepted on `asOf`; null when only the certificate proves it. */
      attestationCheck: PublisherAttestationCheck | null
      /** From 27 June 2026, archived data are given back in the format of the administration. */
      archivedDataInAdministrationFormat: boolean
      /** The fine per cash system without the proof, the days to comply; null when @kledg/law holds none. */
      fine: { perSoftwareCents: number; complyWithinDays: number; newFineIfNotComplied: boolean; sources: LawSource[] } | null
      /** The rule of 1 January next year when the proof or the exemption changes then. */
      upcoming: (CashRegisterProof & { asOf: string; exempt: boolean }) | null
      sources: LawSource[]
    }

const recorded = (asOf: string, franchise: boolean) => cashRegisterSoftware({ asOf, salesWithoutInvoice: true, recordedBySoftware: true, franchise293B: franchise })

const fieldsOf = (part: 1 | 2) => {
  const found = CASH_REGISTER_ATTESTATION_MODEL.parts.find((p) => p.part === part)
  return { fields: (found?.fields ?? []).map((f) => ({ label: f.label, optional: f.optional === true })), signedBy: found?.signedBy ?? '' }
}

function attestationCheck(): PublisherAttestationCheck {
  const publisher = fieldsOf(1)
  const company = fieldsOf(2)
  return {
    publisherFields: publisher.fields,
    publisherSignedBy: publisher.signedBy,
    companyFields: company.fields,
    companySignedBy: company.signedBy,
    validOnlyWithPart2: CASH_REGISTER_ATTESTATION_MODEL.validOnlyWithPart2,
    falseAttestationPenalty: CASH_REGISTER_ATTESTATION_MODEL.falseAttestationPenalty,
    source: CASH_REGISTER_ATTESTATION_MODEL.source,
  }
}

/**
 * The obligation on `asOf` of the cash system of a company that records
 * sales to customers without an invoice, with its franchise en base on that
 * day. Not applicable when @kledg/law holds no version on `asOf`: the page
 * says so, nothing is assumed.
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
    conditions: liable.conditions.map((id) => ({ id, label: CONDITION_LABELS[id] })),
    proof: { certificateAccepted: liable.certificateAccepted, publisherAttestationAccepted: liable.publisherAttestationAccepted, sources: liable.sources },
    attestationCheck: liable.publisherAttestationAccepted ? attestationCheck() : null,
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
