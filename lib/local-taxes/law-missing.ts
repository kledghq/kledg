/**
 * The rules of the local taxes of a simple company (one office rented or a
 * domiciliation) that @kledg/law does not give yet (0.16.0), each behind a
 * function shaped like the law function expected from kledghq/law, with a
 * LAW-MISSING note and its source. Pure and client-safe (the deadlines
 * engine and the page share them).
 */

import { type LawSource } from '@kledg/law'
import * as Cgi1679quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi1731b from '@kledg/law/Cgi_1731_b'
import * as Cgian41990 from '@kledg/law/Cgian4_199_0'
import { date, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { textSources } from '@/lib/law/text-source'
import type { Occupancy } from '@/lib/premises/law-missing'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'

export const BOI_CFE_PAYMENT: LawSource = { label: 'BOI-IF-CFE-40-10, § 110 (date limite de paiement du solde de CFE fixée au 15 décembre)', url: `${BOFIP}291-PGP.html/identifiant=BOI-IF-CFE-40-10-20240925` }
export const BOI_REC_POSTPONEMENT: LawSource = { label: 'BOI-REC-PRO-20-10, § 30 (acompte de CFE payé au plus tard le 15 juin, reporté au premier jour ouvrable suivant)', url: `${BOFIP}2045-PGP.html/identifiant=BOI-REC-PRO-20-10-20190109` }
export const CGI_ANN4_199_0: LawSource = { label: 'CGI, annexe IV, art. 199-0 (date limite de paiement prorogée au premier jour ouvrable suivant)', url: `${LEGIFRANCE}LEGIARTI000006301997` }
export const BOI_CFE_DECLA: LawSource = { label: 'BOI-IF-CFE-30 (obligations déclaratives : déclaration initiale et modificative)', url: `${BOFIP}3957-PGP.html/identifiant=BOI-IF-CFE-30-20211201` }
export const BOI_CFE_MINIMUM: LawSource = { label: 'BOI-IF-CFE-20-20-40-10, § 70 (redevable domicilié sans local : cotisation minimum au lieu de la domiciliation)', url: `${BOFIP}9617-PGP.html/identifiant=BOI-IF-CFE-20-20-40-10-20230628` }
export const BOI_CVAE_DECLA: LawSource = { label: 'BOI-CVAE-DECLA-10, § 20 (dispense de 1330-CVAE : un seul établissement, cadre CVAE de la déclaration de résultat rempli)', url: `${BOFIP}1091-PGP.html/identifiant=BOI-CVAE-DECLA-10-20240424` }
export const CGI_1636_B_SEPTIES: LawSource = { label: 'CGI, art. 1636 B septies, IV (taux de CFE plafonné)', url: `${LEGIFRANCE}LEGIARTI000051219312` }
export const NOTICE_1330: LawSource = { label: 'Notice 1330-CVAE-SD (entreprises mono-établissement : cadre CVAE de la 2033-E ou de la 2059-E)', url: 'https://www.impots.gouv.fr/formulaire/1330-cvae-sd/declaration-de-la-valeur-ajoutee-et-des-effectifs-salaries' }

export interface CfePaymentDay {
  /** The day the text or the doctrine gives. */
  legalDate: string
  /** The legal day, or the next working day when it falls on a weekend or a public holiday. */
  dueOn: string
}

export interface CfePaymentDeadlines {
  /** The acompte of 15 June (CGI art. 1679 quinquies, Cgi_1679_quinquies.acompteCfe); null when the version gives no day. */
  instalment: CfePaymentDay | null
  /** The balance (or the whole CFE without acompte): payable from 1 December (Cgi_1679_quinquies.acompteCfe), paid by 15 December. */
  balance: CfePaymentDay & { payableFrom: string }
  sources: LawSource[]
}

/**
 * The days the CFE of `year` is paid: the acompte on the day of CGI art.
 * 1679 quinquies (@kledg/law `Cgi_1679_quinquies.acompteCfe`), the balance by the last
 * day without the 5 % surcharge of CGI art. 1731 B, 1° (@kledg/law
 * `Cgi_1731_b.role`: 45 days after the roll is put into collection,
 * 15 December for the roll of 31 October), each moved to the next working
 * day when it falls on a weekend or a public holiday (CGI ann. IV art.
 * 199-0, @kledg/law `Cgian4_199_0.prorogation`). Null before the first version of
 * the articles held.
 */
export function cfePaymentDeadlines(input: { year: number }): CfePaymentDeadlines | null {
  const yearStart = `${input.year}-01-01`
  const rollDate = provisionalCfeRollDate(input.year)
  if (!textInForce(Cgi1679quinquies, yearStart)) return null
  const law = Cgi1679quinquies.acompteCfe({ dateAppreciationIn: date(yearStart), cotisationAnneePrecedenteIn: money(0) })
  const roll = Cgi1731b.role({ dateAppreciationIn: date(rollDate), impotDeLAnneeEnCoursIn: true })
  if (!roll.applicable) return null
  const lastDay = isoDate(roll.dernierJourSansMajoration)
  const day = (legalDate: string): CfePaymentDay => ({ legalDate, dueOn: isoDate(Cgian41990.prorogation({ dateLimiteIn: date(legalDate) }).dateLimiteProrogee) })
  return {
    instalment: law.dateLimiteConnue ? day(isoDate(law.dateLimiteAcompte)) : null,
    balance: { ...day(lastDay), payableFrom: isoDate(law.dateExigibiliteSolde) },
    sources: [
      ...textSources(yearStart, [['CGI, art. 1679 quinquies', Cgi1679quinquies]]),
      ...textSources(rollDate, [['CGI, art. 1731 B', Cgi1731b]]),
      BOI_CFE_PAYMENT,
      ...textSources(lastDay, [['CGI, annexe IV, art. 199-0', Cgian41990]]),
      BOI_REC_POSTPONEMENT,
    ],
  }
}

/**
 * The day the roll of the CFE of `year` is put into collection, before its
 * avis is entered: CGI art. 1731 B, 1° counts the last day to pay from the
 * date of mise en recouvrement the avis prints, which Kledg does not know
 * before it. The DGFiP puts the CFE of the year on the roll of 31 October,
 * which gives the 15 December of the doctrine. Shown as an estimate until
 * the avis is entered on the Impôts locaux page.
 */
// LAW-MISSING: the roll of the CFE of the year put into collection on 31 October, which gives the 15 December of the doctrine (BOI-IF-CFE-40-10 § 110; Cgi_1731_b.role and latePaymentSurcharge take the date of the roll, which Kledg does not know before the avis): provisional 31 October
export function provisionalCfeRollDate(year: number): string {
  return `${year}-10-31`
}

/**
 * How a premises the company occupies counts for its CFE: an
 * establishment whose base is the rental value of the premises (a lease, a
 * sublease, owned premises), or a place where the company is taxed on the
 * minimum base only, without premises of its own (a domiciliation, the home
 * of the dirigeant or premises lent for free).
 */
// LAW-MISSING: the base of a domiciliated company (CGI art. 1647 D, II, 1; BOI-IF-CFE-20-20-40-10 § 70: cotisation minimum au lieu de la domiciliation) and of one working at the home of its dirigeant or in premises lent for free (not settled in the texts held): provisional, minimum base only for domiciliation and free occupancy
export function cfeBaseKind(occupancy: Occupancy): 'rental-value' | 'minimum-only' {
  return occupancy === 'domiciliation' || occupancy === 'free' ? 'minimum-only' : 'rental-value'
}

/**
 * The bounds of the minimum base of the first taxed year (the year after
 * the creation), whose base is halved (CGI art. 1478, II): whether the
 * halving reaches the minimum base set by the commune is not settled in the
 * texts Kledg holds, so the range runs from half the floor to the ceiling.
 */
// LAW-MISSING: the halving of CGI art. 1478, II applied to the minimum base of art. 1647 D (BOI-IF-CFE-20-20-40-10, not held): provisional, the range runs from half the floor to the whole ceiling
export function firstTaxedYearMinimumRange(range: { floorCents: number; ceilingCents: number }, baseShare: number): { floorCents: number; ceilingCents: number } {
  return { floorCents: Math.round(range.floorCents * baseShare), ceilingCents: range.ceilingCents }
}

/**
 * The CFE of a base cannot exceed the base itself: the commune rate is
 * capped at twice the national average rate of the year before (CGI art.
 * 1636 B septies, IV), the taxes additionnelles and the frais of CGI art.
 * 1641 add a few points, all far below 100 %. Kledg uses this bound only to
 * say that a CFE on a minimum base whose ceiling is under 3 000 € cannot
 * reach the threshold of the acompte (CGI art. 1679 quinquies).
 */
// LAW-MISSING: the national average rate of CFE of the year before and the rates of the taxes additionnelles (CGI art. 1636 B septies, IV; 1600; 1641; published each year by the DGFiP, not in @kledg/law): provisional, a CFE at most equal to its base
export const CFE_MAX_RATE_OF_BASE = 1

/**
 * Which declaration of CFE a change of premises calls for: a premises
 * taken in a commune where the company had no establishment the day before
 * creates an establishment there (1447-C-SD before 1 January of the next
 * year, CGI art. 1477, II, a); a premises taken or left in a commune where
 * the company keeps another changes the elements of that establishment
 * (1447-M-SD by the working day after 1 May of the next year of the rank
 * @kledg/law Cgi_1477.declarationsCfe gives, rangJourOuvre, CGI art.
 * 1477, I). Leaving the only premises of a commune is a cessation of
 * that establishment, with no declaration of CFE of its own.
 */
// LAW-MISSING: the transfer of an establishment to another commune read as a creation of establishment (CGI art. 1477, II, a; BOI-IF-CFE-30, not held): provisional, a new commune is a 1447-C, a change within the same commune a 1447-M
export function cfeChangeForm(input: { sameCommuneBefore: boolean; sameCommuneAfter: boolean; kind: 'taken' | 'left' }): 'C' | 'M' | null {
  if (input.kind === 'taken') return input.sameCommuneBefore ? 'M' : 'C'
  return input.sameCommuneAfter ? 'M' : null
}

/**
 * What the 1447-C-SD and the 1447-M-SD ask of a simple company, in the
 * order of the forms (notice 1447-C-NOT-SD): the identity, the
 * establishment, the premises and how they are occupied, the turnover.
 */
// LAW-MISSING: the fields of the 1447-C-SD and 1447-M-SD (cerfa 14187 and 14031; recettesDeReference of the Cfe1447 modules gives the receipts and thresholds, not the layout): provisional list
export function cfeDeclarationFields(form: 'C' | 'M'): string[] {
  const common = [
    'Dénomination, SIREN et adresse du siège',
    'Adresse de l’établissement et date de début d’activité dans la commune',
    'Activité exercée',
    'Locaux : surface, mode d’occupation (propriétaire, locataire, domiciliation), identifiant du local',
    'Chiffre d’affaires ou recettes hors taxes de la période de référence, ramené à douze mois',
    'Exonérations ou réductions demandées',
  ]
  return form === 'C' ? common : [...common.slice(0, 1), 'Établissement concerné et nature du changement (surface, activité, exonération)', ...common.slice(3)]
}

/**
 * The year whose turnover places a company in a band of the minimum base
 * for the CFE of `year`: the year N-2 (CGI art. 1467 A); for the years
 * right after a creation, whose N-2 precedes it, the first year of activity
 * brought to twelve months (art. 1467 A reserves art. 1478, II, which bases
 * the two years after the creation on the first year of activity; art.
 * 1647 D, I, 1 brings a period of reference of another length to twelve
 * months).
 */
// LAW-MISSING: the turnover of reference of the cotisation minimum in the two years after the creation (CGI art. 1467 A, 1478 II, 1647 D I 1; not in @kledg/law): provisional, the first year of activity when N-2 precedes the creation
export function cfeReferenceYear(input: { year: number; creationYear: number | null }): number {
  const n2 = input.year - 2
  return input.creationYear !== null && n2 < input.creationYear ? input.creationYear : n2
}
