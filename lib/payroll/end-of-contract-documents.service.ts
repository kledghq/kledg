/**
 * The documents the employer hands over at the end of a contract, drafted by Kledg from the payroll and never
 * sent (docs/paie.md):
 * - the certificat de travail (C. trav. art. L1234-19, D1234-6: the dates of entry and exit and the jobs held),
 *   with the portabilité of the health and prévoyance cover (CSS art. L911-8, 6°; healthCoverPortability);
 * - the reçu pour solde de tout compte (L1234-20): the sums paid at the end, from the last payslip, which the
 *   employee may contest within six months of signing;
 * - the data of the attestation employeur France Travail (R1234-9), sent with the signalement of the end of the
 *   contract of the DSN (lib/payroll/dsn), the employer giving the employee a copy.
 * Every query is scoped by the company.
 */

import * as Securite_sociale_l911_8 from '@kledg/law/Securite_sociale_l911_8'
import { date, int, isoDate, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { addIsoMonths, calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { z } from 'zod'
import { NOTICE_TYPES } from './dsn/codes'
import { loadEmployerIdentity, type EmployerIdentity } from './employer-identity'
import { completeMonthsBetween, DISMISSAL_REASONS, END_REASON_LABELS, OCCUPATIONAL_UNFITNESS_REASON } from './end-of-contract'
import { agreementNotice, agreementTitle, agreementUrl, classificationLabel, classificationOf, effectiveIdcc, heldAgreement, NO_AGREEMENT, type AgreementNotice } from './collective-agreement'
import { parseDetail } from './pay-period.service'

export const END_OF_CONTRACT_DOCUMENTS = ['certificate', 'receipt', 'france-travail'] as const
export type EndOfContractDocumentKind = (typeof END_OF_CONTRACT_DOCUMENTS)[number]

export const EndOfContractQuerySchema = z.object({
  contractId: z.string({ error: 'Contrat requis' }).min(1, 'Contrat requis').max(64),
  document: z.enum(END_OF_CONTRACT_DOCUMENTS, { error: 'Document inconnu : certificate, receipt ou france-travail' }).optional(),
  format: z.enum(['json', 'pdf'], { error: 'Format attendu : json ou pdf' }).optional().default('json'),
})
export type EndOfContractQuery = z.infer<typeof EndOfContractQuerySchema>

export interface EndOfContractView {
  contractId: string
  employeeName: string
  jobTitle: string | null
  startDate: string
  endDate: string
  endReason: string | null
  endReasonLabel: string | null
  /** Portabilité of the collective cover (CSS art. L911-8); null without a health cover set up in the settings. */
  portability: { entitled: boolean; months: number; latestEnd: string; sources: TextSource[] } | null
  /** The sums of the last payslip computed in Kledg (the month of the end); null when it is not computed. */
  lastPayslip: { month: string; items: Array<{ label: string; amountCents: number }>; netPayCents: number } | null
  /** Gross pay of each of the last twelve months, from the payslips (attestation France Travail). */
  months: Array<{ month: string; grossCents: number }>
  /** The collective agreement of the contract (C. trav. art. L2261-2); null: none. */
  agreement: { idcc: string; title: string; held: boolean; url: string; classification: string | null } | null
  /** The notice of the agreement for a dismissal or a resignation (agreementNotice of @kledg/law); null: none to compute. */
  agreementNotice: AgreementNotice | null
  /** What the documents lack. */
  missing: string[]
}

const fr = (day: string) => day.split('-').reverse().join('/')

export async function loadEndOfContract(companyId: string, contractId: string): Promise<EndOfContractView> {
  const contract = await prisma.employmentContract.findFirst({
    where: { id: contractId, companyId },
    select: { id: true, kind: true, startDate: true, endDate: true, endReason: true, noticeType: true, noticeStartDate: true, endNotifiedOn: true, idcc: true, agreementCategory: true, agreementCoefficient: true, agreementLevel: true, agreementEchelon: true, agreementWelcomePeriod: true, workingTimeArrangement: true, employee: { select: { firstName: true, lastName: true, usageName: true, jobTitle: true } } },
  })
  if (!contract) throw new NotFoundError('Contrat introuvable')
  const endDate = calendarDayOf(contract.endDate)
  if (!endDate) throw new ConflictError('Ce contrat n’a pas de date de fin : saisissez-la dans la fiche du salarié.')
  const startDate = calendarDayOf(contract.startDate) as string
  const [settings, payslips] = await Promise.all([
    prisma.payrollSettings.findUnique({ where: { companyId }, select: { healthCoverMonthly: true, idcc: true } }),
    prisma.payslip.findMany({
      where: { companyId, contractId },
      select: { gross: true, netPay: true, detail: true, payrollPeriod: { select: { month: true, source: true } } },
      orderBy: { payrollPeriod: { month: 'desc' } },
      take: 12,
    }),
  ])
  const monthOf = (d: Date) => (calendarDayOf(d) as string).slice(0, 7)
  const last = payslips.find((p) => monthOf(p.payrollPeriod.month) === endDate.slice(0, 7) && p.payrollPeriod.source === 'kledg')
  const detail = last ? parseDetail(last.detail) : null
  const portabilityLaw =
    settings?.healthCoverMonthly && (parseCents(settings.healthCoverMonthly) ?? 0) > 0
      ? textInForce(Securite_sociale_l911_8, endDate)
        ? { ...Securite_sociale_l911_8.portabilite({ dateAppreciationIn: date(endDate), debutContratsIn: date(startDate), fauteLourdeIn: contract.endReason === '088', droitAssuranceChomageIn: true, droitsOuvertsChezDernierEmployeurIn: true }), applicable: true as const }
        : { applicable: false as const }
      : null
  const missing: string[] = []
  if (!contract.employee.jobTitle) missing.push('l’emploi occupé (fiche du salarié), mention obligatoire du certificat de travail (C. trav., art. D1234-6)')
  if (!last) missing.push(`la paie de ${endDate.slice(5, 7)}/${endDate.slice(0, 4)} calculée dans Kledg, pour le reçu pour solde de tout compte`)
  if (!contract.endReason && contract.kind !== 'fixed_term') missing.push('le motif de fin du contrat (fiche du salarié)')
  if (portabilityLaw && !portabilityLaw.applicable) missing.push(`la règle du maintien des garanties santé et prévoyance au ${endDate}, que Kledg ne connaît pas (CSS, art. L911-8) : ajoutez la mention vous-même`)
  const reason = contract.endReason ?? (contract.kind === 'fixed_term' ? '031' : null)
  // The agreement of the contract, else the company's, and its notice on the day the end was notified.
  const idcc = effectiveIdcc(contract.idcc, settings?.idcc)
  const classification = classificationOf(contract)
  const notifiedOn = calendarDayOf(contract.endNotifiedOn) ?? calendarDayOf(contract.noticeStartDate) ?? endDate
  const notice =
    contract.kind === 'permanent' && reason !== OCCUPATIONAL_UNFITNESS_REASON
      ? agreementNotice({
          idcc,
          classification,
          endReason: reason,
          dismissal: DISMISSAL_REASONS.has(reason ?? ''),
          startDate,
          notifiedOn,
          seniorityMonths: completeMonthsBetween(startDate, notifiedOn),
          noticeStartDate: calendarDayOf(contract.noticeStartDate),
          addMonths: addIsoMonths,
        })
      : null
  return {
    contractId: contract.id,
    employeeName: `${contract.employee.firstName} ${contract.employee.usageName ?? contract.employee.lastName}`,
    jobTitle: contract.employee.jobTitle,
    startDate,
    endDate,
    endReason: reason,
    endReasonLabel: reason ? (END_REASON_LABELS[reason] ?? `motif DSN ${reason}`) : null,
    portability: portabilityLaw && portabilityLaw.applicable ? { entitled: portabilityLaw.beneficie, months: int(portabilityLaw.moisMaintien), latestEnd: isoDate(portabilityLaw.finMaintienAuPlusTard), sources: textSources(endDate, [['CSS, art. L911-8', Securite_sociale_l911_8]]) } : null,
    lastPayslip:
      last && detail
        ? {
            month: monthOf(last.payrollPeriod.month),
            items: [...detail.items, ...(detail.exemptItems ?? [])].filter((i) => i.amountCents !== 0).map((i) => ({ label: i.label, amountCents: i.amountCents })),
            netPayCents: parseCents(last.netPay) ?? 0,
          }
        : null,
    months: payslips.map((p) => ({ month: monthOf(p.payrollPeriod.month), grossCents: parseCents(p.gross) ?? 0 })).reverse(),
    agreement: idcc && idcc !== NO_AGREEMENT ? { idcc, title: agreementTitle(idcc), held: heldAgreement(idcc) !== null, url: agreementUrl(idcc), classification: classificationLabel(idcc, classification) } : null,
    agreementNotice: notice,
    missing,
  }
}

const DRAFT_NOTE = 'Projet préparé par Kledg à partir de la paie : vérifiez-le, datez-le et signez-le avant de le remettre au salarié. Kledg n’envoie rien.'

/** What the documents lack, told on them. */
function missingNote(view: EndOfContractView): Block[] {
  return view.missing.length > 0 ? [{ kind: 'note', text: `À compléter : ${view.missing.join(' ; ')}.` }] : []
}

function placeOf(employer: EmployerIdentity): string | null {
  return employer.establishment?.address?.city ?? employer.headOffice?.city ?? null
}

function header(employer: EmployerIdentity): string[] {
  const address = employer.establishment?.address ?? employer.headOffice
  return [employer.name, ...(address ? [`${address.street}, ${address.postalCode} ${address.city}`] : []), employer.establishment ? `SIRET ${employer.establishment.siret}` : `SIREN ${employer.siren}`]
}

export function certificateDocument(view: EndOfContractView, employer: EmployerIdentity): GeneratedDocument {
  const portability: Block[] = view.portability
    ? [
        {
          kind: 'paragraph',
          text: view.portability.entitled
            ? `Maintien des garanties (CSS, art. L911-8) : ${view.employeeName} bénéficie, s’il est pris en charge par l’assurance chômage, du maintien à titre gratuit des garanties collectives de complémentaire santé et de prévoyance de l’entreprise pendant ${view.portability.months} mois, jusqu’au ${fr(view.portability.latestEnd)} au plus tard.`
            : 'Maintien des garanties (CSS, art. L911-8) : la rupture fait suite à une faute lourde, les garanties collectives de complémentaire santé et de prévoyance ne sont pas maintenues.',
        },
      ]
    : []
  return {
    header: header(employer),
    title: 'Certificat de travail',
    subtitle: null,
    blocks: [
      {
        kind: 'paragraph',
        text: `Nous soussignés, ${employer.name}, certifions avoir employé ${view.employeeName} du ${fr(view.startDate)} au ${fr(view.endDate)}, en qualité de ${view.jobTitle ?? '[emploi à compléter]'}.`,
      },
      ...portability,
      { kind: 'paragraph', text: `${view.employeeName} nous quitte libre de tout engagement.` },
      { kind: 'signatures', place: placeOf(employer), date: null, signers: [{ name: 'Pour l’employeur', role: employer.name }] },
      ...missingNote(view),
      { kind: 'note', text: `Mentions du certificat de travail : dates d’entrée et de sortie, emplois occupés (C. trav., art. L1234-19 et D1234-6), maintien des garanties (CSS, art. L911-8). ${DRAFT_NOTE}` },
    ],
    footer: `${employer.name}, certificat de travail`,
    fileName: `Certificat_de_travail_${fileNamePart(view.employeeName)}`,
  }
}

export function receiptDocument(view: EndOfContractView, employer: EmployerIdentity): GeneratedDocument {
  if (!view.lastPayslip) throw new ConflictError(`Calculez d’abord la paie du mois de la fin du contrat (${view.endDate.slice(5, 7)}/${view.endDate.slice(0, 4)}) : le reçu reprend les sommes de ce bulletin.`)
  const p = view.lastPayslip
  return {
    header: header(employer),
    title: 'Reçu pour solde de tout compte',
    subtitle: null,
    blocks: [
      {
        kind: 'paragraph',
        text: `Je soussigné(e) ${view.employeeName}, reconnais avoir reçu de ${employer.name}, pour solde de tout compte, en paiement des salaires, accessoires du salaire et de toutes indemnités dus au titre de l’exécution et de la cessation de mon contrat de travail, qui a pris fin le ${fr(view.endDate)}, la somme nette de ${eur(p.netPayCents)}, qui se décompose ainsi (bulletin de ${p.month.slice(5)}/${p.month.slice(0, 4)}) :`,
      },
      { kind: 'table', columns: ['Élément', 'Montant brut'], rows: p.items.map((i) => [i.label, eur(i.amountCents)]), numeric: [1] },
      { kind: 'paragraph', text: `Net payé : ${eur(p.netPayCents)}.` },
      {
        kind: 'paragraph',
        text: 'Ce reçu, établi en double exemplaire dont un m’est remis, peut être dénoncé dans les six mois qui suivent sa signature ; passé ce délai, il devient libératoire pour l’employeur pour les sommes qui y sont mentionnées (C. trav., art. L1234-20).',
      },
      { kind: 'signatures', place: placeOf(employer), date: null, signers: [{ name: view.employeeName, role: 'Le salarié' }, { name: 'Pour l’employeur', role: employer.name }] },
      { kind: 'note', text: DRAFT_NOTE },
    ],
    footer: `${employer.name}, solde de tout compte`,
    fileName: `Solde_de_tout_compte_${fileNamePart(view.employeeName)}`,
  }
}

export function franceTravailDocument(view: EndOfContractView, employer: EmployerIdentity, notice: string | null): GeneratedDocument {
  return {
    header: header(employer),
    title: 'Attestation employeur destinée à France Travail',
    subtitle: 'Données de la fin du contrat',
    blocks: [
      {
        kind: 'list',
        items: [
          `Salarié : ${view.employeeName}, ${view.jobTitle ?? 'emploi à compléter'}`,
          `Contrat : du ${fr(view.startDate)} au ${fr(view.endDate)}`,
          `Motif de la rupture : ${view.endReasonLabel ?? 'à renseigner dans la fiche du salarié'}${view.endReason ? ` (code DSN ${view.endReason})` : ''}`,
          `Préavis : ${notice ? (NOTICE_TYPES[notice] ?? notice) : 'à renseigner dans la fiche du salarié'}`,
          ...(view.agreement ? [`Convention collective : ${view.agreement.title}${view.agreement.classification ? `, ${view.agreement.classification}` : ''}`] : []),
        ],
      },
      ...(view.agreementNotice ? [{ kind: 'note' as const, text: view.agreementNotice.text }] : []),
      ...missingNote(view),
      { kind: 'heading', text: 'Salaires des douze derniers mois' },
      view.months.length > 0
        ? { kind: 'table', columns: ['Mois', 'Salaire brut'], rows: view.months.map((m) => [`${m.month.slice(5)}/${m.month.slice(0, 4)}`, eur(m.grossCents)]), numeric: [1] }
        : { kind: 'note', text: 'Aucun bulletin de ce contrat dans Kledg.' },
      ...(view.lastPayslip ? [{ kind: 'heading' as const, text: 'Sommes versées à la fin du contrat' }, { kind: 'table' as const, columns: ['Élément', 'Montant'], rows: view.lastPayslip.items.map((i) => [i.label, eur(i.amountCents)]), numeric: [1] }] : []),
      {
        kind: 'note',
        text: 'L’attestation est transmise à France Travail par le signalement de fin de contrat de la DSN (C. trav., art. R1234-9), que Kledg prépare sur la page DSN et que vous déposez sur net-entreprises.fr ; remettez-en une copie au salarié. Ce document reprend ses données pour la vérifier. Kledg n’envoie rien.',
      },
    ],
    footer: `${employer.name}, attestation France Travail`,
    fileName: `Attestation_France_Travail_${fileNamePart(view.employeeName)}`,
  }
}

/** The end of a contract as JSON, or one of its documents as a PDF. */
export async function endOfContract(companyId: string, query: EndOfContractQuery): Promise<EndOfContractView | GeneratedFile> {
  const view = await loadEndOfContract(companyId, query.contractId)
  if (query.format === 'json') return view
  if (!query.document) throw new ConflictError('Document requis : certificate, receipt ou france-travail.')
  const employer = await loadEmployerIdentity(companyId)
  const notice = query.document === 'france-travail' ? ((await prisma.employmentContract.findFirst({ where: { id: query.contractId, companyId }, select: { noticeType: true } }))?.noticeType ?? null) : null
  const doc = query.document === 'certificate' ? certificateDocument(view, employer) : query.document === 'receipt' ? receiptDocument(view, employer) : franceTravailDocument(view, employer, notice)
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
