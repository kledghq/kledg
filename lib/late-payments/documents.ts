/**
 * The reminder of a customer invoice paid late or still unpaid, as a
 * document (lib/approval/documents, PDF and Markdown): what is due, the
 * penalties period by period at the rate of C. com. L441-10, II and the
 * fixed recovery indemnity of D441-5. Kledg drafts it; the company sends
 * it. Pure.
 */

import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { formatIsoDateFr } from '@/lib/utils/date'
import type { LateInvoice } from './load-late-payments.service'
import { defaultPenaltyMargin, formatRateBp } from './rules'

export interface ReminderCompany {
  name: string
  legalType: string | null
  capitalCents: number | null
  address: string | null
  siren: string | null
  rcsCity: string | null
  /** "société en liquidation" while the company is in liquidation (C. com. R123-237, 4°, lib/legal-mentions), null otherwise. */
  liquidation?: string | null
  /** Rate of the conditions of sale, null: the legal one. */
  agreedRateBp: number | null
}

const fileSafe = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')

export function reminderDocument(invoice: LateInvoice, company: ReminderCompany, today: string): GeneratedDocument {
  const { late } = invoice
  const ref = invoice.number ? `n° ${invoice.number}` : `du ${formatIsoDateFr(invoice.issueDate)}`
  const unpaid = late.outstandingCents > 0
  const indemnity = late.indemnityCents ?? 0
  const totalDue = late.outstandingCents + late.penaltyCents + indemnity
  // The agreed rate applies only where it is at least three times the legal interest rate (basis of latePaymentPenaltyRate)
  const agreed = company.agreedRateBp !== null && late.periods.some((p) => p.basis === 'agreed')
  const defaultRate = late.periods.some((p) => p.basis === 'default') || !agreed
  // The margin of the default rate over the ECB rate, from Ccom_l441_10.tauxPenalitesRetard of @kledg/law (rules.ts)
  const margin = String(defaultPenaltyMargin(today).points).replace('.', ',')
  const legalText = `au taux d’intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de ${margin} points (taux du 1er janvier pour le premier semestre, du 1er juillet pour le second)`
  const agreedText = agreed ? `au taux prévu par nos conditions générales de vente (${formatRateBp(company.agreedRateBp as number)} l’an)` : ''
  const rateText = agreed && defaultRate ? `${agreedText} ou, pour les périodes où ce taux est inférieur à trois fois le taux de l’intérêt légal, ${legalText}` : agreed ? agreedText : legalText
  const blocks: Block[] = [
    { kind: 'paragraph', text: `À l’attention de ${invoice.tiers.name}` },
    { kind: 'paragraph', text: `Objet : ${unpaid ? 'relance pour la facture' : 'pénalités de retard sur la facture'} ${ref}` },
    {
      kind: 'paragraph',
      text: unpaid
        ? `Notre facture ${ref} du ${formatIsoDateFr(invoice.issueDate)}, d’un montant de ${eur(invoice.totalInclTaxCents)} TTC, était payable au plus tard le ${formatIsoDateFr(invoice.dueDate)}. À ce jour, ${eur(late.outstandingCents)} restent dus, avec ${late.daysLate} jours de retard.`
        : `Notre facture ${ref} du ${formatIsoDateFr(invoice.issueDate)}, d’un montant de ${eur(invoice.totalInclTaxCents)} TTC, était payable au plus tard le ${formatIsoDateFr(invoice.dueDate)}. Elle a été réglée le ${formatIsoDateFr(late.paidOn as string)}, avec ${late.daysLate} jours de retard.`,
    },
    {
      kind: 'paragraph',
      text: `Conformément à l’article L441-10, II du Code de commerce, des pénalités de retard sont exigibles de plein droit le jour suivant la date de règlement figurant sur la facture, sans qu’un rappel soit nécessaire, ${rateText}. Tout professionnel en retard de paiement est en outre débiteur de plein droit d’une indemnité forfaitaire pour frais de recouvrement de ${eur(indemnity)} (article D441-5 du Code de commerce).`,
    },
    { kind: 'heading', text: 'Décompte des pénalités' },
    {
      kind: 'table',
      columns: ['Période', 'Jours', 'Montant impayé', 'Taux annuel', 'Pénalités'],
      numeric: [1, 2, 4],
      rows: late.periods.map((p) => [
        `du ${formatIsoDateFr(p.from)} au ${formatIsoDateFr(p.to)}`,
        String(p.days),
        eur(p.outstandingCents),
        p.rateBp === null ? 'non connu' : formatRateBp(p.rateBp),
        p.penaltyCents === null ? 'à calculer' : eur(p.penaltyCents),
      ]),
    },
    { kind: 'note', text: `Pénalités calculées sur le montant TTC restant dû chaque jour, sur une base de 365 jours${unpaid ? `, arrêtées au ${formatIsoDateFr(today)} : elles continuent de courir jusqu’au paiement` : ''}. Ni les pénalités ni l’indemnité ne sont soumises à la TVA.` },
    ...(late.complete ? [] : [{ kind: 'note' as const, text: 'Kledg ne connaît pas le taux d’une des périodes : le total ci-dessous est un minimum.' }]),
    {
      kind: 'table',
      columns: ['', 'Montant'],
      numeric: [1],
      rows: [
        ...(unpaid ? [['Reste dû sur la facture', eur(late.outstandingCents)]] : []),
        ['Pénalités de retard', eur(late.penaltyCents)],
        ['Indemnité forfaitaire pour frais de recouvrement', eur(indemnity)],
        ['Total à régler', eur(totalDue)],
      ],
    },
    {
      kind: 'paragraph',
      text: `Nous vous remercions de bien vouloir nous régler la somme de ${eur(totalDue)} dès réception de ce courrier. Si votre règlement nous est parvenu entre-temps, nous vous prions de ne pas tenir compte de la partie correspondante de ce courrier.`,
    },
    { kind: 'signatures', place: null, date: today, signers: [{ name: company.name, role: 'Pour la société' }] },
  ]
  return {
    header: [
      company.name,
      `${company.legalType ?? 'Société'}${company.capitalCents !== null ? ` au capital de ${eur(company.capitalCents)}` : ''}`,
      ...(company.address ? [company.address] : []),
      ...(company.siren ? [`SIREN ${company.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}${company.rcsCity ? ` RCS ${company.rcsCity}` : ''}`] : []),
      ...(company.liquidation ? [company.liquidation.charAt(0).toUpperCase() + company.liquidation.slice(1)] : []),
    ],
    title: unpaid ? 'Relance de facture impayée' : 'Pénalités de retard de paiement',
    subtitle: `Établi le ${formatIsoDateFr(today)}`,
    blocks,
    footer: `${company.name}, facture ${ref}`,
    fileName: `Relance_${fileSafe(invoice.tiers.name)}_${fileSafe(invoice.number ?? invoice.issueDate)}`,
  }
}
