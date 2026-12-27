/**
 * The description of the accounting procedures and organisation of a
 * company (C. com. art. R123-172), written from what Kledg holds for it:
 * members and roles, journals, fiscal years and period closings, the
 * sources of the entries, the receipts kept and the retention schedule of
 * each fiscal year (pure module; the service loads the facts). It follows
 * the topics of the documentation of a computerised accounting
 * (law-missing.ts proceduresTopics) and says, for each, what Kledg does and
 * what the company does. Nothing is invented: a topic Kledg cannot tell
 * (the backups of a self-hosted instance, where paper documents are kept)
 * is stated as the company's.
 *
 * Rendered as PDF or Markdown by the document renderer of the approval pack
 * (lib/approval/documents), dated the day it is generated: kept with the
 * books (R123-172, al. 2) and generated again when a setting it cites
 * changes.
 */

import * as Pcg_1031_4 from '@kledg/law/Pcg_1031_4'
import { date, isoDate } from '@kledg/law/valeurs'
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions'
import type { Block, GeneratedDocument } from '@/lib/approval/documents/model'
import { addIsoDays, addIsoMonths } from '@/lib/utils/date'
import { BOI_COMPUTERISED, proceduresTopics, R123_172 } from './law-missing'
import type { RetentionSchedule } from './retention'
import { TAX_AUDIT_SOURCES } from '@/lib/tax-audit/law-missing'

export type AutoLockMode = 'off' | 'after_vat_filing' | 'monthly'

export interface ProceduresData {
  generatedOn: string
  company: { name: string; siren: string; legalType: string | null }
  members: Array<{ name: string; roles: string[] }>
  journals: Array<{ code: string; label: string; validatedEntries: number }>
  fiscalYears: Array<{ id: string; year: number; startDate: string; endDate: string; isClosed: boolean; lockedThrough: string | null; seals: number }>
  autoLock: { mode: AutoLockMode; delayDays: number }
  /** Validated entries of the current fiscal year by origin. */
  origins: { bank: number; invoices: number; expenseReports: number; other: number }
  bankConnections: Array<{ provider: string; accounts: number }>
  /** Sales invoices numbered by Kledg (series of its counters). */
  invoiceSeries: string[]
  receipts: { files: number; electronicInvoices: number; drivers: string[] }
  retention: RetentionSchedule
  /** The version of Kledg that wrote the document (lib/updates/version.ts), for the documentation of LPF L13, IV. */
  software?: { version: string; commit: string | null }
  /** Where the instance stores the invoices (LPF L102 C, lib/tax-audit/storage-place.ts), in French. */
  storagePlace?: string
  /** Posted invoices sealed and not (LPF L102 B bis, lib/invoices/integrity.ts). */
  invoiceSeals?: { sealed: number; unsealed: number }
}

const roleName = (role: string) => {
  const label = ROLE_LABELS[role] ?? role
  const description = (ROLE_DESCRIPTIONS as Record<string, string>)[role]
  return description ? `${label} (${description.replace(/\.$/, '')})` : label
}

const PROVIDERS: Record<string, string> = { QONTO: 'Qonto', REVOLUT: 'Revolut', PONTO: 'Ponto', STRIPE: 'Stripe', MANUAL: 'relevés importés' }

const STORAGE: Record<string, string> = { postgres: 'la base de données de l’instance', s3: 'le stockage objet compatible S3', blob: 'le stockage objet de l’hébergeur', fs: 'le disque du serveur' }

const frDay = (iso: string) => iso.split('-').reverse().join('/')
const fileSafe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'societe'
const p = (text: string): Block => ({ kind: 'paragraph', text })
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`

/** Last day of the month after the one of `day` (the end of the next monthly period). */
const endOfNextMonth = (day: string) => addIsoDays(addIsoMonths(`${day.slice(0, 7)}-01`, 2), -1)

export function buildProcedures(data: ProceduresData): GeneratedDocument {
  const topics = new Map(proceduresTopics().map((t) => [t.id, t.title]))
  const blocks: Block[] = []
  const section = (id: string) => blocks.push({ kind: 'heading', text: `${blocks.filter((b) => b.kind === 'heading').length + 1}. ${topics.get(id)}` })
  const open = data.fiscalYears.filter((fy) => !fy.isClosed)
  const current = open[open.length - 1] ?? data.fiscalYears[data.fiscalYears.length - 1] ?? null

  blocks.push(
    p(
      `Ce document décrit les procédures et l'organisation comptables de ${data.company.name}, tenues au moyen du logiciel Kledg, pour permettre de comprendre le système de traitement et d'en réaliser le contrôle. Il est établi par Kledg à partir des réglages et des données de la société au ${frDay(data.generatedOn)} ; il se conserve avec les documents comptables auxquels il se rapporte et s'établit de nouveau quand un réglage qu'il cite change.`,
    ),
  )

  section('organisation')
  blocks.push(
    p('La société tient sa comptabilité elle-même dans Kledg. Chaque personne y accède avec son propre compte ; ses droits dépendent de son rôle dans la société.'),
    data.members.length > 0
      ? { kind: 'table', columns: ['Personne', 'Rôle'], rows: data.members.map((m) => [m.name, m.roles.map(roleName).join('\u00a0; ')]) }
      : p('Aucun membre n’est enregistré.'),
    p(`Seuls les rôles ${ROLE_LABELS.owner}, ${ROLE_LABELS.companyAdmin} et ${ROLE_LABELS.accountant} valident les écritures, clôturent les périodes et les exercices. Chaque opération sur les écritures, les clôtures et les réglages est inscrite au journal d'audit de l'instance, en ajout seul.`),
  )

  section('system')
  blocks.push(
    p("Kledg est un logiciel de comptabilité en partie double au plan comptable général (règlement ANC n° 2014-03), dont le code source est ouvert. Les écritures, les pièces enregistrées et les états sont conservés dans la base de données de l'instance de la société ; les états (balance, grand livre, journal, bilan, compte de résultat, liasse) sont recalculés depuis les seules écritures validées."),
    p("Les sauvegardes de la base relèvent de l'hébergeur de l'instance (la société elle-même si elle l'héberge) : elles se conservent aussi longtemps que les documents comptables, avec le moyen de les relire."),
  )

  section('journals')
  blocks.push(
    { kind: 'table', columns: ['Code', 'Journal', 'Écritures validées'], rows: data.journals.map((j) => [j.code, j.label, j.validatedEntries.toLocaleString('fr-FR')]), numeric: [2] },
    p(
      "Une écriture saisie reçoit un numéro provisoire ; à sa validation elle reçoit son numéro définitif, dans une séquence continue par exercice commune à tous les journaux, attribuée sous un verrou : la suppression d'un brouillon ne laisse aucun trou. Le journal CL est réservé à l'écriture de détermination du résultat que passe la clôture de l'exercice, le journal AN aux à-nouveaux.",
    ),
  )

  section('sources')
  const o = data.origins
  const rows: string[][] = [
    ['Rapprochement des opérations bancaires', o.bank.toLocaleString('fr-FR')],
    ['Factures d’achat et de vente comptabilisées', o.invoices.toLocaleString('fr-FR')],
    ['Notes de frais', o.expenseReports.toLocaleString('fr-FR')],
    ['Saisie, import et écritures préparées par Kledg (clôture, impôts, amortissements)', o.other.toLocaleString('fr-FR')],
  ]
  blocks.push(
    p(current ? `Écritures validées de l'exercice ${current.year} selon leur origine :` : 'Écritures validées selon leur origine :'),
    { kind: 'table', columns: ['Origine', 'Écritures'], rows, numeric: [1] },
    data.bankConnections.length > 0
      ? p(`Opérations bancaires reçues de : ${data.bankConnections.map((c) => `${PROVIDERS[c.provider] ?? c.provider} (${plural(c.accounts, 'compte', 'comptes')})`).join(', ')}. Chaque opération rapprochée crée au plus une écriture, qui garde le lien vers l'opération.`)
      : p("Aucune connexion bancaire : les opérations bancaires sont saisies ou importées depuis les relevés."),
    data.invoiceSeries.length > 0
      ? p(`Factures de vente numérotées par Kledg dans une série chronologique et continue (${data.invoiceSeries.join(', ')}), numéro donné à la comptabilisation.`)
      : p('Les factures de vente sont numérotées par l’outil de facturation de la société ; Kledg en garde le numéro.'),
    p("Chaque écriture porte son journal, sa date, son libellé, la référence et la date de sa pièce justificative et, selon son origine, l'opération bancaire, la facture ou la note de frais qu'elle comptabilise."),
  )

  section('validation')
  blocks.push(
    p(
      "La validation rend l'écriture définitive (PCG art. 1031-3) : ni elle ni ses lignes ne peuvent plus être modifiées ou supprimées, ce que la base de données refuse aussi ; une erreur se corrige par une contre-passation. À la validation, la base calcule l'empreinte SHA-256 de l'écriture et de ses lignes ; chaque clôture de période et d'exercice scelle les écritures validées de l'exercice, et le contrôle du FEC recalcule empreintes et scellements.",
    ),
  )

  section('periods')
  const auto = data.autoLock
  const sample = current ? isoDate(Pcg_1031_4.delaiDeCloture({ finDeLaPeriodeSuivanteIn: date(endOfNextMonth(current.startDate)), dateDeClotureEffectiveIn: date(current.startDate) }).dernierJourPourCloturer) : null
  blocks.push(
    p(
      `Les périodes sont des mois. Chaque mois est clôturé au plus tard avant la fin du mois suivant (PCG art. 1031-4)${sample && current ? `, par exemple le premier mois de l'exercice ${current.year} au plus tard le ${frDay(sample)}` : ''} : plus aucune écriture ne peut y être datée, une opération oubliée s'enregistre au premier jour ouvert avec sa date réelle en date de pièce. Une période n'est clôturée que si toutes ses écritures sont validées.`,
    ),
    p(
      auto.mode === 'monthly'
        ? `Clôture automatique : Kledg clôture chaque mois ${auto.delayDays} jours après sa fin.`
        : auto.mode === 'after_vat_filing'
          ? 'Clôture automatique : Kledg clôture les périodes à chaque déclaration de TVA enregistrée, jusqu’à la fin de la période déclarée.'
          : 'Clôture manuelle : un membre habilité clôture les périodes sur la page Exercices ; le calendrier des échéances rappelle chaque mois à clôturer.',
    ),
    {
      kind: 'table',
      columns: ['Exercice', 'Du', 'Au', 'État', 'Périodes clôturées', 'Scellements'],
      rows: data.fiscalYears.map((fy) => [
        String(fy.year),
        frDay(fy.startDate),
        frDay(fy.endDate),
        fy.isClosed ? 'Clôturé' : 'Ouvert',
        fy.isClosed ? 'Toutes' : fy.lockedThrough ? `Jusqu'au ${frDay(fy.lockedThrough)}` : 'Aucune',
        String(fy.seals),
      ]),
      numeric: [5],
    },
    p(
      "La clôture de l'exercice est refusée tant qu'il reste des brouillons ; elle passe l'écriture de détermination du résultat, ouvre l'exercice suivant avec les à-nouveaux et verrouille l'exercice, qui ne se rouvre pas. Les travaux d'inventaire (amortissements, dépréciations, provisions, charges à payer et produits à recevoir) sont préparés par Kledg en brouillons que la société vérifie et valide.",
    ),
  )

  section('retention')
  const drivers = data.receipts.drivers.map((d) => STORAGE[d] ?? d)
  blocks.push(
    p(
      `Les pièces justificatives déposées dans Kledg (${plural(data.receipts.files, 'fichier', 'fichiers')}${data.receipts.electronicInvoices > 0 ? `, dont ${plural(data.receipts.electronicInvoices, 'facture électronique reçue', 'factures électroniques reçues')}` : ''}) sont conservées telles que reçues, avec leur empreinte SHA-256, dans ${drivers.length > 0 ? drivers.join(' et ') : 'le stockage de l’instance'}. Un fichier n'est effacé que lorsque plus rien ne s'y rapporte (justificatif, facture, note de frais) et une facture comptabilisée ne se supprime pas ; une société qui a des écritures validées ne se supprime pas, elle s'archive en lecture seule. Les pièces reçues sur papier, et celles que la société garde hors de Kledg, sont archivées par elle pour la même durée.`,
    ),
    {
      kind: 'table',
      columns: ['Exercice', 'Livres et pièces (C. com.)', 'Droit de communication (LPF)', 'Pièces électroniques sous leur forme'],
      rows: data.retention.years.map((r) => [
        `${r.year} (clos le ${frDay(r.endDate)})`,
        r.books ? `${r.books.years} ans, jusqu'au ${frDay(r.books.keepUntil)}` : 'Non disponible',
        r.tax ? `${r.tax.years} ans, jusqu'au ${frDay(r.tax.keepUntil)}` : 'Non disponible',
        r.tax ? `Jusqu'au ${frDay(r.tax.electronicFormUntil)}` : 'Non disponible',
      ]),
    },
    ...(data.storagePlace ? [p(`Lieu de stockage (LPF, art. L102 C) : ${data.storagePlace}`)] : []),
    p(
      `À sa comptabilisation, chaque facture reçoit une empreinte SHA-256 de son contenu (numéro, dates, parties, références, adresses, lignes, TVA, totaux), que Kledg recalcule pour vérifier qu'elle n'a pas changé (LPF, art. L102 B bis)${data.invoiceSeals ? ` : ${plural(data.invoiceSeals.sealed, 'facture scellée', 'factures scellées')}${data.invoiceSeals.unsealed > 0 ? `, ${plural(data.invoiceSeals.unsealed, 'facture comptabilisée avant le scellement', 'factures comptabilisées avant le scellement')}` : ''}` : ''}. Les factures électroniques reçues gardent l'empreinte de leur fichier, vérifiée à chaque lecture ; le journal d'audit garde la trace de chaque comptabilisation et de son annulation.`,
    ),
    p(`Sources : ${data.retention.sources.map((s) => s.label).join(' ; ')}. Ce document se conserve aussi longtemps que les documents comptables auxquels il se rapporte (${R123_172.label}).`),
  )

  section('restitution')
  blocks.push(
    p(
      `Le fichier des écritures comptables (FEC) de chaque exercice s'établit depuis la page États (LPF art. A47 A-1) : nommé ${data.company.siren || 'SIREN'}FECAAAAMMJJ, il contient les écritures validées, à-nouveaux en tête, hors écriture de détermination du résultat, et Kledg le contrôle à l'export (zones, formats, équilibre, continuité de la numérotation, empreintes). Les journaux, le grand livre, la balance et les états s'exportent aussi en PDF et en Excel.`,
    ),
  )

  // LPF L13, IV: the documentation of the analysis, the programming and the execution of the processing
  section('processing')
  blocks.push(
    p(
      "Analyse. Les données sont les sociétés, les exercices, le plan de comptes, les journaux, les écritures et leurs lignes (compte, débit, crédit, libellé, pièce), les opérations bancaires, les factures et les pièces justificatives. Les états, la liasse et le FEC se calculent à partir des seules écritures validées ; aucun total n'est saisi.",
    ),
    p(
      `Programmation. Kledg est un logiciel libre (licence AGPL) dont le code source est public, avec l'historique de chaque modification${data.software ? ` ; ce document a été établi par la version ${data.software.version}${data.software.commit ? ` (révision ${data.software.commit.slice(0, 12)})` : ''}` : ''}. Les règles comptables et fiscales viennent de la bibliothèque @kledg/law, qui cite l'article de chaque règle ; chaque règle est couverte par des tests automatisés.`,
    ),
    p(
      "Exécution. Une écriture est créée en brouillon par un seul chemin (saisie, rapprochement, facture, note de frais, import, écritures préparées par Kledg), contrôlée (équilibre, comptes de l'exercice, date dans une période ouverte), puis validée : elle reçoit alors son numéro définitif dans la séquence continue de l'exercice, sous verrou, et son empreinte SHA-256 ; la base de données refuse ensuite toute modification. Les clôtures de période et d'exercice scellent les écritures validées. Le FEC est produit à la demande depuis les écritures validées (zones et ordre de l'article A47 A-1 du LPF), contrôlé à l'export (zones, formats, équilibre, continuité de la numérotation, empreintes) et peut être remis à tout moment, en particulier dans les quinze jours d'un examen de comptabilité.",
    ),
  )

  blocks.push({ kind: 'note', text: `Établi par Kledg le ${frDay(data.generatedOn)}. Sources : ${R123_172.label} ; ${BOI_COMPUTERISED.label} ; ${TAX_AUDIT_SOURCES.LPF_L13_IV.label} ; ${TAX_AUDIT_SOURCES.LPF_L102_B_BIS.label}.` })

  return {
    header: [data.company.name, ...(data.company.siren ? [`SIREN ${data.company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}`] : [])],
    title: 'Description des procédures et de l’organisation comptables',
    subtitle: `Établie le ${frDay(data.generatedOn)}`,
    blocks,
    footer: `${data.company.name}, procédures comptables`,
    fileName: `Procedures_comptables_${fileSafe(data.company.name)}_${data.generatedOn}`,
  }
}
