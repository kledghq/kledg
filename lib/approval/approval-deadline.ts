/**
 * Last day to approve the annual accounts of an exercice, by the article of
 * the legal form in force on the closing day: C. com. L221-7 (SNC, and SCS
 * by L222-2), L223-26 (SARL), L223-31 (EURL), L225-100 (SA), L227-9 (SAS,
 * SASU). Six months after the closing; an SAS with several associés has no
 * legal deadline (L227-9: the statuts set it). Each article is a compiled
 * module of @kledg/law; `Ccom_l227_9.approbationSelonLaForme` picks the
 * article of the form. Pure and client-safe.
 */

import * as Ccom_l221_7 from '@kledg/law/Ccom_l221_7'
import * as Ccom_l223_26 from '@kledg/law/Ccom_l223_26'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l225_100 from '@kledg/law/Ccom_l225_100'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import { date, isoDate, UNIT } from '@kledg/law/valeurs'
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

/** The legal form of `Ccom_l232_10.FormeSociale` each form stands for. */
export const APPROVAL_FORME: Record<ApprovalDeadlineForm, () => Ccom_l232_10.FormeSociale> = {
  SNC: () => Ccom_l232_10.FormeSociale.SocieteEnNomCollectif(UNIT),
  SARL: () => Ccom_l232_10.FormeSociale.SocieteAResponsabiliteLimitee(UNIT),
  EURL: () => Ccom_l232_10.FormeSociale.EntrepriseUnipersonnelleAResponsabiliteLimitee(UNIT),
  SA: () => Ccom_l232_10.FormeSociale.SocieteAnonyme(UNIT),
  SAS: () => Ccom_l232_10.FormeSociale.SocieteParActionsSimplifiee(UNIT),
  SASU: () => Ccom_l232_10.FormeSociale.SocieteParActionsSimplifieeUnipersonnelle(UNIT),
}

/** The citation of each article `Ccom_l227_9.approbationSelonLaForme` names. */
const CITED: Record<Exclude<Ccom_l227_9.ArticleDApprobation['tag'], 'AucunArticle'>, readonly [string, Parameters<typeof textSource>[1]]> = {
  ArticleL221_7: ['Code de commerce, art. L221-7, al. 1', Ccom_l221_7],
  ArticleL223_26: ['Code de commerce, art. L223-26, al. 1', Ccom_l223_26],
  ArticleL223_31: ['Code de commerce, art. L223-31, al. 2', Ccom_l223_31],
  ArticleL225_100: ['Code de commerce, art. L225-100, I', Ccom_l225_100],
  ArticleL227_9: ['Code de commerce, art. L227-9, al. 3', Ccom_l227_9],
}

/**
 * The approval deadline of the exercice closed on `closing`, read on that
 * day (`Ccom_l227_9.approbationSelonLaForme`); null when @kledg/law holds no
 * version of the article of the form.
 */
export function approvalDeadlineLaw(form: ApprovalDeadlineForm, closing: string): ApprovalDeadlineLaw | null {
  const r = Ccom_l227_9.approbationSelonLaForme({ dateAppreciationIn: date(closing), formeIn: APPROVAL_FORME[form](), associeUniqueIn: form === 'SASU' || form === 'EURL' })
  if (!r.applicable || r.article.tag === 'AucunArticle') return null
  const [label, module] = CITED[r.article.tag]
  const source = textSource(label, module, closing)
  return {
    deadline: r.delaiLegal ? isoDate(r.dateLimite) : null,
    monthsAfterClosing: r.delaiLegal ? Number(r.moisApresLaCloture) : null,
    extendableByCourt: r.prolongeableParJustice,
    sources: source ? [source] : [],
  }
}
