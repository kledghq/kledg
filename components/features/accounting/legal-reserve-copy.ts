/**
 * The legal reserve rule as the copy states it (C. com. L232-10), read from
 * `Ccom_l232_10.reserveLegale` and `Ccom_l232_10.societeSoumise` of @kledg/law: the share of the
 * profit levied, the share of the capital it stops at, and the legal forms
 * subject. Null when @kledg/law holds no version on `asOf`.
 */

import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import { date, money, textInForce } from '@kledg/law/valeurs'
import { formatBp } from '@/lib/utils/law-format'
import { bpOf } from '@/lib/law/numbers'
import { LEGAL_TYPES } from '@/lib/companies/legal-forms'
import { legalReserveApplies } from '@/lib/accounting/result-allocation/compute'

export interface LegalReserveRule {
  /** "5 %": the levy on the profit less prior losses. */
  levy: string
  /** "10 %": the share of the capital the reserve stops at. */
  cap: string
  /** The legal forms subject, "SARL, EURL, ..., SCA". */
  forms: string
  /** "Code de commerce, art. L232-10". */
  source: string
}

export function legalReserveRule(asOf: string): LegalReserveRule | null {
  if (!textInForce(Ccom_l232_10, asOf)) return null
  const r = Ccom_l232_10.reserveLegale({ dateAppreciationIn: date(asOf), societeSoumiseIn: true, beneficeIn: money(0), pertesAnterieuresIn: money(0), reserveLegaleIn: money(0), capitalSocialIn: money(0) })
  return {
    levy: formatBp(bpOf(r.fractionDuBenefice)),
    cap: formatBp(bpOf(r.fractionDuCapital)),
    forms: LEGAL_TYPES.filter((legalType) => legalReserveApplies(legalType, asOf)).join(', '),
    source: 'Code de commerce, art. L232-10',
  }
}
