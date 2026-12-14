/**
 * The VAT return worksheet of a period as a PDF or a CSV file: the same
 * lines, figures, checks and sources as the page. CSV cells go through
 * lib/reports/csv-safe (formula injection, separators), amounts with a
 * decimal comma for French spreadsheets and a byte order mark so Excel
 * reads UTF-8. The file names the company, the form and the period.
 */

import { renderToStream } from '@react-pdf/renderer'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { VatReturnPDF } from '@/lib/pdf/templates/vat-return-pdf'
import { ConflictError } from '@/lib/accounting/errors'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { centsToFecAmount, formatCentsFr } from '@/lib/utils/money'
import { buildVatReturn, VatReturnQuerySchema, type VatReturnView } from './load-vat-return.service'

export const VatReturnExportQuerySchema = VatReturnQuerySchema.extend({
  format: z.enum(['pdf', 'csv'], { error: "Format d'export inconnu : pdf ou csv" }).default('pdf'),
})
export type VatReturnExportQuery = z.infer<typeof VatReturnExportQuerySchema>

const STATUS = { computed: 'Calculé', entered: 'Saisi', manual: 'À remplir', total: 'Total' } as const
const SEVERITY = { blocking: 'À corriger', warning: 'À vérifier', info: 'Information', ok: 'OK' } as const
const books = (cents: number | null) => (cents === null ? '' : centsToFecAmount(cents))

function vatReturnCsv(view: VatReturnView, companyName: string): string {
  const period = view.period
  const rows: Array<Array<string | number | null>> = [
    ['Société', companyName],
    ['Formulaire', view.formTitle],
    ['Période', period ? `${period.label}, du ${period.start} au ${period.end}` : ''],
    ['Échéance', view.deadline ? `${view.deadline.date}${view.deadline.estimated ? ' (jour indicatif)' : ''}` : ''],
    ['Chiffres fiables', view.reliable ? 'Oui' : 'Non : voir les contrôles'],
    [],
    ['Ligne', 'Case', 'Libellé', 'Base comptable', 'Taxe ou montant comptable', 'Base à déclarer (€)', 'Montant à déclarer (€)', 'Origine', 'Explication'],
    ...(view.computation?.lines ?? []).map((l) => [l.code, l.box, l.label, books(l.baseCents), books(l.amountCents), l.base, l.amount, STATUS[l.status], l.hint]),
  ]
  const acomptes = view.computation?.acomptes
  if (acomptes) {
    rows.push([], ['Acomptes de l’année suivante', 'Base (ligne 57)', acomptes.nextBaseEuros, `Juillet (${acomptes.nextInstalments.find((i) => i.month === 7)?.percent ?? 0}\u00a0%)`, acomptes.nextJulyEuros, `Décembre (${acomptes.nextInstalments.find((i) => i.month === 12)?.percent ?? 0}\u00a0%)`, acomptes.nextDecemberEuros, acomptes.nextDue ? 'Dus' : acomptes.ruleUnknown ? 'Règle des acomptes inconnue de Kledg' : acomptes.regimeEnds ? 'Régime simplifié supprimé' : acomptes.exemptionThresholdEuros === null ? 'Pas d’acompte' : `Pas d’acompte, base sous ${formatCentsFr(acomptes.exemptionThresholdEuros * 100)}`])
  }
  for (const notice of acomptes?.notices3514 ?? []) {
    rows.push([`Avis d’acompte 3514 de ${notice.monthName}`, 'Ligne 01', notice.line01, 'Ligne 02', notice.line02, 'Ligne 03 à payer', notice.line03, 'Majoration de retard', notice.latePenalty])
  }
  const annex = view.computation?.annex
  if (annex) {
    rows.push([], [annex.form === '3310-A' ? `Annexe 3310-A, taxes ${annex.year} sur les véhicules` : `CA12, taxes ${annex.year} sur les véhicules`], ['Ligne', 'Case', 'Libellé', 'Montant comptable', 'Montant à déclarer (€)', 'Explication'])
    for (const line of annex.lines) rows.push([line.line, line.box, line.label, books(line.amountCents), line.amount, line.hint])
    if (annex.notComputed.length > 0) rows.push(['Véhicules sans tarif connu, non comptés', annex.notComputed.join(', ')])
  }
  const refund = view.computation?.refund3519
  if (refund) {
    rows.push(
      [],
      [refund.simulated ? 'Demande de remboursement 3519 (simulation sur tout le crédit)' : 'Demande de remboursement 3519'],
      [`Crédit (ligne ${refund.lines.credit})`, refund.creditEuros],
      [`Case R (ligne ${refund.lines.request})`, refund.boxR],
      ['Minimum', refund.thresholdEuros],
      ['Recevable', refund.admissible ? 'Oui' : 'Non'],
      [`Crédit reporté (ligne ${refund.lines.carried})`, refund.carriedForwardEuros],
      ['Quand', refund.timing],
    )
  }
  rows.push([], ['Contrôle', 'Résultat', 'Détail'])
  for (const check of view.checks) {
    rows.push([check.title, SEVERITY[check.severity], check.detail])
    for (const item of check.items ?? []) rows.push(['', '', item])
  }
  rows.push([], ['Ce que Kledg ne peut pas savoir'])
  for (const text of view.notFromTheBooks) rows.push([text])
  rows.push([], ['Sources'])
  for (const source of view.sources) rows.push([source.label, source.url])
  return buildCsv(rows)
}

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportVatReturn(companyId: string, query: VatReturnExportQuery, now?: Date): Promise<GeneratedFile> {
  const [{ view }, company] = await Promise.all([
    buildVatReturn(companyId, query.period, now),
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
  ])
  if (view.status !== 'ready' || !view.period) throw new ConflictError('Aucune déclaration de TVA à exporter pour cette société.')
  const companyName = company?.name ?? ''
  const base = `TVA_${view.period.form}_${view.period.id}_${fileNamePart(companyName)}`
  if (query.format === 'csv') {
    return { content: `﻿${vatReturnCsv(view, companyName)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  }
  const generatedOn = calendarDayOf(todayUtc(now)) as string
  return { content: await renderPdf(<VatReturnPDF view={view} companyName={companyName} generatedOn={generatedOn} />), fileName: `${base}.pdf`, contentType: PDF_CONTENT_TYPE }
}
