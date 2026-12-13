/**
 * The legal reserve rule as the copy states it (C. com. L232-10), read from
 * `legalReserve` and `legalReserveRequired` of @kledg/law: the share of the
 * profit levied, the share of the capital it stops at, and the legal forms
 * subject. Null when @kledg/law holds no version on `asOf`.
 */

import { COMPANY_LEGAL_FORMS, legalReserve, legalReserveRequired } from '@kledg/law'
import { formatBp } from '@/lib/utils/law-format'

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

const BASE = 1_000_000_00

export function legalReserveRule(asOf: string): LegalReserveRule | null {
  // A profit far above the capital shows the cap; a capital far above the profit shows the levy
  const levy = legalReserve({ asOf, subject: true, profitCents: BASE, priorLossesCents: 0, legalReserveCents: 0, shareCapitalCents: BASE * 1000 })
  const cap = legalReserve({ asOf, subject: true, profitCents: BASE * 1000, priorLossesCents: 0, legalReserveCents: 0, shareCapitalCents: BASE })
  if (!levy.applicable || !cap.applicable) return null
  const forms = COMPANY_LEGAL_FORMS.filter((legalForm) => {
    const required = legalReserveRequired({ asOf, legalForm })
    return required.applicable && required.required
  })
  return {
    levy: formatBp(Math.round((levy.twentiethCents * 10000) / levy.baseCents)),
    cap: formatBp(Math.round((cap.missingToTenthCents * 10000) / BASE)),
    forms: forms.join(', '),
    source: levy.sources[0]?.label ?? '',
  }
}
