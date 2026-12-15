/**
 * What the tax audit page (docs/controle-fiscal.md) needs and @kledg/law
 * (0.26.0) does not give: the presumption that an associé's debit current
 * account is distributed (CGI 111, a), with a LAW-MISSING note; the answer
 * days and the fine come from excessDistributionBeneficiaries and
 * undisclosedBeneficiaryFine of @kledg/law. The articles the copy cites
 * are below. Pure and client-safe.
 *
 * The storage place (LPF L102 C), the integrity of invoices (L102 B bis),
 * the FEC at an audit (L47 A, L47 AA, CGI 1729 D), the documentation of
 * the processing (L13, IV) and the fine of CGI 1734 come from @kledg/law
 * (storage-place.ts, audit-rules.ts).
 *
 * Texts read in the local LEGI extract of DILA (in force on 2026-12-14).
 */

import { excessDistributionBeneficiaries, undisclosedBeneficiaryFine, type LawSource } from '@kledg/law'
import { isoDaysBetween } from '@/lib/utils/date'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): LawSource => ({ label, url: `${ARTICLE}${id}` })

export const TAX_AUDIT_SOURCES = {
  LPF_L102_B_BIS: article('LPF, art. L102 B bis', 'LEGIARTI000054566884'),
  LPF_L13_IV: article('LPF, art. L13, IV', 'LEGIARTI000048838925'),
  LPF_L47_A: article('LPF, art. L47 A', 'LEGIARTI000037526053'),
  LPF_L81: article('LPF, art. L81', 'LEGIARTI000054337043'),
  LPF_L85: article('LPF, art. L85', 'LEGIARTI000030059624'),
  CGI_111: article('CGI, art. 111', 'LEGIARTI000043662702'),
} as const satisfies Record<string, LawSource>

/**
 * CGI 111, a: are considered distributed income "sauf preuve contraire, les
 * sommes mises à la disposition des associés directement ou par personnes
 * ou sociétés interposées à titre d'avances, de prêts ou d'acomptes". At an
 * audit, the beneficiaries of distributions beyond those declared are
 * named within the days of excessDistributionBeneficiaries (CGI 117), on
 * pain of the fine of undisclosedBeneficiaryFine (CGI 1759).
 */
// LAW-MISSING: an associé's debit current account presumed distributed (CGI art. 111, a; expected from kledghq/law as "partnerAdvancePresumedDistributed"): provisional, presumed distributed; the answer days and the fine come from excessDistributionBeneficiaries and undisclosedBeneficiaryFine.
export function partnerAdvancePresumedDistributed(input: { asOf: string; debitCents: number }): { presumedDistributed: boolean; answerDays: number; fineRateBp: number; sources: LawSource[] } {
  const answer = excessDistributionBeneficiaries({ asOf: input.asOf, requestReceived: input.asOf, answeredOn: input.asOf, refused: false, unnamedCents: 0, declaredSpontaneously: false })
  const fine = undisclosedBeneficiaryFine({ asOf: input.asOf, sumsCents: input.debitCents, declaredSpontaneously: false })
  if (!answer.applicable || !fine.applicable) throw new Error(`Kledg ne connaît pas les articles 117 et 1759 du CGI en vigueur le ${input.asOf} : @kledg/law n’en tient pas de version à cette date.`)
  return {
    presumedDistributed: input.debitCents > 0,
    answerDays: isoDaysBetween(input.asOf, answer.deadline),
    fineRateBp: Math.round(fine.ratePercent * 100),
    sources: [TAX_AUDIT_SOURCES.CGI_111, ...answer.sources],
  }
}
