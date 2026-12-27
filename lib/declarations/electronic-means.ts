/**
 * Online filing and online payment of the returns and taxes of the
 * calendar (docs/echeances.md), each from the article of @kledg/law that
 * requires it on the day of the deadline:
 * - filing: the IS return and its annexes (2067, the rents of DECLOYER),
 *   CVAE, taxe sur les salaires and prélèvements (CGI art. 1649 quater B
 *   quater, `Cgi_1649_quater_b_quater.declarationElectronique`), the VAT
 *   returns (`Ordonnance_2025_1247_49.declarationTVAElectronique`: CGI
 *   1649 quater B quater until 2026, CIBS art. D161-10 from 2027), the DAS2
 *   (CGI art. 89 A, `Cgi_89_a.transmissionInformatique`) and the IFU (CGI
 *   art. 242 ter, `Cgi_242_ter.declarationIFU`). No text requires the 2062
 *   online;
 * - payment: IS, CVAE, CFE, taxe sur les salaires and prélèvements by
 *   télérèglement or direct debit (CGI art. 1681 septies,
 *   `Cgi_1681_septies.telereglement`), the CFE by direct debit (CGI art.
 *   1681 sexies, `Cgi_1681_sexies.modeDePaiement`), the VAT by
 *   télérèglement (`Ordonnance_2025_1247_49.telereglementTVA`: CGI art.
 *   1695 quater until 2026, CIBS art. D171-2 from 2027).
 * A return filed or a tax paid otherwise costs a surcharge of 0,2 % of the
 * duties, 60 € at least (CGI art. 1738, 1: Cgi_1738.majorationTeleprocedure).
 *
 * The user records how each return was filed and each tax paid in the
 * tracker; this module says which deadlines the duty covers and what a
 * deadline filed or paid otherwise costs. Pure: the Échéances page uses it
 * on the client.
 */

import * as Cgi_89_a from '@kledg/law/Cgi_89_a'
import * as Cgi_242_ter from '@kledg/law/Cgi_242_ter'
import * as Cgi_1649_quater_b_quater from '@kledg/law/Cgi_1649_quater_b_quater'
import * as Cgi_1681_septies from '@kledg/law/Cgi_1681_septies'
import * as Cgi_1681_sexies from '@kledg/law/Cgi_1681_sexies'
import * as Cgi_1695_quater from '@kledg/law/Cgi_1695_quater'
import * as Cgi_1738 from '@kledg/law/Cgi_1738'
import * as Cibs_d161_10 from '@kledg/law/Cibs_d161_10'
import * as Cibs_d171_2 from '@kledg/law/Cibs_d171_2'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { UNIT, cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { declarationKindOf, type TrackerRecord } from './status'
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
  sources: TextSource[]
}

const uniqueSources = (list: TextSource[]) => list.filter((x, i) => list.findIndex((o) => o.label === x.label && o.url === x.url) === i)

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
  if (!textInForce(Cgi_1738, asOf)) return null
  const onLarge = cents(Cgi_1738.majorationTeleprocedure({ dateAppreciationIn: date(asOf), droitsIn: money(RATE_PROBE_CENTS), documentsIn: integer(1) }).montant)
  const onCent = cents(Cgi_1738.majorationTeleprocedure({ dateAppreciationIn: date(asOf), droitsIn: money(1), documentsIn: integer(1) }).montant)
  const percent = ((onLarge / RATE_PROBE_CENTS) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 4 })
  return { percent: `${percent} %`, minimum: wholeOrCents(onCent) }
}

/** Whether the law requires the means on the day, and the articles that say so. */
interface Duty {
  required: boolean
  sources: TextSource[]
}

const NONE: Duty = { required: false, sources: [] }

/** A return of CGI art. 1649 quater B quater, filed by a company at the corporate tax outside the franchise. */
function filedUnder1649(day: string, kind: (u: typeof UNIT) => Cgi_1649_quater_b_quater.Declaration): Duty {
  if (!textInForce(Cgi_1649_quater_b_quater, day)) return NONE
  const r = Cgi_1649_quater_b_quater.declarationElectronique({ dateAppreciationIn: date(day), typeDeDeclarationIn: kind(UNIT), franchiseIn: false })
  return { required: r.applicable && r.obligatoire, sources: textSources(day, [['CGI, art. 1649 quater B quater', Cgi_1649_quater_b_quater]]) }
}

/** A tax of CGI art. 1681 septies, paid by a company bound by art. 1649 quater B quater. */
function paidUnder1681Septies(day: string, kind: (u: typeof UNIT) => Cgi_1681_septies.Imposition): Duty {
  if (!textInForce(Cgi_1681_septies, day)) return NONE
  const r = Cgi_1681_septies.telereglement({ dateAppreciationIn: date(day), impositionIn: kind(UNIT), contribuable1649QuaterBQuaterIn: true })
  return { required: r.applicable && r.obligatoire, sources: textSources(day, [['CGI, art. 1681 septies', Cgi_1681_septies]]) }
}

/** The VAT return, CGI 1649 quater B quater until 2026, CIBS D161-10 from 2027. */
function vatFiling(day: string): Duty {
  const r = Ordonnance_2025_1247_49.declarationTVAElectronique({ dateAppreciationIn: date(day), franchiseIn: false, situationParticuliereIn: false })
  if (r.code.tag === 'AucunCode') return NONE
  const cited = r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? textSources(day, [['CIBS, art. D161-10', Cibs_d161_10]]) : textSources(day, [['CGI, art. 1649 quater B quater', Cgi_1649_quater_b_quater]])
  return { required: r.electronique, sources: cited }
}

/** The VAT paid, CGI 1695 quater until 2026, CIBS D171-2 from 2027. */
function vatPayment(day: string): Duty {
  const r = Ordonnance_2025_1247_49.telereglementTVA({ dateAppreciationIn: date(day) })
  if (r.code.tag === 'AucunCode') return NONE
  const cited = r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? textSources(day, [['CIBS, art. D171-2', Cibs_d171_2]]) : textSources(day, [['CGI, art. 1695 quater', Cgi_1695_quater]])
  return { required: r.obligatoire, sources: cited }
}

/** The CFE: by télérèglement (CGI 1681 septies) or by direct debit, never by transfer (CGI 1681 sexies, 3 and 4). */
function cfePayment(day: string): Duty {
  const septies = paidUnder1681Septies(day, Cgi_1681_septies.Imposition.CotisationFonciereDesEntreprises)
  if (!textInForce(Cgi_1681_sexies, day)) return septies
  const sexies = Cgi_1681_sexies.modeDePaiement({ dateAppreciationIn: date(day), impositionIn: Cgi_1681_sexies.Imposition.CotisationFonciereDesEntreprises(UNIT), montantIn: money(0), residentEtatDeLaListeIn: false })
  const required = sexies.applicable && sexies.paiementDematerialise
  return { required: septies.required || required, sources: [...septies.sources, ...(required ? textSources(day, [['CGI, art. 1681 sexies', Cgi_1681_sexies]]) : [])] }
}

const D = Cgi_1649_quater_b_quater.Declaration
const I = Cgi_1681_septies.Imposition

/** The online filing a return of the calendar asks on `day`, by rule. */
const FILING: Readonly<Record<string, (day: string) => Duty>> = {
  'tva-ca3': vatFiling,
  'tva-ca12': vatFiling,
  // The IS return and its annexes: the 2067 and the rents of the local professionnels (DECLOYER, CGI art. 1498 bis)
  liasse: (day) => filedUnder1649(day, D.ImpotSurLesSocietes),
  'is-cessation': (day) => filedUnder1649(day, D.ImpotSurLesSocietes),
  '2067': (day) => filedUnder1649(day, D.ImpotSurLesSocietes),
  decloyer: (day) => filedUnder1649(day, D.ImpotSurLesSocietes),
  das2: (day) => {
    if (!textInForce(Cgi_89_a, day)) return NONE
    const r = Cgi_89_a.transmissionInformatique({ dateAppreciationIn: date(day), typeDeDeclarationIn: Cgi_89_a.Declaration.Article240(UNIT) })
    return { required: r.applicable && r.obligatoire, sources: textSources(day, [['CGI, art. 89 A', Cgi_89_a]]) }
  },
  cvae: (day) => filedUnder1649(day, D.CotisationSurLaValeurAjoutee),
  'cvae-solde': (day) => filedUnder1649(day, D.CotisationSurLaValeurAjoutee),
  'ts-releve': (day) => filedUnder1649(day, D.TaxeSurLesSalaires),
  'ts-2502': (day) => filedUnder1649(day, D.TaxeSurLesSalaires),
  'dividendes-2777': (day) => filedUnder1649(day, D.PrelevementsEtRetenues),
  'dividendes-ifu': (day) => {
    if (!textInForce(Cgi_242_ter, day)) return NONE
    const r = Cgi_242_ter.declarationIFU({ dateAppreciationIn: date(day), revenusDeCapitauxMobiliersPayesIn: true, uniquementProduitsExoneres157In: false, uniquementDistributionsIntraGroupeIn: false })
    return { required: r.applicable && r.procedeInformatiqueObligatoire, sources: textSources(day, [['CGI, art. 242 ter', Cgi_242_ter]]) }
  },
}

/** The online payment a tax of the calendar asks on `day`, by rule. */
const PAYMENT: Readonly<Record<string, (day: string) => Duty>> = {
  'tva-ca3': vatPayment,
  'tva-ca12': vatPayment,
  'tva-acompte': vatPayment,
  'is-acompte': (day) => paidUnder1681Septies(day, I.ImpotSurLesSocietes),
  'is-solde': (day) => paidUnder1681Septies(day, I.ImpotSurLesSocietes),
  'cvae-acompte': (day) => paidUnder1681Septies(day, I.CotisationSurLaValeurAjoutee),
  'cvae-solde': (day) => paidUnder1681Septies(day, I.CotisationSurLaValeurAjoutee),
  'cfe-acompte': cfePayment,
  cfe: cfePayment,
  'ts-releve': (day) => paidUnder1681Septies(day, I.TaxeSurLesSalaires),
  'ts-2502': (day) => paidUnder1681Septies(day, I.TaxeSurLesSalaires),
  'dividendes-2777': (day) => paidUnder1681Septies(day, I.PrelevementsEtRetenues),
}

export function electronicMeansOf(deadline: Pick<Deadline, 'ruleId' | 'date'>, record: Pick<TrackerRecord, 'amountCents' | 'filingMethod' | 'paymentMethod'> | null): ElectronicMeans {
  const kind = declarationKindOf(deadline)
  const filing = kind !== 'pay' ? (FILING[deadline.ruleId]?.(deadline.date) ?? NONE) : NONE
  const payment = kind !== 'file' ? (PAYMENT[deadline.ruleId]?.(deadline.date) ?? NONE) : NONE
  const onlineFiling = filing.required
  const onlinePayment = payment.required
  if (!onlineFiling && !onlinePayment) return { onlineFiling, onlinePayment, surcharge: null, message: null, sources: [] }
  const reason: 'filing' | 'payment' | null = onlineFiling && record?.filingMethod === 'other' ? 'filing' : onlinePayment && record?.paymentMethod === 'other' ? 'payment' : null
  const law = reason && textInForce(Cgi_1738, deadline.date) ? Cgi_1738.majorationTeleprocedure({ dateAppreciationIn: date(deadline.date), droitsIn: money(record?.amountCents ?? 0, 'amountCents'), documentsIn: integer(1) }) : null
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
  return { onlineFiling, onlinePayment, surcharge, message: `${duty}${warning}`, sources: uniqueSources([...(onlineFiling ? filing.sources : []), ...(onlinePayment ? payment.sources : []), ...(law ? textSources(deadline.date, [['CGI, art. 1738, 1', Cgi_1738]]) : [])]) }
}
