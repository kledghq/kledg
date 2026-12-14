/**
 * What the tax audit page (docs/controle-fiscal.md) needs and @kledg/law
 * (0.24.0) does not give: where invoices may be stored (LPF L102 C), the
 * proof of origin and integrity of invoices (LPF L102 B bis), the
 * documentation of a computerised accounting (LPF L13, IV), the right of
 * communication and its fine (LPF L81, L85, CGI 1734). Each rule is a
 * function or constant shaped like the law function expected from
 * kledghq/law, with a LAW-MISSING note. Pure and client-safe.
 *
 * Texts read in the local LEGI extract of DILA (in force on 2026-12-14).
 */

import type { LawSource } from '@kledg/law'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): LawSource => ({ label, url: `${ARTICLE}${id}` })

export const TAX_AUDIT_SOURCES = {
  LPF_L102_C: article('LPF, art. L102 C', 'LEGIARTI000033815236'),
  LPF_L102_B_BIS: article('LPF, art. L102 B bis', 'LEGIARTI000054566884'),
  LPF_L13_IV: article('LPF, art. L13, IV', 'LEGIARTI000048838925'),
  LPF_L47_A: article('LPF, art. L47 A', 'LEGIARTI000037526053'),
  LPF_L81: article('LPF, art. L81', 'LEGIARTI000054337043'),
  LPF_L85: article('LPF, art. L85', 'LEGIARTI000030059624'),
  CGI_1734: article('CGI, art. 1734', 'LEGIARTI000048651374'),
  CGI_111: article('CGI, art. 111', 'LEGIARTI000043662702'),
  CGI_117: article('CGI, art. 117', 'LEGIARTI000006307263'),
  CGI_1759: article('CGI, art. 1759', 'LEGIARTI000035225961'),
  C_COM_L123_24: article('C. com., art. L123-24', 'LEGIARTI000006219343'),
} as const satisfies Record<string, LawSource>

/**
 * LPF L102 C, al. 1 and 2: invoices are stored in France, or, when stored
 * electronically, in another member state of the EU or in a state bound to
 * France by a convention of mutual assistance and of immediate online
 * access to the data; a storage outside France is declared to the
 * administration, as is any change of the place (with the return of
 * results, 2065 cadre "lieu de conservation"). Kledg's storage is always
 * electronic with online access; outside the EU, whether a convention
 * exists is for the company to check.
 */
// LAW-MISSING: the places invoices may be stored and the declaration of a place outside France (LPF art. L102 C, LEGIARTI000033815236; expected from kledghq/law as "invoiceStoragePlace"): provisional, France or an EU member state (electronic storage with online access) allowed, declaration when not France, other states to check
export function invoiceStoragePlaceRule(input: { country: string; electronic: boolean; euMember: boolean }): { allowed: boolean | null; declarationRequired: boolean; sources: LawSource[] } {
  const sources = [TAX_AUDIT_SOURCES.LPF_L102_C]
  if (input.country === 'FR') return { allowed: true, declarationRequired: false, sources }
  if (!input.electronic) return { allowed: false, declarationRequired: true, sources }
  return { allowed: input.euMember ? true : null, declarationRequired: true, sources }
}

/**
 * LPF L102 B bis (from 2027-01-01): invoices are kept in conditions that
 * guarantee the authenticity of their origin, the integrity of their
 * content and their legibility, until the end of the retention period
 * (by a reliable audit trail, an advanced electronic signature or the
 * e-invoice format of CGI 289 bis).
 */
// LAW-MISSING: the proof of origin and integrity of invoices kept (LPF art. L102 B bis, LEGIARTI000054566884, from 2027-01-01; expected from kledghq/law as "invoiceIntegrityRequired"): provisional, required from 2027-01-01
export function invoiceIntegrityRequired(input: { asOf: string }): { required: boolean; from: string; sources: LawSource[] } {
  return { required: input.asOf >= '2027-01-01', from: '2027-01-01', sources: [TAX_AUDIT_SOURCES.LPF_L102_B_BIS] }
}

/**
 * LPF L13, IV: the audit of an accounting kept with computerised systems
 * covers the data and processing that form the results and the returns,
 * and "la documentation relative aux analyses, à la programmation et à
 * l'exécution des traitements", presented at the audit (L47 A).
 */
// LAW-MISSING: the documentation of the computerised processing of the accounts (LPF art. L13, IV, LEGIARTI000048838925, LEGIARTI000054567375 from 2027; expected from kledghq/law as "computerisedProcessingDocumentation"): provisional, required for every computerised accounting, presented at the audit
export function computerisedProcessingDocumentation(input: { computerised: boolean }): { required: boolean; contents: Array<'analysis' | 'programming' | 'execution'>; sources: LawSource[] } {
  return { required: input.computerised, contents: ['analysis', 'programming', 'execution'], sources: [TAX_AUDIT_SOURCES.LPF_L13_IV, TAX_AUDIT_SOURCES.LPF_L47_A] }
}

/**
 * CGI 1734, al. 1: refusing the communication of the documents the
 * administration asks under its right of communication (LPF L81, L85), or
 * any behaviour obstructing it, costs a fine of 10 000 € for each request
 * not or partly answered; the same fine applies to documents not kept or
 * destroyed before the end of the retention period.
 */
// LAW-MISSING: the fine for refusing the right of communication or destroying documents (CGI art. 1734, al. 1, LEGIARTI000048651374; expected from kledghq/law as "communicationRefusalFine"): provisional, 10 000 €
export function communicationRefusalFine(): { fineCents: number; sources: LawSource[] } {
  return { fineCents: 1_000_000, sources: [TAX_AUDIT_SOURCES.CGI_1734, TAX_AUDIT_SOURCES.LPF_L81, TAX_AUDIT_SOURCES.LPF_L85] }
}

/**
 * CGI 111, a: are considered distributed income "sauf preuve contraire, les
 * sommes mises à la disposition des associés directement ou par personnes
 * ou sociétés interposées à titre d'avances, de prêts ou d'acomptes". At an
 * audit, the beneficiaries of distributions beyond those declared are
 * named within thirty days of the request (CGI 117), on pain of a fine of
 * 100 % of the sums (CGI 1759).
 */
// LAW-MISSING: an associé's debit current account presumed distributed, and the 30 days and 100 % fine of the request to name beneficiaries (CGI art. 111, a; 117; 1759; expected from kledghq/law as "partnerAdvancePresumedDistributed"): provisional, presumed distributed, 30 days, 100 %
export function partnerAdvancePresumedDistributed(input: { debitCents: number }): { presumedDistributed: boolean; answerDays: number; fineRateBp: number; sources: LawSource[] } {
  return { presumedDistributed: input.debitCents > 0, answerDays: 30, fineRateBp: 10_000, sources: [TAX_AUDIT_SOURCES.CGI_111, TAX_AUDIT_SOURCES.CGI_117, TAX_AUDIT_SOURCES.CGI_1759] }
}

/**
 * C. com. L123-24: "Tout commerçant est tenu de se faire ouvrir un compte
 * dans un établissement de crédit ou dans un bureau de chèques postaux."
 */
// LAW-MISSING: every commerçant (a commercial company) holds a bank account (C. com. art. L123-24, LEGIARTI000006219343; expected from kledghq/law as "bankAccountRequired"): provisional, required for a commercial company
export function bankAccountRequired(input: { commercial: boolean }): { required: boolean; sources: LawSource[] } {
  return { required: input.commercial, sources: [TAX_AUDIT_SOURCES.C_COM_L123_24] }
}
