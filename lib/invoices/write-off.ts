/**
 * Write-off of what is left unpaid of a sales invoice (créance
 * irrécouvrable), on plain values. Pure module (the dialog of the invoice
 * page uses it): the service write-off-invoice.service.ts books the plan.
 *
 * The entry, in the OD journal, on the day of the write-off:
 * - credit 411 (the customer's account of the invoice) for what is left
 *   unpaid, including tax: the receivable leaves the books;
 * - debit 654 "Pertes sur créances irrécouvrables" for its amount excluding
 *   tax (PCG art. 1221-65: "Les pertes sur créances irrécouvrables qui
 *   présentent un caractère habituel [...] sont enregistrées au débit du
 *   compte 654"): 6541 "Créances de l'exercice" when the invoice is of the
 *   fiscal year of the write-off, 6544 "Créances des exercices antérieurs"
 *   otherwise (PCG art. 1121-1, list of accounts in force on 2026-01-01;
 *   the former 6714 is no longer in it);
 * - debit 44571 for the VAT collected on that amount, taken back from the
 *   Treasury: CGI art. 272, 1 until 2026-12-31
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031817248),
 *   CIBS art. L214-14 from 2027-01-01
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525625),
 *   under the conditions of lostReceivableVat (lib/provisions/rules.ts,
 *   which calls Cibs_l214_12.minorationAbsenceRealisation, Cibs_l214_14.minorationIrrecouvrabilite, Cgi_272.recuperationTaxe of @kledg/law): until 2026, and
 *   after a liquidation judiciaire, the first invoice must have been
 *   corrected, by a duplicate bearing the mention of
 *   BOI-TVA-DED-40-10-20 (writeOffMention);
 * - debit 44574 for the VAT of services that still waited for the payment
 *   (CGI art. 269, 2, c): it never became due, nothing is taken back from
 *   the Treasury, it simply leaves the waiting account.
 *
 * The VAT of the unpaid part is the VAT of the invoice in proportion of
 * what is left in its total including tax, rounded half up; an invoice
 * never paid gives back its whole VAT.
 */

import * as Cgi269 from '@kledg/law/Cgi_269'
import * as CibsL2167 from '@kledg/law/Cibs_l216_7'
import { cents, date, money } from '@kledg/law/valeurs'
import { perteSurCreance } from '@kledg/law/Pcg_1221_65'
import { chargeExceptionnelle } from '@kledg/law/Pcg_1221_67'
import { chartAccount, listedOrNull } from '@/lib/accounting/pcg-labels'
import { lostReceivableVat, unpaidInvoiceMention } from '@/lib/provisions/rules'
import { formatCentsFr } from '@/lib/utils/money'

export const WRITE_OFF_EVENTS = ['irrecoverable', 'court_ordered_liquidation'] as const
export type WriteOffEvent = (typeof WRITE_OFF_EVENTS)[number]

export const WRITE_OFF_EVENT_LABELS: Record<WriteOffEvent, string> = {
  irrecoverable: 'Créance définitivement irrécouvrable',
  court_ordered_liquidation: 'Liquidation judiciaire du client prononcée',
}

/**
 * Account of the loss (`Pcg_1221_65.perteSurCreance`, `Pcg_1221_67.chargeExceptionnelle` of @kledg/law, PCG art. 1221-65 and
 * 1221-67): a habitual loss given the activity on 6541 (receivable of the
 * fiscal year of the write-off) or 6544 (earlier one); a loss that is not
 * habitual and is exceptional by its nature, on 678.
 */
export function lossAccountOf(input: { currentYear: boolean; exceptional: boolean }): { code: string; label: string } {
  const loss = perteSurCreance({ caractereHabituelIn: !input.exceptional, creanceDeLExerciceIn: input.currentYear })
  // LAW-IN-KLEDG: a loss that is not habitual goes to 678 when it is exceptional, PCG art. 1221-65 and 1221-67
  const account = loss.auCompte654 ? listedOrNull(loss.subdivision) : listedOrNull(chargeExceptionnelle({ exceptionnelleIn: input.exceptional, distingueeALEcritureIn: true }).compte)
  if (!account) throw new Error('No account for an irrecoverable receivable in PCG art. 1221-65 and 1221-67')
  return chartAccount(account)
}

export interface WriteOffInput {
  /** Day of the write-off (yyyy-mm-dd): the text in force that day decides. */
  day: string
  event: WriteOffEvent
  /** The first invoice was corrected: a duplicate bearing the mention was sent to the customer. */
  invoiceCorrected: boolean
  totalInclTaxCents: number
  /** VAT of the whole invoice. */
  totalVatCents: number
  /** What is left unpaid, including tax. */
  remainingCents: number
  /** VAT of the invoice still waiting on 44574 (services not paid yet). */
  pendingVatCents: number
}

export interface WriteOffPlan {
  /** Credit of the customer's account: what is left unpaid, including tax. */
  receivableCents: number
  /** Debit of 6541 or 6544: its amount excluding tax. */
  lossCents: number
  /** Debit of 44571: collected VAT taken back. */
  collectedVatCents: number
  /** Debit of 44574: VAT that never became due. */
  pendingVatCents: number
  /** The mention the duplicate of the invoice bears. */
  mention: string
  /** The correction of the first invoice is a condition of taking the VAT back on that day. */
  correctionRequired: boolean
  /** Why the collected VAT cannot be taken back yet (French); null when it can, or when there is none. */
  refusal: string | null
  /** Text in force on the day of the write-off for the VAT taken back. */
  source: string
}

/**
 * VAT of the unpaid part: the VAT of the invoice in proportion of what is
 * left in its total, rounded to the nearest cent, as a part payment makes
 * its share due (@kledg/law Cgi_269.taxeExigibleEncaissement, CGI art. 269,
 * 2; Cibs_l216_7.taxeGrevantContrepartie from 2027, read on the day of the
 * write-off); the whole VAT when nothing was paid.
 */
export function unpaidVatCents(day: string, totalVatCents: number, totalInclTaxCents: number, remainingCents: number): number {
  if (totalInclTaxCents <= 0 || remainingCents <= 0 || totalVatCents <= 0) return 0
  if (remainingCents >= totalInclTaxCents) return totalVatCents
  const dateAppreciationIn = date(day)
  const taxeIn = money(totalVatCents, 'vatCents')
  const prixIn = money(totalInclTaxCents, 'totalInclTaxCents')
  const part = money(remainingCents, 'paymentCents')
  // LAW-IN-KLEDG: VAT of a part of the price, CIBS art. L216-7 from 2027, CGI art. 269, 2 until 2026
  if (CibsL2167.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') return cents(CibsL2167.taxeGrevantContrepartie({ dateAppreciationIn, taxeIn, prixIn, perceptionIn: part }).taxeConstatee)
  if (Cgi269.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new RangeError(`No rule of CGI art. 269 on ${day}`)
  return cents(Cgi269.taxeExigibleEncaissement({ dateAppreciationIn, taxeIn, prixIn, encaissementIn: part }).taxeExigible)
}

/** The mention of the duplicate of the invoice sent to the customer (unpaidInvoiceMention, lib/provisions/rules.ts). */
export function writeOffMention(lossCents: number, vatCents: number): string {
  return unpaidInvoiceMention(formatCentsFr(lossCents), formatCentsFr(vatCents))
}

export function planWriteOff(input: WriteOffInput): WriteOffPlan {
  const receivableCents = Math.max(0, Math.min(input.remainingCents, input.totalInclTaxCents))
  const vatCents = unpaidVatCents(input.day, input.totalVatCents, input.totalInclTaxCents, receivableCents)
  const pendingVatCents = Math.min(Math.max(input.pendingVatCents, 0), vatCents)
  const collectedVatCents = vatCents - pendingVatCents
  const rule = lostReceivableVat({ asOf: input.day, event: input.event, invoiceCorrected: input.invoiceCorrected, vatCents: collectedVatCents })
  // The condition, whatever the answer given: asked without the correction
  const correctionRequired = collectedVatCents > 0 && !lostReceivableVat({ asOf: input.day, event: input.event, invoiceCorrected: false, vatCents: collectedVatCents }).recoverable
  return {
    receivableCents,
    lossCents: receivableCents - vatCents,
    collectedVatCents,
    pendingVatCents,
    mention: writeOffMention(receivableCents - vatCents, vatCents),
    correctionRequired,
    refusal: collectedVatCents > 0 && !rule.recoverable ? rule.reason : null,
    source: rule.source,
  }
}
