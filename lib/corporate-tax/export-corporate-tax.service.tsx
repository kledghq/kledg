/**
 * The impôt sur les sociétés worksheet of a fiscal year as a PDF or a CSV
 * file: the same lines, figures, acomptes, checks and sources as the page.
 * CSV cells go through lib/reports/csv-safe (formula injection,
 * separators), amounts with a decimal comma and a byte order mark so Excel
 * reads UTF-8. A worksheet, never the official form.
 */

import { renderToStream } from '@react-pdf/renderer'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import type { GroupAccess } from '@/lib/management-fees/access'
import { CorporateTaxPDF } from '@/lib/pdf/templates/corporate-tax-pdf'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { formatBp } from '@/lib/utils/law-format'
import { centsToFecAmount } from '@/lib/utils/money'
import { acompteFormRates } from './acomptes'
import { releveRows } from './releve-rows'
import { buildCorporateTax, CorporateTaxQuerySchema, type CorporateTaxView } from './load-corporate-tax.service'
import { corporateTaxRates, socialContributionRateBp } from './rules'
import { formHeading } from '@/lib/forms/millesime'

/** A percent with its decimals (0.825 gives "0,825 %"). */
const percentFr = (percent: number) => `${percent.toLocaleString('fr-FR', { maximumFractionDigits: 4 })}\u202f%`

export const CorporateTaxExportQuerySchema = CorporateTaxQuerySchema.extend({
  format: z.enum(['pdf', 'csv'], { error: "Format d'export inconnu : pdf ou csv" }).default('pdf'),
})
export type CorporateTaxExportQuery = z.infer<typeof CorporateTaxExportQuerySchema>

const ORIGIN = { books: 'Comptes', group: 'Filiales', manual: 'Saisi', total: 'Total' } as const
const SEVERITY = { blocking: 'À corriger', warning: 'À vérifier', info: 'Information', ok: 'OK' } as const
const amount = (cents: number | null) => (cents === null ? '' : centsToFecAmount(cents))

function corporateTaxCsv(view: CorporateTaxView, companyName: string): string {
  const c = view.computation
  const fy = view.fiscalYear
  const rows: Array<Array<string | number | null>> = [
    ['Société', companyName],
    ['Exercice', fy ? `${fy.year}, du ${fy.startDate} au ${fy.endDate}` : ''],
    ['Formulaires', view.formTitle],
    ['Chiffres fiables', view.reliable ? 'Oui' : 'Non : voir les contrôles'],
    [],
    ['Ligne', 'Libellé', 'Origine', 'Montant comptable', 'Montant à déclarer (€)', 'Explication'],
    ...(c?.lines ?? []).flatMap((l) => [
      [l.formLine, l.label, ORIGIN[l.origin], amount(l.amountCents), l.euros, l.hint],
      // The box the form asks beside the line ("dont").
      ...(l.memo ? [[l.memo.formLine, l.memo.label, ORIGIN[l.origin], '', l.memo.euros, '']] : []),
    ]),
  ]
  if (c && fy) {
    // The rates of the closing day (CGI art. 219, I and 235 ter ZC), from @kledg/law
    const rates = corporateTaxRates(fy.endDate)
    rows.push(
      [],
      ['Impôt sur les sociétés', 'Base', 'Impôt'],
      [`Taux réduit de ${formatBp(rates.reducedBp)}`, amount(c.reducedRate.baseCents), amount(c.reducedRate.taxCents)],
      [`Taux normal de ${formatBp(rates.normalBp)}`, amount(c.normalRate.baseCents), amount(c.normalRate.taxCents)],
      ['Impôt sur les sociétés', '', amount(c.corporateTaxCents)],
      [`Contribution sociale de ${formatBp(socialContributionRateBp(fy.endDate))}`, amount(c.socialContribution.baseCents), amount(c.socialContribution.cents)],
      ...(c.exceptionalContribution?.liable ? [[`Contribution exceptionnelle des grandes entreprises de ${percentFr(c.exceptionalContribution.ratePercent)}`, amount(c.exceptionalContribution.baseCents), amount(c.exceptionalContribution.contributionCents)]] : []),
      ['Crédits d’impôt', '', amount(c.creditsCents)],
      ['Total de l’exercice', '', amount(c.totalCents)],
    )
  }
  if (view.form2069Rci) {
    rows.push([], [formHeading('2069-RCI-SD', view.form2069Rci, 'Réductions et crédits d’impôt'), 'Cadre', 'Montant (€)'])
    for (const row of view.form2069Rci.rows) rows.push([row.label, row.frame, row.amount])
    rows.push(['Total', '', view.form2069Rci.total])
    if (view.form2069Rci.annexRequired) rows.push(['Annexe III des dons à joindre (bénéficiaires, montants, dates, contreparties)'])
  }
  if (view.familyCredit) {
    const f = view.familyCredit
    rows.push([], ['Crédit d’impôt famille (CGI, art. 244 quater F)', 'Dépenses', 'Taux'],
      ['Garde des enfants de moins de trois ans', amount(f.childcareCents), percentFr(f.childcareRatePercent)],
      ['Services à la personne', amount(f.personalServicesCents), percentFr(f.personalServicesRatePercent)],
      ['Formation et congés familiaux', amount(f.trainingAndLeaveCents), percentFr(f.trainingAndLeaveRatePercent)],
      ['Subventions déduites', amount(f.grantsCents), ''],
      ['Crédit', '', amount(f.creditCents)])
  }
  if (view.form2069A) {
    rows.push([], [formHeading('2069-A-SD', view.form2069A, 'Crédit d’impôt recherche et innovation'), 'Libellé', 'Montant (€)', 'Origine'])
    for (const row of view.form2069A.rows) rows.push([row.line, row.label, row.amount, row.computed ? 'calculé' : 'saisi'])
  }
  if (view.foreignExpenses.rows.length > 0) {
    rows.push([], ['Dépenses payées à l’étranger (CGI, art. 238 A)', 'Montant', 'Déductible', 'Relevé de l’art. 54 quater'])
    for (const row of view.foreignExpenses.rows) rows.push([row.label, amount(row.amountCents), row.deductible ? 'oui' : 'non, réintégrée', row.onStatement ? 'oui' : 'non'])
  }
  const assetsTax = view.nonProfessionalAssets.tax
  if (assetsTax?.due) {
    rows.push([], ['Taxe sur les actifs non professionnels (CGI, art. 235 ter C)', 'Base', 'Taxe', 'À payer au plus tard le'], [`Taux de ${percentFr(assetsTax.ratePercent)}`, assetsTax.baseCents === null ? 'non saisie' : amount(assetsTax.baseCents), assetsTax.taxCents === null ? '' : amount(assetsTax.taxCents), assetsTax.filing?.paymentDeadline ?? ''])
    if (assetsTax.filing?.annexToResultReturn) rows.push(['Déclarée sur une annexe à la déclaration de résultat qui en détaille le calcul'])
  }
  if (view.balance) {
    rows.push([], ['Relevé de solde (2572-SD)', 'Échéance', view.balance.deadline?.date ?? '', view.balance.paidFrom === 'books' ? 'Acomptes versés (compte 444)' : 'Acomptes versés', amount(view.balance.paidCents), 'Solde', amount(view.balance.balanceCents)])
  }
  if (view.balance?.form) {
    rows.push([], [formHeading('2572-SD', view.balance.form, 'Lignes du relevé'), 'Libellé', 'Montant (€)'])
    for (const line of view.balance.form.lines) rows.push([line.code, line.label, line.euros])
  }
  const carryBack = view.carryBackForm
  if (carryBack) {
    rows.push([], [carryBack.millesime ? formHeading('2039-SD', carryBack.millesime, 'Report en arrière du déficit') : 'Report en arrière du déficit (2039-SD)'])
    if (carryBack.notice) rows.push([carryBack.notice])
    if (carryBack.rates) {
      rows.push(['Ligne', 'Libellé', `Taux de ${formatBp(carryBack.rates.normalBp)} (€)`, `Taux de ${formatBp(carryBack.rates.reducedBp)} (€)`])
      for (const line of carryBack.columns) rows.push([line.line, line.label, line.normal, line.reduced])
      for (const box of carryBack.boxes) rows.push([box.line, box.label, box.euros])
      if (carryBack.split === 'prorata') rows.push(['', 'Lignes 3 et 5 réparties entre les colonnes au prorata de leur bénéfice'])
    }
    rows.push(['Créance imputable sur l’impôt des exercices clos', `du ${carryBack.useFrom} au ${carryBack.refundAfter}`])
  }
  if (view.acomptes) {
    rows.push([], [`Acomptes de l’exercice ${view.acomptes.exercice.year} (2571-SD)`, 'Échéance', 'Montant', 'Explication'])
    for (const item of view.acomptes.items) {
      rows.push([`Acompte n° ${item.number}`, item.date, amount(item.amountCents), item.note])
      // The relevé 2571-SD of this acompte, line by line
      for (const line of item.releve ? releveRows(item.releve) : []) rows.push([`  ${line.code}`, line.label, amount(line.cents)])
    }
    const form = view.acomptes.form
    // The rates of the relevé of the first due day (`releveDAcompte` of the 2571 modules)
    const formRates = acompteFormRates(view.acomptes.items[0]?.legalDate ?? fy?.endDate ?? view.acomptes.exercice.startDate)
    rows.push([`Ligne A01 (${percentFr(formRates.a01Percent)})`, amount(form.normalBaseCents), amount(form.a01Cents)], [`Ligne A02 (${percentFr(formRates.a02Percent)})`, amount(form.reducedBaseCents), amount(form.a02Cents)], ['Ligne A04', '', amount(form.a04Cents)])
    if (!view.acomptes.socialContribution.exempt) rows.push([`Ligne B03, contribution sociale (${percentFr(formRates.b03Percent)} par échéance)`, amount(view.acomptes.socialContribution.baseCents), amount(view.acomptes.socialContribution.instalmentCents)])
  }
  if (view.refundClaims.length > 0) {
    rows.push([], ['Créances à demander en remboursement (2572-SD, case 14, et 2573-SD)', 'Exercice clos le', 'Créance', 'Remboursable aujourd’hui', 'Explication'])
    for (const claim of view.refundClaims) rows.push([claim.label, claim.closing, amount(claim.claimCents), amount(claim.refundableCents), claim.form ? `${claim.note} ${formHeading('2573-SD', claim.form)}\u00a0: remboursement demandé ${claim.form.refund} €.` : claim.note])
  }
  if (view.sumptuaryCents > 0) rows.push([], ['Dépenses de l’article 39, 4 soumises à l’approbation des associés (CGI, art. 223 quater)', amount(view.sumptuaryCents)])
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

export async function exportCorporateTax(companyId: string, query: CorporateTaxExportQuery, options: { now?: Date; access?: GroupAccess | null } = {}): Promise<GeneratedFile> {
  const [{ view }, company] = await Promise.all([
    buildCorporateTax(companyId, query, options),
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
  ])
  if (view.status !== 'ready' || !view.fiscalYear) throw new ConflictError('Aucun impôt sur les sociétés à exporter pour cette société.')
  const companyName = company?.name ?? ''
  const base = `IS_${view.fiscalYear.year}_${fileNamePart(companyName)}`
  if (query.format === 'csv') {
    return { content: `﻿${corporateTaxCsv(view, companyName)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  }
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return { content: await renderPdf(<CorporateTaxPDF view={view} companyName={companyName} generatedOn={generatedOn} />), fileName: `${base}.pdf`, contentType: PDF_CONTENT_TYPE }
}
