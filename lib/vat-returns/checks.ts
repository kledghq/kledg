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
 *   company's, Kledg never changes it;
 * - trade with other member states (euTradeChecks): purchases of a supplier
 *   of another member state received without VAT and not self-assessed (the
 *   fine of CGI art. 1788 A, 4 on the VAT left off), purchases bearing
 *   another member state's VAT (claimed back through the French portal,
 *   CGI art. 289 D, never deducted on the return), the états récapitulatifs
 *   of the months of the period with the fines of art. 1788 A, 1 and 2, and
 *   the registers of goods moved between member states (CGI art. 286
 *   quater; CIBS art. L216-42 and L216-43).
 */

import { FOREIGN_VAT_ACCOUNT, euVatRefundClaimOn } from '@/lib/invoices/foreign-vat'
import { ca12BoxCodes, ca3BoxCodes, type VatReturnLines } from '@kledg/law'
import * as Cgi1788A from '@kledg/law/Cgi_1788_a'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'
import { euGoodsRegisterOn, type EuRegisterSituation } from './eu-goods-register'
import { vatOnBaseCents } from '@/lib/invoices/amounts'
import { reverseChargeDefaultRateBp } from '@/lib/invoices/reverse-charge'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import type { UnhandledAccount, UnidentifiedEntry } from './classify'
import { euStatementFines, type EuMonthStatement } from './eu-statements'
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
  id:
    | 'drafts'
    | 'bank'
    | 'rates'
    | 'accounts'
    | 'balances'
    | 'to-pay'
    | 'credit'
    | 'pending'
    | 'rejected'
    | 'paid-pending'
    | 'pending-deductible'
    | 'refund-minimum'
    | 'regime'
    | 'vehicle-taxes'
    | 'form-millesime'
    | 'reverse-charge-missing'
    | 'eu-vat-refund'
    | 'eu-statements'
    | 'eu-registers'
    | 'import-vat'
    | 'import-vat-base'
    | 'import-ca12'
    | 'stock-regularisation'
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
  /** Trade with other member states in the period (eu-statements.service.ts, loadEuPeriodFacts). */
  euTrade?: EuTradeFacts & { periodEnd: string }
}

/** What the invoices of a period say of the trade with other member states. */
export interface EuTradeFacts {
  /** Purchases from a supplier of another member state, without VAT and not reverse charged. */
  notSelfAssessed: Array<{ number: string; supplier: string; day: string; baseCents: number }>
  /** Purchases bearing another member state's VAT (not reverse charged). */
  /** country: the member state flagged on the invoice (foreign-vat.ts), its VAT booked to 4671; null: not flagged, its VAT booked at a French rate. */
  foreignVat: Array<{ number: string; supplier: string; vatCents: number; country?: string | null }>
  /** États récapitulatifs of the months of the period. */
  statements: EuMonthStatement[]
  /** Goods bought from or sold to another member state in the period. */
  goodsTrade: boolean
  /** Movements of the register recorded in the period (eu-goods-register.service.ts); absent: not read. */
  registerMovements?: number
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


const REGISTER_LABELS: Record<EuRegisterSituation, string> = {
  sentForTemporaryUseOrWorks: 'biens expédiés dans un autre État membre pour une utilisation temporaire ou des travaux',
  callOffStockSent: 'biens expédiés sous contrat d’appel de stocks',
  callOffStockReceived: 'biens reçus sous contrat d’appel de stocks',
  processing: 'biens reçus pour un travail à façon',
  worksOnGoodsReceived: 'biens reçus d’un autre État membre pour des travaux ou une expertise',
}

const STATEMENT_LABELS = { goods: 'État récapitulatif des livraisons intracommunautaires de biens', services: 'Déclaration européenne de services' } as const

/** The fine of CGI art. 1788 A on `day`, in cents, and the article; null when the version of the day has none (or before 2022). */
function formalityFine(day: string, manquement: Cgi1788A.Manquement, over: { count?: number; deductibleCents?: number } = {}): { fineCents: number; sources: Array<{ label: string; url: string }> } | null {
  const d = date(day)
  const text = textInForce(Cgi1788A, d)
  if (!text) return null
  const r = Cgi1788A.amende({ dateAppreciationIn: d, manquementIn: manquement, miseEnDemeureSansEffetIn: false, nombreDeManquementsIn: BigInt(over.count ?? 0), taxeCalculeeIn: money(0), sommeDeductibleIn: money(over.deductibleCents ?? 0, 'deductibleCents'), livraisonASoiMemeIn: false, coutsNonGrevesIn: money(0), baseDImpositionIn: money(0) })
  return r.prevue ? { fineCents: cents(r.amende), sources: [{ label: 'CGI, art. 1788 A', url: text.text?.url ?? '' }] } : null
}

const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * The checks of the trade with other member states (see the header), from
 * @kledg/law: `amende` of CGI art. 1788 A, the refund claim (CGI art. 289
 * D; CGI ann. II art. 242-0 R to U, euVatRefundClaimOn), the registers (CGI
 * art. 286 quater; CIBS art. L216-42 and L216-43, euGoodsRegisterOn).
 */
export function euTradeChecks(facts: EuTradeFacts & { periodEnd: string }): VatCheck[] {
  const checks: VatCheck[] = []
  const end = facts.periodEnd

  if (facts.notSelfAssessed.length > 0) {
    // The VAT left off, at the normal rate of the day of each purchase: what the fine of 1788 A, 4 is computed on
    const deductibleCents = facts.notSelfAssessed.reduce((t, p) => t + vatOnBaseCents(p.baseCents, reverseChargeDefaultRateBp(p.day) ?? 0), 0)
    const fine = formalityFine(end, Cgi1788A.Manquement.TaxeNonMentionnee(UNIT), { deductibleCents })
    const fineText =
      fine
        ? ` Si la société en est redevable et ne la déclare pas, la TVA déductible omise est sanctionnée d’une amende de 5 % (${fine.sources.map((s) => s.label).join(', ')}) : ${euros(fine.fineCents)} ici pour ${euros(deductibleCents)} de TVA au taux normal.`
        : ''
    checks.push({
      id: 'reverse-charge-missing',
      severity: 'warning',
      title: `${plural(facts.notSelfAssessed.length, 'achat', 'achats')} à un fournisseur d’un autre État membre sans TVA ni autoliquidation`,
      detail: `Un achat de biens (acquisition intracommunautaire) ou de services taxable en France auprès d’un fournisseur établi dans un autre État membre se déclare en autoliquidation : la société déclare la TVA et la déduit sur la même déclaration. Indiquez l’autoliquidation sur ${facts.notSelfAssessed.length > 1 ? 'ces factures' : 'cette facture'}, Kledg comptabilise alors la TVA.${fineText}`,
      link: { label: 'Voir les factures', page: 'invoices' },
      items: facts.notSelfAssessed.map((p) => `${p.number} (${p.supplier}) du ${formatIsoDateFr(p.day)} : ${euros(p.baseCents)} hors taxe`),
    })
  }

  if (facts.foreignVat.length > 0) {
    const vatCents = facts.foreignVat.reduce((t, p) => t + p.vatCents, 0)
    const year = end.slice(0, 4)
    const claim = euVatRefundClaimOn({ asOf: `${year}-12-31`, periodStart: `${year}-01-01`, vatCents: Math.max(vatCents, 0) })
    const claimText =
      claim?.canClaim
        ? ` Demandez son remboursement à l’État où elle a été payée, sur le portail de l’espace professionnel d’impots.gouv.fr, au plus tard le ${formatIsoDateFr(claim.lastDay)} pour l’année ${year} ; une demande annuelle porte sur au moins ${euros(claim.minimumCents)} de TVA (${claim.sources.map((s) => s.label).join(', ')}).`
        : ''
    checks.push({
      id: 'eu-vat-refund',
      severity: 'warning',
      title: 'TVA payée dans un autre État membre',
      detail: `${plural(facts.foreignVat.length, 'facture', 'factures')} d’un fournisseur établi dans un autre État membre ${facts.foreignVat.length > 1 ? 'portent' : 'porte'} sa TVA (${euros(vatCents)}). Elle ne se déduit pas sur la déclaration française : ${
        facts.foreignVat.every((p) => p.country)
          ? `Kledg la comptabilise au compte ${FOREIGN_VAT_ACCOUNT.root}, à demander à l’État qui l’a perçue (page Déclarations de TVA, remboursement de TVA étrangère).`
          : `indiquez sur la facture l’État membre de sa TVA, Kledg la comptabilise alors au compte ${FOREIGN_VAT_ACCOUNT.root} à se faire rembourser, et non en TVA déductible.`
      }${claimText}`,
      items: facts.foreignVat.map((p) => `${p.number} (${p.supplier}) : TVA ${p.country ? `de ${p.country} ` : ''}${euros(p.vatCents)}${p.country ? '' : ', État membre à indiquer'}`),
    })
  }

  if (facts.statements.length > 0) {
    const fines = euStatementFines(end)
    const fineText = fines
      ? ` Un état déposé en retard coûte ${euros(fines.lateCents)} (${euros(fines.lateAfterNoticeCents)} après une mise en demeure restée sans effet), chaque omission ou inexactitude ${euros(fines.perOmissionCents)}, au plus ${euros(fines.omissionsCapCents)} (${fines.sources.map((s) => s.label).join(', ')}).`
      : ''
    checks.push({
      id: 'eu-statements',
      severity: 'info',
      title: 'États récapitulatifs des opérations avec d’autres États membres',
      detail: `Les livraisons intracommunautaires de biens et les services dont le client acquitte la TVA dans un autre État membre se déclarent chaque mois, client par client avec son numéro de TVA, sur le service en ligne de la douane. Kledg les liste dans la carte des états récapitulatifs ci-dessous ; le dépôt vous revient.${fineText}`,
      items: facts.statements.map(
        (s) =>
          `${STATEMENT_LABELS[s.statement]}, ${monthLabel(s.month)} : ${plural(s.customers.length, 'client', 'clients')}, ${euros(s.totalCents)}${s.dueDate ? `, à déposer au plus tard le ${formatIsoDateFr(s.dueDate)}` : ''}`,
      ),
    })
  }

  if (facts.goodsTrade || (facts.registerMovements ?? 0) > 0) {
    const situations = (Object.keys(REGISTER_LABELS) as EuRegisterSituation[]).filter((situation) => euGoodsRegisterOn(end, situation).required === true)
    if (situations.length > 0) {
      const fine = formalityFine(end, Cgi1788A.Manquement.RegistresNonTenus(UNIT))
      const omission = formalityFine(end, Cgi1788A.Manquement.OmissionDansLesRegistres(UNIT), { count: 1 })
      const fineText =
        fine ? ` Des registres non tenus ou non présentés coûtent ${euros(fine.fineCents)}${omission ? `, chaque omission ${euros(omission.fineCents)}` : ''} (${fine.sources.map((s) => s.label).join(', ')}).` : ''
      const sources = euGoodsRegisterOn(end, situations[0])
      checks.push({
        id: 'eu-registers',
        severity: 'info',
        title: 'Registres des biens déplacés entre États membres',
        detail: `${(facts.registerMovements ?? 0) > 0 ? `Le registre des biens déplacés entre États membres compte ${plural(facts.registerMovements ?? 0, 'mouvement', 'mouvements')} sur la période (carte du registre ci-dessous).` : 'La société échange des biens avec d’autres États membres. Si elle déplace ses propres biens sans les vendre, elle tient un registre'}${sources.required !== null ? ` (${sources.sources.map((s) => s.label).join(', ')})` : ''}. Ces mouvements ne passent pas par une facture : enregistrez chacun dans la carte du registre ci-dessous, Kledg le tient avec vous.${fineText}`,
        items: situations.map((situation) => REGISTER_LABELS[situation]),
      })
    }
  }
  return checks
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
  if (input.euTrade) checks.push(...euTradeChecks(input.euTrade))
  return checks
}

/** The figures can be declared as computed: no blocking check. */
export function isReliable(checks: VatCheck[]): boolean {
  return checks.every((c) => c.severity !== 'blocking')
}
