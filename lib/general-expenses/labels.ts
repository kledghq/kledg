/** French labels of the relevé des frais généraux, shared by the page and the PDF worksheet. Client-safe. */

import type { CategoryOrigin, StatementStatus } from './rules'

export const STATUS_TEXT: Record<StatementStatus, string> = {
  required: 'Relevé dû : au moins une catégorie dépasse son seuil.',
  'not-required': 'Relevé non dû : aucune catégorie ne dépasse son seuil.',
  'to-check': 'Relevé à vérifier : les écritures et la paie de Kledg ne suffisent pas à conclure.',
  'not-held': 'Kledg ne connaît pas les seuils en vigueur à cette clôture.',
}

export const ORIGIN_TEXT: Record<CategoryOrigin, string> = {
  payslips: 'bulletins de paie',
  books: 'comptes',
  entered: 'saisi',
  'not-entered': 'non saisi',
}
