/**
 * The rules of the VAT returns of the simple case that @kledg/law does not
 * give yet (0.16.0). Each one is isolated here behind a function shaped
 * like the law function expected from kledghq/law, with a LAW-MISSING note:
 * swapping a provisional value for the law is a change of this file only.
 * Pure and client-safe.
 */

import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Cibs_a421_49 from '@kledg/law/Cibs_a421_49'
import { UNIT, absent, date, decimal, isoDate, money, optional } from '@kledg/law/valeurs'
import { percentOf4 } from '@/lib/law/numbers'
import { textSourceIn, type TextSource } from '@/lib/law/text-source'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export const CIBS_A421_49: TextSource = { label: 'CIBS, art. A. 421-49', url: `${LEGIFRANCE}LEGIARTI000049804002` }
export const CIBS_D421_48: TextSource = { label: 'CIBS, art. D. 421-48', url: `${LEGIFRANCE}LEGIARTI000049804000` }
export const CIBS_D454_9: TextSource = { label: 'CIBS, art. D. 454-9', url: `${LEGIFRANCE}LEGIARTI000049804472` }
// LAW-MISSING: CIBS art. L454-34 (the tax on printed advertising falls due on 31 December) and the note of L454-29 (ordonnance n° 2023-1210, art. 41, 1°: the 2024 expenses under CGI art. 302 bis MA, V): no module of @kledg/law holds them
export const CIBS_L454_34: TextSource = { label: 'CIBS, art. L454-34', url: `${LEGIFRANCE}LEGIARTI000048626361` }
export const CIBS_L454_29_NOTE: TextSource = { label: 'CIBS, art. L454-29 (note : ordonnance n° 2023-1210, art. 41, 1°)', url: `${LEGIFRANCE}LEGIARTI000048626351` }
// LAW-MISSING: CIBS art. L172-3 (instalments of the taxes on waste set by decree): no module of @kledg/law holds it
export const CIBS_L172_3: TextSource = { label: 'CIBS, art. L172-3', url: `${LEGIFRANCE}LEGIARTI000051214399` }
export const CIBS_A161_28: TextSource = { label: 'CIBS, art. A. 161-28', url: `${LEGIFRANCE}LEGIARTI000051359502` }
export const BOI_VEHICLE_TAXES: TextSource = {
  label: 'BOI-AIS-MOB-10-30-10, § 360 (déclaration et paiement des taxes sur les véhicules)',
  url: 'https://bofip.impots.gouv.fr/bofip/13932-PGP.html/identifiant=BOI-AIS-MOB-10-30-10-20260225',
}
export const CGI_ANN2_242_0_A: TextSource = { label: 'CGI, annexe II, art. 242-0 A', url: `${LEGIFRANCE}LEGIARTI000006294431` }
export const CGI_ANN2_242_0_C: TextSource = { label: 'CGI, annexe II, art. 242-0 C', url: `${LEGIFRANCE}LEGIARTI000030066036` }

/**
 * The month the annual taxes on passenger vehicles of calendar year `year`
 * are declared and paid by a company at the monthly, quarterly or annual
 * régime déclaratif (CIBS art. D. 161-26): January of the next year.
 * `null` before the CIBS rules (taxes of 2024 and earlier were the TVS).
 */
export function vehicleTaxDueMonth(input: { year: number }): { year: number; month: number; sources: TextSource[] } | null {
  // CIBS art. A421-49 (Cibs_a421_49.echeanceDeclarative), judged in January of the next year for a monthly régime
  const january = `${input.year + 1}-01-01`
  const r = Cibs_a421_49.echeanceDeclarative({ dateAppreciationIn: date(january), regimeIn: Cibs_a421_49.Regime.Mensuel(UNIT), finPeriodeIn: date(`${input.year}-12-31`) })
  if (!r.derogation) return null
  const first = isoDate(r.premierJourDeLEcheance)
  return { year: Number(first.slice(0, 4)), month: Number(first.slice(5, 7)), sources: [CIBS_D421_48, ...textSourceIn('CIBS, art. A. 421-49', Cibs_a421_49, january), BOI_VEHICLE_TAXES] }
}

/**
 * When the 3519 is filed (CGI ann. II art. 242-0 A: the credit "constaté au
 * terme de chaque année civile"; art. 242-0 C, I, 1: "au cours du mois de
 * janvier", at least 150 €; II: at the normal regime, with any monthly or
 * quarterly return showing a credit, at least 760 €): with the CA3 whose
 * line 26 carries the request.
 */
export function refund3519Timing(input: { filing: 'interim' | 'yearEnd' }): string {
  // LAW-MISSING: the timing of a request (CGI ann. II art. 242-0 A and 242-0 C, I, 1 and II) is not a function of @kledg/law; the text below paraphrases the articles
  return input.filing === 'yearEnd'
    ? 'Demande annuelle : déposée en janvier avec la déclaration de décembre ou du 4e trimestre, pour le crédit constaté au 31 décembre (CGI, annexe II, art. 242-0 A et 242-0 C, I, 1).'
    : 'Demande en cours d’année (régime réel normal) : déposée avec la déclaration du mois ou du trimestre qui fait apparaître le crédit (CGI, annexe II, art. 242-0 C, II).'
}

export const CGI_287: TextSource = { label: 'CGI, art. 287, 3', url: `${LEGIFRANCE}LEGIARTI000048826856` }
export const CGI_1731: TextSource = { label: 'CGI, art. 1731', url: `${LEGIFRANCE}LEGIARTI000033812315` }

/**
 * The reduction of an instalment of the régime simplifié (modulation): the
 * company may lower an instalment when it estimates the tax of the
 * half-year at least `marginPercent` below it, by a dated and signed
 * declaration handed in by the due date of the instalment; it may stop
 * paying when the instalments already paid cover the tax of the year.
 * `null` when the year has no instalment rule Kledg knows (from 2027).
 */
export function instalmentReduction(input: { year: number }): { marginPercent: number; sources: TextSource[] } | null {
  // CGI art. 287, 3, fourth and fifth paragraphs (Cgi_287.modulationAcomptes), on the day of the July instalment
  const r = Cgi_287.modulationAcomptes({ dateAppreciationIn: date(`${input.year}-07-24`), finExerciceTransitoireIn: absent, acompteIn: money(0), taxeEstimeeDeLaPeriodeIn: money(0), fractionDeLaPeriodeIn: decimal(1), acomptesDejaVersesIn: money(0), taxeEstimeeDeLExerciceIn: money(0) })
  const marge = optional(r.marge)
  if (!r.applicable || !marge) return null
  return { marginPercent: percentOf4(marge), sources: [CGI_287, CGI_1731] }
}

