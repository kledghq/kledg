/**
 * Online filing and online payment of the returns and taxes of the
 * calendar (docs/echeances.md): a company at the corporate tax files its
 * returns to the DGFiP online (CGI art. 1649 quater B quater) and pays its
 * taxes by télérèglement or direct debit (CGI art. 1681 septies, 1695
 * quater); a return filed or a tax paid otherwise costs a surcharge of
 * 0,2 % of the duties, 60 € at least (CGI art. 1738, 1:
 * electronicFilingSurcharge of @kledg/law).
 *
 * The user records how each return was filed and each tax paid in the
 * tracker; this module says which deadlines the duty covers and what a
 * deadline filed or paid otherwise costs. Pure: the Échéances page uses it
 * on the client.
 */

import { electronicFilingSurcharge, type LawSource } from '@kledg/law'
import { declarationKindOf, type TrackerRecord } from './status'
import { ELECTRONIC_FILING_RULES, ELECTRONIC_MEANS_SOURCES, ELECTRONIC_PAYMENT_RULES } from './law-missing'
import type { Deadline } from '@/lib/deadlines/types'

export const FILING_METHODS = ['online', 'edi', 'other'] as const
export type FilingMethod = (typeof FILING_METHODS)[number]
export const PAYMENT_METHODS = ['online', 'debit', 'other'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const FILING_METHOD_LABELS: Record<FilingMethod, string> = {
  online: 'En ligne (espace professionnel impots.gouv.fr)',
  edi: 'Par un partenaire EDI (expert-comptable, logiciel)',
  other: 'Autrement (papier, courrier)',
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  online: 'Télérèglement (espace professionnel)',
  debit: 'Prélèvement (à l’échéance ou mensuel)',
  other: 'Autrement (chèque, virement)',
}

export interface ElectronicMeans {
  /** The return is filed online (EFI or EDI). */
  onlineFiling: boolean
  /** The tax is paid by télérèglement or direct debit. */
  onlinePayment: boolean
  /** What the user recorded breaks the duty: surcharge of CGI 1738, 1, on the amount recorded (60 € at least). */
  surcharge: { surchargeCents: number; reason: 'filing' | 'payment' } | null
  /** In French: the duty, and the surcharge when it applies. */
  message: string | null
  sources: LawSource[]
}

const euros = (cents: number) => `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

export function electronicMeansOf(deadline: Pick<Deadline, 'ruleId' | 'date'>, record: Pick<TrackerRecord, 'amountCents' | 'filingMethod' | 'paymentMethod'> | null): ElectronicMeans {
  const kind = declarationKindOf(deadline)
  const onlineFiling = kind !== 'pay' && ELECTRONIC_FILING_RULES.has(deadline.ruleId)
  const onlinePayment = kind !== 'file' && ELECTRONIC_PAYMENT_RULES.has(deadline.ruleId)
  if (!onlineFiling && !onlinePayment) return { onlineFiling, onlinePayment, surcharge: null, message: null, sources: [] }
  const reason: 'filing' | 'payment' | null = onlineFiling && record?.filingMethod === 'other' ? 'filing' : onlinePayment && record?.paymentMethod === 'other' ? 'payment' : null
  const law = reason ? electronicFilingSurcharge({ asOf: deadline.date, dutiesCents: record?.amountCents ?? 0, documents: 1 }) : null
  const surcharge = reason && law?.applicable ? { surchargeCents: law.surchargeCents, reason } : null
  const duty =
    onlineFiling && onlinePayment
      ? 'Cette déclaration se dépose en ligne et l’impôt se paie par télérèglement ou prélèvement.'
      : onlineFiling
        ? 'Cette déclaration se dépose en ligne.'
        : 'Cet impôt se paie par télérèglement ou prélèvement.'
  const warning = surcharge
    ? ` ${surcharge.reason === 'filing' ? 'Déposée autrement' : 'Payé autrement'}, elle entraîne une majoration de 0,2 % des droits, 60 € au moins : ${euros(surcharge.surchargeCents)}${record?.amountCents ? '' : ' (montant non indiqué)'}.`
    : ''
  return { onlineFiling, onlinePayment, surcharge, message: `${duty}${warning}`, sources: [...ELECTRONIC_MEANS_SOURCES, ...(law?.applicable ? law.sources : [])] }
}
