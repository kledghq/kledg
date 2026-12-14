/**
 * The rules of the VAT returns of the simple case that @kledg/law does not
 * give yet (0.16.0). Each one is isolated here behind a function shaped
 * like the law function expected from kledghq/law, with a LAW-MISSING note:
 * swapping a provisional value for the law is a change of this file only.
 * Pure and client-safe.
 */

import type { LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export const CIBS_A421_49: LawSource = { label: 'CIBS, art. A. 421-49', url: `${LEGIFRANCE}LEGIARTI000049804002` }
export const CIBS_D421_48: LawSource = { label: 'CIBS, art. D. 421-48', url: `${LEGIFRANCE}LEGIARTI000049804000` }
export const BOI_VEHICLE_TAXES: LawSource = {
  label: 'BOI-AIS-MOB-10-30-10, § 360 (déclaration et paiement des taxes sur les véhicules)',
  url: 'https://bofip.impots.gouv.fr/bofip/13932-PGP.html/identifiant=BOI-AIS-MOB-10-30-10-20260225',
}
export const CGI_ANN2_242_0_A: LawSource = { label: 'CGI, annexe II, art. 242-0 A', url: `${LEGIFRANCE}LEGIARTI000006294431` }
export const CGI_ANN2_242_0_C: LawSource = { label: 'CGI, annexe II, art. 242-0 C', url: `${LEGIFRANCE}LEGIARTI000030066036` }

/**
 * The month the annual taxes on passenger vehicles of calendar year `year`
 * are declared and paid by a company at the monthly, quarterly or annual
 * régime déclaratif (CIBS art. D. 161-26): January of the next year.
 * `null` before the CIBS rules (taxes of 2024 and earlier were the TVS).
 */
export function vehicleTaxDueMonth(input: { year: number }): { year: number; month: number; sources: LawSource[] } | null {
  // LAW-MISSING: CIBS art. A421-49 (LEGIARTI000049804002, in force since 2025-01-01): "Par dérogation à l'article A. 161-28, pour le redevable relevant du régime mensuel, trimestriel ou annuel de déclaration, l'échéance déclarative est fixée au cours du mois de janvier de l'année qui suit l'achèvement de la période déclarative" (BOI-AIS-MOB-10-30-10-20260225 § 360: "au cours du mois de janvier suivant l'expiration de la période"). @kledg/law vehicleTaxFilingPeriod sends to vatReturnDueDate, whose A161-28 gives April: the derogation is not written there
  if (input.year < 2024) return null
  return { year: input.year + 1, month: 1, sources: [CIBS_D421_48, CIBS_A421_49, BOI_VEHICLE_TAXES] }
}

/** The millésime of the 3514-SD and 3519-SD held by @kledg/law: the latest forms published (2015, 2017). */
// LAW-MISSING: the latest millésime of the 3514-SD (2015) and 3519-SD (2017) is written in the doc comments of vatInstalment3514 and vatRefund3519, not exported as a value
export const FORM_3514_MILLESIME = 2015
export const FORM_3519_MILLESIME = 2017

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

export const CGI_287: LawSource = { label: 'CGI, art. 287, 3', url: `${LEGIFRANCE}LEGIARTI000048826856` }
export const CGI_1731: LawSource = { label: 'CGI, art. 1731', url: `${LEGIFRANCE}LEGIARTI000033812315` }

/**
 * The reduction of an instalment of the régime simplifié (modulation): the
 * company may lower an instalment when it estimates the tax of the
 * half-year at least `marginPercent` below it, by a dated and signed
 * declaration handed in by the due date of the instalment; it may stop
 * paying when the instalments already paid cover the tax of the year.
 * `null` when the year has no instalment rule Kledg knows (from 2027).
 */
export function instalmentReduction(input: { year: number }): { marginPercent: number; sources: LawSource[] } | null {
  // LAW-MISSING: CGI art. 287, 3, fourth and fifth paragraphs (LEGIARTI000048826856): "S'il estime que la taxe due à raison des opérations réalisées au cours d'un semestre [...] est inférieure d'au moins 10 % au montant de l'acompte correspondant [...] le redevable peut diminuer à due concurrence le montant de cet acompte"; simplifiedRegimeInstalments holds the shares and the 1 000 € exemption, not the modulation
  if (input.year > 2026) return null
  return { marginPercent: 10, sources: [CGI_287, CGI_1731] }
}

/**
 * CGI art. 286, I, 1°: every person liable to VAT files, "dans les quinze
 * jours du commencement de ses opérations", a déclaration d'existence with
 * the office designated by order (2°: with the information on its
 * activity); again at a cessation. It is made through the creation
 * formality at the guichet unique, which gives the VAT number. From
 * 2027-01-01 CIBS art. L215-26 leaves the conditions to a decree; the
 * fifteen days are kept until it is known.
 */
// LAW-MISSING: the delay of the déclaration d'existence for the VAT (CGI art. 286, I, 1° and 2°, LEGIARTI000054337091; CIBS art. L215-26 from 2027-01-01, LEGIARTI000054525537; expected from kledghq/law as "vatExistenceDeadline"): provisional, fifteen days from the first taxable operation, also at a cessation.
export function vatExistenceDeadline(): { days: number; alsoAtCessation: boolean; sources: LawSource[] } {
  return {
    days: 15,
    alsoAtCessation: true,
    sources: [
      { label: 'CGI, art. 286, I, 1° et 2°', url: `${LEGIFRANCE}LEGIARTI000054337091` },
      { label: 'CIBS, art. L215-26 (à partir du 1er janvier 2027)', url: `${LEGIFRANCE}LEGIARTI000054525537` },
    ],
  }
}
