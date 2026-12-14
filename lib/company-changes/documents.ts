/**
 * The dossier of a change as a document (lib/approval/documents, PDF): the
 * decision as inscribed in the register, the legal notice to publish
 * (C. com. R210-9), the documents to file on the guichet unique and the
 * deadline (R123-66, R123-105), the steps recorded. Pure.
 */

import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { formatIsoDateFr } from '@/lib/utils/date'
import type { ChangeView } from './load-company-changes.service'
import type { NoticeCompany } from './rules'

const fileSafe = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')

export function changeDossier(change: ChangeView, company: NoticeCompany, decision: { number: number; title: string; blocks: Block[] } | null, today: string): GeneratedDocument {
  const blocks: Block[] = [
    { kind: 'paragraph', text: `Décision du ${formatIsoDateFr(change.decidedOn)}, effet au ${formatIsoDateFr(change.effectiveOn)}.` },
    { kind: 'heading', text: decision ? `Décision n° ${decision.number} du registre : ${decision.title}` : 'Décision' },
    ...(decision ? decision.blocks : [{ kind: 'note' as const, text: 'La décision n’est plus au registre.' }]),
    { kind: 'heading', text: 'Annonce légale à publier' },
    { kind: 'note', text: 'À publier dans un support habilité à recevoir les annonces légales du département du siège, avant le dépôt du dossier (C. com., art. R210-3 et R210-9).' },
    ...change.notice.map((text) => ({ kind: 'paragraph' as const, text })),
    { kind: 'heading', text: 'Dossier à déposer sur le guichet unique' },
    { kind: 'paragraph', text: `À déposer au plus tard le ${formatIsoDateFr(change.filingDeadline)}, un mois après la décision (C. com., art. R123-66 et R123-105).${change.newRegistrationDeadline ? ` Immatriculation au greffe du nouveau siège à demander au plus tard le ${formatIsoDateFr(change.newRegistrationDeadline)} (art. R123-72).` : ''}` },
    { kind: 'checklist', items: change.checklist },
    { kind: 'heading', text: 'Suivi' },
    {
      kind: 'table',
      columns: ['Étape', 'Date'],
      rows: [
        ['Décision inscrite', formatIsoDateFr(change.decidedOn)],
        ['Données de la société mises à jour', change.appliedOn ? formatIsoDateFr(change.appliedOn) : 'à venir'],
        ['Annonce légale publiée', change.noticePublishedOn ? `${formatIsoDateFr(change.noticePublishedOn)}${change.noticeMedium ? ` (${change.noticeMedium})` : ''}` : 'à faire'],
        ['Dossier déposé', change.filedOn ? formatIsoDateFr(change.filedOn) : 'à faire'],
      ],
    },
    { kind: 'note', text: 'Kledg prépare ces documents : la publication de l’annonce et le dépôt du dossier restent à faire par la société.' },
  ]
  return {
    header: [
      company.name,
      `${company.legalType ?? 'Société'}${company.capitalCents !== null ? ` au capital de ${eur(company.capitalCents)}` : ''}`,
      ...(company.address ? [`Siège social : ${company.address}`] : []),
      ...(company.siren ? [`SIREN ${company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}${company.rcsCity ? ` RCS ${company.rcsCity}` : ''}`] : []),
    ],
    title: change.title,
    subtitle: `Dossier de la modification, établi le ${formatIsoDateFr(today)}`,
    blocks,
    footer: `${company.name}, ${change.title.toLowerCase()}`,
    fileName: `Modification_${fileSafe(change.title)}_${change.decidedOn}`,
  }
}
