/**
 * Online filing and online payment of the returns and taxes of the
 * calendar (docs/echeances.md): a company at the corporate tax files its
 * returns to the DGFiP online (CGI art. 1649 quater B quater) and pays its
 * taxes by télérèglement or direct debit (CGI art. 1681 septies, 1695
 * quater); a return filed or a tax paid otherwise costs a surcharge of
 * 0,2 % of the duties, 60 € at least (CGI art. 1738, 1:
 * Cgi_1738.majorationTeleprocedure of @kledg/law).
 *
 * The user records how each return was filed and each tax paid in the
 * tracker; this module says which deadlines the duty covers and what a
 * deadline filed or paid otherwise costs. Pure: the Échéances page uses it
 * on the client.
 */

import type { LawSource } from '@kledg/law'
import * as Cgi1738 from '@kledg/law/Cgi_1738'
import { cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { textSources } from '@/lib/law/text-source'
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
const wholeOrCents = (cents: number) => (cents % 100 === 0 ? `${(cents / 100).toLocaleString('fr-FR')} €` : euros(cents))

/** Duties large enough for the rate of CGI 1738, 1 to pass the minimum and read exactly: 10 000 000 €. */
const RATE_PROBE_CENTS = 1_000_000_000

/**
 * The terms of the surcharge on `asOf`, as Cgi_1738.majorationTeleprocedure of
 * @kledg/law gives them: its rate (the surcharge on large duties) and its
 * minimum (the surcharge on one cent of duties). Null when the law holds no
 * version for that day.
 */
function surchargeTerms(asOf: string): { percent: string; minimum: string } | null {
  if (!textInForce(Cgi1738, asOf)) return null
  const onLarge = cents(Cgi1738.majorationTeleprocedure({ dateAppreciationIn: date(asOf), droitsIn: money(RATE_PROBE_CENTS), documentsIn: integer(1) }).montant)
  const onCent = cents(Cgi1738.majorationTeleprocedure({ dateAppreciationIn: date(asOf), droitsIn: money(1), documentsIn: integer(1) }).montant)
  const percent = ((onLarge / RATE_PROBE_CENTS) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 4 })
  return { percent: `${percent} %`, minimum: wholeOrCents(onCent) }
}

export function electronicMeansOf(deadline: Pick<Deadline, 'ruleId' | 'date'>, record: Pick<TrackerRecord, 'amountCents' | 'filingMethod' | 'paymentMethod'> | null): ElectronicMeans {
  const kind = declarationKindOf(deadline)
  const onlineFiling = kind !== 'pay' && ELECTRONIC_FILING_RULES.has(deadline.ruleId)
  const onlinePayment = kind !== 'file' && ELECTRONIC_PAYMENT_RULES.has(deadline.ruleId)
  if (!onlineFiling && !onlinePayment) return { onlineFiling, onlinePayment, surcharge: null, message: null, sources: [] }
  const reason: 'filing' | 'payment' | null = onlineFiling && record?.filingMethod === 'other' ? 'filing' : onlinePayment && record?.paymentMethod === 'other' ? 'payment' : null
  const law = reason && textInForce(Cgi1738, deadline.date) ? Cgi1738.majorationTeleprocedure({ dateAppreciationIn: date(deadline.date), droitsIn: money(record?.amountCents ?? 0, 'amountCents'), documentsIn: integer(1) }) : null
  const surcharge = reason && law ? { surchargeCents: cents(law.montant), reason } : null
  const duty =
    onlineFiling && onlinePayment
      ? 'Cette déclaration se dépose en ligne et l’impôt se paie par télérèglement ou prélèvement.'
      : onlineFiling
        ? 'Cette déclaration se dépose en ligne.'
        : 'Cet impôt se paie par télérèglement ou prélèvement.'
  const terms = surcharge ? surchargeTerms(deadline.date) : null
  const warning = surcharge
    ? ` ${surcharge.reason === 'filing' ? 'Déposée autrement' : 'Payé autrement'}, elle entraîne une majoration${terms ? ` de ${terms.percent} des droits, ${terms.minimum} au moins` : ''} : ${euros(surcharge.surchargeCents)}${record?.amountCents ? '' : ' (montant non indiqué)'}.`
    : ''
  return { onlineFiling, onlinePayment, surcharge, message: `${duty}${warning}`, sources: [...ELECTRONIC_MEANS_SOURCES, ...(law ? textSources(deadline.date, [['CGI, art. 1738, 1', Cgi1738]]) : [])] }
}
