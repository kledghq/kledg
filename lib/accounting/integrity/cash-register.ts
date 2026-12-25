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
 * handled in ledger-archive.service.ts and archive-basis.ts. Pure and client-safe.
 */

import * as Cgi1770 from '@kledg/law/Cgi_1770_duodecies'
import * as Cgi286 from '@kledg/law/Cgi_286'
import * as CibsL21640 from '@kledg/law/Cibs_l216_40'
import * as Tva from '@kledg/law/Ordonnance_2025_1247_49'
import { cents, date, integer, int, textInForce, type CDate } from '@kledg/law/valeurs'

/** An article cited, with its page on Légifrance or BOFiP. */
export interface LawSource {
  label: string
  url: string
}

export type CashRegisterCondition = 'inalterability' | 'security' | 'conservation' | 'archiving'

const CONDITION_IDS: Record<string, CashRegisterCondition> = { Inalterabilite: 'inalterability', Securisation: 'security', Conservation: 'conservation', Archivage: 'archiving' }

const sourceOf = (label: string, text: { url: string | null; source: string } | null | undefined): LawSource[] => (text ? [{ label, url: text.url ?? text.source }] : [])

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

interface CashSystemRule {
  exempt: boolean
  conditions: CashRegisterCondition[]
  certificateAccepted: boolean
  publisherAttestationAccepted: boolean
  archivedDataInAdministrationFormat: boolean
  sources: LawSource[]
}

/**
 * The obligation on `asOf` of a cash system that records sales without an
 * invoice, null when no version is held on that day.
 */
function recorded(asOf: string, franchise: boolean): CashSystemRule | null {
  const day = date(asOf)
  const r = Tva.logicielDeCaisse({
    dateAppreciationIn: day,
    operationsSansFactureIn: true,
    franchise293BIn: franchise,
    franchise293BBisIn: false,
    remboursementForfaitaireIn: false,
    exclusivementExonereesIn: false,
    discothequeOuSpectacleSurBilletIn: false,
  })
  if (r.code.tag === 'AucunCode') return null
  // The format of the archived data of CGI art. 286, I, 3° bis, whose wording stays in force after 2026 (not an output of the scope)
  const cgi = textInForce(Cgi286, day)
  const archived = cgi
    ? Cgi286.logicielDeCaisse({ dateAppreciationIn: day, operationsSansFactureIn: true, enregistreesParLogicielOuCaisseIn: true, franchise293BIn: franchise, franchise293BBisIn: false, remboursementForfaitaireIn: false, exclusivementExonereesIn: false }).restitutionAuFormatDeLAdministration
    : false
  const cgiSources = sourceOf('CGI, art. 286, I, 3° bis et II, 2', cgi?.text)
  return {
    exempt: r.dispense,
    conditions: r.conditions.map((c) => CONDITION_IDS[c.tag]!),
    certificateAccepted: r.certificatAdmis,
    publisherAttestationAccepted: r.attestationDeLEditeurAdmise && (r.code.tag !== 'CodeDesImpositionsSurLesBiensEtServices' || attestationAgainstTheFine(day)),
    archivedDataInAdministrationFormat: archived,
    sources:
      r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices'
        ? [...sourceOf('CIBS, art. L216-40', textInForce(CibsL21640, day)?.text), ...cgiSources, ...sourceOf('CGI, art. 1770 duodecies', textInForce(Cgi1770, day)?.text)]
        : cgiSources,
  }
}

// LAW-IN-KLEDG: from 2027 Ordonnance_2025_1247_49.logicielDeCaisse admits the publisher's attestation of CGI art. 286, while CGI art. 1770 duodecies (wording of 2027) spares the fine on the certificate of CIBS art. L216-40 only: Kledg takes the cautious reading and requires the certificate
/** The publisher's attestation spares the fine of CGI art. 1770 duodecies on `day`. */
function attestationAgainstTheFine(day: CDate): boolean {
  return textInForce(Cgi1770, day) !== null && Cgi1770.amende({ dateAppreciationIn: day, logicielsNonJustifiesIn: integer(0), pointDeDepartIn: day, misEnConformiteIn: true }).attestationAdmise
}

/** The fine of CGI art. 1770 duodecies for one cash system without the proof, from `asOf`; null when no version is held. */
function fineOf(asOf: string): { perSoftwareCents: number; complyWithinDays: number; newFineIfNotComplied: boolean; sources: LawSource[] } | null {
  const day = date(asOf)
  const text = textInForce(Cgi1770, day)
  if (!text) return null
  const r = Cgi1770.amende({ dateAppreciationIn: day, logicielsNonJustifiesIn: integer(1), pointDeDepartIn: day, misEnConformiteIn: false })
  return { perSoftwareCents: cents(r.amendeParLogiciel), complyWithinDays: int(r.delaiEnJours), newFineIfNotComplied: r.nouvelleAmendeEncourue, sources: sourceOf('CGI, art. 1770 duodecies', text.text) }
}

interface AttestationField { id: string; label: string; optional?: boolean }
interface AttestationPart { part: 1 | 2; filledBy: 'publisher' | 'user'; signedBy: string; fields: AttestationField[]; statement: string }

// LAW-IN-KLEDG: the model of the publisher's attestation (BOI-LETTRE-000242, doctrine) and the penalty of a false one (C. pén. art. 441-1): no Catala holds them.
/**
 * The model of the individual attestation of the publisher of a cash
 * register software (BOI-LETTRE-000242, in force from 25 March 2026,
 * doctrine): part 1 filled and signed by the publisher or integrator, part 2
 * by the user company; both shown to the administration on audit, the
 * attestation being valid only with part 2 completed and signed. A false
 * attestation, or its use, is punished by three years of prison and a fine of
 * 45 000 € (C. pén. art. 441-1). The statement is a summary of the model,
 * not its wording.
 */
const CASH_REGISTER_ATTESTATION_MODEL: {
  source: LawSource
  inForceFrom: string
  validOnlyWithPart2: boolean
  falseAttestationPenalty: { prisonYears: number; fineCents: number; source: LawSource }
  parts: AttestationPart[]
} = {
  source: { label: 'BOI-LETTRE-000242 (doctrine)', url: 'https://bofip.impots.gouv.fr/bofip/10692-PGP.html/identifiant=BOI-LETTRE-000242-20260325' },
  inForceFrom: '2026-03-25',
  validOnlyWithPart2: true,
  falseAttestationPenalty: { prisonYears: 3, fineCents: 4_500_000, source: { label: 'C. pén., art. 441-1', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006418753' } },
  parts: [
    {
      part: 1, filledBy: 'publisher', signedBy: 'Représentant légal de l’éditeur du logiciel ou système de caisse',
      statement: 'L’éditeur atteste que le logiciel ou système (ou ses fonctionnalités de caisse), dans la version désignée, satisfait aux conditions d’inaltérabilité, de sécurisation, de conservation et d’archivage des données du 3° bis du I de l’article 286 du CGI.',
      fields: [
        { id: 'signatoryName', label: 'NOM Prénom du signataire' },
        { id: 'publisherName', label: 'Raison sociale de l’éditeur' },
        { id: 'software', label: 'Nom et références du logiciel ou système de caisse' },
        { id: 'scope', label: 'Le logiciel ou système, ou ses seules fonctionnalités de caisse' },
        { id: 'marketedFrom', label: 'Date de mise sur le marché' },
        { id: 'version', label: 'Nom et références de la version' },
        { id: 'licence', label: 'Numéro de licence', optional: true },
        { id: 'majorVersionRoot', label: 'Racine de la dernière version majeure (XXX) et subdivisions des versions mineures (XXX-aaa), au sens du BOI-TVA-DECLA-30-10-30, § 340, pour la tolérance du § 380', optional: true },
        { id: 'coveredFunctions', label: 'Fonctionnalités couvertes par l’attestation' },
        { id: 'uncoveredFunctions', label: 'Fonctionnalités non couvertes', optional: true },
        { id: 'place', label: 'Fait à (ville)' },
        { id: 'date', label: 'Le (date)' },
        { id: 'signature', label: 'Signature du représentant légal de l’éditeur' },
      ],
    },
    {
      part: 2, filledBy: 'user', signedBy: 'Représentant légal de l’entreprise utilisatrice',
      statement: 'L’entreprise certifie avoir acquis ou téléchargé le logiciel ou système du volet 1 auprès du distributeur désigné, et l’utiliser depuis la date indiquée pour enregistrer les règlements de ses clients particuliers.',
      fields: [
        { id: 'signatoryName', label: 'NOM Prénom du signataire' },
        { id: 'companyName', label: 'Raison sociale de l’entreprise utilisatrice' },
        { id: 'acquiredOn', label: 'Date d’acquisition ou de téléchargement' },
        { id: 'distributor', label: 'Raison sociale du distributeur' },
        { id: 'usedSince', label: 'Date depuis laquelle le logiciel enregistre les règlements des clients particuliers' },
        { id: 'place', label: 'Fait à (ville)' },
        { id: 'date', label: 'Le (date)' },
        { id: 'signature', label: 'Signature du représentant légal' },
      ],
    },
  ],
}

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
  if (!own || !liable) return { asOf, applicable: false }
  const next = `${Number(asOf.slice(0, 4)) + 1}-01-01`
  const nextLaw = recorded(next, franchise)
  const upcoming =
    nextLaw && (nextLaw.publisherAttestationAccepted !== own.publisherAttestationAccepted || nextLaw.certificateAccepted !== own.certificateAccepted || nextLaw.exempt !== own.exempt)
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
    fine: fineOf(asOf),
    upcoming,
    sources: own.sources,
  }
}

