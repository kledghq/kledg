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
import type { UpdatedStatutes } from './statutes'

const fileSafe = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')

const STATUTES_FORMS: Record<string, string> = {
  SASU: 'Société par actions simplifiée unipersonnelle',
  SAS: 'Société par actions simplifiée',
}

/**
 * The updated statuts (statutes.ts) as the copy filed with a change (C. com.
 * R123-105, A123-45): the company as it is after the changes, every article
 * in order, the articles rewritten named at the end, and the certification
 * of the président. The gaps left (an amendment Kledg does not write, a
 * clause not tagged) are listed before the signature: the copy is not to be
 * certified while they remain.
 */
export function statutesDocument(updated: UpdatedStatutes, company: NoticeCompany, president: string | null, today: string): GeneratedDocument {
  const name = updated.after.name ?? company.name
  const capital = updated.after.capitalCents ?? company.capitalCents
  const signer = updated.after.president ?? president ?? ''
  const blocks: Block[] = []
  for (const a of updated.articles) {
    blocks.push({ kind: 'heading', text: `Article ${a.number}${a.title ? ` : ${a.title}` : ''}` })
    for (const paragraph of a.text.split(/\n\s*\n/)) blocks.push({ kind: 'paragraph', text: paragraph.trim() })
  }
  const changed = updated.articles.filter((a) => a.changedBy.length > 0)
  if (changed.length > 0) {
    blocks.push({ kind: 'heading', text: 'Articles mis à jour' })
    blocks.push({ kind: 'list', items: changed.map((a) => `Article ${a.number} : ${a.changedBy.join(' ; ')}`) })
  }
  if (updated.gaps.length > 0) blocks.push({ kind: 'heading', text: 'À compléter avant la certification' }, { kind: 'list', items: updated.gaps })
  blocks.push({ kind: 'paragraph', text: `Statuts mis à jour au ${formatIsoDateFr(updated.asOf)}, certifiés conformes par le président.` })
  blocks.push({ kind: 'signatures', place: null, date: formatIsoDateFr(today), signers: [{ name: signer, role: 'Président' }] })
  return {
    header: [
      name,
      `${company.legalType ? (STATUTES_FORMS[company.legalType] ?? company.legalType) : ''}${capital !== null ? ` au capital de ${eur(capital)}` : ''}`,
      `Siège social : ${updated.after.address ?? company.address ?? ''}`,
      ...(company.siren ? [`${company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')} RCS ${company.rcsCity ?? ''}`.trim()] : []),
    ],
    title: 'Statuts mis à jour',
    subtitle: `Mis à jour au ${formatIsoDateFr(updated.asOf)}`,
    blocks,
    footer: `${name}, statuts mis à jour`,
    fileName: `Statuts_mis_a_jour_${fileSafe(name)}_${updated.asOf}`,
  }
}

export function changeDossier(change: ChangeView, company: NoticeCompany, decision: { number: number; title: string; blocks: Block[] } | null, today: string): GeneratedDocument {
  const blocks: Block[] = [
    { kind: 'paragraph', text: `Décision du ${formatIsoDateFr(change.decidedOn)}, effet au ${formatIsoDateFr(change.effectiveOn)}.` },
    { kind: 'heading', text: decision ? `Décision n° ${decision.number} du registre : ${decision.title}` : 'Décision' },
    ...(decision ? decision.blocks : [{ kind: 'note' as const, text: 'La décision n’est plus au registre.' }]),
    { kind: 'heading', text: 'Annonce légale à publier' },
    { kind: 'note', text: 'À publier dans un support habilité à recevoir les annonces légales du département du siège, avant le dépôt du dossier (C. com., art. R210-3 et R210-9).' },
    ...change.notice.map((text) => ({ kind: 'paragraph' as const, text })),
    { kind: 'heading', text: 'Dossier à déposer sur le guichet unique' },
    { kind: 'paragraph', text: `${change.filingDeadline ? `À déposer au plus tard le ${formatIsoDateFr(change.filingDeadline)}, un mois après la décision (C. com., art. R123-66 et R123-105).` : 'À déposer sur le guichet unique (C. com., art. R123-105).'}${change.newRegistrationDeadline ? ` Immatriculation au greffe du nouveau siège à demander au plus tard le ${formatIsoDateFr(change.newRegistrationDeadline)} (art. R123-72).` : ''}` },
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
