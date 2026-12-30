/**
 * What the tax audit page (docs/controle-fiscal.md) reads of the
 * presumption that an associé's debit current account is distributed (CGI
 * 111, a, `Cgi_111.avancesAuxAssocies`), with the answer days and the fine
 * of CGI 117 and 1759 (`Cgi_117.excedentDeDistribution`, `Cgi_1759.amende`),
 * all from @kledg/law. The articles the copy cites are below. Pure and
 * client-safe.
 *
 * The storage place (LPF L102 C), the integrity of invoices (L102 B bis),
 * the FEC at an audit (L47 A, L47 AA, CGI 1729 D), the documentation of
 * the processing (L13, IV) and the fine of CGI 1734 come from @kledg/law
 * (storage-place.ts, audit-rules.ts).
 *
 * Texts read in the local LEGI extract of DILA (in force on 2026-12-14).
 */

import * as Cgi111 from '@kledg/law/Cgi_111'
import * as Cgi117 from '@kledg/law/Cgi_117'
import * as Cgi1759 from '@kledg/law/Cgi_1759'
import { date, isoDate, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { isoDaysBetween } from '@/lib/utils/date'
import type { TextSource } from '@/lib/law/text-source'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): TextSource => ({ label, url: `${ARTICLE}${id}` })

export const TAX_AUDIT_SOURCES = {
  LPF_L102_B_BIS: article('LPF, art. L102 B bis', 'LEGIARTI000054566884'),
  LPF_L13_IV: article('LPF, art. L13, IV', 'LEGIARTI000048838925'),
  LPF_L47_A: article('LPF, art. L47 A', 'LEGIARTI000037526053'),
  LPF_L81: article('LPF, art. L81', 'LEGIARTI000054337043'),
  LPF_L85: article('LPF, art. L85', 'LEGIARTI000030059624'),
  CGI_111: article('CGI, art. 111', 'LEGIARTI000043662702'),
} as const satisfies Record<string, TextSource>

/**
 * CGI 111, a: are considered distributed income "sauf preuve contraire, les
 * sommes mises à la disposition des associés directement ou par personnes
 * ou sociétés interposées à titre d'avances, de prêts ou d'acomptes". At an
 * audit, the beneficiaries of distributions beyond those declared are
 * named within the days of CGI 117 (`Cgi_117.excedentDeDistribution`), on
 * pain of the fine of CGI 1759 (`Cgi_1759.amende`).
 */
export function partnerAdvancePresumedDistributed(input: { asOf: string; debitCents: number }): { presumedDistributed: boolean; answerDays: number; fineRateBp: number; sources: TextSource[] } {
  const url111 = textInForce(Cgi111, input.asOf)?.text?.url
  const url117 = textInForce(Cgi117, input.asOf)?.text?.url
  const url1759 = textInForce(Cgi1759, input.asOf)?.text?.url
  if (!url111 || !url117 || !url1759) throw new Error(`Kledg ne connaît pas les articles 111, 117 et 1759 du CGI en vigueur le ${input.asOf} : @kledg/law n’en tient pas de version à cette date.`)
  if (input.debitCents < 0) throw new RangeError(`debitCents must be zero or more, got ${input.debitCents}`)
  const day = date(input.asOf)
  const advances = Cgi111.avancesAuxAssocies({ dateAppreciationIn: day, sommesIn: money(input.debitCents), preuveContraireIn: false })
  const answer = Cgi117.excedentDeDistribution({ dateAppreciationIn: day, receptionDeLInvitationIn: day, dateDeReponseIn: day, refusIn: false, sommesNonDesigneesIn: money(0), declareesSpontanementIn: false })
  const fine = Cgi1759.amende({ dateAppreciationIn: day, sommesIn: money(input.debitCents), declareesSpontanementIn: false })
  return {
    presumedDistributed: advances.presumeesDistribuees,
    answerDays: isoDaysBetween(input.asOf, isoDate(answer.dateLimite)),
    fineRateBp: Math.round(percentOf(fine.taux) * 100),
    sources: [{ label: 'CGI, art. 111', url: url111 }, { label: 'CGI, art. 117', url: url117 }, { label: 'CGI, art. 1759', url: url1759 }],
  }
}
