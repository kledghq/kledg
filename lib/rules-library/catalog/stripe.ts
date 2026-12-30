/**
 * Templates of the Stripe connection (lib/banking/providers/stripe): the
 * lines of a Stripe account carry an operation type (stripe.charge,
 * stripe.fee, stripe.payout...) that these rules match on, never a bank
 * label. Kledg adds them to the company when Stripe is connected
 * (lib/banking/stripe-setup.service.ts); they stay ordinary rules the user
 * edits.
 *
 * - Payments and refunds: a sale at 20 % on 706, VAT collected on the
 *   amount received (CGI art. 278). A company selling goods (707), at
 *   another rate or abroad changes the rule.
 * - Fees on payments: commissions on payment services, exempt (CGI art.
 *   261 C, 1°), which Stripe bills without VAT to French accounts. This is
 *   the treatment of the "Commissions de paiement en ligne" category of the
 *   simple mode.
 * - Stripe's software fees (Billing, Radar, Stripe Tax): a service of a
 *   supplier established in Ireland, billed without VAT, self-assessed at
 *   20 % (CGI art. 283, 2 until 2026-12-31, CIBS art. L215-5 from 2027-01-01).
 * - Payouts: an internal transfer (PCG art. 1215-58, compte 58), debited
 *   on the Stripe side and credited on the bank side, so the 58 account
 *   nets to zero once both lines are posted.
 */

import { CREDIT, DEBIT, collectedVatLine, exemptionToday, frenchPercent, labelMatches, noVatLine, operationTypeMatches, normalRateArticle, pcgListAccount, reverseChargeArticles, selfAssessedLine, templateVatRates, type RuleTemplate } from '../template'
import { SOURCES } from './sources'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import { date, UNIT } from '@kledg/law/valeurs'
import { lawToday } from '@/lib/utils/law-format'

/** The normal rate of today (Cibs_l213_151.niveauxTaux, Cibs_l213_167.tauxParticuliers, Cibs_l213_190.tauxParticuliers of @kledg/law, read when the catalogue loads), for the copy. */
const NORMAL = frenchPercent(templateVatRates().normal)
/** 58 Virements internes, from the list of PCG art. 1121-1 (pcgListAccount). */
const INTERNAL_TRANSFERS = pcgListAccount('58')

const SALE_WHY =
  `Vente au taux normal de ${NORMAL} % (${normalRateArticle()}), TVA prise sur le montant payé par le client. Vous vendez des biens (707), à un autre taux ou hors de France : changez le compte ou le taux de la règle.`

const TRANSFER_WHY = `Un virement entre deux comptes de la société n'est pas une opération soumise à la TVA : il passe par le compte ${INTERNAL_TRANSFERS.code} « ${INTERNAL_TRANSFERS.label} ».`

/**
 * 706 Prestations de services and 6278 Autres frais et commissions sur
 * prestations de services, from the list of PCG art. 1121-1 by what they
 * record (Pcg_1121_1.compteDuRole of @kledg/law, read when the catalogue loads).
 * Booking Stripe payments as services is Kledg's default.
 */
const listed = (role: Pcg_1121_1.Role) => {
  const day = lawToday()
  const r = Pcg_1121_1.compteDuRole({ dateAppreciationIn: date(day), roleIn: role })
  if (!r.applicable) throw new Error(`PCG art. 1121-1: aucune règle de @kledg/law au ${day}`)
  return String(r.numero)
}
const SERVICES = listed(Pcg_1121_1.Role.PrestationsDeServices(UNIT))
const SERVICE_FEES = listed(Pcg_1121_1.Role.AutresFraisEtCommissionsSurPrestations(UNIT))

export const STRIPE_TEMPLATES: RuleTemplate[] = [
  {
    id: 'stripe-paiements',
    name: 'Paiements reçus sur Stripe',
    category: 'stripe',
    description: `Paiements de vos clients sur le compte Stripe, au montant payé (frais à part), en ventes de prestations de services (${SERVICES}) à ${NORMAL}\u00a0%. Un paiement Checkout ou Payment Link dont Stripe a calculé la taxe est passé avant, avec cette taxe, par taux et par pays\u00a0: la règle ne prend que les autres.`,
    conditions: [CREDIT, operationTypeMatches('^stripe\\.(charge|payment)$', 'Paiement reçu sur le compte Stripe')],
    lines: [collectedVatLine(SERVICES)],
    vat: { treatment: 'collected', why: SALE_WHY },
    sources: [SOURCES.standardRate],
    samples: { match: ['Paiement', 'Paiement : Subscription creation'], operationType: 'stripe.charge' },
  },
  {
    id: 'stripe-remboursements',
    name: 'Remboursements Stripe',
    category: 'stripe',
    description: `Remboursements à vos clients depuis le compte Stripe\u00a0: ils annulent la vente et sa TVA à ${NORMAL}\u00a0% (${SERVICES}). Le remboursement d’un paiement passé avec la taxe de Stripe reprend cette taxe, avant la règle.`,
    conditions: [DEBIT, operationTypeMatches('^stripe\\.(refund|payment_refund)$', 'Remboursement depuis le compte Stripe')],
    lines: [collectedVatLine(SERVICES, 'debit')],
    vat: { treatment: 'collected', why: `${SALE_WHY} Le remboursement réduit la TVA collectée.` },
    sources: [SOURCES.standardRate],
    samples: { match: ['Remboursement', 'Remboursement : REFUND FOR CHARGE'], operationType: 'stripe.refund' },
  },
  {
    id: 'stripe-commissions',
    name: 'Commissions Stripe',
    category: 'stripe',
    description: `Commissions que Stripe prend sur chaque paiement, remboursement ou conversion, en frais et commissions (${SERVICE_FEES}).`,
    conditions: [DEBIT, operationTypeMatches('^stripe\\.fee$', 'Frais Stripe sur une opération')],
    lines: [noVatLine(SERVICE_FEES)],
    vat: {
      treatment: 'none',
      why: `Commissions sur des services de paiement, exonérées (${exemptionToday({ kind: 'money_transfer' }).provision}) : Stripe les facture sans TVA aux comptes français. Si sa facture mensuelle mentionne l'autoliquidation, passez la ligne en TVA intracommunautaire.`,
    },
    sources: [SOURCES.bankFees, SOURCES.stripeFees],
    samples: { match: ['Frais Stripe : paiement ch_3QxYz', 'Frais Stripe : remboursement re_3QxYz'], operationType: 'stripe.fee' },
  },
  {
    id: 'stripe-frais-logiciels',
    name: 'Frais des logiciels Stripe',
    category: 'stripe',
    description: `Frais de Stripe Billing, Radar ou Stripe Tax, prélevés sur le solde Stripe, en frais et commissions (${SERVICE_FEES}).`,
    conditions: [DEBIT, operationTypeMatches('^stripe\\.service_fee$', 'Frais des logiciels Stripe')],
    lines: [selfAssessedLine(SERVICE_FEES, 'intracom')],
    vat: {
      treatment: 'self-assessed',
      why: `Stripe facture ces services depuis l'Irlande, sans TVA, à une entreprise qui lui a donné son numéro de TVA : la société autoliquide ${NORMAL} % (${reverseChargeArticles()}), déductible et due dans la même écriture.`,
    },
    sources: [SOURCES.reverseCharge, SOURCES.stripeFees],
    samples: { match: ['Frais Stripe', 'Frais Stripe Tax'], operationType: 'stripe.service_fee' },
  },
  {
    id: 'stripe-virements-sortants',
    name: 'Virements du compte Stripe vers la banque',
    category: 'stripe',
    description: `Virements du solde Stripe vers votre compte bancaire, côté Stripe : en virements internes (${INTERNAL_TRANSFERS.code}), soldés par le virement reçu en banque.`,
    conditions: [DEBIT, operationTypeMatches('^stripe\\.payout$', 'Virement du compte Stripe vers la banque')],
    lines: [noVatLine(INTERNAL_TRANSFERS.code)],
    vat: { treatment: 'none', why: TRANSFER_WHY },
    sources: [SOURCES.scope],
    samples: { match: ['Virement vers votre banque', 'Virement vers votre banque : STRIPE PAYOUT'], operationType: 'stripe.payout' },
  },
  {
    id: 'stripe-virements-recus',
    name: 'Virements Stripe reçus (compte Stripe connecté)',
    category: 'stripe',
    description:
      `Virements de Stripe reçus sur votre compte bancaire quand le compte Stripe est connecté à Kledg : en virements internes (${INTERNAL_TRANSFERS.code}), comme le virement côté Stripe.`,
    conditions: [CREDIT, labelMatches('\\bstripe\\b', 'STRIPE')],
    lines: [noVatLine(INTERNAL_TRANSFERS.code, 'credit')],
    vat: { treatment: 'none', why: TRANSFER_WHY },
    sources: [SOURCES.scope],
    samples: { match: ['STRIPE', 'VIR SEPA STRIPE PAYMENTS EUROPE'], noMatch: ['CB STRIPES CAFE'] },
  },
]
