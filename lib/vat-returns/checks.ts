/**
 * Consistency checks shown with a VAT return: what makes the figures
 * incomplete (blocking) and what deserves a look (warning). Pure: the
 * loader gathers the counts and balances, the tests feed plain values.
 *
 * Blocking, the return would be wrong or incomplete:
 * - draft entries dated in the period: only validated entries are
 *   declared (validation makes an entry definitive, PCG art. 1031-3);
 * - bank lines of the period not reconciled: their entries are probably
 *   missing (the VAT of a sale or a purchase is not in the books yet);
 * - VAT whose rate could not be read, and movements on VAT accounts the
 *   return does not read.
 * Warnings:
 * - the VAT accounts do not end the period at the amounts declared: an
 *   earlier return was not settled in the books (no settlement entry);
 * - the payment booked on 4455 differs from the amount of the previous
 *   return, or 4455 is not cleared once its deadline passed;
 * - the credit carried forward (44567) differs from the credit recorded on
 *   the previous return (CA3 line 22 must repeat line 27 of the previous
 *   return, CA12 line 24 line 51 of the previous CA12);
 * - the refund recorded with the filing is under the minimum of a request
 *   (CGI ann. II art. 242-0 C, LEGIARTI000030066036: 760 € on a monthly or
 *   quarterly return, 150 € for December, the fourth quarter and the
 *   annual return). Kledg keeps the amount the user declared: the
 *   administration rules on the request;
 * - the turnover passes a threshold of the régime simplifié (CIBS art.
 *   L162-4 and L162-5, lib/deadlines/engine.ts): the regime is the
 *   company's, Kledg never changes it.
 */

import { ca12BoxCodes, ca3BoxCodes, type VatReturnLines } from '@kledg/law'
import { formatCentsFr } from '@/lib/utils/money'
import type { UnhandledAccount, UnidentifiedEntry } from './classify'
import { VAT_FORMS_MILLESIME } from './forms'

/** Where the CA3 and the CA12 of the millésime Kledg prepares put the refund request and the credit carried (ca3BoxCodes, ca12BoxCodes of @kledg/law). */
function refundLinesOf(law: ReturnType<typeof ca3BoxCodes>, form: string): VatReturnLines['refund'] {
  if (!law.available) throw new Error(`Kledg ne connaît pas les lignes du formulaire ${form} (millésime ${law.millesime}).`)
  return law.refund
}
const CA3_REFUND = refundLinesOf(ca3BoxCodes(VAT_FORMS_MILLESIME), '3310-CA3-SD')
const CA12_REFUND = refundLinesOf(ca12BoxCodes(VAT_FORMS_MILLESIME), '3517-S-SD')

export type CheckSeverity = 'blocking' | 'warning' | 'info' | 'ok'

export interface VatCheck {
  id: 'drafts' | 'bank' | 'rates' | 'accounts' | 'balances' | 'to-pay' | 'credit' | 'pending' | 'rejected' | 'paid-pending' | 'pending-deductible' | 'refund-minimum' | 'regime' | 'vehicle-taxes' | 'form-millesime'
  severity: CheckSeverity
  title: string
  detail: string
  /** Page of the company that fixes it, relative to the company ("entries?status=draft"). */
  link?: { label: string; page: string }
  /** Details: entries, accounts, balances. */
  items?: string[]
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
/** "1 790,00 €": formatCentsFr already ends with the euro sign. */
const euros = (cents: number) => formatCentsFr(cents)

export interface BalanceRow {
  /** collected, autoliquidation, deductibleFixedAssets, deductibleOther. */
  group: string
  label: string
  /** Balance of the accounts at the end of the period without this period's settlement: credit for collected and 4452, debit for deductible. */
  balanceCents: number
  /** What the return takes from the period. */
  declaredCents: number
}

export interface CheckInput {
  drafts: { count: number; numbers: string[] }
  unreconciled: { count: number; totalCents: number }
  /** Posted bank operations of the period the bank then declined or reversed (#118). */
  rejectedPosted?: { count: number; totalCents: number }
  unidentified: UnidentifiedEntry[]
  unhandled: UnhandledAccount[]
  balances: BalanceRow[]
  toPay: {
    /** Credit balance of 4455 at the start of the period. */
    openingCents: number
    /** Debits of 4455 during the period (payments), settlement of this period left out. */
    paidCents: number
    /** Amount due on the previous return as recorded when it was filed, null when not recorded. */
    previousDueCents: number | null
    /** The previous return's deadline is past (its payment should be booked). */
    previousDeadlinePassed: boolean
  }
  credit: { carriedCents: number; previousCreditCents: number | null }
  pendingCollectedCents: number
  /** VAT of purchased services debited to 44588 in the period, deductible once paid (#120). */
  pendingDeductibleCents?: number
  /** Numbers of sales paid (lettered) whose VAT due on receipt still waits in 44574 (#121). */
  paidPendingInvoices?: string[]
  /** The refund recorded with the filing (CA3 line 26, CA12 line 50) and the minimum of a request, whole euros (compute.ts). */
  refund?: { form: 'CA3' | 'CA12'; refundEuros: number; minimumEuros: number | null; underMinimum: boolean }
  /** Warnings on the regime of the period (thresholds of the régime simplifié), as the deadline engine words them. */
  regimeWarnings?: string[]
}

/**
 * The warning of a refund request under the minimum of CGI ann. II art.
 * 242-0 C, null when the request reaches it: shared by the worksheet and
 * the record of the filing (record-vat-filing.service.ts).
 */
export function refundMinimumWarning(refund: NonNullable<CheckInput['refund']>): string | null {
  if (!refund.underMinimum || refund.minimumEuros === null) return null
  const minimum = `${refund.minimumEuros}\u00a0€`
  return refund.form === 'CA3'
    ? `Le remboursement demandé (${euros(refund.refundEuros * 100)}) est inférieur au minimum de ${minimum} d’une demande sur cette déclaration (CGI, annexe II, art. 242-0 C). L’administration peut rejeter la demande ; le crédit se reporte alors sur la déclaration suivante.`
    : `Le remboursement demandé (${euros(refund.refundEuros * 100)}) repose sur un crédit ou une demande inférieurs à ${minimum} : sur la déclaration annuelle, le crédit de la ligne 29 ne se rembourse qu’à partir de ${minimum}, sauf cession, décès ou entrée dans un groupe TVA (CGI, annexe II, art. 242-0 C ; cadre ${CA12_REFUND.cadre} de la CA12). L’administration peut rejeter la demande ; le crédit se reporte alors sur la déclaration suivante.`
}


export function vatChecks(input: CheckInput): VatCheck[] {
  const checks: VatCheck[] = []

  checks.push(
    input.drafts.count > 0
      ? {
          id: 'drafts',
          severity: 'blocking',
          title: `${plural(input.drafts.count, 'écriture', 'écritures')} en brouillon sur la période`,
          detail: 'Seules les écritures validées sont déclarées. Validez ou supprimez les brouillons de la période, puis revenez à la déclaration.',
          link: { label: 'Voir les brouillons', page: 'entries?statut=brouillon' },
          items: input.drafts.numbers,
        }
      : { id: 'drafts', severity: 'ok', title: 'Aucune écriture en brouillon sur la période', detail: 'Toutes les écritures de la période sont validées.' },
  )

  checks.push(
    input.unreconciled.count > 0
      ? {
          id: 'bank',
          severity: 'blocking',
          title: `${plural(input.unreconciled.count, 'opération bancaire', 'opérations bancaires')} non ${input.unreconciled.count > 1 ? 'rapprochées' : 'rapprochée'} sur la période`,
          detail: `Pour ${euros(input.unreconciled.totalCents)} : leurs écritures manquent peut-être, et avec elles leur TVA. Rapprochez-les avant de déclarer.`,
          link: { label: 'Rapprocher', page: 'reconciliation' },
        }
      : { id: 'bank', severity: 'ok', title: 'Opérations bancaires de la période rapprochées', detail: 'Chaque opération bancaire de la période a son écriture.' },
  )

  if (input.unidentified.length > 0) {
    checks.push({
      id: 'rates',
      severity: 'blocking',
      title: `Taux de TVA à déterminer sur ${plural(input.unidentified.length, 'écriture', 'écritures')}`,
      detail: `La TVA de ${input.unidentified.length > 1 ? 'ces écritures' : 'cette écriture'} ne correspond à aucun taux unique (plusieurs taux sans facture, ou une base hors des comptes 6, 7 et 2). Elle est comprise dans le total ; répartissez-la à la main sur les lignes de taux.`,
      items: input.unidentified.map((u) => `N° ${u.number} du ${u.date.slice(8, 10)}/${u.date.slice(5, 7)}/${u.date.slice(0, 4)} : TVA ${euros(u.vatCents)}, base ${euros(u.baseCents)}`),
    })
  }

  if (input.unhandled.length > 0) {
    checks.push({
      id: 'accounts',
      severity: 'blocking',
      title: 'Mouvements sur des comptes de TVA que Kledg ne déclare pas',
      detail: 'Taxes assimilées, TVA récupérée d’avance ou compte de TVA général : Kledg ne sait pas sur quelle ligne les porter. Vérifiez ces écritures et complétez la déclaration à la main.',
      items: input.unhandled.map((u) => `Compte ${u.code} : ${u.netCents >= 0 ? 'débit' : 'crédit'} net de ${euros(Math.abs(u.netCents))}`),
    })
  }

  const unbalanced = input.balances.filter((b) => b.balanceCents !== b.declaredCents)
  checks.push(
    unbalanced.length > 0
      ? {
          id: 'balances',
          severity: 'warning',
          title: 'Comptes de TVA non soldés par les déclarations précédentes',
          detail:
            'À la fin de la période, les comptes de TVA devraient porter exactement les montants de cette déclaration. Un écart vient en général d’une déclaration précédente non passée en écriture, ou d’une écriture de TVA hors période : préparez les écritures de liquidation des périodes précédentes.',
          items: unbalanced.map((b) => `${b.label} : solde ${euros(b.balanceCents)}, déclaré ${euros(b.declaredCents)}, écart ${euros(b.balanceCents - b.declaredCents)}`),
        }
      : { id: 'balances', severity: 'ok', title: 'Comptes de TVA cohérents avec la déclaration', detail: 'Les soldes des comptes de TVA à la fin de la période correspondent aux montants déclarés.' },
  )

  const { toPay } = input
  const endCents = toPay.openingCents - toPay.paidCents
  const paymentMismatch = toPay.previousDueCents !== null && toPay.previousDeadlinePassed && toPay.paidCents !== toPay.previousDueCents
  const notCleared = toPay.previousDeadlinePassed && endCents !== 0
  if (paymentMismatch || notCleared) {
    const items = [`Solde du compte 4455 au début de la période : ${euros(toPay.openingCents)}`, `Paiements de la période : ${euros(toPay.paidCents)}`]
    if (toPay.previousDueCents !== null) items.push(`Montant de la déclaration précédente : ${euros(toPay.previousDueCents)}`)
    checks.push({
      id: 'to-pay',
      severity: 'warning',
      title: 'Le compte 4455 ne correspond pas au paiement de la déclaration précédente',
      detail: 'Après son échéance, le paiement de la déclaration précédente solde le compte 4455. Vérifiez l’écriture de liquidation précédente et l’écriture de paiement.',
      items,
    })
  } else if (toPay.previousDeadlinePassed && (toPay.openingCents !== 0 || toPay.paidCents !== 0)) {
    checks.push({ id: 'to-pay', severity: 'ok', title: 'Paiement de la déclaration précédente comptabilisé', detail: `Le compte 4455 est soldé par un paiement de ${euros(toPay.paidCents)}.` })
  }

  if (input.credit.previousCreditCents !== null && input.credit.previousCreditCents !== input.credit.carriedCents) {
    checks.push({
      id: 'credit',
      severity: 'warning',
      title: 'Le crédit reporté diffère de la déclaration précédente',
      detail: `Le crédit à reporter doit reprendre celui de la déclaration précédente (ligne ${CA3_REFUND.carriedLine} de la CA3, ligne ${CA12_REFUND.carriedLine} de la CA12). Kledg lit le solde du compte 44567 au début de la période.`,
      items: [`Solde du compte 44567 : ${euros(input.credit.carriedCents)}`, `Crédit de la déclaration précédente : ${euros(input.credit.previousCreditCents)}`],
    })
  }

  const refundWarning = input.refund ? refundMinimumWarning(input.refund) : null
  if (refundWarning) {
    checks.push({
      id: 'refund-minimum',
      severity: 'warning',
      title: 'Remboursement demandé inférieur au minimum d’une demande',
      detail: `${refundWarning} Kledg garde le montant que vous avez déclaré.`,
    })
  }

  if (input.regimeWarnings && input.regimeWarnings.length > 0) {
    checks.push({ id: 'regime', severity: 'warning', title: 'Seuil du régime simplifié de TVA dépassé d’après les comptes', detail: input.regimeWarnings.join(' ') })
  }

  if (input.rejectedPosted && input.rejectedPosted.count > 0) {
    checks.push({
      id: 'rejected',
      severity: 'warning',
      title: `${plural(input.rejectedPosted.count, 'opération comptabilisée', 'opérations comptabilisées')} puis ${input.rejectedPosted.count > 1 ? 'refusées ou annulées' : 'refusée ou annulée'} par la banque`,
      detail: `Pour ${euros(input.rejectedPosted.totalCents)}\u00a0: aucun argent n'a bougé, mais leur écriture (et sa TVA) est restée. Contre-passez-la ou supprimez le brouillon.`,
      link: { label: 'Voir les transactions', page: 'transactions' },
    })
  }

  if (input.paidPendingInvoices && input.paidPendingInvoices.length > 0) {
    const count = input.paidPendingInvoices.length
    checks.push({
      id: 'paid-pending',
      severity: 'warning',
      title: `${plural(count, 'facture payée', 'factures payées')} dont la TVA attend encore le paiement`,
      detail:
        "Ces factures de prestations sont lettrées avec leur règlement, mais leur TVA est restée en attente (44574 pour une vente, 44588 pour un achat)\u00a0: elle n'est déclarée ou déduite sur aucune période (CGI art. 269, 2, c et 271, I-2). Délettrez la facture et enregistrez son règlement depuis la facture, ou passez vous-même l'écriture vers 44571 ou 44566 à la date du paiement.",
      link: { label: 'Voir les factures', page: 'invoices' },
      items: input.paidPendingInvoices,
    })
  }

  if (input.pendingDeductibleCents && input.pendingDeductibleCents > 0) {
    checks.push({
      id: 'pending-deductible',
      severity: 'info',
      title: 'TVA déductible en attente de paiement',
      detail: `${euros(input.pendingDeductibleCents)} de TVA sur des prestations achetées attendent leur paiement (compte 44588)\u00a0: elle sera déduite sur la période où vous paierez vos fournisseurs (CGI art. 271, I-2), sauf pour un fournisseur qui a opté pour les débits.`,
    })
  }

  if (input.pendingCollectedCents > 0) {
    checks.push({
      id: 'pending',
      severity: 'info',
      title: 'TVA en attente d’encaissement',
      detail: `${euros(input.pendingCollectedCents)} de TVA sur des prestations de services attendent leur paiement (compte 44574) : elle sera déclarée sur la période où les clients paieront (CGI art. 269, 2, c).`,
    })
  }
  return checks
}

/** The figures can be declared as computed: no blocking check. */
export function isReliable(checks: VatCheck[]): boolean {
  return checks.every((c) => c.severity !== 'blocking')
}
