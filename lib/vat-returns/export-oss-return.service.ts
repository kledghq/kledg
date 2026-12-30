/**
 * The one-stop shop (OSS) return of a quarter as a CSV file
 * (oss-return.service.ts): what the user types on the "Guichet unique"
 * of the espace professionnel of impots.gouv.fr. Kledg never files. The
 * return asks, per member state of consumption, the taxable amount and the
 * VAT by rate, goods (distance sales) and services apart, then the
 * corrections of earlier quarters per member state and quarter
 * (Directive 2006/112/CE art. 369g; CGI art. 298 sexdecies G), due and paid
 * by the day `ossReturnDueDate` of @kledg/law gives (ossQuarterOf).
 *
 * CSV cells go through lib/reports/csv-safe; amounts with a decimal comma
 * for French spreadsheets, rates in percent, member states by their ISO
 * code (the code the portal lists) and French name; a byte order mark so
 * Excel reads UTF-8.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import type { GeneratedFile } from '@/lib/api/download'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { centsToFecAmount } from '@/lib/utils/money'
import { loadOssReturn, OssReturnQuerySchema, type OssReturn } from './oss-return.service'

export const OssReturnExportQuerySchema = OssReturnQuerySchema
export type OssReturnExportQuery = z.infer<typeof OssReturnExportQuerySchema>

const COUNTRY_NAMES = new Intl.DisplayNames(['fr'], { type: 'region' })
const countryName = (code: string) => COUNTRY_NAMES.of(code) ?? code
/** A rate in basis points as the portal lists it, in percent with a decimal comma: 2000 gives "20", 550 "5,5". */
const percent = (rateBp: number) => (rateBp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2, useGrouping: false })
const amount = (cents: number) => centsToFecAmount(cents)
const quarterLabel = (key: string) => `${key.slice(6) === '1' ? '1er' : `${key.slice(6)}e`} trimestre ${key.slice(0, 4)}`

/** The CSV of a loaded return (pure). */
export function ossReturnCsv(oss: OssReturn, companyName: string): string {
  const rows: Array<Array<string | number | null>> = [
    ['Société', companyName],
    ['Déclaration', `Guichet unique OSS (régime de l’Union), ${quarterLabel(oss.period)}, du ${oss.start} au ${oss.end}`],
    ...(oss.paymentDueDate === oss.dueDate ? [['Échéance (dépôt et paiement)', oss.dueDate]] : [['Échéance (dépôt)', oss.dueDate], ['Échéance (paiement)', oss.paymentDueDate]]),
    ['Factures comptées', oss.invoices],
    ['Paiements sans facture comptés', oss.payments],
    ['Pièces en attente, non comptées', oss.waiting.length],
    [],
    ['Fournitures du trimestre'],
    ['Code État membre', 'État membre de consommation', 'Nature', 'Taux (%)', 'Base imposable (€)', 'TVA (€)'],
    ...oss.rows.map((r) => [r.country, countryName(r.country), r.nature === 'GOODS' ? 'Biens (ventes à distance)' : 'Services', percent(r.rateBp), amount(r.baseCents), amount(r.vatCents)]),
  ]
  if (oss.corrections.length > 0) {
    rows.push([], ['Corrections des trimestres précédents'], ['Code État membre', 'État membre de consommation', 'Trimestre corrigé', 'TVA (€)', 'Dernier jour pour corriger'])
    for (const c of oss.corrections) rows.push([c.country, countryName(c.country), c.period ? `${c.period}${c.byAmendment ? ' (à corriger en modifiant sa déclaration, hors total)' : ''}` : 'À préciser (vente d’origine inconnue)', amount(c.vatCents), c.lastDay ?? ''])
  }
  rows.push([], ['Totaux par État membre'], ['Code État membre', 'État membre de consommation', 'Base imposable (€)', 'TVA du trimestre (€)', 'Corrections (€)', 'Solde (€)'])
  for (const c of oss.countries) rows.push([c.country, countryName(c.country), amount(c.baseCents), amount(c.vatCents), amount(c.correctionVatCents), amount(c.balanceVatCents)])
  rows.push([], ['À payer (€)', amount(oss.amountDueCents)], ['Remboursé par les États au solde négatif (€)', amount(oss.refundedCents)], ['Compte 44579 du trimestre, écritures validées (€)', amount(oss.ledgerVatCents)])
  for (const w of oss.waiting) rows.push(['En attente', w.number ?? '', w.issueDate, w.country, w.reason === 'draft' ? 'Écriture en brouillon' : 'Facture non comptabilisée'])
  return buildCsv(rows)
}

export async function exportOssReturn(companyId: string, query: OssReturnExportQuery): Promise<GeneratedFile> {
  const [oss, company] = await Promise.all([loadOssReturn(companyId, query), prisma.company.findUnique({ where: { id: companyId }, select: { name: true } })])
  const companyName = company?.name ?? ''
  return { content: `﻿${ossReturnCsv(oss, companyName)}`, fileName: `TVA_OSS_${oss.period}_${fileNamePart(companyName)}.csv`, contentType: 'text/csv; charset=utf-8' }
}
