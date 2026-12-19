/**
 * The bilan pédagogique et financier of a fiscal year as a CSV file that
 * mirrors the frames of cerfa 10443*17 (B to G), to copy into Mon Activité
 * Formation: the same figures, checks and sources as the page. Cells go
 * through lib/reports/csv-safe (formula injection, separators), with a byte
 * order mark so Excel reads UTF-8. A worksheet, never the official form:
 * the organisation files on Mon Activité Formation.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import type { GeneratedFile } from '@/lib/api/download'
import { formHeading } from '@/lib/forms/millesime'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { loadTrainingReport, TrainingReportQuerySchema, type TrainingReportView } from './load-training-report.service'
import type { CountHours } from './schemas'

export const TrainingReportExportQuerySchema = TrainingReportQuerySchema.extend({
  format: z.enum(['csv'], { error: 'Format d’export inconnu : csv' }).default('csv'),
})
export type TrainingReportExportQuery = z.infer<typeof TrainingReportExportQuerySchema>

type Row = Array<string | number | null>
const pair = (label: string, value: CountHours, code = ''): Row => [code, label, value.count, value.hours]

/** Lines of F-3 in the order of `trainingReportFrameF` of @kledg/law (line a, its six « dont » lines, then b to f). */
const F3_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['Formations visant un diplôme, un titre ou un CQP enregistré au RNCP', 'a'],
  ['dont de niveau 6 à 8', ''],
  ['dont de niveau 5', ''],
  ['dont de niveau 4', ''],
  ['dont de niveau 3', ''],
  ['dont de niveau 2', ''],
  ['dont CQP sans niveau de qualification', ''],
  ['Formations visant une certification ou une habilitation enregistrée au répertoire spécifique (RS)', 'b'],
  ['Formations visant un CQP non enregistré au RNCP ou au RS', 'c'],
  ['Autres formations professionnelles', 'd'],
  ['Bilans de compétence', 'e'],
  ['Actions d’accompagnement à la validation des acquis de l’expérience', 'f'],
]

function trainingReportCsv(view: TrainingReportView, companyName: string): string {
  const { data, frameC: c, frameD: d, fiscalYear } = view
  const rows: Row[] = [
    [view.form ? formHeading('cerfa 10443', view.form, 'Bilan pédagogique et financier,') : 'Bilan pédagogique et financier (cerfa 10443)', companyName],
    ['Document de travail à recopier sur Mon Activité Formation, pas le formulaire officiel'],
    [],
    ['A. Identification'],
    ...view.establishments.map((e): Row => ['', e.name ?? 'Établissement', `SIRET ${e.siret}`, e.declarationNumber ? `Déclaration ${e.declarationNumber}` : 'Numéro de déclaration à saisir']),
    [],
    ['B. Informations générales'],
    ['', 'Exercice comptable du', fiscalYear?.startDate ?? '', fiscalYear?.endDate ?? ''],
    ['', 'Formation en tout ou partie à distance', data.distanceLearning === null ? 'À préciser' : data.distanceLearning ? 'Oui' : 'Non'],
    [],
    ['C. Bilan financier hors taxes : origine des produits (euros)'],
  ]
  if (c) {
    for (const line of c.lines) {
      rows.push([line.line, line.label, line.euros])
      if (line.code === 'c2h') rows.push(['2', 'Total des produits provenant des organismes gestionnaires des fonds de la formation (lignes a à h)', c.opcoTotalEuros])
    }
    rows.push(['', 'Total des produits réalisés au titre de la formation professionnelle (lignes 1 à 11)', c.totalEuros])
    rows.push(['', 'Part du chiffre d’affaires global réalisée dans le domaine de la formation professionnelle (%)', c.sharePercent ?? ''])
    if (c.unassignedCents !== 0) rows.push(['', 'Recettes sans origine, à affecter avant de déposer', Math.round(c.unassignedCents / 100)])
  }
  rows.push([], ['D. Bilan financier hors taxes : charges (euros)'])
  if (d) {
    const src = (s: 'books' | 'entered') => (s === 'books' ? 'D’après les comptes' : 'Saisi')
    rows.push(
      ['', 'Total des charges de l’organisme liées à l’activité de formation', d.total.euros, src(d.total.source)],
      ['', 'dont salaires des formateurs', d.trainerSalaries.euros, src(d.trainerSalaries.source)],
      ['', 'dont achats de prestation de formation et honoraires de formation', d.trainingPurchases.euros, src(d.trainingPurchases.source)],
    )
  }
  const f = view.frames
  const zero = { count: 0, hours: 0 }
  const trainees = f?.trainees ?? []
  const objectives = f?.objectives ?? []
  rows.push(
    [],
    ['E. Personnes dispensant des heures de formation', '', 'Nombre', 'Heures'],
    pair('Personnes de votre organisme', f?.trainers.internal ?? zero),
    pair('Personnes extérieures (sous-traitance)', f?.trainers.external ?? zero),
    ...(view.proposals && view.proposals.externalTrainers.count > 0
      ? [['', `Proposé d’après les comptes : ${view.proposals.externalTrainers.count} fournisseur(s) de prestations ou d’honoraires de formation`, view.proposals.externalTrainers.count, 'Heures non tenues'] as Row]
      : []),
    [],
    ['F-1. Type de stagiaires', '', 'Nombre', 'Heures'],
    pair('Salariés d’employeurs privés hors apprentis', trainees[0] ?? zero, 'a'),
    pair('Apprentis', trainees[1] ?? zero, 'b'),
    pair('Personnes en recherche d’emploi', trainees[2] ?? zero, 'c'),
    pair('Particuliers à leurs propres frais', trainees[3] ?? zero, 'd'),
    ...(view.proposals && view.proposals.individualTrainees.count > 0
      ? [['', 'Proposé d’après les comptes : clients de la ligne 9 du cadre C', view.proposals.individualTrainees.count, 'Heures non tenues'] as Row]
      : []),
    pair('Autres stagiaires', trainees[4] ?? zero, 'e'),
    pair('Total (a + b + c + d + e)', view.totals.trainees, '1'),
    [],
    ['F-2. Dont activité sous-traitée', '', 'Nombre', 'Heures'],
    pair('Stagiaires ou apprentis dont l’action a été confiée à un autre organisme', f?.subcontracted ?? zero, '2'),
    [],
    ['F-3. Objectif général des prestations', '', 'Nombre', 'Heures'],
    ...F3_LABELS.map(([label, code], i) => pair(label, objectives[i] ?? zero, code)),
    pair('Total (a + b + c + d + e + f)', view.totals.objectives, '3'),
    [],
    ['F-4. Cinq principales spécialités de formation', 'Code', 'Nombre', 'Heures'],
    ...(f?.mainSpecialities ?? []).map((s): Row => [s.label, s.code, s.count, s.hours]),
    ['Autres spécialités', '', f?.otherSpecialities.count ?? 0, f?.otherSpecialities.hours ?? 0],
    ['Total', '4', view.totals.specialities.count, view.totals.specialities.hours],
    [],
    ['G. Stagiaires confiés par un autre organisme de formation', '', 'Nombre', 'Heures'],
    pair('Formations confiées à votre organisme par un autre organisme de formation', f?.entrusted ?? zero, '5'),
    ...(view.proposals && view.proposals.entrustedProductsEuros > 0
      ? [['', `Produits de la ligne 10 du cadre C : ${view.proposals.entrustedProductsEuros} €, stagiaires et heures non tenus par la comptabilité`] as Row]
      : []),
    [],
    ['Contrôles'],
    ...(view.checks.length ? view.checks.map((check): Row => ['', check]) : [['', 'Aucune incohérence']]),
    [],
    ['Échéance', view.deadline ? `Avant le 30 avril : ${view.deadline.date}` : '', view.deadline?.extendedDate ? `Campagne prolongée jusqu’au ${view.deadline.extendedDate}` : ''],
    [],
    ['Sources'],
    ...view.sources.map((s): Row => [s.label, s.url]),
  )
  return buildCsv(rows)
}

export async function exportTrainingReport(companyId: string, query: TrainingReportExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([loadTrainingReport(companyId, query, options), prisma.company.findUnique({ where: { id: companyId }, select: { name: true } })])
  const companyName = company?.name ?? ''
  const label = view.fiscalYear ? view.fiscalYear.endDate.slice(0, 4) : 'sans_exercice'
  return { content: `﻿${trainingReportCsv(view, companyName)}`, fileName: `BPF_${label}_${fileNamePart(companyName)}.csv`, contentType: 'text/csv; charset=utf-8' }
}
