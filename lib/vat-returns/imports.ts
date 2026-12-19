/**
 * Where the VAT of the imports of a period is declared (CGI art. 1695):
 * self-assessed on the CA3 (lines A4, I1 to I6 and 24, read by classify.ts
 * and compute.ts from the sub-account 44575, 44527 before) or paid at
 * customs. Since 2022-01-01 every importer identified for VAT self-assesses
 * it on its return; from 2015 to 2021 only with the option (2015, 2016) or
 * the authorisation (2017 to 2021) of art. 1695, II, which covered the
 * period from the first day of the month after the request or the decision
 * to 31 December of the third year after. Kledg holds the day of that
 * request or decision when the user enters it (Company.deadlineSettings,
 * importVatAuthorisationOn); it holds none of the conditions of the
 * authorisation (authorised economic operator, imports of the last twelve
 * months, records, solvency), so it does not judge whether the company
 * could get one (`importVatOptionEligibility` of @kledg/law is not called).
 *
 * Pure: `importVatCollection` and `importVatOptionPeriod` of @kledg/law,
 * named imports.
 */

import { importVatCollection, importVatOptionPeriod, type LawSource } from '@kledg/law'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import type { VatCheck } from './checks'

export interface ImportVatCollection {
  /** The import VAT of the period goes on the VAT return (self-assessed). */
  onVatReturn: boolean
  /** The period the option or authorisation recorded covers, null without one (or from 2022, where the law provides none). */
  option: { from: string; to: string } | null
  sources: LawSource[]
}

/**
 * Where the import VAT of the period `start` to `end` is declared, for a
 * company taxable and identified for VAT (every company Kledg prepares a
 * return for). `authorisationOn`: the day of the request of the option or
 * of the decision of authorisation of CGI art. 1695, II, null when none
 * was recorded. Null when @kledg/law holds no version of art. 1695 for
 * `end`.
 */
export function importVatCollectionOf(input: { start: string; end: string; authorisationOn: string | null }): ImportVatCollection | null {
  const period = input.authorisationOn ? importVatOptionPeriod({ asOf: input.authorisationOn, requestOrDecision: input.authorisationOn }) : null
  const option = period?.applicable ? { from: period.from, to: period.to } : null
  const covered = option !== null && option.from <= input.start && input.end <= option.to
  const law = importVatCollection({ asOf: input.end, importerTaxable: true, importerIdentified: true, optionOrAuthorisation: covered })
  if (!law.applicable) return null
  const sources = [...law.sources, ...(period?.applicable ? period.sources : [])]
  return { onVatReturn: law.onVatReturn, option, sources }
}

/**
 * The check of a period whose books hold self-assessed import VAT
 * (`importVatCents` > 0) when the law says that VAT was paid at customs
 * (before 2022, without an option or authorisation covering the period):
 * null when the self-assessment is right, or when there is none.
 */
export function importVatCheck(input: { start: string; end: string; authorisationOn: string | null; importVatCents: number }): VatCheck | null {
  if (input.importVatCents <= 0) return null
  const law = importVatCollectionOf(input)
  if (law === null || law.onVatReturn) return null
  const cited = law.sources.map((s) => s.label).join(', ')
  const option = law.option
    ? `L’autorisation enregistrée (demande ou décision du ${formatIsoDateFr(input.authorisationOn as string)}) couvre du ${formatIsoDateFr(law.option.from)} au ${formatIsoDateFr(law.option.to)}, pas cette période.`
    : 'Si la société avait l’option ou l’autorisation de l’article 1695, II, indiquez la date de sa demande ou de la décision dans les réglages des échéances : Kledg la reporte alors sur la déclaration.'
  return {
    id: 'import-vat',
    severity: 'warning',
    title: 'TVA à l’importation payée en douane sur cette période',
    detail: `Les écritures de la période portent ${formatCentsFr(input.importVatCents)} de TVA à l’importation autoliquidée (sous-compte 44575, 44527 avant). Avant le 1er janvier 2022, cette TVA se payait en douane, sauf option ou autorisation d’autoliquidation (${cited}). ${option}`,
    link: { label: 'Réglages des échéances', page: 'informations' },
  }
}
