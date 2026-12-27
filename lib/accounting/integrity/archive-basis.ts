/**
 * The texts an archive of Kledg's own books rests on. Kledg's books are not
 * a cash system (CGI art. 286, I, 3° bis is about the company's till, see
 * cash-register.ts): an archive of a closed period serves the accounting
 * and FEC duties. Validation makes an entry final (PCG art. 1031-3,
 * `Pcg_1031_3.caractereDefinitif`); the books and their documents are kept ten years
 * (C. com. art. L123-22, `Ccom_l123_22.conservation`) and, for tax, six
 * years on a medium that keeps them unaltered (LPF art. L102 B,
 * `Lpf_l102_b.conservation` through taxRetentionOn); the FEC is handed over at an audit (LPF art.
 * L47 A, I, `Lpf_l47_a.remiseDesFichiers`); documents not kept are fined
 * (CGI art. 1734, `Cgi_1734.amendeRefusDeCommunication`), a FEC missing or
 * not compliant too (CGI art. 1729 D, `Cgi_1729_d.amende`). Sources come from @kledg/law on the day;
 * when it holds no version then, the article is cited (citation only,
 * never a rule). PCG art. 911-4 and 912-4 are not held by @kledg/law
 * 0.45.0: validation is PCG art. 1031-3 there. Pure and client-safe.
 */

import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import * as Cgi_1729_d from '@kledg/law/Cgi_1729_d'
import * as Cgi_1734 from '@kledg/law/Cgi_1734'
import * as Lpf_l102_b from '@kledg/law/Lpf_l102_b'
import * as Lpf_l47_a from '@kledg/law/Lpf_l47_a'
import { UNIT, cents, date, integer, money, type Versioned } from '@kledg/law/valeurs'
import { pcgCitation } from '@/lib/accounting/pcg-labels'
import { taxRetentionOn } from '@/lib/accounting-procedures/law-missing'
import { textSource, versionSource, type TextSource } from '@/lib/law/text-source'

/** Citations used only when @kledg/law holds no version on the day: a version the module holds. */
const CITED = {
  retention: versionSource('C. com., art. L123-22', Ccom_l123_22.versions, 'Ccoml12322_2003_01_04'),
  taxRetention: versionSource('LPF, art. L102 B', Lpf_l102_b.versions, 'Lpfl102b2023_01_01'),
  fec: versionSource('LPF, art. L47 A, I', Lpf_l47_a.versions, 'Lpfl47a2018_10_25'),
  notKeptFine: versionSource('CGI, art. 1734', Cgi_1734.versions, 'Cgi1734_2024_01_01'),
  fecFine: versionSource('CGI, art. 1729 D', Cgi_1729_d.versions, 'Cgi1729d2017_01_01'),
}

/** The article `label` in the version of `module` in force on `day` when the rule applies (`holds`), else the citation. */
function inForce<Tag extends string>(module: Versioned<Tag>, label: string, day: string, holds: () => boolean, cited: TextSource | null): TextSource[] {
  const source = textSource(label, module, day)
  return source && holds() ? [source] : cited ? [cited] : []
}

/** The texts an archive of a period ending on `periodEnd` rests on, as @kledg/law gives them that day. */
export function archiveLegalBasis(periodEnd: string): TextSource[] {
  const asOf = periodEnd
  const taxRetention = taxRetentionOn(asOf)?.sources ?? []
  return [
    // PCG art. 1031-3 (Pcg_1031_3.caractereDefinitif): the PCG modules carry no versions, so a citation
    pcgCitation('1031-3', 129),
    ...inForce(Ccom_l123_22, 'Code de commerce, art. L123-22, al. 2', asOf, () => true, CITED.retention),
    ...(taxRetention.length ? taxRetention : CITED.taxRetention ? [CITED.taxRetention] : []),
    ...inForce(Lpf_l47_a, 'LPF, art. L47 A', asOf, () => Lpf_l47_a.remiseDesFichiers({ dateAppreciationIn: date(asOf), comptabiliteInformatiseeIn: true }).fichierDesEcrituresAuDebutDuControle, CITED.fec),
    ...inForce(Cgi_1734, 'CGI, art. 1734, premier alinéa', asOf, () => cents(Cgi_1734.amendeRefusDeCommunication({ dateAppreciationIn: date(asOf), demandesNonSatisfaitesIn: integer(1), documentsNonTenusOuDetruitsIn: true }).amende) > 0, CITED.notKeptFine),
    ...inForce(Cgi_1729_d, 'CGI, art. 1729 D', asOf, () => cents(Cgi_1729_d.amende({ dateAppreciationIn: date(asOf), manquementIn: Cgi_1729_d.Manquement.DefautDePresentation(UNIT), rectificationIn: false, droitsIn: money(0) }).amende) > 0, CITED.fecFine),
  ]
}
