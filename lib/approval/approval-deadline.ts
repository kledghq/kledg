/**
 * Last day to approve the annual accounts of an exercice, by the article of
 * the legal form in force on the closing day: C. com. L221-7 (SNC, and SCS
 * by L222-2), L223-26 (SARL), L223-31 (EURL), L225-100 (SA), L227-9 (SAS,
 * SASU). Six months after the closing; an SAS with several associés has no
 * legal deadline (L227-9: the statuts set it). Each article is a compiled
 * module of @kledg/law (`delaiApprobation`); this file picks the module of
 * the form and converts the values. Pure and client-safe.
 */

import * as Ccom_l221_7 from '@kledg/law/Ccom_l221_7'
import * as Ccom_l223_26 from '@kledg/law/Ccom_l223_26'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l225_100 from '@kledg/law/Ccom_l225_100'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import { date, isoDate, textInForce, type CDate } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

/** Forms whose approval deadline one of these articles sets. SCS: L222-2 applies L221-7. SAS with one associé: SASU. */
export type ApprovalDeadlineForm = 'SNC' | 'SARL' | 'EURL' | 'SA' | 'SAS' | 'SASU'

export interface ApprovalDeadlineLaw {
  /** Last day to approve (yyyy-mm-dd); null for an SAS with several associés (the statuts set it). */
  deadline: string | null
  /** The delay in months after the closing; null when the article sets none. */
  monthsAfterClosing: number | null
  /** The article reserves an extension by a court decision (SA; SARL from 3 August 2014). */
  extendableByCourt: boolean
  sources: TextSource[]
}

const found = (day: string, label: string, module: Parameters<typeof textSource>[1], r: { dateLimite: CDate; moisApresLaCloture: bigint }, extendableByCourt: boolean, legal = true): ApprovalDeadlineLaw => {
  const source = textSource(label, module, day)
  return { deadline: legal ? isoDate(r.dateLimite) : null, monthsAfterClosing: legal ? Number(r.moisApresLaCloture) : null, extendableByCourt, sources: source ? [source] : [] }
}

/**
 * The approval deadline of the exercice closed on `closing`, read on that
 * day; null when @kledg/law holds no version of the article of the form.
 */
// LAW-IN-KLEDG: the article of the legal form that sets the approval deadline (C. com. L221-7, L223-26, L223-31, L225-100, L227-9)
export function approvalDeadlineLaw(form: ApprovalDeadlineForm, closing: string): ApprovalDeadlineLaw | null {
  const asOf = date(closing)
  const input = { dateAppreciationIn: asOf }
  switch (form) {
    case 'SNC':
      return textInForce(Ccom_l221_7, closing) ? found(closing, 'Code de commerce, art. L221-7, al. 1', Ccom_l221_7, Ccom_l221_7.delaiApprobation(input), false) : null
    case 'SARL': {
      if (!textInForce(Ccom_l223_26, closing)) return null
      const r = Ccom_l223_26.delaiApprobation(input)
      return found(closing, 'Code de commerce, art. L223-26, al. 1', Ccom_l223_26, r, r.prolongeableParJustice)
    }
    case 'EURL':
      return textInForce(Ccom_l223_31, closing) ? found(closing, 'Code de commerce, art. L223-31, al. 2', Ccom_l223_31, Ccom_l223_31.delaiApprobation(input), false) : null
    case 'SA':
      return textInForce(Ccom_l225_100, closing) ? found(closing, 'Code de commerce, art. L225-100, I', Ccom_l225_100, Ccom_l225_100.delaiApprobation(input), true) : null
    case 'SAS':
    case 'SASU': {
      if (!textInForce(Ccom_l227_9, closing)) return null
      const r = Ccom_l227_9.delaiApprobation({ ...input, associeUniqueIn: form === 'SASU' })
      return found(closing, 'Code de commerce, art. L227-9, al. 3', Ccom_l227_9, r, false, r.delaiLegal)
    }
  }
}
