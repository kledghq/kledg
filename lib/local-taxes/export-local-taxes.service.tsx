/**
 * The local taxes of a year as a PDF or a CSV file: the same CFE schedule,
 * CVAE computation, plafonnement estimate, deadlines with their status and
 * sources as the page. CSV cells go through lib/reports/csv-safe (formula
 * injection, separators), amounts with a decimal comma and a byte order
 * mark so Excel reads UTF-8. A worksheet, never an official form.
 */

import { renderToStream } from '@react-pdf/renderer'
import { z } from 'zod'
import * as Cgi1586ter from '@kledg/law/Cgi_1586_ter'
import * as Cvae1329ac2025 from '@kledg/law/Cvae1329ac_2025_releve'
import * as Cvae1329ac2026 from '@kledg/law/Cvae1329ac_2026_releve'
import { cents, date, money, textInForce } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { LocalTaxesPDF } from '@/lib/pdf/templates/local-taxes-pdf'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { centsToFecAmount, formatCentsFr } from '@/lib/utils/money'
import { formatEuros, formatLawDay } from '@/lib/utils/law-format'
import { cfePaymentLabels } from './cfe'
import { cvaeAbolishedFrom, cvaeFirstCoveredYear, cvaeFormNotHeldNotice } from './cvae'
import { cvaeFormLineLabel, type CvaeForm } from './cvae-form-lines'
import { formHeading, millesimeWarning } from '@/lib/forms/millesime'
import { loadLocalTaxes, LocalTaxesQuerySchema, type LocalTaxesView } from './load-local-taxes.service'

export const LocalTaxesExportQuerySchema = LocalTaxesQuerySchema.extend({
  format: z.enum(['pdf', 'csv'], { error: 'Format d’export inconnu : pdf ou csv' }).default('pdf'),
})
export type LocalTaxesExportQuery = z.infer<typeof LocalTaxesExportQuerySchema>

/** The dispense printed on the relevé 1329-AC of `year` (line 19, seuilDispense of the Cvae1329ac modules). */
function dispenseText(year: number): string {
  // LAW-IN-KLEDG: the millésimes of the relevé 1329-AC-SD held (2025 and 2026), each to its module
  const empty = { chiffreDAffairesA1In: money(0), periodeDifferenteDeDouzeMoisIn: false, chiffreDAffairesReelA2In: money(0), membreDUnGroupeIn: false, chiffreDAffairesGroupeA3In: money(0), valeurAjouteeIn: money(0), caseD0In: false, exonerationsIn: money(0), reductionSupplementaireIn: money(0), augmentationIn: money(0), diminutionIn: money(0), caseM0In: false }
  const form = year === 2025 ? Cvae1329ac2025.releveDAcompte({ ...empty, acompteDeSeptembreIn: false }) : year === 2026 ? Cvae1329ac2026.releveDAcompte(empty) : null
  return form ? `Dispense de paiement : ${formatEuros(cents(form.seuilDispense))} ou moins` : 'Dispense de paiement (relevé 1329-AC, ligne 19)'
}

const amount = (cents: number | null | undefined) => (cents === null || cents === undefined ? '' : centsToFecAmount(cents))

/** French wording of the CVAE status of a year, shared by the page, the exports and the MCP tool. */
export function cvaeStatusText(view: LocalTaxesView): string {
  if (view.cvae.status === 'abolished') return `Supprimée à partir de 2030 : aucune CVAE pour ${view.year}`
  if (view.cvae.status === 'not-covered') return `Année antérieure à 2014, non calculée par Kledg`
  const c = view.cvae.computation
  if (!c) return 'Aucun exercice clos cette année : rien à calculer'
  if (!c.declarationRequired) {
    // CGI art. 1586 ter (@kledg/law `Cgi_1586_ter.assujettissement`): the threshold of the 1330-CVAE
    const yearStart = `${view.year}-01-01`
    const liability = textInForce(Cgi1586ter, yearStart) ? Cgi1586ter.assujettissement({ dateAppreciationIn: date(yearStart), chiffreAffairesIn: money(0) }) : null
    return liability ? `Chiffre d’affaires jusqu’à ${formatCentsFr(cents(liability.seuil)).replace(/,00\s€$/, '\u00a0€')}\u00a0: ni déclaration ni CVAE` : 'Pas de déclaration 1330-CVAE\u00a0: ni déclaration ni CVAE'
  }
  if (!c.taxable) return `Déclaration 1330-CVAE seulement : pas de CVAE jusqu’à ${formatCentsFr(c.zeroRateBelowCents ?? 0).replace(/,00\s€$/, '\u00a0€')} de chiffre d’affaires`
  return c.franchise ? 'CVAE de 63 € ou moins : non due' : `CVAE due au taux de ${c.rateLabel}`
}

function localTaxesCsv(view: LocalTaxesView, companyName: string): string {
  const { cfe, cvae } = view
  const c = cvae.computation
  const payments = cfePaymentLabels(view.year, view.deadlines)
  const rows: Array<Array<string | number | null>> = [
    ['Société', companyName],
    ['Année', view.year],
    [],
    ['CFE', 'Montant'],
    ['Avis d’imposition', amount(cfe.avis?.totalCents)],
    [payments.acompte, amount(cfe.schedule.acompteCents)],
    [payments.balance, amount(cfe.schedule.balanceCents)],
    ['Charge prévue au 63511', amount(cfe.expected.cents)],
    ...(cfe.minimum.cotisationCents !== null ? [['Cotisation minimum de la commune', amount(cfe.minimum.cotisationCents)]] : []),
    ...(cfe.avis?.baseCents ? [['Base de l’avis', amount(cfe.avis.baseCents)]] : []),
    ...(cfe.check.baseRange ? [['Base minimum de la tranche, plancher', amount(cfe.check.baseRange.floorCents)], ['Base minimum de la tranche, plafond', amount(cfe.check.baseRange.ceilingCents)]] : []),
    ...cfe.check.checks.map((check) => ['Contrôle de l’avis', check.level === 'warning' ? 'À vérifier' : 'OK', check.message]),
    ...cfe.declarations.map((d) => [d.form === 'C' ? 'Déclaration 1447-C-SD' : 'Déclaration 1447-M-SD', d.dueOn, d.reason]),
    [],
    ['CVAE', view.cvae.status === 'in-force' ? `Taux maximal ${view.cvae.maxRate ?? ''}` : '', cvaeStatusText(view)],
    ['Obligation CVAE', cvae.obligation.declaration, cvae.obligation.text],
  ]
  if (c && cvae.books) {
    rows.push(
      ['Chiffre d’affaires', amount(cvae.books.turnoverCents)],
      ['Chiffre d’affaires sur douze mois', amount(cvae.turnoverAnnualCents)],
      ['Valeur ajoutée des soldes intermédiaires de gestion', amount(cvae.books.sigValueAddedCents)],
      ['Subventions d’exploitation (74)', amount(cvae.books.subsidiesCents)],
      ['Autres produits de gestion courante (75)', amount(cvae.books.otherProductsCents)],
      ['Transferts de charges (791)', amount(cvae.books.chargeTransfersCents)],
      ['Autres charges de gestion courante (65)', amount(-cvae.books.otherChargesCents)],
      ...cvae.adjustments.map((a) => [`Ajustement : ${a.label}`, amount(a.amountCents)]),
      ['Valeur ajoutée retenue', amount(c.valueAdded.cents), c.valueAdded.capped ? 'Plafonnée' : cvae.boxes.noValueAddedCap ? 'Sans plafonnement (case D0)' : ''],
      ['Taux effectif', c.rateLabel],
      ['CVAE brute', amount(c.grossCents)],
      ['Dégrèvement', amount(c.degrevementCents)],
      ...(c.exemptionsCents > 0 ? [['Exonérations (case G)', amount(c.exemptionsCents)]] : []),
      ...(c.reductionCents > 0 ? [['Réduction supplémentaire (case H)', amount(c.reductionCents)]] : []),
      ['CVAE', amount(c.cvaeCents), c.minimumApplied ? 'Cotisation minimum (CGI, art. 1586 septies)' : ''],
      ['Contribution complémentaire', amount(c.complementaryCents)],
      ['Total', amount(c.totalCents)],
      [`Taxe additionnelle (CGI, art. 1600, III)${c.additionalTaxRateLabel ? `, ${c.additionalTaxRateLabel} de la CVAE` : ''}`, amount(c.additionalTaxCents), c.additionalTaxCents === null ? 'Taux non connu de Kledg pour cette année' : c.additionalTaxExempt ? 'Exonérée (case J0)' : 'Sauf exonération'],
      ['Total avec la taxe additionnelle', amount(c.totalWithAdditionalTaxCents)],
    )
  }
  // The boxes the forms of @kledg/law fill: 1330-CVAE-SD (A3, A2), 1329-DEF (lines 01 to 26, box K0), 1329-AC (lines 01 to 18, box N0)
  const d1330 = cvae.declaration1330
  if (d1330) {
    const form = formHeading('1330-CVAE-SD', d1330, 'Déclaration')
    rows.push(
      [`${form}, case A3`, amount(d1330.boxA3 * 100), millesimeWarning('1330-CVAE-SD', d1330) ?? ''],
      [`${form}, case A2`, amount(d1330.boxA2 * 100)],
      [`${form}, répartition des salariés par établissement`, d1330.employeeSplitRequired ? 'Oui' : 'Non'],
    )
  }
  // Each line with its box letter and wording, as on the form (cvae-form-lines.ts)
  const formLines = (heading: string, form: CvaeForm, millesime: number, lines: Record<string, number>) =>
    Object.entries(lines)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([line, value]) => [`${heading}, ${cvaeFormLineLabel(form, millesime, line)}`, line === '04' ? `${String(value).replace('.', ',')} %` : amount(value * 100)])
  if (c?.form1329Def) {
    rows.push(...formLines(`Déclaration 1329-DEF ${c.form1329Def.millesime}`, '1329-DEF', c.form1329Def.millesime, c.form1329Def.lines), [`Déclaration 1329-DEF ${c.form1329Def.millesime}, case K0`, c.form1329Def.boxK0 ? 'Cochée' : 'Non cochée'])
    rows.push(...formLines(`Déclaration 1329-DEF ${c.form1329Def.millesime}`, '1329-DEF', c.form1329Def.millesime, { '27': c.settlement.toPayCents / 100, '28': c.settlement.refundCents / 100 }))
  }
  // The liquidation through the instalments paid (1329-DEF, boxes I to O, lines 27 and 28)
  if (c && view.cvae.status === 'in-force' && (c.cvaeCents > 0 || c.settlement.instalmentsPaidCents > 0)) {
    const s = c.settlement
    const origin = s.fromForm ? '' : 'Liquidation de la loi (CGI, art. 1586 ter à 1586 septies et 1679 septies) sur les montants dus et versés'
    rows.push(
      ['Liquidation 1329-DEF, acomptes versés (case M)', amount(s.instalmentsPaidCents), cvae.instalmentsPaid ? (cvae.instalmentsPaid.from === 'books' ? 'Paiements trouvés en comptabilité' : 'Montants indiqués dans les échéances') : 'Aucun acompte trouvé'],
      ['Liquidation 1329-DEF, solde de CVAE (case I3)', amount(s.cvae.balanceCents), origin],
      ...(s.additionalTax ? [['Liquidation 1329-DEF, solde de taxe additionnelle (case J3)', amount(s.additionalTax.balanceCents), origin]] : []),
      ...(s.complementary.dueCents > 0 || s.complementary.paidCents > 0 ? [['Liquidation 1329-DEF, solde de contribution complémentaire (case L3)', amount(s.complementary.balanceCents), origin]] : []),
      ['Liquidation 1329-DEF, à payer avec la déclaration (ligne 27)', amount(s.toPayCents), origin],
      ['Liquidation 1329-DEF, excédent restitué (ligne 28)', amount(s.refundCents), s.refundCents > 0 ? 'Restitué dans les soixante jours, déduction faite des autres impôts directs dus (CGI, art. 1679 septies)' : origin],
    )
  }
  // A 1329 of a year @kledg/law does not hold: said, never left out silently
  if (c && view.cvae.status === 'in-force' && !c.form1329Def && c.cvaeCents > 0) rows.push([`Déclaration 1329-DEF de ${view.year}`, '', cvaeFormNotHeldNotice('1329-DEF', view.year)])
  if (cvae.acomptes.due && !cvae.acomptes.form1329Ac) rows.push([`Relevé 1329-AC de ${view.year}`, '', cvaeFormNotHeldNotice('1329-AC', view.year)])
  if (cvae.acomptes.form1329Ac) rows.push(...formLines(`Relevé 1329-AC ${cvae.acomptes.form1329Ac.millesime} de juin`, '1329-AC', cvae.acomptes.form1329Ac.millesime, cvae.acomptes.form1329Ac.lines), [`Relevé 1329-AC ${cvae.acomptes.form1329Ac.millesime} de juin, case N0`, cvae.acomptes.form1329Ac.boxN0 ? 'Cochée' : 'Non cochée'])
  const second = cvae.acomptes.second
  if (second?.form1329Ac) rows.push(...formLines(`Relevé 1329-AC ${second.form1329Ac.millesime} de septembre`, '1329-AC', second.form1329Ac.millesime, second.form1329Ac.lines), [`Relevé 1329-AC ${second.form1329Ac.millesime} de septembre, case N0`, second.form1329Ac.boxN0 ? 'Cochée' : 'Non cochée'])
  if (cvae.acomptes.due && cvae.acomptes.eachCents !== null) {
    const dispense = (r: { dispensed: boolean; dispenseNotChecked: boolean }) => (r.dispensed ? 'Dispense de paiement : 750 € ou moins' : r.dispenseNotChecked ? 'Dispense de 750 € des relevés 2025 et 2026 : à vérifier sur le relevé de l’année' : '')
    const refs = cvae.instalmentReferences
    rows.push(
      ['Premier acompte 1329-AC (case L)', amount(cvae.acomptes.eachCents), refs.june !== null ? `Valeur ajoutée des exercices clos en ${refs.june}` : ''],
      ['Taxe additionnelle du premier acompte (case M)', amount(cvae.acomptes.additionalTaxCents)],
      ['Total du relevé de juin (case P)', amount(cvae.acomptes.totalCents), dispense(cvae.acomptes)],
    )
    if (second) {
      rows.push(
        ['Second acompte 1329-AC, acompte dû (case I)', amount(second.dueCents), refs.september !== null ? `Valeur ajoutée des exercices clos en ${refs.september}` : ''],
        ...(second.adjusted ? [['Ajustement du premier acompte, augmentation (case J)', amount(second.increaseCents)], ['Ajustement du premier acompte, diminution (case K)', amount(second.decreaseCents)]] : []),
        ['Second acompte à verser (case L)', amount(second.eachCents)],
        ['Taxe additionnelle du second acompte (case M)', amount(second.additionalTaxCents)],
        ['Total du relevé de septembre (case P)', amount(second.totalCents), dispense(second)],
      )
    }
    if (cvae.acomptes.complementaryCents !== null) rows.push([`Acompte unique de contribution complémentaire${cvae.acomptes.complementaryDueOn ? `, ${formatLawDay(cvae.acomptes.complementaryDueOn)}` : ''}`, amount(cvae.acomptes.complementaryCents)])
  }
  if (view.plafonnement) {
    rows.push([
      'Plafonnement en fonction de la valeur ajoutée, estimation',
      amount(view.plafonnement.excessCents),
      view.plafonnement.minimumCfeCents === null ? 'Sans le plancher de la cotisation minimum' : 'Sans ramener la contribution sous la cotisation minimum de la commune',
    ])
  }
  rows.push([], ['Échéance', 'Date', 'Statut', 'Déposée le', 'Payée le', 'Montant'])
  for (const d of view.deadlines) rows.push([d.label, d.date, d.status.label, d.status.filedOn ?? '', d.status.paidOn ?? '', amount(d.status.amountCents)])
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

export async function exportLocalTaxes(companyId: string, query: LocalTaxesExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([loadLocalTaxes(companyId, query, options), prisma.company.findUnique({ where: { id: companyId }, select: { name: true } })])
  const companyName = company?.name ?? ''
  const base = `Impots_locaux_${view.year}_${fileNamePart(companyName)}`
  if (query.format === 'csv') {
    return { content: `﻿${localTaxesCsv(view, companyName)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  }
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<LocalTaxesPDF view={view} companyName={companyName} generatedOn={generatedOn} statusText={cvaeStatusText(view)} />),
    fileName: `${base}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
