/**
 * The texts an archive of Kledg's own books rests on. Kledg's books are not
 * a cash system (CGI art. 286, I, 3° bis is about the company's till, see
 * cash-register.ts): an archive of a closed period serves the accounting
 * and FEC duties. Validation makes an entry final (PCG art. 1031-3,
 * `Pcg_1031_3.caractereDefinitif`); the books and their documents are kept ten years
 * (C. com. art. L123-22, `accountingRecordsRetention`) and, for tax, six
 * years on a medium that keeps them unaltered (LPF art. L102 B,
 * `taxRecordsRetention`); the FEC is handed over at an audit (LPF art.
 * L47 A, I, `fecAtAuditStart`); documents not kept are fined (CGI art.
 * 1734, `communicationRefusalFine`), a FEC missing or not compliant too
 * (CGI art. 1729 D, `fecFine`). Sources come from @kledg/law on the day;
 * when it holds no version then, the article is cited (citation only,
 * never a rule). PCG art. 911-4 and 912-4 are not held by @kledg/law
 * 0.45.0: validation is PCG art. 1031-3 there. Pure and client-safe.
 */

import { accountingRecordsRetention, communicationRefusalFine, fecAtAuditStart, fecFine, taxRecordsRetention, type LawSource } from '@kledg/law'
import { pcgCitation } from '@/lib/accounting/pcg-labels'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

/** Citations used only when @kledg/law holds no version on the day. */
const CITED = {
  retention: { label: 'C. com., art. L123-22', url: `${LEGIFRANCE}LEGIARTI000006219327` },
  taxRetention: { label: 'LPF, art. L102 B', url: `${LEGIFRANCE}LEGIARTI000046869194` },
  fec: { label: 'LPF, art. L47 A, I', url: `${LEGIFRANCE}LEGIARTI000037526053` },
  notKeptFine: { label: 'CGI, art. 1734', url: `${LEGIFRANCE}LEGIARTI000048651374` },
  fecFine: { label: 'CGI, art. 1729 D', url: `${LEGIFRANCE}LEGIARTI000033815103` },
} satisfies Record<string, LawSource>

const or = (law: { applicable: boolean; sources?: LawSource[] }, cited: LawSource): LawSource[] => (law.applicable && law.sources?.length ? law.sources : [cited])

/** The texts an archive of a period ending on `periodEnd` rests on, as @kledg/law gives them that day. */
export function archiveLegalBasis(periodEnd: string): LawSource[] {
  const asOf = periodEnd
  return [
    // PCG art. 1031-3 (Pcg_1031_3.caractereDefinitif): the PCG modules carry no versions, so a citation
    pcgCitation('1031-3', 129),
    ...or(accountingRecordsRetention({ asOf }), CITED.retention),
    ...or(taxRecordsRetention({ asOf }), CITED.taxRetention),
    ...or(fecAtAuditStart({ asOf, computerisedAccounts: true }), CITED.fec),
    ...or(communicationRefusalFine({ asOf, unansweredRequests: 1, documentsNotKept: true }), CITED.notKeptFine),
    ...or(fecFine({ asOf, failure: 'presentation', reassessment: false, dutiesCents: 0 }), CITED.fecFine),
  ]
}
