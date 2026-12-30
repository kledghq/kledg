/**
 * The rules of the deadline calendar, each with the official texts it comes
 * from. Verified on 4 October 2026 against Legifrance, BOFiP and the
 * impots.gouv.fr professional calendar (2026 pages). The amounts and days
 * the summaries quote come from @kledg/law (named imports).
 *
 * Postponement (weekends and public holidays): BOFiP states it tax by tax.
 * VAT: a deadline falling on a public holiday "est reportée au premier jour
 * ouvrable suivant" (BOI-TVA-DECLA-20-20-10-10 §220); CFE acompte: moved to
 * the next working day (BOI-REC-PRO-20-10 §30). The impots.gouv.fr calendar
 * moves the IS dates the same way (2026: acompte of 15 March shown on
 * 16 March, solde of 15 November on 16 November). The engine postpones
 * these; legal deadlines (approval and filing of the accounts) are kept as
 * written, the cautious reading.
 *
 * From 1 January 2027 the VAT articles of the CGI move to the Code des
 * impositions sur les biens et services (ordonnance n° 2025-1247); the
 * rules below cite the CGI articles in force when they were written.
 */

import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { c3sOf, cryptoDeclarationOf, cryptoFineOf, insurancePremiumTaxOf } from '@/lib/other-taxes/law'
import { printedAdvertisingReturnOf, printedAdvertisingTaxOf } from '@/lib/other-taxes/printed-advertising'
import { tgapCalendarOf, tgapInstalmentOf, wasteTaxCalendarOf } from '@/lib/other-taxes/tgap-law'
import { developmentTaxOf, tascomOf, wastelandTaxOf } from '@/lib/premises/law'
import { businessPurchaseDutyOf, corporateActRegistrationOf, registrationDutyPayerOf, shareTransferDutyOf, vatCessationLaw } from '@/lib/registration-duties/law'
import * as Cvae1329ac_releve from '@kledg/law/Cvae1329ac_releve'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { absent, cents, date, decimal, decimalOf, int, integer, isoDate, money, optional, percentOf, textInForce, UNIT, type Decimal, type Versioned } from '@kledg/law/valeurs'
import * as Cgi_240 from '@kledg/law/Cgi_240'
import * as Cgi_1736 from '@kledg/law/Cgi_1736'
import * as Cgi_1671_a from '@kledg/law/Cgi_1671_a'
import * as Cgi_182_a from '@kledg/law/Cgi_182_a'
import * as Cgi_182_a_bis from '@kledg/law/Cgi_182_a_bis'
import * as Cgi_182_a_ter from '@kledg/law/Cgi_182_a_ter'
import * as Cgi_182_b from '@kledg/law/Cgi_182_b'
import * as Cgian3_38_septdecies from '@kledg/law/Cgian3_38_septdecies'
import * as Cgi_1738 from '@kledg/law/Cgi_1738'
import * as Arrete_2013_07_02_683422_1 from '@kledg/law/Arrete_2013_07_02_683422_1'
import * as Securite_sociale_r133_14 from '@kledg/law/Securite_sociale_r133_14'
import * as Securite_sociale_r243_6 from '@kledg/law/Securite_sociale_r243_6'
import * as Travail_l3133_1 from '@kledg/law/Travail_l3133_1'
import * as Travail_r6352_23 from '@kledg/law/Travail_r6352_23'
import * as Cgi_117 from '@kledg/law/Cgi_117'
import * as Cgi_1649_quater_b_quater from '@kledg/law/Cgi_1649_quater_b_quater'
import * as Cgi_1668 from '@kledg/law/Cgi_1668'
import * as Cgi_1681_septies from '@kledg/law/Cgi_1681_septies'
import * as Cgi_1695_quater from '@kledg/law/Cgi_1695_quater'
import * as Cgi_1759 from '@kledg/law/Cgi_1759'
import * as Cgi_199_terdecies_0_a from '@kledg/law/Cgi_199_terdecies_0_a'
import * as Cgi_221 from '@kledg/law/Cgi_221'
import * as Cgi_223 from '@kledg/law/Cgi_223'
import * as Cgi_223_quinquies_b from '@kledg/law/Cgi_223_quinquies_b'
import * as Cgi_235_ter_c from '@kledg/law/Cgi_235_ter_c'
import * as Cgi_242_sexies from '@kledg/law/Cgi_242_sexies'
import * as Cgi_286 from '@kledg/law/Cgi_286'
import * as Cgian3_46_ai_bis from '@kledg/law/Cgian3_46_ai_bis'
import * as Cgian3_359 from '@kledg/law/Cgian3_359'
import * as Cgian3_360_bis from '@kledg/law/Cgian3_360_bis'
import * as Cgian3_369 from '@kledg/law/Cgian3_369'
import * as Loi_2026_103_7 from '@kledg/law/Loi_2026_103_7'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Cgi_289_b from '@kledg/law/Cgi_289_b'
import * as Cgi_289_d from '@kledg/law/Cgi_289_d'
import * as Cgi_298_sexdecies_g from '@kledg/law/Cgi_298_sexdecies_g'
import * as Cgian2_206 from '@kledg/law/Cgian2_206'
import * as Cgian2_242_0_r from '@kledg/law/Cgian2_242_0_r'
import * as Cgian2_242_0_t from '@kledg/law/Cgian2_242_0_t'
import * as Cgian2_242_0_u from '@kledg/law/Cgian2_242_0_u'
import * as Cgian2_242_septies_a from '@kledg/law/Cgian2_242_septies_a'
import * as Cgian3_96_k from '@kledg/law/Cgian3_96_k'
import * as Cgian3_96_n from '@kledg/law/Cgian3_96_n'
import * as Cgian4_41_nonies from '@kledg/law/Cgian4_41_nonies'
import * as Cibs_a161_28 from '@kledg/law/Cibs_a161_28'
import * as Cibs_l162_4 from '@kledg/law/Cibs_l162_4'
import * as Cibs_l162_5 from '@kledg/law/Cibs_l162_5'
import * as Loi_2025_127_38 from '@kledg/law/Loi_2025_127_38'
import * as Ccom_l223_26 from '@kledg/law/Ccom_l223_26'
import * as Ccom_l224_2 from '@kledg/law/Ccom_l224_2'
import * as Ccom_l225_144 from '@kledg/law/Ccom_l225_144'
import * as Ccom_l225_248 from '@kledg/law/Ccom_l225_248'
import * as Ccom_l225_3 from '@kledg/law/Ccom_l225_3'
import * as Ccom_l227_1 from '@kledg/law/Ccom_l227_1'
import * as Ccom_l232_2 from '@kledg/law/Ccom_l232_2'
import * as Ccom_l232_22 from '@kledg/law/Ccom_l232_22'
import * as Ccom_r123_105 from '@kledg/law/Ccom_r123_105'
import * as Ccom_r123_66 from '@kledg/law/Ccom_r123_66'
import * as Ccom_r232_2 from '@kledg/law/Ccom_r232_2'
import * as Ccom_r232_3 from '@kledg/law/Ccom_r232_3'
import * as Ccom_r232_6 from '@kledg/law/Ccom_r232_6'
import * as Ccom_r232_7 from '@kledg/law/Ccom_r232_7'
import * as Monetaire_et_financier_r561_55 from '@kledg/law/Monetaire_et_financier_r561_55'
import * as Cgi_1400 from '@kledg/law/Cgi_1400'
import * as Cgi_1406 from '@kledg/law/Cgi_1406'
import * as Cgi_1407 from '@kledg/law/Cgi_1407'
import * as Cgi_1415 from '@kledg/law/Cgi_1415'
import * as Cgi_1418 from '@kledg/law/Cgi_1418'
import * as Cgi_1477 from '@kledg/law/Cgi_1477'
import * as Cgi_1519_d from '@kledg/law/Cgi_1519_d'
import * as Cgi_1635_0_quinquies from '@kledg/law/Cgi_1635_0_quinquies'
import * as Cgi_1586_octies from '@kledg/law/Cgi_1586_octies'
import * as Cgi_1586_quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi_1586_septies from '@kledg/law/Cgi_1586_septies'
import * as Cgi_1586_ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi_1600 from '@kledg/law/Cgi_1600'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import * as Cgi_1729_c from '@kledg/law/Cgi_1729_c'
import * as Cgi_1770_terdecies from '@kledg/law/Cgi_1770_terdecies'
import { idfOfficeLaw, realEstateTax3PercentLaw, rollPaymentLaw, vacantDwellingLaw } from '@/lib/premises/rules'
import { listed, pcgCitation } from '@/lib/accounting/pcg-labels'
import { heldTextSource, nearestTextSource, textSources, type TextSource } from '@/lib/law/text-source'
import { LEGIFRANCE } from '@/lib/law/unheld-texts'
import { reliefAmounts } from '@/lib/payroll-tax/rules'
import { nonResidentThresholdWording } from '@/lib/invoices/non-resident-withholding'
import { form2777DueDateOf, ifuDueDateOf, paymentDeadlineOf } from '@/lib/dividends/rules'
import { SOURCES as E_INVOICING_SOURCES } from '@/lib/e-invoicing/law-missing'
import { BOI_LOANS, CGI_242_TER, CGI_ANN3_49B, CGI_ANN4_23L } from '@/lib/loans/law-missing'
import { loanContractThreshold } from '@/lib/loans/rules'
import { BOI_DECLOYER_EXTENSION, BOI_TDFC_DECLOYER, CGI_1498_BIS, CGI_ANN4_121_DC } from '@/lib/premises/law-missing'
import { CSS_L243_15 } from '@/lib/vigilance/law-missing'
import { vigilanceSummaryFigures } from '@/lib/vigilance/rules'
import { BOI_VEHICLE_TAXES, CIBS_A421_49, CIBS_D421_48 } from '@/lib/vat-returns/law-missing'
import type { DeadlineRule, DeadlineSource } from './types'
import { ANNUAL_PAYROLL_RULES } from '@/lib/payroll/annual/rules'
import { defaultVatFilingDay, VAT_FILING_DAY_MAX, VAT_FILING_DAY_MIN } from './settings'
import { formatCentsFr } from '@/lib/utils/money'
import { isoDaysBetween, toIsoDateUtc, todayUtc } from '@/lib/utils/date'
import { formatLawDay } from '@/lib/utils/law-format'
import * as Ccom_l221_7 from '@kledg/law/Ccom_l221_7'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l223_42 from '@kledg/law/Ccom_l223_42'
import * as Ccom_l225_100 from '@kledg/law/Ccom_l225_100'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import * as Ccom_l232_21 from '@kledg/law/Ccom_l232_21'
import * as Ccom_l232_23 from '@kledg/law/Ccom_l232_23'
import * as Cgi_1478 from '@kledg/law/Cgi_1478'
import * as Cgi_201 from '@kledg/law/Cgi_201'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import * as Cgi_54_quater from '@kledg/law/Cgi_54_quater'
import * as Cgian4_199_0 from '@kledg/law/Cgian4_199_0'
import * as Cgian4_4_j from '@kledg/law/Cgian4_4_j'
import * as Cibs_a161_29 from '@kledg/law/Cibs_a161_29'
import * as Cibs_a161_30 from '@kledg/law/Cibs_a161_30'
import * as Cibs_a162_7 from '@kledg/law/Cibs_a162_7'
import * as Cibs_d162_2 from '@kledg/law/Cibs_d162_2'
import { percentCut } from '@/lib/law/numbers'

/**
 * The amounts the summaries quote, from @kledg/law for the current year
 * (CGI art. 1586 ter, 1679 septies, 1679 quinquies); the CVAE ones from its
 * last year when it is abolished.
 */
const summaryYear = Number(new Date().toISOString().slice(0, 4))
function lawAmount(read: (year: number) => { applicable: boolean; thresholdCents?: number }, what: string): number {
  for (let year = summaryYear; year >= summaryYear - 10; year--) {
    const law = read(year)
    if (law.applicable && law.thresholdCents !== undefined) return law.thresholdCents
  }
  throw new Error(`No version of ${what} held by @kledg/law`)
}
/** A yearly rule of a module read on 1 January of `year`, or not applicable without a version that day. */
function onJan1<T>(module: Versioned<string>, year: number, read: (day: ReturnType<typeof date>) => T): T | null {
  const asOf = `${year}-01-01`
  return textInForce(module, asOf) ? read(date(asOf)) : null
}
/** The CVAE instalments of `year` with nothing due the year before (CGI art. 1679 septies, `Cgi_1679_septies.acomptesCvae`): threshold, share, days. */
const cvaeInstalmentsOf = (year: number) => onJan1(Cgi_1679_septies, year, (d) => Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: d, cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) }))
/** The CFE acompte of `year` on a CFE of the year before of `previousYearCfeCents` (CGI art. 1679 quinquies, `Cgi_1679_quinquies.acompteCfe`). */
const cfeInstalmentOf = (year: number, previousYearCfeCents: number) => onJan1(Cgi_1679_quinquies, year, (d) => Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: d, cotisationAnneePrecedenteIn: money(previousYearCfeCents) }))
const thresholdOf = (law: { seuil: ReturnType<typeof money> } | null) => (law ? { applicable: true, thresholdCents: cents(law.seuil) } : { applicable: false })
/** The seuil of Cgi_1586_ter.assujettissement, Cgi_1679_septies.acomptesCvae and Cgi_1679_quinquies.acompteCfe. */
const LOCAL_TAX_SEUILS = {
  cvaeDeclarationCents: lawAmount((year) => thresholdOf(onJan1(Cgi_1586_ter, year, (d) => Cgi_1586_ter.assujettissement({ dateAppreciationIn: d, chiffreAffairesIn: money(0) }))), 'CGI art. 1586 ter'),
  cvaeInstalmentCents: lawAmount((year) => thresholdOf(cvaeInstalmentsOf(year)), 'CGI art. 1679 septies'),
  cfeInstalmentCents: lawAmount((year) => thresholdOf(cfeInstalmentOf(year, 0)), 'CGI art. 1679 quinquies'),
}
/** A rank of a working day of May the latest year held gives (the last one for the CVAE, once abolished). */
function lawRank(read: (year: number) => number | null, what: string): number {
  for (let year = summaryYear; year >= summaryYear - 10; year--) {
    const rank = read(year)
    if (rank !== null) return rank
  }
  throw new Error(`No version of ${what} held by @kledg/law`)
}
/** Ranks of the working day after 1 May the CA12 (CIBS art. A161-28), the 1330-CVAE (CGI art. 1586 octies), the 1329-DEF (CGI art. 1679 septies) and the 1447-M (CGI art. 1477) are due on. */
const CA12_MAY_RANK = lawRank((year) => {
  const asOf = `${year}-01-01`
  if (!textInForce(Cibs_a161_28, asOf)) return null
  const d = date(asOf)
  return Number(Cibs_a161_28.echeanceDeclarative({ dateAppreciationIn: d, regimeIn: Cibs_a161_28.Regime.Simplifie(UNIT), periodeIn: Cibs_a161_28.Periode.AnneeCivile(UNIT), finPeriodeIn: d, clotureExerciceIn: d, jourA161_29In: integer(15) }).rangJourOuvreDeMai)
}, 'CIBS art. A161-28')
const CVAE_1330_MAY_RANK = lawRank((year) => onJan1(Cgi_1586_octies, year, (d) => int(Cgi_1586_octies.declarationValeurAjoutee({ dateAppreciationIn: d }).rangJourOuvre)), 'CGI art. 1586 octies')
const CVAE_1329_DEF_MAY_RANK = lawRank((year) => { const law = cvaeInstalmentsOf(year); return law ? int(law.rangJourOuvre) : null }, 'CGI art. 1679 septies')
const CFE_1447_M_MAY_RANK = lawRank((year) => onJan1(Cgi_1477, year, (d) => int(Cgi_1477.declarationsCfe({ dateAppreciationIn: d }).rangJourOuvre)), 'CGI art. 1477')
/** The acomptes of the simplified regime of the last year that has them (CGI art. 287, 3): their shares and the threshold. */
function vatInstalmentTerms(): { july: number; december: number; thresholdCents: number } {
  for (let year = summaryYear; year >= summaryYear - 10; year--) {
    const asOf = date(`${year}-06-30`)
    if (Cgi_287.texteApplicableRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent }).texte.tag === 'AucunTexte') continue
    const law = Cgi_287.acomptesRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent, taxeDueExercicePrecedentIn: money(100_000_000) })
    const share = (month: number) => law.acomptes.find((a) => Number(a.moisAcompte) === month)
    const july = share(7)
    const december = share(12)
    const threshold = optional(law.seuilDispense)
    const percentOfShare = (a: { partTaxe: Decimal }) => percentCut(a.partTaxe)
    if (july && december && threshold !== null) return { july: percentOfShare(july), december: percentOfShare(december), thresholdCents: cents(threshold) }
  }
  throw new Error('No version of CGI art. 287, 3 with acomptes held by @kledg/law')
}
const VAT_INSTALMENTS = vatInstalmentTerms()
/** Frequency thresholds of the relevés of the taxe sur les salaires (CGI ann. III art. 369, 1) and the franchise of art. 1679, current year. */
const PAYROLL_FREQUENCY = (() => {
  const asOf = `${summaryYear}-01-01`
  if (textInForce(Cgian3_369, asOf) === null) throw new Error('No version of CGI ann. III art. 369 held by @kledg/law')
  const law = Cgian3_369.periodiciteVersements({ dateAppreciationIn: date(asOf), taxeAnneePrecedenteIn: money(0) })
  return { quarterlyFromCents: cents(law.seuilTrimestriel), monthlyAboveCents: cents(law.seuilMensuel) }
})()
const PAYROLL_RELIEF = reliefAmounts(`${summaryYear}-12-31`)
/** The version of a module in force on `day`; throws when @kledg/law holds none. */
function heldText<Tag extends string>(module: Versioned<Tag>, day: string, what: string) {
  const text = textInForce(module, day)
  if (!text) throw new Error(`No version of ${what} held by @kledg/law`)
  return text
}
/** A result of the compiled modules the summaries quote; throws when @kledg/law holds no version for it. */
function heldOf<T>(law: T | null, what: string): T {
  if (law === null) throw new Error(`No version of ${what} held by @kledg/law`)
  return law
}
/** The déclaration d'existence of the VAT the summary quotes, for operations starting today (CGI art. 286, I, 1°). */
const SUMMARY_DAY = new Date().toISOString().slice(0, 10)
const VAT_EXISTENCE = (() => {
  if (textInForce(Cgi_286, SUMMARY_DAY) === null) throw new Error('No version of CGI art. 286, I, 1° held by @kledg/law')
  return { deadline: isoDate(Cgi_286.declarationDExistence({ dateAppreciationIn: date(SUMMARY_DAY), commencementDesOperationsIn: date(SUMMARY_DAY) }).dateLimite), sources: [heldTextSource('CGI, art. 286, I, 1°', Cgi_286, SUMMARY_DAY)] }
})()
const VAT_EXISTENCE_DAYS = isoDaysBetween(SUMMARY_DAY, VAT_EXISTENCE.deadline)
/** The days to name the beneficiaries of an excess distribution, for a request received today (CGI art. 117), and the fine of CGI art. 1759. */
const EXCESS_DISTRIBUTION = (() => {
  const sources = [heldTextSource('CGI, art. 117', Cgi_117, SUMMARY_DAY), heldTextSource('CGI, art. 1759', Cgi_1759, SUMMARY_DAY)]
  const today = date(SUMMARY_DAY)
  const law = Cgi_117.excedentDeDistribution({ dateAppreciationIn: today, receptionDeLInvitationIn: today, dateDeReponseIn: today, refusIn: false, sommesNonDesigneesIn: money(0), declareesSpontanementIn: false })
  return { deadline: isoDate(law.dateLimite), sources }
})()
const EXCESS_DISTRIBUTION_DAYS = isoDaysBetween(SUMMARY_DAY, EXCESS_DISTRIBUTION.deadline)
/** The état individuel IR-PME of a subscription today (CGI ann. III art. 46 AI bis). */
const SME_STATEMENT = { sources: [heldTextSource('CGI, annexe III, art. 46 AI bis, I', Cgian3_46_ai_bis, SUMMARY_DAY)] }
/** The conditions of the IR-PME reduction the état certifies, for a payment today (CGI art. 199 terdecies-0 A, I, A and C). */
const SME_CONDITIONS = { sources: [heldTextSource('CGI, art. 199 terdecies-0 A', Cgi_199_terdecies_0_a, SUMMARY_DAY), ...SME_STATEMENT.sources] }
/** CA3 periodicity: the annual VAT threshold of the versions from 2002-03-31 to 2026, the turnover thresholds from 2027 (CGI art. 287, 2). */
const ca3PeriodicityOn = (asOf: string, what: string) => {
  heldText(Cgi_287, asOf, what)
  return Cgi_287.periodiciteCA3({ dateAppreciationIn: date(asOf), chiffreAffairesAnneePrecedenteIn: money(0), chiffreAffairesAnneeEnCoursIn: money(0), taxeExigibleAnnuelleIn: money(0), optionMensuelleIn: false })
}
const optionalCents = (o: Parameters<typeof optional<bigint>>[0]) => {
  const v = optional(o)
  return v === null ? null : cents(v)
}
/** The periodicity of CGI art. 287, 2 on the last day of the annual VAT threshold (a fixed day of the summary). */
const CA3_PERIODICITY_2026 = ca3PeriodicityOn('2026-01-01', 'CGI art. 287 (2026)')
const CA3_TURNOVER_THRESHOLDS = (() => {
  const law = ca3PeriodicityOn('2027-01-01', 'CGI art. 287 (2027)')
  const previousYearCents = optionalCents(law.seuilAnneePrecedente)
  const currentYearCents = optionalCents(law.seuilAnneeEnCours)
  return previousYearCents !== null && currentYearCents !== null ? { previousYearCents, currentYearCents } : null
})()
/** Thresholds of the réel simplifié of 2026, the last year it exists (CIBS art. L162-4 and L162-5). */
function simplifiedThresholds2026(sales: boolean): { previousYearCents: number; currentYearCents: number; indexed: boolean } {
  heldText(Cibs_l162_4, '2026-12-31', 'CIBS art. L162-4 (2026)')
  heldText(Cibs_l162_5, '2026-12-31', 'CIBS art. L162-5 (2026)')
  const at = { dateAppreciationIn: date('2026-12-31'), anneeIn: integer(2026) }
  const previous = Cibs_l162_4.conditionAnneePrecedente({ ...at, activiteIn: (sales ? Cibs_l162_4.Activite.VenteRestaurationLogement : Cibs_l162_4.Activite.Autres)(UNIT), montantOperationsAnneePrecedenteIn: money(0) })
  const current = Cibs_l162_5.conditionAnneeEnCours({ ...at, activiteIn: (sales ? Cibs_l162_5.Activite.VenteRestaurationLogement : Cibs_l162_5.Activite.Autres)(UNIT), montantOperationsAnneeEnCoursIn: money(0) })
  if (!previous.seuilConnu || !current.seuilConnu) throw new Error('No version of CIBS art. L162-4 (2026) held by @kledg/law')
  return { previousYearCents: cents(previous.seuil), currentYearCents: cents(current.seuil), indexed: previous.indexe || current.indexe }
}
const RSI_2026 = { sales: simplifiedThresholds2026(true), other: simplifiedThresholds2026(false) }
/** CVAE figures the summaries quote: no CVAE under the turnover of the zero rate (art. 1586 quater), none due at or under the franchise of art. 1586 septies, the share of each instalment (art. 1679 septies). */
const CVAE_ZERO_RATE_BELOW_CENTS = lawAmount((year) => {
  const law = onJan1(Cgi_1586_quater, year, (d) => Cgi_1586_quater.tauxCvae({ dateAppreciationIn: d, chiffreAffairesIn: money(0) }))
  return law ? { applicable: true, thresholdCents: cents(law.seuilTauxNul) } : { applicable: false }
}, 'CGI art. 1586 quater')
/** Each CVAE instalment as a share of the CVAE of reference (CGI art. 1679 septies, `Cgi_1679_septies.acomptesCvae`), as a French percentage. */
const CVAE_INSTALMENT_SHARE = (() => {
  const law = cvaeInstalmentsOf(2026)
  if (!law) throw new Error('No version of CGI art. 1679 septies (2026) held by @kledg/law')
  return percent(percentOf(law.fractionAcompte))
})()
/** The acompte of the CFE of the current year: its share of the CFE of the year before and its day (CGI art. 1679 quinquies, `Cgi_1679_quinquies.acompteCfe`). */
const CFE_INSTALMENT = (() => {
  const law = cfeInstalmentOf(summaryYear, 100_000_000)
  if (!law) throw new Error('No version of CGI art. 1679 quinquies held by @kledg/law')
  if (!law.dateLimiteConnue) throw new Error('CGI art. 1679 quinquies gives no day for the acompte')
  const dueOn = new Date(`${isoDate(law.dateLimiteAcompte)}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  return { share: percent((cents(law.acompte) / 100_000_000) * 100), dueOn }
})()
/** The franchise of CGI art. 1586 septies (`Cgi_1586_septies.cotisationDue`): no CVAE at or under this amount. */
const CVAE_FRANCHISE_CENTS = lawAmount((year) => {
  const law = onJan1(Cgi_1586_septies, year, (d) => Cgi_1586_septies.cotisationDue({ dateAppreciationIn: d, chiffreAffairesIn: money(0), cotisationIn: money(0), valeurAjouteeIntegralementExonereeIn: false }))
  return law && law.franchisePrevue ? { applicable: true, thresholdCents: cents(law.seuilFranchise) } : { applicable: false }
}, 'CGI art. 1586 septies')
/** No payment when the total of a relevé 1329-AC does not exceed this (seuilDispense of the Cvae1329ac modules, the last millésime held). */
const CVAE_RELEVE_EXEMPT_CENTS = lawAmount((year) => {
  const empty = { chiffreDAffairesA1In: money(0), periodeDifferenteDeDouzeMoisIn: false, chiffreDAffairesReelA2In: money(0), membreDUnGroupeIn: false, chiffreDAffairesGroupeA3In: money(0), valeurAjouteeIn: money(0), caseD0In: false, exonerationsIn: money(0), reductionSupplementaireIn: money(0), augmentationIn: money(0), diminutionIn: money(0), caseM0In: false }
  const form = holdsMillesime(Cvae1329ac_releve, year) ? Cvae1329ac_releve.releveDAcompte({ ...empty, millesimeIn: millesimeIn(Cvae1329ac_releve, year, '1329-AC-SD'), acompteDeSeptembreIn: false }) : null
  return form ? { applicable: true, thresholdCents: cents(form.seuilDispense) } : { applicable: false }
}, 'relevé 1329-AC-SD')
/** No IS instalment when the reference IS does not exceed this (CGI ann. III art. 359, 3, Cgian3_359.parametresAcompte). */
const IS_INSTALMENT_EXEMPT_CENTS = (() => {
  const asOf = `${summaryYear}-01-01`
  if (textInForce(Cgian3_359, asOf) === null) throw new Error('No version of CGI art. 1668, 1 held by @kledg/law')
  return cents(Cgian3_359.parametresAcompte({ dateAppreciationIn: date(asOf) }).seuilDispense)
})()
/** Days after a dissolution within which the return of the profit is due (CGI art. 221, 2 and 201, 3, Cgi_221.impositionImmediate). */
const CESSATION_RETURN_DAYS = (() => {
  const asOf = `${summaryYear}-01-01`
  if (textInForce(Cgi_221, asOf) === null) throw new Error('No version of CGI art. 221 held by @kledg/law')
  const law = Cgi_221.impositionImmediate({ dateAppreciationIn: date(asOf), evenementIn: Cgi_221.Evenement.Dissolution(UNIT), impotSurLesPlusValuesIn: money(0), paiementFractionneIn: false })
  return Math.round((Date.parse(`${isoDate(law.dateLimiteDeclaration)}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / 86_400_000)
})()
/** Minimum capital of an SA (Code de commerce, art. L224-2, Ccom_l224_2.capitalMinimal): the floor of the capital reduction of L225-248. */
const SA_MINIMUM_CAPITAL_CENTS = (() => {
  const asOf = `${summaryYear}-01-01`
  if (!textInForce(Ccom_l224_2, asOf)) throw new Error('No version of Code de commerce, art. L224-2 held by @kledg/law')
  return cents(Ccom_l224_2.capitalMinimal({ dateAppreciationIn: date(asOf), societeDeRedacteursDePresseIn: false, capitalSocialIn: money(0) }).capitalMinimal)
})()
/** Taxe additionnelle of CGI art. 1600, III, 1 of a year, as a French percentage. */
const chamberRate = (year: number) => {
  const law = onJan1(Cgi_1600, year, (d) => Cgi_1600.taxeAdditionnelleCvae({ dateAppreciationIn: d, cotisationIn: money(10_000) }))
  if (!law || !law.taxeExiste) throw new Error(`No version of CGI art. 1600 (${year}) held by @kledg/law`)
  return percent(law.tauxFixe ? decimalOf(law.taux) : null)
}
function percent(value: number | null): string {
  if (value === null) throw new Error('@kledg/law gives no rate')
  return `${String(Math.round(value * 100) / 100).replace('.', ',')}\u00a0%`
}
/** Whole euros with no-break spaces: "152 500 €". */
const euros = (cents: number) => formatCentsFr(cents).replace(/,00\s€$/, '\u00a0€').replace(/ /g, '\u00a0')

/** Counts and ranks in words, as the summaries write the delays of @kledg/law. */
const COUNT_WORDS: Record<number, string> = { 2: 'deux', 3: 'trois', 4: 'quatre', 5: 'cinq', 6: 'six', 9: 'neuf', 12: 'douze', 15: 'quinze', 30: 'trente', 60: 'soixante' }
const RANK_WORDS: Record<number, string> = { 1: 'premier', 2: 'deuxième', 3: 'troisième', 4: 'quatrième', 5: 'cinquième', 6: 'sixième' }
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n)
const rankWord = (n: number) => RANK_WORDS[n] ?? `${n}e`
/** "dans le mois" or "dans les N mois". */
const withinMonths = (n: number) => (n === 1 ? 'dans le mois' : `dans les ${countWord(n)} mois`)
/** "15 juillet": a day of @kledg/law as the summaries write it. */
const dayMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
/** Whole months from `from` to `to` (both ends of months, or the same day of the month). */
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7))
/**
 * The end of the simplified VAT regime and its last CA12 (loi n° 2025-127, art. 38, VI, entreeEnVigueur; CIBS
 * art. A161-28, echeanceDeclarative on the exercice closed on its last day), and the delay of the CA12 of an exercice not
 * closed on 31 December (CGI ann. II art. 242 septies A, declarationExercice, read on a closing on 31 March).
 */
const RSI_END = (() => {
  heldText(Loi_2025_127_38, '2026-06-30', 'loi n° 2025-127, art. 38, VI')
  const end = Loi_2025_127_38.entreeEnVigueur({ dateAppreciationIn: date('2026-06-30'), exerciceDecaleAuRegimeSimplifieIn: false, finExerciceComprenant31Decembre2026In: date('2026-12-31') })
  const lastDay = isoDate(end.dernierJourRegimeSimplifie)
  heldText(Cibs_a161_28, lastDay, 'CIBS art. A161-28')
  const closing = date(lastDay)
  const lastCa12 = optional(Cibs_a161_28.echeanceDeclarative({ dateAppreciationIn: closing, regimeIn: Cibs_a161_28.Regime.Simplifie(UNIT), periodeIn: Cibs_a161_28.Periode.AnneeCivile(UNIT), finPeriodeIn: closing, clotureExerciceIn: closing, jourA161_29In: integer(15) }).echeance)
  heldText(Cgian2_242_septies_a, '2026-04-01', 'CGI ann. II art. 242 septies A')
  const shifted = optional(Cgian2_242_septies_a.declarationExercice({ dateAppreciationIn: date('2026-04-01'), clotureExerciceIn: date('2026-03-31') }).dateLimite)
  if (!lastCa12 || !shifted) throw new Error('No due day of the CA12 held by @kledg/law')
  return { lastDay, firstDayAfter: isoDate(end.premierJour), lastCa12: isoDate(lastCa12), shiftedMonths: monthsBetween('2026-03-31', isoDate(shifted)) }
})()
/** The two CVAE instalment days (CGI art. 1679 septies, `Cgi_1679_septies.acomptesCvae`) and the last year of the CVAE (CGI art. 1586 ter, loi n° 2025-127, art. 62, `Cgi_1586_ter.assujettissement`). */
const CVAE_DAYS = (() => {
  const law = cvaeInstalmentsOf(2026)
  const liability = onJan1(Cgi_1586_ter, 2026, (d) => Cgi_1586_ter.assujettissement({ dateAppreciationIn: d, chiffreAffairesIn: money(0) }))
  if (!law || !liability) throw new Error('No version of CGI art. 1679 septies and 1586 ter (2026) held by @kledg/law')
  return { first: dayMonth(isoDate(law.datePremierAcompte)), second: dayMonth(isoDate(law.dateSecondAcompte)), lastYear: int(liability.derniereAnnee) }
})()
/** Days within which the relevé 2501 is paid after its period, and the quarterly days (CGI ann. III art. 369, 1, Cgian3_369.dateLimiteVersement). */
const PAYROLL_DUE = (() => {
  const versement = (periodEnd: string) => {
    if (textInForce(Cgian3_369, periodEnd) === null) throw new Error('No version of CGI ann. III art. 369 held by @kledg/law')
    return Cgian3_369.dateLimiteVersement({ dateAppreciationIn: date(periodEnd), finPeriodeIn: date(periodEnd) })
  }
  const quarters = ['2026-03-31', '2026-06-30', '2026-09-30'].map((end) => dayMonth(isoDate(versement(end).dateLimite)))
  const day = Number(versement('2026-01-31').joursDePaiement)
  return { day, quarters: `${quarters.slice(0, -1).join(', ')} et ${quarters[quarters.length - 1]}` }
})()
/** Delays of the declaration of results (CGI art. 223, 1, Cgi_223.parametresDelai), current year. */
const IS_RETURN = (() => {
  const asOf = `${summaryYear}-01-01`
  if (textInForce(Cgi_223, asOf) === null) throw new Error('No version of CGI art. 223, 1 held by @kledg/law')
  const p = Cgi_223.parametresDelai({ dateAppreciationIn: date(asOf) })
  return { monthsAfterClosing: Number(p.delaiMois), decemberClosingWorkingDayAfterFirstMay: p.regleDu1erMai ? Number(p.rangJourOuvre) : null }
})()
/** The day the balance of the IS is due after a closing (Cgi_1668.dateSolde of @kledg/law, CGI art. 1668, 2). */
function balanceDue(closing: string): string {
  if (textInForce(Cgi_1668, closing) === null) throw new Error(`No version of CGI art. 1668, 2 (${closing}) held by @kledg/law`)
  return isoDate(Cgi_1668.dateSolde({ dateAppreciationIn: date(closing) }).dateLimite)
}
/** Day of the month and months after the closing of the balance of the IS (CGI art. 1668, 2), read on a closing on 31 March. */
const IS_BALANCE_RULE = (() => {
  const due = balanceDue('2026-03-31')
  return { day: Number(due.slice(8, 10)), months: (Number(due.slice(0, 4)) - 2026) * 12 + Number(due.slice(5, 7)) - 3 }
})()
/** Months to approve the accounts of a SARL (C. com. L223-26, Ccom_l223_26.regimeApprobation), closing of the current year. */
const APPROVAL_MONTHS = (() => {
  const closing = `${summaryYear}-12-31`
  if (!textInForce(Ccom_l223_26, closing)) throw new Error('No version of Code de commerce, art. L223-26 held by @kledg/law')
  return Number(Ccom_l223_26.regimeApprobation({ dateAppreciationIn: date(closing) }).delaiMois)
})()
/** Months to file the approved accounts, on paper and online (C. com. L232-22, Ccom_l232_22.parametresDepot). */
const FILING_MONTHS = (() => {
  const asOf = `${summaryYear}-01-01`
  if (!textInForce(Ccom_l232_22, asOf)) throw new Error('No version of Code de commerce, art. L232-22 held by @kledg/law')
  const p = Ccom_l232_22.parametresDepot({ dateAppreciationIn: date(asOf) })
  return { monthsAfterApproval: Number(p.delaiMois), onlineMonthsAfterApproval: Number(p.delaiElectroniqueMois) }
})()
/**
 * Equity below half the capital of an SAS (C. com. L225-248 by L227-1, Ccom_l225_248.parametresCapitauxPropres): months to
 * decide, exercices to restore and, from the version of 11 March 2023, to reduce, and the share of the balance sheet total.
 */
const { EQUITY_RULES, EQUITY_REDUCTION } = (() => {
  const asOf = `${summaryYear}-01-01`
  const day = date(asOf)
  const version = textInForce(Ccom_l225_248, asOf)?.version
  if (!version || !textInForce(Ccom_l227_1, asOf) || !Ccom_l227_1.regleDesSocietesAnonymes({ dateAppreciationIn: day, dispositionIn: Ccom_l227_1.RegleSocieteAnonyme.ArticleL225_248(UNIT) }).applicable) {
    throw new Error('No version of Code de commerce, art. L225-248 held by @kledg/law')
  }
  if (version !== 'Ccoml225248_2023_03_11') throw new Error('No capital reduction in Code de commerce art. L225-248 held by @kledg/law')
  const p = Ccom_l225_248.parametresCapitauxPropres({ dateAppreciationIn: day })
  return {
    EQUITY_RULES: { decisionMonths: Number(p.delaiDecisionMois), restoreByExercice: Number(p.exercicesRegularisation) },
    EQUITY_REDUCTION: { totalAssetsSharePercent: percentOf(p.partTotalBilan), reduceByExercice: Number(p.exercicesReduction) },
  }
})()
/** Delays of the annual return 2502 (CGI ann. III art. 369, 3 and 4, Cgian3_369.parametresDeclarationAnnuelle). */
const PAYROLL_RETURN = (() => {
  const asOf = `${summaryYear}-01-01`
  if (textInForce(Cgian3_369, asOf) === null) throw new Error('No version of CGI ann. III art. 369 held by @kledg/law')
  const p = Cgian3_369.parametresDeclarationAnnuelle({ dateAppreciationIn: date(asOf) })
  // The day admitted for the annual return of the tax of the year before (CGI ann. III art. 369, Cgian3_369.toleranceDeclarationAnnuelle)
  const tolerance = Cgian3_369.toleranceDeclarationAnnuelle({ dateAppreciationIn: date(`${summaryYear - 1}-12-31`), anneeTaxeIn: integer(summaryYear - 1, 'year'), evenementIn: Cgian3_369.Evenement.Aucun(UNIT) })
  const admitted = tolerance.applicable ? isoDate(tolerance.dateAdmise) : null
  return { januaryDay: Number(p.jourJanvier), daysAfterTransferOrCessation: Number(p.joursCession), monthsAfterDeath: Number(p.moisDeces), admittedJanuaryDay: admitted ? Number(admitted.slice(8, 10)) : null }
})()
/** DAS2 fines: per beneficiary on paper (CGI art. 1738, 2) and on the sums not declared (art. 1736, I, 1). */
const DAS2_FINES = (() => {
  const asOf = `${summaryYear}-01-01`
  heldText(Cgi_1738, asOf, 'CGI art. 1738, 2')
  heldText(Cgi_1736, asOf, 'CGI art. 1736, I, 1')
  return {
    paperPerBeneficiaryCents: cents(Cgi_1738.parametresDeclarationDeTiers({ dateAppreciationIn: date(asOf) }).amendeParBeneficiaire),
    undeclaredRate: percent(percentOf(Cgi_1736.parametresAmende({ dateAppreciationIn: date(asOf) }).taux)),
  }
})()
const DAS2_PAPER_FINE_CENTS = DAS2_FINES.paperPerBeneficiaryCents
const UNDECLARED_FINE = DAS2_FINES.undeclaredRate

const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'

const CGI_287 = nearestTextSource('CGI, art. 287', Cgi_287, SUMMARY_DAY)
/** CGI art. 287 in force from 2027-01-01 (loi n° 2025-127, art. 38): quarterly CA3 under 1 000 000 €, monthly option, NOTA on exercices not closed on 31 December. */
const CGI_287_2027 = nearestTextSource('CGI, art. 287 (à partir du 1er janvier 2027)', Cgi_287, '2027-01-01')
const CIBS_A161_28 = nearestTextSource('CIBS, art. A161-28 (échéances déclaratives)', Cibs_a161_28, SUMMARY_DAY)
const CGI_ANN2_242_SEPTIES_A = nearestTextSource('CGI, annexe II, art. 242 septies A (exercice décalé)', Cgian2_242_septies_a, SUMMARY_DAY)
const CIBS_D162_2 = nearestTextSource('CIBS, art. D162-2 (périodes de début et de fin du régime simplifié)', Cibs_d162_2, SUMMARY_DAY)
const CIBS_L162_4 = nearestTextSource("CIBS, art. L162-4 (seuil de l'année précédente)", Cibs_l162_4, SUMMARY_DAY)
const CIBS_L162_5 = nearestTextSource("CIBS, art. L162-5 (seuil de l'année en cours)", Cibs_l162_5, SUMMARY_DAY)
const CIBS_A162_7 = nearestTextSource('CIBS, art. A162-7 (seuils indexés)', Cibs_a162_7, SUMMARY_DAY)
const CIBS_A161_29 = nearestTextSource('CIBS, art. A161-29 (jour de dépôt)', Cibs_a161_29, SUMMARY_DAY)
const CIBS_A161_30 = nearestTextSource("CIBS, art. A161-30 (le 24 en cas de TVA à l'importation)", Cibs_a161_30, SUMMARY_DAY)
const BOI_TVA_DATES = {
  label: 'BOI-TVA-DECLA-20-20-10-10 (dates de dépôt)',
  url: `${BOFIP}1001-PGP.html/identifiant=BOI-TVA-DECLA-20-20-10-10-20230118`,
}
const BOI_TVA_RSI = {
  label: 'BOI-TVA-DECLA-20-20-30-10 (régime simplifié)',
  url: `${BOFIP}2418-PGP.html/identifiant=BOI-TVA-DECLA-20-20-30-10-20230118`,
}
const BOI_TVA_RSI_SHIFTED = {
  label: "BOI-TVA-DECLA-20-20-30-20 (régime simplifié, exercice qui ne finit pas le 31 décembre)",
  url: `${BOFIP}2421-PGP.html/identifiant=BOI-TVA-DECLA-20-20-30-20-20150805`,
}
const RSI_ABOLISHED = {
  label: 'impots.gouv.fr : suppression du régime simplifié de TVA au 1er janvier 2027',
  url: 'https://www.impots.gouv.fr/actualite/le-regime-simplifie-dimposition-la-tva-est-supprime-compter-du-1er-janvier-2027',
}
const CGI_201 = nearestTextSource('CGI, art. 201', Cgi_201, SUMMARY_DAY)
const CGI_221 = nearestTextSource('CGI, art. 221', Cgi_221, SUMMARY_DAY)
const CGI_1668 = nearestTextSource('CGI, art. 1668', Cgi_1668, SUMMARY_DAY)
const BOI_IS_ACOMPTES = { label: 'BOI-IS-DECLA-20-10 (acomptes et solde)', url: `${BOFIP}3558-PGP.html` }
const CGI_235_TER_C = nearestTextSource('CGI, art. 235 ter C (taxe sur les actifs non professionnels)', Cgi_235_ter_c, SUMMARY_DAY)
const CGI_223 = nearestTextSource('CGI, art. 223', Cgi_223, SUMMARY_DAY)
const CALENDAR_MAY = { label: 'impots.gouv.fr : calendrier fiscal de mai 2026', url: 'https://www.impots.gouv.fr/professionnel/calendrier-fiscal/2026-05' }
const CALENDAR_JUNE = { label: 'impots.gouv.fr : calendrier fiscal de juin 2026', url: 'https://www.impots.gouv.fr/professionnel/calendrier-fiscal/2026-06' }
/**
 * The days of the four IS acomptes of a twelve-month exercice closing on
 * `closing` (Cgian3_360_bis.echeancesAcomptes of @kledg/law, CGI art. 1668, 1),
 * in order, as "15 mars, 15 juin, 15 septembre et 15 décembre".
 */
function isInstalmentDays(previousClosing: string, closing: string): string {
  // The article read on the opening day of the exercice
  const opening = new Date(Date.parse(`${previousClosing}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  if (textInForce(Cgian3_360_bis, opening) === null) throw new RangeError(`No IS instalment dates for a closing on ${closing}`)
  const law = Cgian3_360_bis.echeancesAcomptes({ dateAppreciationIn: date(opening), clotureExercicePrecedentIn: date(previousClosing), clotureExerciceIn: date(closing) })
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
  const days = law.echeances.map(isoDate).map((d) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`)
  return `${days.slice(0, -1).join(', ')} et ${days[days.length - 1]}`
}
/** The échéances of Cgian3_360_bis.echeancesAcomptes for two sample closings (product), 31 December and 31 March. */
const IS_INSTALMENTS = { december: isInstalmentDays('2024-12-31', '2025-12-31'), march: isInstalmentDays('2025-03-31', '2026-03-31') }
const balanceDay = (closing: string) => dayMonth(balanceDue(closing))
const IS_BALANCE = { march: balanceDay('2026-03-31'), december: balanceDay('2026-12-31') }
/** The day the BPF of the current year is sent before (Travail_r6352_23.echeanceBilan of @kledg/law, Code du travail art. R6352-23). */
const BPF_BEFORE = (() => {
  if (!textInForce(Travail_r6352_23, `${summaryYear}-01-01`)) throw new Error('No version of Code du travail, art. R6352-23 held by @kledg/law')
  return dayMonth(isoDate(Travail_r6352_23.echeanceBilan({ dateAppreciationIn: date(`${summaryYear}-01-01`), anneeDepotIn: integer(summaryYear, 'year') }).avantLe))
})()

/** The DAS2 threshold for the payments of `year` (Cgi_240.seuilDoctrinal of @kledg/law: doctrine, BOI-BIC-DECLA-30-70-20, § 140). */
function das2Threshold(year: number): number {
  return cents(Cgi_240.seuilDoctrinal({ anneeDeVersementIn: integer(year, 'year'), sommesVerseesIn: money(0) }).seuil)
}
const BOI_DAS2 = {
  label: `BOI-BIC-DECLA-30-70-20, §\u00a0140 (DAS2\u00a0: seuil de ${euros(das2Threshold(2024))} par an et par bénéficiaire depuis les revenus de 2024, ${euros(das2Threshold(2023))} avant)`,
  url: `${BOFIP}8661-PGP.html/identifiant=BOI-BIC-DECLA-30-70-20-20250212`,
}
const BOI_ONLINE_EXTENSION = {
  label: 'BOI-BIC-DECLA-30-20-10, §\u00a0230 (pas de délai de télédéclaration pour les déclarations déposées avec la déclaration de résultat, hors 1330-CVAE et DECLOYER)',
  url: `${BOFIP}2833-PGP.html/identifiant=BOI-BIC-DECLA-30-20-10-20260819`,
}
const CGI_54_QUATER = nearestTextSource('CGI, art. 54 quater', Cgi_54_quater, SUMMARY_DAY)
const CGI_ANN4_4J = nearestTextSource('CGI, annexe IV, art. 4 J', Cgian4_4_j, SUMMARY_DAY)
const CGI_ANN2_36 = { label: 'CGI, annexe II, art. 36', url: LEGIFRANCE.cgiAnn2Art36 }
const CGI_240 = nearestTextSource('CGI, art. 240', Cgi_240, SUMMARY_DAY)
const CGI_241 = { label: 'CGI, art. 241 (droits d’auteur et d’inventeur)', url: LEGIFRANCE.cgi241 }
const CGI_1736 = nearestTextSource(`CGI, art. 1736, I, 1 (amende de ${UNDECLARED_FINE} des sommes non déclarées)`, Cgi_1736, SUMMARY_DAY)
const CGI_1738 = nearestTextSource(`CGI, art. 1738, 2 (amende de ${euros(DAS2_PAPER_FINE_CENTS)} par bénéficiaire, dépôt non électronique)`, Cgi_1738, SUMMARY_DAY)
const DAS2_SPECS = {
  label: 'DGFiP : cahier des charges salaires et honoraires, revenus 2026',
  url: 'https://www.impots.gouv.fr/sites/default/files/media/1_metier/3_partenaire/tiers_declarants/cdc_td_bilateral/cdc_salaires-et-honoraires_revenus-2026.pdf',
}
const CVAE_PAGE = { label: 'impots.gouv.fr : CET, CFE et CVAE', url: 'https://www.impots.gouv.fr/professionnel/cet-cfe-et-cvae' }
const CVAE_2026 = {
  label: 'impots.gouv.fr : échéance de la 1330-CVAE en 2026',
  url: 'https://www.impots.gouv.fr/pro-05052026-cvae-echeance-teledeclaration-de-la-valeur-ajoutee-et-des-effectifs-salaries',
}
const CVAE_SECTION = {
  label: 'CGI, art. 1586 ter à 1586 nonies (CVAE)',
  url: LEGIFRANCE.cgiCvaeSection,
}
const CGI_1679_SEPTIES = nearestTextSource('CGI, art. 1679 septies (acomptes et solde de la CVAE)', Cgi_1679_septies, SUMMARY_DAY)
const CGI_1586_SEPTIES = nearestTextSource(`CGI, art. 1586 septies (pas de CVAE de ${euros(CVAE_FRANCHISE_CENTS)} ou moins)`, Cgi_1586_septies, SUMMARY_DAY)
const CGI_1600 = nearestTextSource('CGI, art. 1600, III (taxe additionnelle à la CVAE)', Cgi_1600, SUMMARY_DAY)
const FORM_1329_AC = {
  label: 'impots.gouv.fr : relevé d’acompte 1329-AC-SD 2026',
  url: Cvae1329ac_releve.formulaires[2026].noticeUrl,
}
const BOI_CVAE_DECLA = { label: 'BOI-CVAE-DECLA-10 (déclaration 1330-CVAE)', url: `${BOFIP}1091-PGP.html/identifiant=BOI-CVAE-DECLA-10-20240424` }
const LF_2025_ART_62 = {
  label: 'Loi n° 2025-127 du 14 février 2025, art. 62 (CVAE jusqu’en 2029, supprimée en 2030)',
  url: LEGIFRANCE.lf2025Art62,
}
const CGI_1477 = nearestTextSource('CGI, art. 1477 (déclarations de CFE)', Cgi_1477, SUMMARY_DAY)
const BOI_CFE_DECLA = { label: 'BOI-IF-CFE-30 (obligations déclaratives)', url: `${BOFIP}3957-PGP.html/identifiant=BOI-IF-CFE-30-20211201` }
const FORM_1447_C = {
  label: 'impots.gouv.fr : formulaire 1447-C-SD',
  url: 'https://www.impots.gouv.fr/formulaire/1447-c-sd/declaration-initiale-de-cotisation-fonciere-des-entreprises',
}
const CGI_1679_QUINQUIES = nearestTextSource('CGI, art. 1679 quinquies', Cgi_1679_quinquies, SUMMARY_DAY)
const CGI_1478 = nearestTextSource('CGI, art. 1478', Cgi_1478, SUMMARY_DAY)
const CGI_ANN4_199_0 = nearestTextSource('CGI, annexe IV, art. 199-0 (date limite de paiement prorogée au premier jour ouvrable suivant)', Cgian4_199_0, SUMMARY_DAY)
const BOI_CFE_PAYMENT = { label: 'BOI-IF-CFE-40-10, § 110 (date limite de paiement du solde de CFE fixée au 15 décembre)', url: `${BOFIP}291-PGP.html/identifiant=BOI-IF-CFE-40-10-20240925` }
const L223_26 = nearestTextSource('Code de commerce, art. L223-26 (SARL)', Ccom_l223_26, SUMMARY_DAY)
const L223_31 = nearestTextSource('Code de commerce, art. L223-31 (EURL)', Ccom_l223_31, SUMMARY_DAY)
const L225_100 = nearestTextSource('Code de commerce, art. L225-100 (SA)', Ccom_l225_100, SUMMARY_DAY)
const L227_9 = nearestTextSource('Code de commerce, art. L227-9 (SAS)', Ccom_l227_9, SUMMARY_DAY)
const L232_22 = nearestTextSource('Code de commerce, art. L232-22 (SARL)', Ccom_l232_22, SUMMARY_DAY)
const CGI_231 = nearestTextSource('CGI, art. 231 (taxe sur les salaires)', Cgi_231, SUMMARY_DAY)
const CGI_ANN3_369 = nearestTextSource('CGI, annexe III, art. 369 (relevés et déclaration annuelle de la taxe sur les salaires)', Cgian3_369, SUMMARY_DAY)
const BOI_TS_DECLA = { label: 'BOI-TPS-TS-40 (déclaration et paiement de la taxe sur les salaires)', url: `${BOFIP}6683-PGP.html/identifiant=BOI-TPS-TS-40-20200624` }
const NOTICE_2501 = { label: 'Notice 2501-SD 2026', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2026/2501-sd_5272.pdf' }
const R6352_23 = nearestTextSource(`Code du travail, art. R6352-23 (bilan pédagogique et financier adressé avant le ${BPF_BEFORE})`, Travail_r6352_23, SUMMARY_DAY)
const L221_7 = nearestTextSource('Code de commerce, art. L221-7 (SNC)', Ccom_l221_7, SUMMARY_DAY)
const L222_2 = { label: 'Code de commerce, art. L222-2 (SCS)', url: LEGIFRANCE.ccomL222_2 }
const L232_21 = nearestTextSource('Code de commerce, art. L232-21 (SNC)', Ccom_l232_21, SUMMARY_DAY)
const L232_23 = nearestTextSource('Code de commerce, art. L232-23 (sociétés par actions)', Ccom_l232_23, SUMMARY_DAY)
const L223_42 = nearestTextSource('Code de commerce, art. L223-42 (SARL)', Ccom_l223_42, SUMMARY_DAY)
const L225_248 = nearestTextSource('Code de commerce, art. L225-248 (SA, et SAS par L227-1)', Ccom_l225_248, SUMMARY_DAY)
const R223_37 = { label: 'Code de commerce, art. R223-37 (seuil de capital, SARL)', url: LEGIFRANCE.ccomR223_37 }
const R225_166_1 = { label: 'Code de commerce, art. R225-166-1 (seuil de capital, SA et SAS)', url: LEGIFRANCE.ccomR225_166_1 }

// DOCTRINE (summaries below): the 50 beneficiaries of the DAS2 online form (DGFiP service rule, not law); CFE
// 15 December (BOI-IF-CFE-40-10)

/** Sources of the dividend deadlines (lib/dividends): from the functions that give their days. */
const lawSources = (r: { applicable: false } | { applicable: true; sources: Array<{ label: string; url: string }> }) => (r.applicable ? r.sources.map((s) => ({ label: s.label, url: s.url })) : [])
const CHANGE_FILING_SOURCES = textSources('2026-01-01', [['C. com., art. R123-66', Ccom_r123_66], ['C. com., art. R123-105', Ccom_r123_105]])
const CAPITAL_PAYUP_SOURCES = textSources('2026-01-01', [['C. com., art. L225-3', Ccom_l225_3], ['C. com., art. L227-1, al. 3', Ccom_l227_1], ['C. com., art. L225-144', Ccom_l225_144]])
const uniqueSources = (list: DeadlineSource[]) => list.filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
/** The articles of the documents de gestion prévisionnelle (C. com. L232-2, R232-2, R232-3, R232-6, R232-7), for a company subject. */
const PROVISIONAL_SOURCES = textSources('2025-12-31', [['C. com., art. L232-2', Ccom_l232_2], ['C. com., art. R232-2', Ccom_r232_2], ['C. com., art. R232-3', Ccom_r232_3], ['C. com., art. R232-6', Ccom_r232_6], ['C. com., art. R232-7', Ccom_r232_7]])
/** The registration rules the summaries quote, on the day of the summaries (CGI art. 726, 635, 639, 674, 719, 1595, 1584, 638, 1705, 1712; 286, 287, 4): a rule without a version that day throws. */
const TRANSFER_DUTY = {
  shares: heldOf(shareTransferDutyOf({ asOf: SUMMARY_DAY, shares: { kind: 'shares' }, priceCents: 0, byAct: false }), 'CGI art. 726'),
  parts: heldOf(shareTransferDutyOf({ asOf: SUMMARY_DAY, shares: { kind: 'parts', transferred: 1, total: 1 }, priceCents: 0, byAct: false }), 'CGI art. 726'),
}
const DUTY_PAYER = heldOf(registrationDutyPayerOf(SUMMARY_DAY, 'private'), 'CGI art. 1705')
const ACT_IN_KIND = heldOf(corporateActRegistrationOf({ asOf: SUMMARY_DAY, act: 'capital-increase-in-kind', byAct: true }), 'CGI art. 635')
const ACT_CASH = heldOf(corporateActRegistrationOf({ asOf: SUMMARY_DAY, act: 'capital-increase-cash', byAct: true }), 'CGI art. 635')
const ACT_REDUCTION = heldOf(corporateActRegistrationOf({ asOf: SUMMARY_DAY, act: 'capital-reduction', byAct: true }), 'CGI art. 635')
const BUSINESS_DEED = heldOf(businessPurchaseDutyOf({ asOf: SUMMARY_DAY, taxableValueCents: 0, communeOver5000: true, byAct: true }), 'CGI art. 719')
const BUSINESS_DECLARATION = heldOf(businessPurchaseDutyOf({ asOf: SUMMARY_DAY, taxableValueCents: 0, communeOver5000: true, byAct: false }), 'CGI art. 719')
const VAT_CESSATION = heldOf(vatCessationLaw(SUMMARY_DAY, false), 'CGI art. 287, 4')
const VAT_CESSATION_SIMPLIFIED = heldOf(vatCessationLaw(SUMMARY_DAY, true), 'CGI art. 287, 4')
const BENEFICIAL_OWNER_SOURCES = textSources('2026-01-01', [['CMF, art. R561-55', Monetaire_et_financier_r561_55]])
const DIVIDEND_PAYMENT_SOURCES = (paymentDeadlineOf('2025-12-31')?.sources ?? []).map((s) => ({ label: s.label, url: s.url }))
const FORM_2777_SOURCES = (form2777DueDateOf('2026-01')?.sources ?? []).map((s) => ({ label: s.label, url: s.url }))
const IFU_SOURCES = (ifuDueDateOf(2026)?.sources ?? []).map((s) => ({ label: s.label, url: s.url }))
/** The 2494-SD (CGI art. 1671 A): due day and transfer from Cgi_1671_a.versement, the articles of the withholdings it returns. */
const WITHHOLDING_DAY = '2026-05-12'
const WITHHOLDING_2494 = (() => {
  heldText(Cgi_1671_a, WITHHOLDING_DAY, 'CGI art. 1671 A (2026)')
  const r = Cgi_1671_a.versement({ dateAppreciationIn: date(WITHHOLDING_DAY), retenuesDuMoisIn: money(100_000), retenueDeLArticle182BIn: false })
  return { dueDate: isoDate(r.dateLimite), byTransfer: r.parVirement, sources: textSources(WITHHOLDING_DAY, [['CGI, art. 1671 A', Cgi_1671_a]]) }
})()
const WITHHOLDING_2494_SOURCES = uniqueSources([
  heldTextSource('CGI, art. 182 B', Cgi_182_b, WITHHOLDING_DAY),
  ...WITHHOLDING_2494.sources,
  heldTextSource('CGI, art. 182 A bis', Cgi_182_a_bis, WITHHOLDING_DAY),
  heldTextSource('CGI, art. 182 A', Cgi_182_a, WITHHOLDING_DAY),
])
/** The 2494-BIS-SD of the gains of stock options, free shares and BSPCE (CGI art. 182 A ter), and the individual statements of these gains (CGI ann. III art. 38 septdecies, 41 V bis). */
const bspceWithholdingPercent = (threeYearsInCompany: boolean) => {
  heldText(Cgi_182_a_ter, WITHHOLDING_DAY, 'CGI art. 182 A ter (2026)')
  const r = Cgi_182_a_ter.retenue({
    dateAppreciationIn: date(WITHHOLDING_DAY),
    avantageIn: Cgi_182_a_ter.Avantage.GainDeBspce(UNIT),
    deSourceFrancaiseIn: true,
    beneficiaireNonDomicilieIn: true,
    montantIn: money(100_000),
    gainsAnterieursDeLAnneeIn: money(0),
    activiteDepuisTroisAnsIn: threeYearsInCompany,
    optionTraitementsEtSalairesIn: false,
    outreMerIn: false,
    territoireIn: Cgi_182_a_ter.Territoire.Cooperatif(UNIT),
    preuveDuDebiteurIn: false,
  })
  return percentOf(r.taux)
}
// LABELS: the number of the form of the withholding of CGI art. 182 A ter, the 2494-BIS-SD (Cgi_182_a_ter.retenue gives the rate and the amount, not the form)
const EQUITY_WITHHOLDING = { form: '2494-BIS-SD', ratePercent: bspceWithholdingPercent(true) }
const EQUITY_WITHHOLDING_SHORT = { ratePercent: bspceWithholdingPercent(false) }
const EQUITY_WITHHOLDING_SOURCES = uniqueSources([heldTextSource('CGI, art. 182 A ter', Cgi_182_a_ter, WITHHOLDING_DAY), ...WITHHOLDING_2494.sources])
const EQUITY_STATEMENT = (() => {
  heldText(Cgian3_38_septdecies, WITHHOLDING_DAY, 'CGI ann. III art. 38 septdecies (2026)')
  const r = Cgian3_38_septdecies.etatIndividuel({
    dateAppreciationIn: date(WITHHOLDING_DAY),
    objetIn: Cgian3_38_septdecies.Objet.ActionsGratuites(UNIT),
    dateAttributionIn: date('2024-05-12'),
    transmisDansLaDeclaration87In: false,
    compteTenuParUnAutreEtablissementIn: false,
    dateCessionIn: date('9999-12-31'),
  })
  return { dueDate: isoDate(r.dateLimite), sources: [heldTextSource('CGI, ann. III, art. 38 septdecies', Cgian3_38_septdecies, WITHHOLDING_DAY)] }
})()
/** The 2257-SD (CGI art. 223 quinquies B) and the 2083-SD (CGI art. 242 sexies), on an exercice closed on 31 December. */
// LABELS: the numbers of the forms 2257-SD (CGI art. 223 quinquies B) and 2083-SD (CGI art. 242 sexies, model of CGI ann. III art. 46 quaterdecies Y), not in the Catala
const TRANSFER_PRICING_RETURN = { form: '2257-SD', applicable: true as const, sources: [heldTextSource('CGI, art. 223 quinquies B', Cgi_223_quinquies_b, '2026-12-31')] }
const OVERSEAS_DECLARATION = { form: '2083-SD', applicable: true as const, sources: [heldTextSource('CGI, art. 242 sexies', Cgi_242_sexies, '2026-12-31')] }
/** The payment of the taxe sur les actifs non professionnels (CGI art. 235 ter C, V and VII; CGI art. 1668, 2) of the first exercice it concerns, closed on 31 December 2026. */
const NON_PROFESSIONAL_ASSETS_FILING = {
  applicable: true as const,
  sources: [heldTextSource('CGI, art. 235 ter C', Cgi_235_ter_c, '2026-12-31'), heldTextSource('Loi n° 2026-103 du 19 février 2026, art. 7, II', Loi_2026_103_7, '2026-12-31'), heldTextSource('CGI, art. 1668, 2', Cgi_1668, '2026-12-31')],
  paymentDeadline: isoDate(Cgi_235_ter_c.paiement({ dateAppreciationIn: date('2026-12-31') }).dateLimiteDePaiement),
}

/** Sources of the états récapitulatifs (CGI art. 289 B; CGI ann. III art. 96 K and 96 N) and of the refund of VAT paid in another member state (CGI art. 289 D; CGI ann. II art. 242-0 R to U), as @kledg/law gives them. */
const EU_GOODS_SOURCES = [...textSources('2026-01-15', [['CGI, art. 289 B', Cgi_289_b]]), ...textSources('2026-01-01', [['CGI, annexe III, art. 96 K', Cgian3_96_k]])]
const EU_SERVICES_SOURCES = [...textSources('2026-01-15', [['CGI, art. 289 B', Cgi_289_b]]), ...textSources('2026-01-01', [['CGI, annexe III, art. 96 N', Cgian3_96_n]])]
/** Sources of the definitive deduction coefficient and of its regularisation (CGI ann. II art. 206, V, 2), as @kledg/law gives them. */
const coefficientSettleBy = (liableDuringYear: boolean) => {
  heldText(Cgian2_206, '2026-12-31', 'CGI ann. II art. 206 (2026)')
  const r = Cgian2_206.coefficientDeduction({
    dateAppreciationIn: date('2026-12-31'),
    coefficientAssujettissementIn: decimal(1),
    usageIn: Cgian2_206.UsageOperations.Mixte(UNIT),
    chiffreAffairesOuvrantDroitIn: money(0),
    chiffreAffairesImposableIn: money(0),
    coefficientAdmissionIn: decimal(1),
    redevableEnCoursDAnneeIn: liableDuringYear,
  })
  return { settleBy: isoDate(r.dateLimiteArrete) }
}
const COEFFICIENT = coefficientSettleBy(false)
const COEFFICIENT_LATE = coefficientSettleBy(true)
const COEFFICIENT_SOURCES = textSources('2026-12-31', [['CGI, ann. II, art. 206', Cgian2_206]])
/** Sources of the one-stop shop return (CGI art. 298 sexdecies G; CGI ann. IV art. 41 nonies), as @kledg/law gives them. */
heldText(Cgian4_41_nonies, '2026-03-31', 'CGI ann. IV art. 41 nonies (2026)')
const OSS_SOURCES = [
  ...textSources('2026-01-15', [['CGI, art. 298 sexdecies G', Cgi_298_sexdecies_g]]),
  ...textSources('2026-03-31', [['CGI, annexe IV, art. 41 nonies', Cgian4_41_nonies]]),
  ...textSources('2026-03-31', [['CGI, art. 298 sexdecies G, VIII', Cgi_298_sexdecies_g]]),
].filter((s, i, all) => all.findIndex((o) => o.url === s.url && o.label === s.label) === i)
const EU_REFUND = (() => {
  const asOf = '2026-12-31'
  for (const [module, what] of [[Cgi_289_d, 'CGI art. 289 D (2026)'], [Cgian2_242_0_r, 'CGI ann. II art. 242-0 R (2026)'], [Cgian2_242_0_t, 'CGI ann. II art. 242-0 T (2026)'], [Cgian2_242_0_u, 'CGI ann. II art. 242-0 U (2026)']] as const) heldText(module as Versioned<string>, asOf, what)
  const claim = Cgian2_242_0_r.demande({ dateAppreciationIn: date(asOf), baseDImpositionIn: money(0), carburantIn: false })
  const minimum = Cgian2_242_0_u.montant({ dateAppreciationIn: date(asOf), taxeIn: money(0) })
  return {
    lastDay: isoDate(claim.dateLimite),
    minimumCents: cents(minimum.seuil),
    sources: [
      ...textSources(asOf, [['CGI, art. 289 D', Cgi_289_d]]),
      ...textSources(asOf, [['CGI, annexe II, art. 242-0 R', Cgian2_242_0_r]]),
      ...textSources(asOf, [['CGI, annexe II, art. 242-0 T', Cgian2_242_0_t]]),
      ...textSources(asOf, [['CGI, annexe II, art. 242-0 U', Cgian2_242_0_u]]),
    ],
  }
})()

/**
 * The figures and texts of the real-estate rules on the day of the
 * summaries, from @kledg/law (CGI art. 1730, 1418, 1770 terdecies, 1406,
 * 1729 C, 990 D): a rule without a version that day throws.
 */
const SUMMARY_YEAR = Number(SUMMARY_DAY.slice(0, 4))
/** A rule the summaries quote, or the error that @kledg/law holds no version of `what` that day. */
function held<T>(law: T | null, what: string): T {
  if (law === null) throw new Error(`No version of ${what} held by @kledg/law`)
  return law
}
const ROLL_SURCHARGE = held(rollPaymentLaw('propertyTax', SUMMARY_YEAR, `${SUMMARY_YEAR}-08-31`), 'CGI art. 1730')
const OCCUPANCY_RULE = { sources: textSources(`${SUMMARY_YEAR}-06-30`, [['CGI, art. 1418', Cgi_1418], ['CGI, art. 1770 terdecies', Cgi_1770_terdecies]]) }
heldText(Cgi_1418, `${SUMMARY_YEAR}-06-30`, 'CGI art. 1418')
const OCCUPANCY_FINE = (() => {
  heldText(Cgi_1770_terdecies, SUMMARY_DAY, 'CGI art. 1770 terdecies')
  const r = Cgi_1770_terdecies.amende({ dateAppreciationIn: date(SUMMARY_DAY), locauxNonDeclaresIn: integer(1), locauxAvecOmissionIn: integer(0), autreSanctionPlusEleveeIn: false })
  return { finePerPremisesCents: cents(r.amendeParLocal), sources: textSources(SUMMARY_DAY, [['CGI, art. 1770 terdecies', Cgi_1770_terdecies]]) }
})()
/** The fine of CGI art. 1729 C on the day of the summaries. */
const changeFineOn = (notFiledInTime: boolean, omissions: number) => {
  heldText(Cgi_1729_c, SUMMARY_DAY, 'CGI art. 1729 C')
  return { fineCents: cents(Cgi_1729_c.amende({ dateAppreciationIn: date(SUMMARY_DAY), defautDeProductionIn: notFiledInTime, omissionsIn: integer(omissions) }).amende), sources: textSources(SUMMARY_DAY, [['CGI, art. 1729 C', Cgi_1729_c]]) }
}
const CHANGE_RULE = (() => {
  heldText(Cgi_1406, SUMMARY_DAY, 'CGI art. 1406')
  const dueDate = isoDate(Cgi_1406.declaration({ dateAppreciationIn: date(SUMMARY_DAY), deposeeIn: false, dateDepotIn: date(SUMMARY_DAY) }).dateLimite)
  return { dueDate, sources: [...textSources(SUMMARY_DAY, [['CGI, art. 1406', Cgi_1406]]), ...textSources(dueDate, [['CGI, art. 1729 C', Cgi_1729_c]])] }
})()
const CHANGE_FINE = changeFineOn(true, 0)
const CHANGE_OMISSION_FINE = changeFineOn(false, 1)
const REAL_ESTATE_TAX = held(realEstateTax3PercentLaw(SUMMARY_YEAR, { marketValueCents: 100_000_00, frenchRealEstateAssetsCents: 100_000_00, frenchAssetsCents: 100_000_00, filesAnnualReturn: false }), 'CGI art. 990 D')
const TF_RULE = (() => {
  const jan1 = `${SUMMARY_YEAR}-01-01`
  heldText(Cgi_1400, jan1, 'CGI art. 1400')
  heldText(Cgi_1415, jan1, 'CGI art. 1415')
  const accounts = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.TaxesFoncieres(UNIT) })
  return { chargeAccount: listed(accounts.compteDeCharge), creditAccount: listed(accounts.compteCredite), sources: [...textSources(jan1, [['CGI, art. 1400', Cgi_1400], ['CGI, art. 1415', Cgi_1415]]), pcgCitation('1214-44', 167), pcgCitation('1121-1', 133)] }
})()
const TH_RULE = (() => {
  const jan1 = `${SUMMARY_YEAR}-01-01`
  heldText(Cgi_1407, jan1, 'CGI art. 1407')
  heldText(Cgi_1415, jan1, 'CGI art. 1415')
  return { sources: textSources(jan1, [['CGI, art. 1407', Cgi_1407], ['CGI, art. 1415', Cgi_1415]]) }
})()
/** The last day to pay without the surcharge of CGI art. 1730, 2, a, on a roll of 31 October (Cgi_1730.majoration). */
const ROLL = { day: `${SUMMARY_YEAR}-10-31`, payment: held(rollPaymentLaw('propertyTax', SUMMARY_YEAR, `${SUMMARY_YEAR}-10-31`), 'CGI art. 1730') }
/** The tax on vacant dwellings is held for 2023 to 2026 only: its rates and sources from the last year held. */
function vacancyTerms(): { first: number; next: number; sources: TextSource[] } {
  for (let year = SUMMARY_YEAR; year >= 2023; year--) {
    const ask = (first: boolean) => vacantDwellingLaw(year, { instituted: true, vacantSince: `${year - 2}-01-01`, heldSinceVacancyStart: true, firstYearOfImposition: first, rentalValueCents: 0 })
    const first = ask(true)
    const next = ask(false)
    if (first && next) return { first: first.ratePercent, next: next.ratePercent, sources: first.sources }
  }
  throw new Error('No version of CGI art. 232 held by @kledg/law')
}
const VACANCY = vacancyTerms()
/** The tax on offices in Île-de-France from 2025 (rules held from the version of 2 June 2024): the surface under which each category is exempt, and the sources. */
function idfTerms(): { thresholds: Record<'offices' | 'shops' | 'storage' | 'parking', number>; sources: TextSource[] } {
  for (let year = SUMMARY_YEAR; year >= 2025; year--) {
    const ask = (category: 'offices' | 'shops' | 'storage' | 'parking') => idfOfficeLaw(year, category, { district: 1, surfaceSquareMeters: 0 })
    const laws = { offices: ask('offices'), shops: ask('shops'), storage: ask('storage'), parking: ask('parking') }
    if (laws.offices && laws.shops && laws.storage && laws.parking) {
      return { thresholds: { offices: laws.offices.exemptBelowSquareMeters, shops: laws.shops.exemptBelowSquareMeters, storage: laws.storage.exemptBelowSquareMeters, parking: laws.parking.exemptBelowSquareMeters }, sources: laws.offices.sources }
    }
  }
  throw new Error('No version of CGI art. 231 ter held by @kledg/law')
}
const IDF = idfTerms()
/**
 * The figures and texts of the other taxes on the day of the summaries, from
 * @kledg/law (CSS art. L137-30, loi n° 72-657, CGI art. 1530, 1635 quater,
 * 1000, 1649 bis C, 1736): a rule without a version that day throws.
 */
const C3S = heldOf(c3sOf(SUMMARY_YEAR, 'SAS', 0), 'CSS art. L137-30')
const TASCOM = heldOf(tascomOf({ year: SUMMARY_YEAR, salesAreaM2: 1_000, openedFrom1960: true, turnoverCents: 100_000_000 }), 'loi n° 72-657 art. 3')
const WASTELAND = heldOf(wastelandTaxOf({ asOf: `${SUMMARY_YEAR}-01-01`, instituted: true, valuedUnder1498: true, yearsWithoutActivity: 2, unoccupied: true, vacancyBeyondControl: false, taxYearRank: 1, baseCents: 0 }), 'CGI art. 1530')
const WASTELAND_LAST = heldOf(wastelandTaxOf({ asOf: `${SUMMARY_YEAR}-01-01`, instituted: true, valuedUnder1498: true, yearsWithoutActivity: 4, unoccupied: true, vacancyBeyondControl: false, taxYearRank: 3, baseCents: 0 }), 'CGI art. 1530')
const DEVELOPMENT = heldOf(developmentTaxOf({ permitDate: SUMMARY_DAY, completionDate: SUMMARY_DAY, ileDeFrance: false, areaM2: 1, premises: 'other', communalRatePercent: 1, departmentalRatePercent: 1, affectsSubsoil: true }), 'CGI art. 1635 quater A')
const INSURANCE = heldOf(insurancePremiumTaxOf({ premiumDueDate: SUMMARY_DAY, category: 'other', premiumsCents: 0, riskLocation: 'france', insurerPays: false }), 'CGI art. 1000')
const CRYPTO = heldOf(cryptoDeclarationOf(SUMMARY_DAY), 'CGI art. 1649 bis C')
/** The tax on printed advertising of the expenses of the year before the summaries (CIBS art. L454-37, D454-9): its rate and the line of the 3310-A. */
const PRINTED_TAX = heldOf(printedAdvertisingTaxOf({ expensesYear: SUMMARY_YEAR - 1, expensesCents: 1_000_000, turnoverExpensesYearCents: 100_000_000_000, turnoverYearBeforeCents: 100_000_000_000 }), 'CIBS art. L454-37')
const PRINTED_RETURN = heldOf(printedAdvertisingReturnOf({ expensesYear: SUMMARY_YEAR - 1, vatRegime: 'monthly' }), 'CIBS art. D454-9')
const CRYPTO_FINE = heldOf(cryptoFineOf({ asOf: SUMMARY_DAY, undeclared: 1, omissions: 0, highestValueCents: 0 }), 'CGI art. 1736, X')
/**
 * The IFER and the TGAP the summaries quote, from @kledg/law (CGI art. 1519 D
 * to 1519 H, 1635-0 quinquies; CGI art. 299 septies): the 1447-M day and the
 * tariff of a wind turbine of the year, the number of instalments of the
 * TGAP on the day of the summaries.
 */
const IFER_SUMMARY = (() => {
  const yearEnd = `${SUMMARY_YEAR}-12-31`
  heldText(Cgi_1519_d, yearEnd, 'CGI art. 1519 D')
  heldText(Cgi_1635_0_quinquies, yearEnd, 'CGI art. 1635-0 quinquies')
  const r = Cgi_1519_d.impositionEolienne({ dateAppreciationIn: date(yearEnd), puissanceKwIn: decimal(1) })
  return {
    declarationDueOn: isoDate(r.dateLimiteDeclaration),
    lines: [{ tariffCents: Math.round(decimalOf(r.tarif) * 100), tariffYear: int(r.anneeDuTarif) }],
    sources: textSources(yearEnd, [['CGI, art. 1635-0 quinquies', Cgi_1635_0_quinquies], ['CGI, art. 1519 D', Cgi_1519_d]]),
  }
})()
const TGAP_CALENDAR = heldOf(tgapCalendarOf({ asOf: SUMMARY_DAY, vatRegime: 'normal' }), 'CGI art. 299 septies')
const TGAP_COLLECTION = heldOf(tgapCalendarOf({ asOf: SUMMARY_DAY, vatRegime: 'none' }), 'CGI art. 299 septies')
const TGAP_COLLECTION_DAY = TGAP_COLLECTION.dueOn ?? (() => { throw new Error('No day of the TGAP return to the collection office held by @kledg/law') })()
/** The instalments of the annual return of the TGAP, as the version of 2017 dates them (C. douanes art. 266 undecies). */
const TGAP_2018 = heldOf(tgapCalendarOf({ asOf: '2018-06-01', vatRegime: 'normal' }), 'C. douanes art. 266 undecies (2018)')
/** The single instalment of the TGAP from 2020 (décret n° 2020-442, art. 5 to 7): its day at the simplified regime and without VAT. */
const TGAP_INSTALMENT_SIMPLIFIED = heldOf(tgapInstalmentOf({ asOf: `${SUMMARY_YEAR}-10-01`, year: SUMMARY_YEAR, vatRegime: 'simplified', inflationRate: 0, components: [] }), 'décret n° 2020-442, art. 7')
const TGAP_INSTALMENT_NONE = heldOf(tgapInstalmentOf({ asOf: `${SUMMARY_YEAR}-10-01`, year: SUMMARY_YEAR, vatRegime: 'none', inflationRate: 0, components: [] }), 'décret n° 2020-442, art. 7')
/** The return of the taxes on waste (CIBS art. L433-70, L433-103, from 1 March 2026), on the day of the summaries: its sources. */
const WASTE_CALENDAR = SUMMARY_DAY >= '2026-03-01' ? wasteTaxCalendarOf({ asOf: SUMMARY_DAY, kind: 'storage', regime: 'monthly', periodEnd: SUMMARY_DAY, filingDay: 19 }) : null
const dayMonthOf = (iso: string) => formatLawDay(iso).replace(/\s\d{4}$/, '')
const m2 = (n: number) => `${n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0')}\u00a0m²`
const plain = (list: TextSource[]): DeadlineSource[] => list.map((s) => ({ label: s.label, url: s.url }))

export const RULES = {
  'tva-ca3': {
    id: 'tva-ca3',
    category: 'tva',
    form: 'CA3',
    summary:
      `Au réel normal, la TVA est déclarée et payée sur CA3 le mois suivant la période, à une date comprise entre le ${VAT_FILING_DAY_MIN} et le ${VAT_FILING_DAY_MAX} selon la forme juridique, le département et le numéro SIREN. Kledg calcule ce jour pour une société dont l'adresse et le SIREN sont renseignés ; sinon il retient le plus tôt possible (le ${defaultVatFilingDay('SARL')} pour une société, le ${defaultVatFilingDay('SA')} pour une SA, le ${defaultVatFilingDay('EI')} pour un entrepreneur individuel). Une période qui comprend de la TVA à l'importation se déclare le 24. Jusqu'en 2026, la déclaration est mensuelle, trimestrielle quand la TVA annuelle est inférieure à ${euros(optionalCents(CA3_PERIODICITY_2026.seuilTaxeAnnuelle) ?? 0)}. À partir du 1er janvier 2027, elle est trimestrielle quand le chiffre d'affaires majoré des acquisitions taxables ne dépasse pas ${euros(CA3_TURNOVER_THRESHOLDS?.previousYearCents ?? 0)} l'année précédente et ${euros(CA3_TURNOVER_THRESHOLDS?.currentYearCents ?? 0)} l'année en cours, mensuelle au-delà ou sur option. Une échéance qui tombe un samedi, un dimanche ou un jour férié est reportée au premier jour ouvrable suivant.`,
    sources: [CGI_287, CGI_287_2027, CIBS_A161_29, CIBS_A161_30, BOI_TVA_DATES],
  },
  'tva-ca12': {
    id: 'tva-ca12',
    category: 'tva',
    form: 'CA12',
    summary:
      `Au réel simplifié, la déclaration annuelle porte sur l'exercice : pour un exercice clos le 31 décembre, CA12 due le ${rankWord(CA12_MAY_RANK)} jour ouvré qui suit le 1er mai ; pour un autre exercice, ${withinMonths(RSI_END.shiftedMonths)} de la clôture. Le régime simplifié est supprimé au ${formatLawDay(RSI_END.firstDayAfter)} : la dernière CA12, celle de ${RSI_END.lastDay.slice(0, 4)}, est due le ${formatLawDay(RSI_END.lastCa12)}. Pour un exercice qui ne finit pas le 31 décembre, le régime s'applique jusqu'à la fin de l'exercice qui comprend le ${formatLawDay(RSI_END.lastDay)}. La TVA se déclare ensuite sur CA3, trimestrielle par défaut. Quand le régime commence ou cesse un 1er janvier en cours d'exercice, ou qu'aucun exercice n'est clos dans l'année, une déclaration couvre la période depuis le 1er janvier ou jusqu'au 31 décembre (CIBS, art. D162-2). Le régime suppose un chiffre d'affaires sous les seuils des articles L162-4 et L162-5 du CIBS (en 2026, ${euros(RSI_2026.sales.previousYearCents)} pour la vente de biens ou l'hébergement, ${euros(RSI_2026.other.previousYearCents)} pour les autres activités l'année précédente, ${euros(RSI_2026.sales.currentYearCents)} ou ${euros(RSI_2026.other.currentYearCents)} dans l'année).`,
    sources: [CGI_287, CGI_287_2027, CIBS_A161_28, CIBS_D162_2, CIBS_L162_4, CIBS_L162_5, ...(RSI_2026.sales.indexed || RSI_2026.other.indexed ? [CIBS_A162_7] : []), BOI_TVA_RSI, BOI_TVA_RSI_SHIFTED, RSI_ABOLISHED],
  },
  'tva-acompte': {
    id: 'tva-acompte',
    category: 'tva',
    form: 'Acompte CA12',
    summary:
      `Au réel simplifié, deux acomptes sont versés en juillet (${VAT_INSTALMENTS.july}\u00a0% de la TVA de l'exercice précédent) et en décembre (${VAT_INSTALMENTS.december}\u00a0%), à la même date que la CA3 du mois pour la société ; pour un exercice qui ne finit pas le 31 décembre, la déclaration annuelle les fixe selon le mois de son échéance (janvier, février, avril ou mai, les acomptes de juillet et de décembre de la même année ; juin à octobre, ceux de décembre et de juillet suivant ; novembre ou décembre, ceux de juillet et de décembre de l'année suivante). Pas d'acompte quand la TVA de l'exercice précédent est inférieure à ${euros(VAT_INSTALMENTS.thresholdCents)}. Aucun acompte après la fin du régime simplifié.`,
    sources: [CGI_287, CGI_ANN2_242_SEPTIES_A, BOI_TVA_RSI, RSI_ABOLISHED],
  },
  'taxes-vehicules': {
    id: 'taxes-vehicules',
    category: 'tva',
    form: '3310-A',
    summary:
      "La société qui utilise des véhicules de tourisme pour son activité (voitures possédées ou louées, véhicule personnel du dirigeant dont elle rembourse les frais) déclare et paie les taxes annuelles sur leurs émissions de CO2 et de polluants d'une année civile en janvier de l'année suivante, sur l'annexe 3310-A (lignes 117 et 118) de la déclaration de TVA de décembre ou du 4e trimestre ; au régime simplifié, sur la CA12 de l'exercice (lignes 70B et 70C). Kledg l'affiche quand le registre des véhicules en compte un utilisé dans l'année, et porte les taxes calculées sur la déclaration.",
    sources: [CIBS_D421_48, CIBS_A421_49, BOI_VEHICLE_TAXES],
  },
  'is-acompte': {
    id: 'is-acompte',
    category: 'is',
    form: '2571',
    summary:
      `L'impôt sur les sociétés se paie par quatre acomptes, au plus tard les ${IS_INSTALMENTS.december}. L'ordre suit la date de clôture (tableau du BOFiP) : par exemple ${IS_INSTALMENTS.december.replace(' et ', ' puis ')} pour une clôture entre le 20 novembre et le 19 février, ${IS_INSTALMENTS.march.replace(' et ', ' puis ')} pour une clôture entre le 20 février et le 19 mai. Un exercice plus court compte autant d'acomptes que d'échéances trimestrielles qu'il contient. Pas d'acompte quand l'impôt de référence ne dépasse pas ${euros(IS_INSTALMENT_EXEMPT_CENTS)}, ni pendant le premier exercice d'une société nouvelle ou nouvellement soumise à l'impôt sur les sociétés, de plein droit ou sur option (après l'impôt sur le revenu).`,
    sources: [CGI_1668, BOI_IS_ACOMPTES],
  },
  'is-solde': {
    id: 'is-solde',
    category: 'is',
    form: '2572',
    summary:
      `Le solde de l'impôt sur les sociétés est payé au plus tard le ${IS_BALANCE_RULE.day} du ${rankWord(IS_BALANCE_RULE.months)} mois qui suit la clôture (le ${IS_BALANCE.march} pour une clôture au 31 mars), et le ${IS_BALANCE.december} de l'année suivante pour un exercice clos le 31 décembre. Avec le relevé de solde, la société régularise les acomptes versés. Pour les exercices clos à compter du 31 décembre 2026, la taxe de 20\u00a0% sur les actifs non professionnels des sociétés patrimoniales (CGI art. 235 ter C) se paie au plus tard à la même date\u00a0; la feuille de calcul de l'impôt sur les sociétés la calcule sur la valeur vénale, la détention et la base saisies.`,
    sources: [CGI_1668, BOI_IS_ACOMPTES, CGI_235_TER_C],
  },
  'is-cessation': {
    id: 'is-cessation',
    category: 'is',
    form: '2065',
    summary:
      `Une société à l'impôt sur les sociétés qui cède son fonds, cesse son activité ou est dissoute est imposée immédiatement sur le bénéfice de son dernier exercice, arrêté à cette date (CGI, art. 201, 1 et 3, et 221, 2)\u00a0: la déclaration du résultat est due dans les ${CESSATION_RETURN_DAYS} jours de la publication de la cession du fonds, de la prise de possession par l'acquéreur, de la fermeture définitive ou de la dissolution. Kledg l'affiche à partir de la date de cessation des opérations et de sa nature, ou de la date d'entrée en liquidation, renseignées sur la page Informations\u00a0; quand l'exercice clos à cette date existe dans Kledg, la date s'applique à sa déclaration de résultat.`,
    sources: [CGI_201, CGI_221],
  },
  liasse: {
    id: 'liasse',
    category: 'liasse',
    form: '2065',
    summary:
      `La déclaration de résultat 2065 et la liasse fiscale (2033 au régime simplifié, 2050 à 2059 au régime normal) sont dues ${withinMonths(IS_RETURN.monthsAfterClosing)} de la clôture, et le ${rankWord(IS_RETURN.decemberClosingWorkingDayAfterFirstMay ?? 0)} jour ouvré qui suit le 1er mai pour un exercice clos le 31 décembre. L'administration accorde chaque année 15 jours de plus en cas de télédéclaration. Kledg retient le dernier jour du ${rankWord(IS_RETURN.monthsAfterClosing)} mois pour une clôture en fin de mois, ramené au jour ouvré précédent quand il tombe un week-end, comme le calendrier fiscal 2026 (clôture au 28 février 2026 : 29 mai 2026).`,
    sources: [CGI_223, CALENDAR_MAY, CALENDAR_JUNE],
  },
  '2067': {
    id: '2067',
    category: 'liasse',
    form: '2067-SD',
    summary:
      "Le relevé détaillé des frais généraux 2067-SD (CGI art. 54 quater) accompagne la déclaration de résultat d'une société à l'impôt sur les sociétés, à la même date, quand l'une des catégories de l'article 4 J de l'annexe IV au CGI dépasse son seuil sur l'exercice : rémunérations des personnes les mieux payées (cinq, ou dix au-delà de 200 salariés), frais de voyage et de déplacement, véhicules et immeubles hors des locaux, cadeaux, réceptions. Le relevé porte aussi les montants de l'exercice précédent (CGI, annexe II, art. 36). Kledg l'affiche quand ses écritures et sa paie dépassent un seuil, ou ne suffisent pas à conclure ; la page Frais généraux le prépare.",
    sources: [CGI_54_QUATER, CGI_ANN4_4J, CGI_ANN2_36, BOI_ONLINE_EXTENSION],
  },
  '2062': {
    id: '2062',
    category: 'liasse',
    form: '2062',
    summary: `La société qui emprunte sans intermédiaire déclare chaque contrat de prêt conclu dans l'année civile (date, montant, durée, taux, prêteur) sur la déclaration 2062, avec sa déclaration de résultat, pour les contrats de l'année précédente. Sont dispensés les prêts d'un établissement de crédit et ceux de ${euros(loanContractThreshold(toIsoDateUtc(todayUtc())).thresholdCents ?? 0)} de principal au plus, sauf si plusieurs contrats de l'année dépassent ensemble ce montant. Le compte courant d'un associé se déclare une fois, à son ouverture. Kledg l'affiche quand le registre des prêts le rend dû, ou quand les écritures montrent un prêt que le registre ne dit pas ; la page Emprunts le prépare.`,
    sources: [CGI_242_TER, CGI_ANN3_49B, CGI_ANN4_23L, BOI_LOANS('§ 180 à 230')],
  },
  decloyer: {
    id: 'decloyer',
    category: 'liasse',
    form: 'DECLOYER',
    summary:
      "La société qui loue des locaux professionnels au 1er janvier déclare, pour chacun, son identifiant, son adresse, le mode d'occupation et le loyer annuel hors charges et hors taxes de l'année (CGI art. 1498 bis). La déclaration se dépose en ligne uniquement, dans un dépôt DECLOYER distinct, à la date de la déclaration de résultat, avec 15 jours de plus pour le dépôt en ligne, chaque année même si rien n'a changé. Kledg l'affiche d'après les locaux enregistrés sur la page Locaux, qui la prépare.",
    sources: [CGI_1498_BIS, CGI_ANN4_121_DC, BOI_TDFC_DECLOYER, BOI_DECLOYER_EXTENSION],
  },
  das2: {
    id: 'das2',
    category: 'liasse',
    form: 'DAS2',
    summary:
      `La déclaration des honoraires, commissions, courtages, ristournes, vacations, gratifications, droits d'auteur et d'inventeur versés à un même bénéficiaire (CGI art. 240 et 241), au-delà de ${euros(das2Threshold(todayUtc().getUTCFullYear() - 1))} dans l'année civile (seuil de la doctrine, BOI-BIC-DECLA-30-70-20, § 140 : ces articles ne fixent aucun montant), se dépose en ligne uniquement : formulaire en ligne de l'espace professionnel jusqu'à 50 bénéficiaires, fichier ou DSN au-delà, sous peine d'une amende de ${euros(DAS2_PAPER_FINE_CENTS)} par bénéficiaire en cas de dépôt sur papier (CGI art. 1738, 2). Les sommes non déclarées entraînent une amende de ${UNDECLARED_FINE} de leur montant (CGI art. 1736, I, 1), sauf première infraction réparée avant la fin de l'année du dépôt. Une société à l'IS la dépose avec sa déclaration de résultat : le ${rankWord(IS_RETURN.decemberClosingWorkingDayAfterFirstMay ?? 0)} jour ouvré qui suit le 1er mai pour un exercice clos le 31 décembre, ${withinMonths(IS_RETURN.monthsAfterClosing)} de la clôture sinon, au titre de l'année civile précédente. Les autres déclarants la déposent le deuxième jour ouvré qui suit le 1er mai. Le délai supplémentaire de 15 jours de la télédéclaration ne s'applique pas à elle\u00a0: parmi les déclarations dont la date suit celle de la déclaration de résultat, il ne vaut que pour la 1330-CVAE et la DECLOYER (BOI-BIC-DECLA-30-20-10, §\u00a0230).`,
    sources: [CGI_240, CGI_241, CGI_1736, CGI_1738, BOI_DAS2, DAS2_SPECS, BOI_ONLINE_EXTENSION],
  },
  cvae: {
    id: 'cvae',
    category: 'cvae',
    form: '1330-CVAE',
    summary:
      `La déclaration de valeur ajoutée et des effectifs 1330-CVAE est obligatoire au-delà de ${euros(LOCAL_TAX_SEUILS.cvaeDeclarationCents)} de chiffre d'affaires hors taxes, même si la CVAE n'est due qu'au-delà de ${euros(CVAE_ZERO_RATE_BELOW_CENTS)}. Elle est déposée le ${rankWord(CVAE_1330_MAY_RANK)} jour ouvré qui suit le 1er mai, avec 15 jours de plus en cas de télédéclaration. La CVAE est supprimée à partir de ${CVAE_DAYS.lastYear + 1} (loi de finances pour 2025)\u00a0: la dernière 1330-CVAE est celle de ${CVAE_DAYS.lastYear}, déposée en ${CVAE_DAYS.lastYear + 1}.`,
    sources: [CVAE_PAGE, CVAE_2026, BOI_CVAE_DECLA, LF_2025_ART_62],
  },
  'cvae-acompte': {
    id: 'cvae-acompte',
    category: 'cvae',
    form: '1329-AC',
    summary:
      `Quand la CVAE de l'année précédente dépasse ${euros(LOCAL_TAX_SEUILS.cvaeInstalmentCents)}, deux acomptes de ${CVAE_INSTALMENT_SHARE} de la CVAE de l'année, calculée sur la dernière valeur ajoutée déclarée, sont versés au plus tard les ${CVAE_DAYS.first} et ${CVAE_DAYS.second} avec le relevé 1329-AC, chacun avec la taxe additionnelle pour frais de chambres de commerce et d'industrie (${chamberRate(2026)} de l'acompte en 2026, ${chamberRate(2027)} en 2027, sauf exonération). Pas de paiement quand le total d'un relevé ne dépasse pas ${euros(CVAE_RELEVE_EXEMPT_CENTS)}. Plus d'acompte à partir de ${CVAE_DAYS.lastYear + 1}, année de la suppression de la CVAE.`,
    sources: [CGI_1679_SEPTIES, CGI_1600, FORM_1329_AC, LF_2025_ART_62],
  },
  'cvae-solde': {
    id: 'cvae-solde',
    category: 'cvae',
    form: '1329-DEF',
    summary:
      `Le solde de la CVAE d'une année, ou toute la CVAE en l'absence d'acompte, est payé avec la déclaration de liquidation 1329-DEF au plus tard le ${rankWord(CVAE_1329_DEF_MAY_RANK)} jour ouvré qui suit le 1er mai de l'année suivante. Pas de CVAE sous ${euros(CVAE_ZERO_RATE_BELOW_CENTS)} de chiffre d'affaires, ni quand son montant ne dépasse pas ${euros(CVAE_FRANCHISE_CENTS)}. La taxe additionnelle pour frais de chambres de commerce et d'industrie se liquide sur la même déclaration (${chamberRate(2025)} de la CVAE de 2025, ${chamberRate(2026)} de celle de 2026, ${chamberRate(2027)} de celle de 2027, sauf exonération). La dernière 1329-DEF est celle de ${CVAE_DAYS.lastYear}.`,
    sources: [CGI_1679_SEPTIES, CVAE_SECTION, CGI_1586_SEPTIES, CGI_1600, LF_2025_ART_62],
  },
  'cfe-acompte': {
    id: 'cfe-acompte',
    category: 'cfe',
    form: 'CFE',
    summary:
      `Un acompte de ${CFE_INSTALMENT.share} de la CFE de l'année précédente est payé au plus tard le ${CFE_INSTALMENT.dueOn} quand cette cotisation atteignait ${euros(LOCAL_TAX_SEUILS.cfeInstalmentCents)}. Une date qui tombe un samedi, un dimanche ou un jour férié est reportée au jour ouvrable suivant.`,
    sources: [CGI_1679_QUINQUIES],
  },
  cfe: {
    id: 'cfe',
    category: 'cfe',
    form: 'CFE',
    summary:
      "La cotisation foncière des entreprises (ou son solde après acompte) est exigible à partir du 1er décembre et payée au plus tard le 15 décembre, reporté au premier jour ouvrable suivant un samedi, un dimanche ou un jour férié, d'après l'avis disponible dans l'espace professionnel. Elle n'est pas due l'année de la création.",
    sources: [CGI_1679_QUINQUIES, BOI_CFE_PAYMENT, CGI_ANN4_199_0, CGI_1478],
  },
  'cfe-1447c': {
    id: 'cfe-1447c',
    category: 'cfe',
    form: '1447-C-SD',
    summary:
      "L'année de la création d'un établissement, la déclaration initiale de CFE 1447-C-SD est déposée avant le 1er janvier de l'année suivante, soit au plus tard le 31 décembre\u00a0: elle donne les éléments de la CFE de l'année suivante, qui ne porte pas sur l'année de création. Kledg la prévoit l'année de la création de la société et quand un local est pris dans une commune où la société n'avait pas d'établissement (page Locaux).",
    sources: [CGI_1477, FORM_1447_C, BOI_CFE_DECLA],
  },
  'cfe-1447m': {
    id: 'cfe-1447m',
    category: 'cfe',
    form: '1447-M-SD',
    summary:
      `Quand un élément de la CFE change (surface des locaux, activité, exonération demandée), la déclaration modificative 1447-M-SD est déposée au plus tard le ${rankWord(CFE_1447_M_MAY_RANK)} jour ouvré qui suit le 1er mai. Sans changement, rien à déposer. Kledg la prévoit quand un local est pris ou quitté dans une commune où la société garde un établissement (page Locaux), ou quand le paramètre des changements de CFE est activé.`,
    sources: [CGI_1477, BOI_CFE_DECLA],
  },
  'ts-releve': {
    id: 'ts-releve',
    category: 'salaires',
    form: '2501',
    summary:
      `La taxe sur les salaires se paie avec un relevé 2501 dans les ${countWord(PAYROLL_DUE.day)} premiers jours du mois qui suit, quand la taxe de l'année précédente dépassait ${euros(PAYROLL_FREQUENCY.monthlyAboveCents)}, ou du trimestre qui suit (au plus tard les ${PAYROLL_DUE.quarters}) de ${euros(PAYROLL_FREQUENCY.quarterlyFromCents)} à ${euros(PAYROLL_FREQUENCY.monthlyAboveCents)}. Pas de relevé pour décembre ni pour le quatrième trimestre\u00a0: ils sont réglés avec la déclaration annuelle.`,
    sources: [CGI_231, CGI_ANN3_369, BOI_TS_DECLA, NOTICE_2501],
  },
  'ts-2502': {
    id: 'ts-2502',
    category: 'salaires',
    form: '2502',
    summary:
      `La déclaration annuelle 2502 des salaires d'une année est déposée, avec le solde de la taxe, au plus tard le ${PAYROLL_RETURN.januaryDay} janvier de l'année suivante${PAYROLL_RETURN.admittedJanuaryDay ? ` ; il est admis qu'elle le soit jusqu'au ${PAYROLL_RETURN.admittedJanuaryDay} janvier` : ''}. Après une cession ou une cessation d'activité, elle est déposée dans les ${countWord(PAYROLL_RETURN.daysAfterTransferOrCessation)} jours ; après le décès de l'employeur, ${withinMonths(PAYROLL_RETURN.monthsAfterDeath)} ; dans les deux cas au plus tard le ${PAYROLL_RETURN.januaryDay} janvier de l'année suivante. Rien à déposer quand la taxe n'est pas due (franchise${PAYROLL_RELIEF ? ` de ${euros(PAYROLL_RELIEF.franchiseCents)}` : ''}, abattement des associations).`,
    sources: [CGI_231, CGI_ANN3_369, BOI_TS_DECLA],
  },
  bpf: {
    id: 'bpf',
    category: 'formation',
    form: 'BPF (cerfa 10443)',
    summary:
      `Un organisme de formation adresse avant le ${BPF_BEFORE} de chaque année le bilan pédagogique et financier de son dernier exercice clos ; il peut l'adresser par voie dématérialisée, sur Mon Activité Formation. Le ministère prolonge la campagne chaque année par annonce, sans texte (jusqu'au 31 mai en 2026). Sans bilan, la déclaration d'activité devient caduque (art. L6351-6).`,
    sources: [R6352_23],
  },
  approbation: {
    id: 'approbation',
    category: 'juridique',
    form: 'Approbation des comptes',
    summary:
      `Les comptes annuels sont approuvés par les associés ${withinMonths(APPROVAL_MONTHS)} de la clôture, sauf prolongation par décision de justice (SARL, SA, SASU ; dans une SAS, selon les statuts). Dans une SASU dont l'associé unique, personne physique, est le président, et dans une EURL dont l'associé unique est le seul gérant, le dépôt au greffe des comptes signés dans ce délai vaut approbation. Une SNC ou une SCS approuve aussi ses comptes ${withinMonths(APPROVAL_MONTHS)} de la clôture.`,
    sources: [L223_26, L223_31, L225_100, L227_9, L221_7, L222_2],
  },
  'depot-comptes': {
    id: 'depot-comptes',
    category: 'juridique',
    form: 'Dépôt des comptes',
    summary:
      `Les comptes approuvés sont déposés au greffe du tribunal de commerce ${withinMonths(FILING_MONTHS.monthsAfterApproval)} qui suit l'approbation, ou ${withinMonths(FILING_MONTHS.onlineMonthsAfterApproval)} en cas de dépôt par voie électronique. Kledg compte ce délai à partir de la date d'approbation enregistrée dans l'approbation des comptes, à défaut de la date limite d'approbation. Une SNC ou une SCS ne dépose ses comptes que si tous ses associés indéfiniment responsables sont des SARL ou des sociétés par actions (réglage de la carte Échéances).`,
    sources: [L232_22, L232_23, L232_21, L222_2],
  },
  'capitaux-propres-decision': {
    id: 'capitaux-propres-decision',
    category: 'juridique',
    form: 'Capitaux propres inférieurs à la moitié du capital',
    summary:
      `Quand les comptes approuvés font apparaître des capitaux propres inférieurs à la moitié du capital social, les associés décident, ${withinMonths(EQUITY_RULES.decisionMonths)} qui suivent l'approbation, s'il y a lieu à dissolution anticipée de la société\u00a0; la décision est publiée.`,
    sources: [L223_42, L225_248],
  },
  'capitaux-propres-reconstitution': {
    id: 'capitaux-propres-reconstitution',
    category: 'juridique',
    form: 'Capitaux propres inférieurs à la moitié du capital',
    summary:
      `Sans dissolution, les capitaux propres sont reconstitués à hauteur de la moitié du capital social, ou le capital réduit, au plus tard à la clôture du ${rankWord(EQUITY_RULES.restoreByExercice)} exercice suivant celui au cours duquel les pertes ont été constatées.`,
    sources: [L223_42, L225_248],
  },
  'capitaux-propres-reduction': {
    id: 'capitaux-propres-reduction',
    category: 'juridique',
    form: 'Capitaux propres inférieurs à la moitié du capital',
    summary:
      `Depuis le 11 mars 2023, quand les capitaux propres ne sont pas reconstitués à la clôture du ${rankWord(EQUITY_RULES.restoreByExercice)} exercice suivant celui de la constatation des pertes et que le capital social dépasse ${percent(EQUITY_REDUCTION.totalAssetsSharePercent)} du total du bilan de la dernière clôture (ou, pour une SA, son capital minimal de ${euros(SA_MINIMUM_CAPITAL_CENTS)} s'il est plus élevé), la société ramène son capital à ce seuil au plus tard à la clôture du ${rankWord(EQUITY_REDUCTION.reduceByExercice)} exercice suivant cette échéance.`,
    sources: [L223_42, R223_37, L225_248, R225_166_1],
  },
  'dividendes-paiement': {
    id: 'dividendes-paiement',
    category: 'dividendes',
    form: 'Mise en paiement des dividendes',
    summary:
      "Les dividendes votés par les associés sont mis en paiement dans un délai maximal de neuf mois après la clôture de l'exercice, sauf prolongation par décision de justice. Kledg suit les paiements enregistrés sur la page Dividendes.",
    sources: DIVIDEND_PAYMENT_SOURCES,
  },
  'dividendes-2777': {
    id: 'dividendes-2777',
    category: 'dividendes',
    form: '2777-SD',
    summary:
      "La société qui paie des dividendes retient le prélèvement forfaitaire non libératoire (sauf dispense demandée par l'associé) et les prélèvements sociaux des associés personnes physiques domiciliés en France, et la retenue à la source des associés non-résidents ; elle les déclare sur la 2777-SD et les verse dans les quinze premiers jours du mois qui suit celui du paiement. Kledg prépare la déclaration, son dépôt et son paiement se font sur impots.gouv.fr.",
    sources: FORM_2777_SOURCES,
  },
  'retenue-2494': {
    id: 'retenue-2494',
    category: 'is',
    form: '2494-SD',
    summary:
      `La société qui paie une personne ou une société sans établissement en France pour des prestations utilisées en France, des redevances (licences, logiciels) ou des prestations artistiques ou sportives retient l'impôt à la source, sauf convention fiscale qui l'écarte. Elle déclare les retenues sur la 2494-SD et les verse au plus tard le ${Number(WITHHOLDING_2494.dueDate.slice(8))} du mois qui suit le trimestre civil du paiement${WITHHOLDING_2494.byTransfer ? ', par virement au Trésor' : ''}, sauf si la retenue du mois pour un bénéficiaire ne dépasse pas ${nonResidentThresholdWording(toIsoDateUtc(todayUtc()))}. Kledg compte les retenues comptabilisées sur les factures des fournisseurs dont la fiche demande la retenue, et celles des bulletins de paie des salariés et du président domiciliés fiscalement hors de France (CGI, art. 182 A).`,
    sources: WITHHOLDING_2494_SOURCES,
  },
  'retenue-2494-bis': {
    id: 'retenue-2494-bis',
    category: 'paie',
    form: EQUITY_WITHHOLDING.form,
    summary: `Quand un bénéficiaire domicilié fiscalement hors de France cède les titres reçus de stock-options, d'actions gratuites ou de BSPCE, la société retient l'impôt à la source sur le gain (CGI, art. 182 A ter) : ${percent(EQUITY_WITHHOLDING.ratePercent)} libératoire sur les BSPCE (${percent(EQUITY_WITHHOLDING_SHORT.ratePercent)} sous trois ans d'activité dans la société), le tarif de l'article 182 A sur les autres gains, sauf convention fiscale. Elle la déclare sur la ${EQUITY_WITHHOLDING.form} et la verse au plus tard le ${Number(WITHHOLDING_2494.dueDate.slice(8))} du mois qui suit le trimestre de la cession (CGI, art. 1671 A). Quand un autre établissement tient le compte titres, c'est lui qui retient. Kledg calcule la retenue de chaque cession saisie sur la page Salariés de la paie et ne dépose ni ne paie rien.`,
    sources: EQUITY_WITHHOLDING_SOURCES,
  },
  'etats-gains-actions': {
    id: 'etats-gains-actions',
    category: 'paie',
    form: 'État individuel des gains',
    summary: `Chaque levée de stock-options ou de BSPCE et chaque acquisition définitive d'actions gratuites appelle un état individuel que la société remet au bénéficiaire au plus tard le ${formatLawDay(EQUITY_STATEMENT.dueDate).replace(/ \d{4}$/, '')} de l'année suivante, avec un duplicata au service des impôts quand la DSN ne transmet pas l'information, et une copie à l'établissement qui tient le compte titres (CGI, ann. III, art. 38 septdecies et 41 V bis). Kledg date les états de chaque levée ou acquisition saisie sur la page Salariés de la paie et n'envoie rien.`,
    sources: EQUITY_STATEMENT.sources,
  },
  'prix-transfert-2257': {
    id: 'prix-transfert-2257',
    category: 'is',
    form: TRANSFER_PRICING_RETURN.form,
    summary: `La société dont le chiffre d'affaires ou l'actif brut atteint 50 millions d'euros, ou liée à plus de la moitié à une telle entité, ou membre d'un groupe intégré qui en compte une, dépose la déclaration ${TRANSFER_PRICING_RETURN.form} sur sa politique de prix de transfert dans les six mois qui suivent la déclaration de résultat (CGI, art. 223 quinquies B). Kledg la date d'après les liens et les opérations saisis sur la page Impôt sur les sociétés et ne la dépose pas.`,
    sources: lawSources(TRANSFER_PRICING_RETURN),
  },
  'investissement-outre-mer': {
    id: 'investissement-outre-mer',
    category: 'is',
    form: OVERSEAS_DECLARATION.form,
    summary: `L'investissement productif outre-mer qui bénéficie d'un dispositif d'aide fiscale (CGI, art. 199 undecies A à C, 217 undecies, 217 duodecies, 244 quater W à Y) se déclare sur le formulaire ${OVERSEAS_DECLARATION.form} avec la déclaration de résultat de l'exercice de sa réalisation (CGI, art. 242 sexies), sous peine de l'amende de l'article 1729 B du CGI. Kledg la date pour chaque investissement saisi sur la page Impôt sur les sociétés et ne la dépose pas.`,
    sources: lawSources(OVERSEAS_DECLARATION),
  },
  'taxe-actifs-non-professionnels': {
    id: 'taxe-actifs-non-professionnels',
    category: 'is',
    form: 'Annexe à la déclaration de résultat',
    summary: `La société patrimoniale redevable de la taxe de 20\u00a0% sur ses actifs non professionnels (CGI, art. 235 ter C) la déclare avec l'impôt sur les sociétés, sur une annexe à la déclaration de résultat qui en détaille le calcul, et la paie spontanément au plus tard à la date du solde de l'impôt sur les sociétés (le ${formatLawDay(NON_PROFESSIONAL_ASSETS_FILING.paymentDeadline).replace(/ \d{4}$/, '')} pour un exercice clos le 31 décembre). Kledg la date pour l'exercice dont la base est saisie sur la page Impôt sur les sociétés et ne la paie pas.`,
    sources: lawSources(NON_PROFESSIONAL_ASSETS_FILING),
  },
  'facturation-reception': {
    id: 'facturation-reception',
    category: 'facturation',
    form: 'Réception des factures électroniques',
    summary:
      'Toute entreprise assujettie à la TVA établie en France reçoit les factures de ses fournisseurs assujettis sous forme électronique, par une plateforme agréée qu’elle choisit. Kledg importe les factures Factur-X, UBL et CII et suit leurs statuts ; il n’est pas une plateforme agréée.',
    sources: [E_INVOICING_SOURCES.cgi289bis, E_INVOICING_SOURCES.decree2022Dates],
  },
  'facturation-emission': {
    id: 'facturation-emission',
    category: 'facturation',
    form: 'Émission des factures électroniques',
    summary:
      'Les factures entre assujettis établis en France sont émises sous forme électronique par une plateforme agréée, et les données des autres opérations sont transmises (e-reporting) : au 1er septembre 2026 pour les grandes entreprises et les ETI, au 1er septembre 2027 pour les PME et les microentreprises (dates à confirmer par @kledg/law). Kledg produit la facture Factur-X, CII ou UBL de chaque vente.',
    sources: [E_INVOICING_SOURCES.cgi289bis, E_INVOICING_SOURCES.cgi290, E_INVOICING_SOURCES.decree2022Dates],
  },
  'facturation-e-reporting': {
    id: 'facturation-e-reporting',
    category: 'facturation',
    form: 'E-reporting des transactions',
    summary:
      'Les données des ventes aux particuliers et des opérations avec l’étranger sont transmises par la plateforme agréée, par décade, par mois ou par période de deux mois selon le régime de TVA. Kledg calcule les données à déposer.',
    sources: [E_INVOICING_SOURCES.cgi290, E_INVOICING_SOURCES.transactionData, E_INVOICING_SOURCES.transactionPeriods],
  },
  'facturation-encaissements': {
    id: 'facturation-encaissements',
    category: 'facturation',
    form: 'E-reporting des encaissements',
    summary:
      'Le prestataire de services dont la TVA est exigible à l’encaissement transmet les montants encaissés par jour et par taux, sauf option pour les débits. Kledg les déduit des paiements rapprochés des factures.',
    sources: [E_INVOICING_SOURCES.cgi290A, E_INVOICING_SOURCES.paymentData],
  },
  'dividendes-ifu': {
    id: 'dividendes-ifu',
    category: 'dividendes',
    form: 'IFU (2561)',
    summary:
      "La société qui a payé des revenus de capitaux mobiliers dans l'année déclare, avant le 16 février de l'année suivante, l'identité et l'adresse de chaque bénéficiaire, les montants payés et les prélèvements opérés (imprimé fiscal unique, 2561), et en remet une copie à chaque bénéficiaire. Kledg prépare la déclaration et les copies.",
    sources: IFU_SOURCES,
  },
  vigilance: {
    id: 'vigilance',
    category: 'juridique',
    form: 'Attestations de vigilance',
    summary: (() => {
      const law = vigilanceSummaryFigures(toIsoDateUtc(todayUtc()))
      return `Pour tout contrat de travaux ou de services d'au moins ${euros(law.thresholdCents)} hors taxes, la société se fait remettre par son sous-traitant ou son fournisseur, à la signature puis tous les ${law.renewalMonths} mois jusqu'à la fin du contrat, l'attestation de vigilance de l'URSSAF (de moins de ${law.certificateMaxAgeMonths} mois, dont elle vérifie l'authenticité) et, s'il doit être immatriculé, un extrait Kbis ou une preuve d'immatriculation. À défaut, elle est solidairement tenue des impôts et cotisations de celui qui travaille dissimulé. Kledg repère les fournisseurs qui atteignent le seuil sur douze mois dans les écritures et rappelle chaque renouvellement.`
    })(),
    sources: [...vigilanceSummaryFigures(toIsoDateUtc(todayUtc())).sources, CSS_L243_15],
  },
  'previsionnel-compte-resultat': {
    id: 'previsionnel-compte-resultat',
    category: 'juridique',
    form: 'Compte de résultat prévisionnel',
    summary: "Les sociétés commerciales qui atteignent, à la clôture, le seuil de salariés ou de chiffre d'affaires de l'article R232-2 du Code de commerce établissent un compte de résultat prévisionnel de l'exercice suivant dans le délai de l'article R232-3, et l'adressent avec un rapport au commissaire aux comptes et au comité social et économique dans le délai de l'article R232-6. Kledg le date d'après le chiffre d'affaires des écritures et l'effectif de la paie, et ne l'établit pas.",
    sources: PROVISIONAL_SOURCES,
  },
  'previsionnel-compte-resultat-revision': {
    id: 'previsionnel-compte-resultat-revision',
    category: 'juridique',
    form: 'Révision du compte de résultat prévisionnel',
    summary: "La société tenue aux documents de gestion prévisionnelle révise son compte de résultat prévisionnel dans le délai que l'article R232-3 compte de l'ouverture du second semestre, et l'adresse avec un rapport au commissaire aux comptes et au comité social et économique dans le délai de l'article R232-6. Kledg ne l'établit pas.",
    sources: PROVISIONAL_SOURCES,
  },
  'previsionnel-plan-financement': {
    id: 'previsionnel-plan-financement',
    category: 'juridique',
    form: 'Plan de financement prévisionnel',
    summary: "La société tenue aux documents de gestion prévisionnelle établit un plan de financement prévisionnel de l'exercice suivant dans le délai de l'article R232-3, adressé avec un rapport au commissaire aux comptes et au comité social et économique dans le délai de l'article R232-6. Kledg ne l'établit pas.",
    sources: PROVISIONAL_SOURCES,
  },
  'previsionnel-situation-s1': {
    id: 'previsionnel-situation-s1',
    category: 'juridique',
    form: 'Situation de l’actif réalisable et disponible et du passif exigible',
    summary: "La société tenue aux documents de gestion prévisionnelle établit la situation de l'actif réalisable et disponible, valeurs d'exploitation exclues, et du passif exigible du premier semestre dans le délai que l'article R232-3 compte de sa fin, adressée avec un rapport au commissaire aux comptes et au comité social et économique dans le délai de l'article R232-6. Kledg ne l'établit pas.",
    sources: PROVISIONAL_SOURCES,
  },
  'previsionnel-situation-s2': {
    id: 'previsionnel-situation-s2',
    category: 'juridique',
    form: 'Situation de l’actif réalisable et disponible et du passif exigible',
    summary: "La société tenue aux documents de gestion prévisionnelle établit la même situation pour le second semestre dans le délai que l'article R232-3 compte de la clôture, adressée avec un rapport au commissaire aux comptes et au comité social et économique dans le délai de l'article R232-6. Kledg ne l'établit pas.",
    sources: PROVISIONAL_SOURCES,
  },
  'previsionnel-tableau-financement': {
    id: 'previsionnel-tableau-financement',
    category: 'juridique',
    form: 'Tableau de financement',
    summary: "La société tenue aux documents de gestion prévisionnelle établit un tableau de financement en même temps que les comptes annuels, dans le délai de l'article R232-3, adressé avec un rapport au commissaire aux comptes et au comité social et économique dans le délai de l'article R232-6. Kledg ne l'établit pas.",
    sources: PROVISIONAL_SOURCES,
  },
  'beneficiaires-effectifs': {
    id: 'beneficiaires-effectifs',
    category: 'juridique',
    form: 'Déclaration modificative des bénéficiaires effectifs',
    summary:
      "Quand les bénéficiaires effectifs de la société changent (cession ou souscription d'actions, contrôle par d'autres moyens, changement de représentant légal faute de bénéficiaire au-delà du seuil), la société dépose une déclaration modificative au registre des bénéficiaires effectifs dans les trente jours du fait qui la rend nécessaire, par le guichet unique. Kledg déduit les bénéficiaires du registre des mouvements de titres et des contrôles indiqués, prépare le document d'information et ne dépose rien.",
    sources: BENEFICIAL_OWNER_SOURCES,
  },
  'modification-societe': {
    id: 'modification-societe',
    category: 'juridique',
    form: 'Inscription modificative au RCS',
    summary:
      "Après un changement de président, un transfert du siège, une modification du capital, de la dénomination, de l'objet ou des statuts, la société publie une annonce légale dans un support habilité du département du siège, puis dépose sur le guichet unique, dans le mois de la décision, la décision, les statuts mis à jour et les pièces justificatives, pour l'inscription modificative au registre du commerce et des sociétés. Kledg prépare la décision, l'annonce et la liste des pièces ; il ne publie et ne dépose rien.",
    sources: CHANGE_FILING_SOURCES,
  },
  'enregistrement-cession-titres': {
    id: 'enregistrement-cession-titres',
    category: 'juridique',
    form: `Déclaration ${TRANSFER_DUTY.shares.filing.form ?? ''}`.trim(),
    summary: `Une cession d'actions est soumise à un droit d'enregistrement de ${percent(TRANSFER_DUTY.shares.ratePercent)} du prix (${percent(TRANSFER_DUTY.parts.ratePercent)} pour des parts sociales, après un abattement), d'au moins ${euros(TRANSFER_DUTY.shares.amountDueCents)}, à la charge du cessionnaire sauf stipulation contraire. Sans acte, la cession se déclare dans le mois sur le formulaire ${TRANSFER_DUTY.shares.filing.form ?? ''}\u00a0; constatée par un acte, celui-ci s'enregistre dans le même délai, les parties payant les droits d'un acte sous signature privée. Kledg calcule le droit et l'échéance de chaque cession inscrite au registre des mouvements de titres et ne dépose rien.`,
    sources: uniqueSources([...TRANSFER_DUTY.shares.sources, ...DUTY_PAYER.sources]),
  },
  'enregistrement-acte': {
    id: 'enregistrement-acte',
    category: 'juridique',
    form: "Enregistrement d'un acte de société",
    summary: `La transformation de la société et l'augmentation du capital autrement qu'en numéraire, par incorporation de réserves ou de capital variable sont des actes à enregistrer dans le mois de leur date${ACT_IN_KIND.duty.kind === 'free' ? ', gratuitement dans la plupart des cas depuis 2019' : ''}. ${ACT_CASH.filing.required ? '' : "L'augmentation de capital en numéraire n'y est pas soumise"}${ACT_REDUCTION.filing.required ? '' : ', ni la réduction du capital'}. Kledg l'indique pour chaque modification du capital inscrite sur la page Modifications de la société et ne dépose rien.`,
    sources: uniqueSources([...ACT_IN_KIND.sources, ...ACT_CASH.sources, ...ACT_REDUCTION.sources]),
  },
  'enregistrement-fonds': {
    id: 'enregistrement-fonds',
    category: 'juridique',
    form: `Enregistrement de l'acquisition d'un fonds (${BUSINESS_DECLARATION.filing.form ?? 'acte'})`,
    summary: `L'achat d'un fonds de commerce, d'une clientèle ou d'un droit au bail est soumis aux droits d'enregistrement, à la charge de l'acquéreur, sur le prix du fonds et des objets mobiliers qui en dépendent\u00a0: droit de l'État, taxe départementale et taxe communale par tranches du prix, d'au moins ${euros(BUSINESS_DECLARATION.amountDueCents)}. L'acte s'enregistre dans le mois de sa date\u00a0; sans acte, la mutation se déclare dans le mois de l'entrée en possession sur le formulaire ${BUSINESS_DECLARATION.filing.form ?? ''}. Kledg calcule les droits et l'écriture pour chaque fonds commercial ou droit au bail acquis inscrit aux immobilisations et ne dépose rien.`,
    sources: uniqueSources([...BUSINESS_DEED.sources, ...BUSINESS_DECLARATION.sources]),
  },
  'tva-cessation': {
    id: 'tva-cessation',
    category: 'tva',
    form: 'Dernière déclaration de TVA',
    summary: `En cas de cession ou de cessation de l'activité, la société déclare la cessation au service des impôts et dépose sa dernière déclaration de TVA dans les ${countWord(VAT_CESSATION.returnDays)} jours, ${countWord(VAT_CESSATION_SIMPLIFIED.returnDays)} au régime simplifié, avec les régularisations de la TVA déduite sur les biens qu'elle détient. Sur une transmission d'universalité (le fonds entier ou une branche autonome, que l'acquéreur poursuit), aucune livraison n'a lieu et l'acquéreur continue la société, régularisations comprises. Kledg affiche l'échéance à partir de la date de cessation de l'activité renseignée sur la société (à défaut, de l'entrée en liquidation) et ne dépose rien.`,
    sources: uniqueSources(VAT_CESSATION.sources),
  },
  'tva-etat-biens': {
    id: 'tva-etat-biens',
    category: 'tva',
    form: 'État récapitulatif TVA',
    summary: "La société qui livre des biens exonérés à un client assujetti d'un autre État membre (ou les transfère sous contrat d'appel de stocks) dépose chaque mois, sur le service en ligne de la douane, l'état récapitulatif de ces livraisons : le numéro de TVA de chaque client et le montant du mois où la TVA est devenue exigible dans l'autre État, au plus tard le dixième jour ouvrable du mois suivant. Les documents se conservent six ans. Kledg l'affiche pour les mois dont les factures comptent de telles livraisons, les liste par client sur la page Déclarations de TVA, et ne dépose rien.",
    sources: EU_GOODS_SOURCES,
  },
  'tva-des': {
    id: 'tva-des',
    category: 'tva',
    form: 'DES',
    summary: "La société qui rend des services à un client assujetti d'un autre État membre, redevable de la TVA dans son État, dépose chaque mois la déclaration européenne de services sur le service en ligne de la douane : le numéro de TVA de chaque client et le montant du mois où la TVA est devenue exigible, au plus tard le dixième jour ouvrable du mois suivant. Kledg l'affiche pour les mois dont les factures comptent de tels services, les liste par client sur la page Déclarations de TVA, et ne dépose rien.",
    sources: EU_SERVICES_SOURCES,
  },
  'tva-remboursement-ue': {
    id: 'tva-remboursement-ue',
    category: 'tva',
    form: 'Remboursement TVA UE',
    summary: `La TVA payée dans un autre État membre où la société n'est pas immatriculée (hôtels, salons, carburant) ne se déduit pas sur la déclaration française : elle se demande à cet État sur le portail de l'espace professionnel d'impots.gouv.fr, au plus tard le ${new Date(`${EU_REFUND.lastDay}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })} de l'année suivante, pour une période de trois mois à un an, d'au moins ${euros(EU_REFUND.minimumCents)} de TVA pour une année. Kledg l'affiche pour les années dont les factures d'achat portent la TVA d'un autre État membre.`,
    sources: EU_REFUND.sources.map((s) => ({ label: s.label, url: s.url })),
  },
  'tva-oss': {
    id: 'tva-oss',
    category: 'tva',
    form: 'Déclaration OSS',
    summary: "La société inscrite au guichet unique (OSS) déclare chaque trimestre ses ventes à distance de biens et ses services à des particuliers d'autres États membres qui y sont taxés\u00a0: la base et la TVA par État membre et par taux, et les corrections des trimestres précédents. Elle dépose et paie avant la fin du mois qui suit le trimestre, sur le guichet unique d'impots.gouv.fr, même sans vente (déclaration néant). Kledg l'affiche à partir de la première vente comptabilisée avec la TVA d'un autre État membre, prépare le détail et son export, et ne dépose rien.",
    sources: OSS_SOURCES,
  },
  'tva-coefficient': {
    id: 'tva-coefficient',
    category: 'tva',
    form: 'Régularisation TVA',
    summary: `La société qui réalise des opérations taxées et exonérées déduit en cours d'année sa TVA au coefficient de déduction provisoire. Elle arrête les coefficients définitifs de l'année au plus tard le ${dayMonth(COEFFICIENT.settleBy)} de l'année suivante (le ${dayMonth(COEFFICIENT_LATE.settleBy)} si elle est devenue redevable en cours d'année) et régularise l'écart avec la TVA déduite sur la déclaration de TVA, quel que soit son montant, ainsi que la TVA des immobilisations dont le coefficient a trop varié. Kledg calcule les coefficients et prépare l'écriture sur la page Coefficient de TVA.`,
    sources: COEFFICIENT_SOURCES,
  },
  'tva-existence': {
    id: 'tva-existence',
    category: 'tva',
    form: "Déclaration d'existence",
    summary: `La société redevable de la TVA déclare le début de ses opérations imposables au service des impôts dans les ${countWord(VAT_EXISTENCE_DAYS)} jours de leur commencement, avec les renseignements sur son activité, ce qui lui donne son numéro de TVA\u00a0; elle déclare de même la cessation. La déclaration se fait par la formalité de création au guichet unique. Kledg affiche l'échéance à partir du jour de la première opération imposable (à défaut, de la date de création) et ne dépose rien.`,
    sources: VAT_EXISTENCE.sources.map((s) => ({ label: s.label, url: s.url })),
  },
  'reponse-117': {
    id: 'reponse-117',
    category: 'is',
    form: 'Réponse à une demande de l’article 117',
    summary: `Quand l'administration constate des revenus distribués au-delà de ceux que la société a déclarés (sommes mises à la disposition de l'associé, par exemple), elle invite la société à désigner les bénéficiaires de l'excédent dans un délai de ${countWord(EXCESS_DISTRIBUTION_DAYS)} jours\u00a0; faute de réponse, une amende égale aux sommes en cause est due. Kledg affiche l'échéance de chaque demande enregistrée sur la page Contrôle fiscal tant que la réponse n'est pas envoyée, et prépare un projet de réponse.`,
    sources: EXCESS_DISTRIBUTION.sources.map((s) => ({ label: s.label, url: s.url })),
  },
  'etat-ir-pme': {
    id: 'etat-ir-pme',
    category: 'juridique',
    form: 'État individuel IR-PME',
    summary: "La société dont une personne physique souscrit en numéraire au capital (constitution ou augmentation) lui remet un état individuel pour qu'elle puisse demander la réduction d'impôt sur le revenu IR-PME\u00a0: souscription, versements et, pour chaque condition, si elle est remplie. Les textes ne fixent pas de date\u00a0; Kledg propose le 15 avril de l'année qui suit le versement, avant la déclaration de revenus du souscripteur, et prépare l'état depuis le registre des mouvements de titres.",
    sources: [...SME_STATEMENT.sources, ...SME_CONDITIONS.sources].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i).map((s) => ({ label: s.label, url: s.url })),
  },
  'liberation-capital': {
    id: 'liberation-capital',
    category: 'juridique',
    form: 'Libération du capital souscrit',
    summary:
      "Les actions souscrites en numéraire sont libérées d'au moins la moitié à la constitution, d'au moins le quart et de toute la prime lors d'une augmentation du capital ; le solde est appelé par le président et versé dans les cinq ans de l'immatriculation ou du jour où l'augmentation est devenue définitive. Kledg suit le capital non libéré, prépare les décisions d'appel et les écritures.",
    sources: CAPITAL_PAYUP_SOURCES,
  },
  dsn: {
    id: 'dsn',
    category: 'paie',
    form: 'DSN mensuelle',
    summary:
      "L'employeur déclare chaque mois les rémunérations et les cotisations de ses salariés, y compris le président assimilé salarié, par la déclaration sociale nominative, au plus tard le 5 du mois suivant s'il emploie au moins cinquante salariés et paie dans le mois, le 15 sinon, l'échéance tombant un samedi, un dimanche ou un jour férié étant reportée au jour ouvré suivant. Kledg affiche chaque mois de paie dont la DSN n'est pas encore exportée ; il ne la dépose pas.",
    sources: dsnSources(),
  },
  // The yearly and headcount-threshold payroll obligations (lib/payroll/annual): OETH, PEEC, CSA, foreign workers, C2P, apprenticeship contracts.
  ...ANNUAL_PAYROLL_RULES,
  'dsn-signalement': {
    id: 'dsn-signalement',
    category: 'paie',
    form: 'Signalement DSN',
    summary:
      "Un arrêt de travail, une reprise anticipée et une fin de contrat de travail se signalent par une DSN d'évènement dans les cinq jours ouvrés, ou avec la DSN mensuelle du mois quand l'employeur est subrogé, ne retient rien sur le salaire ou qu'il s'agit d'un contrat d'intérim ou d'usage. Kledg affiche chaque signalement saisi et pas encore exporté, avec sa date limite ; il ne le dépose pas.",
    sources: dsnEventSources(),
  },
  'cloture-periode': {
    id: 'cloture-periode',
    category: 'comptabilite',
    form: 'Clôture des périodes',
    summary:
      "Une comptabilité tenue au moyen de systèmes informatisés met en œuvre, pour chaque période (le mois dans Kledg), une procédure de clôture qui fige la chronologie et garantit l'intangibilité des enregistrements, au plus tard avant l'expiration de la période suivante. Une opération qui se rattache à une période clôturée est enregistrée au premier jour de la période non encore clôturée, avec sa date d'origine. Kledg affiche chaque mois d'un exercice ouvert qui n'est pas encore clôturé ; le dernier mois se clôture avec l'exercice.",
    // The citation of PCG art. 1031-4 (Pcg_1031_4.delaiDeCloture): the PCG modules carry no versions
    sources: [pcgCitation('1031-4', 129)],
  },
  'taxe-fonciere': {
    id: 'taxe-fonciere',
    category: 'immobilier',
    form: 'Taxe foncière',
    summary: `La taxe foncière de l'année est établie d'après la situation au 1er janvier, au nom du propriétaire, de l'usufruitier, du preneur d'un bail réel ou du fiduciaire (CGI art. 1400 et 1415) ; elle se comptabilise au compte ${TF_RULE.chargeAccount.number} par le crédit du compte ${TF_RULE.creditAccount.number}. Elle se paie au plus tard ${isoDaysBetween(ROLL.day, ROLL.payment.lastDayWithoutSurcharge)} jours après la mise en recouvrement du rôle imprimée sur l'avis, et pas avant le 15 octobre pour le rôle du 31 août ; au-delà, une majoration de ${ROLL_SURCHARGE.ratePercent} % s'ajoute (CGI art. 1730). Kledg l'affiche pour chaque local dont la société est propriétaire au 1er janvier, à la date de l'avis saisi sur la page Locaux, ou au 15 octobre en attendant.`,
    sources: plain([...TF_RULE.sources, ...ROLL_SURCHARGE.sources]),
  },
  'taxe-habitation-rs': {
    id: 'taxe-habitation-rs',
    category: 'immobilier',
    form: "Taxe d'habitation",
    summary: `Un logement meublé dont la société dispose au 1er janvier et qui n'est la résidence principale de personne (logement du dirigeant, des invités) relève de la taxe d'habitation sur les résidences secondaires (CGI art. 1407 et 1415). L'avis se paie au plus tard ${isoDaysBetween(ROLL.day, ROLL.payment.lastDayWithoutSurcharge)} jours après la mise en recouvrement du rôle, en général le 15 décembre, sous peine d'une majoration de ${ROLL_SURCHARGE.ratePercent} % (CGI art. 1730). Kledg l'affiche pour les locaux marqués comme tels sur la page Locaux.`,
    sources: plain([...TH_RULE.sources, ...ROLL_SURCHARGE.sources]),
  },
  'taxe-logements-vacants': {
    id: 'taxe-logements-vacants',
    category: 'immobilier',
    form: 'Taxe sur les logements vacants',
    summary: `Dans une commune de la liste du décret, un logement vacant depuis au moins un an au 1er janvier doit une taxe de ${VACANCY.first} % de sa valeur locative la première année, ${VACANCY.next} % ensuite (CGI art. 232, jusqu'en 2026), recouvrée comme la taxe foncière avec la même majoration de ${ROLL_SURCHARGE.ratePercent} % en cas de retard (CGI art. 1730). Kledg l'affiche pour les logements vacants enregistrés sur la page Locaux, de 2023 à 2026.`,
    sources: plain([...VACANCY.sources, ...ROLL_SURCHARGE.sources]),
  },
  'occupation-logements': {
    id: 'occupation-logements',
    category: 'immobilier',
    form: 'Gérer mes biens immobiliers',
    summary: `Le propriétaire de locaux d'habitation déclare chaque année, avant le 1er juillet, s'il les occupe, les loue (et à qui) ou s'ils sont vacants, sauf si rien n'a changé depuis sa dernière déclaration (CGI art. 1418), dans l'espace Gérer mes biens immobiliers. À défaut, une amende de ${euros(OCCUPANCY_FINE.finePerPremisesCents)} par local non déclaré ou déclaré avec une erreur s'applique (CGI art. 1770 terdecies). Kledg l'affiche quand un logement de la société n'a jamais été déclaré ou que son occupation a changé depuis.`,
    sources: plain([...OCCUPANCY_RULE.sources, ...OCCUPANCY_FINE.sources]),
  },
  'declaration-1406': {
    id: 'declaration-1406',
    category: 'immobilier',
    form: 'H1, H2, IL, 6660-REV',
    summary: `Une construction nouvelle, un agrandissement, une démolition ou un changement d'affectation ou d'usage d'un bien de la société se déclare dans les ${isoDaysBetween(SUMMARY_DAY, CHANGE_RULE.dueDate)} jours de son achèvement (CGI art. 1406). En retard, l'exonération temporaire de taxe foncière liée au changement ne s'applique qu'à partir du 1er janvier de la deuxième année qui suit le dépôt, et une amende de ${euros(CHANGE_FINE.fineCents)} s'applique, ou de ${euros(CHANGE_OMISSION_FINE.fineCents)} par omission (CGI art. 1729 C). Kledg l'affiche pour chaque changement enregistré sur la page Locaux sans date de dépôt.`,
    sources: plain([...CHANGE_RULE.sources, ...CHANGE_FINE.sources]),
  },
  'taxe-bureaux-idf': {
    id: 'taxe-bureaux-idf',
    category: 'immobilier',
    form: '6705-B',
    summary:
      `Le propriétaire ou le titulaire d'un droit réel au 1er janvier de bureaux, de locaux commerciaux, de stockage ou de surfaces de stationnement en Île-de-France doit la taxe annuelle de l'article 231 ter du CGI à partir de ${m2(IDF.thresholds.offices)} de bureaux, ${m2(IDF.thresholds.shops)} de locaux commerciaux, ${m2(IDF.thresholds.storage)} de stockage ou ${m2(IDF.thresholds.parking)} de stationnement, au tarif de la circonscription de la commune. La déclaration 6705-B se dépose avec le paiement avant le 1er mars ; la taxe n'est pas déductible du résultat. Kledg l'affiche pour les locaux de la société dont les surfaces en Île-de-France sont saisies sur la page Locaux.`,
    sources: plain(IDF.sources),
  },
  '2746': {
    id: '2746',
    category: 'immobilier',
    form: '2746-SD',
    summary: `Une société qui possède des immeubles en France au 1er janvier doit une taxe de ${REAL_ESTATE_TAX.ratePercent} % de leur valeur vénale (CGI art. 990 D), sauf exonération (CGI art. 990 E) : ses immeubles hors ceux de sa propre activité font moins de la moitié de ses actifs en France, ou elle dépose chaque année la déclaration 2746 avec ses associés de plus de 1 %. La déclaration et le paiement se font au plus tard le 15 mai (CGI art. 990 F) ; la taxe n'est pas déductible (CGI art. 990 G). Kledg l'affiche d'après les locaux détenus et leur valeur vénale saisis sur la page Locaux, et l'actif du dernier bilan.`,
    sources: plain(REAL_ESTATE_TAX.sources),
  },
  tascom: {
    id: 'tascom',
    category: 'immobilier',
    form: '3350-SD',
    summary: `L'exploitant de locaux de vente au détail de plus de 400 m² ouverts depuis 1960 (ou d'un réseau de plus de 4 000 m² sous une même enseigne) dont le chiffre d'affaires de vente au détail atteint 460 000 € doit la taxe sur les surfaces commerciales de l'année, d'après la surface au 31 décembre précédent et le chiffre d'affaires au m² (loi n° 72-657 du 13 juillet 1972, art. 3 et 4). La déclaration 3350-SD et le paiement se font avant le 15 juin. Kledg l'affiche pour les locaux décrits comme commerces de détail sur la page Locaux, avec le montant que calcule la loi.`,
    sources: plain(TASCOM.sources),
  },
  'taxe-friches': {
    id: 'taxe-friches',
    category: 'immobilier',
    form: 'Avis de taxe sur les friches commerciales',
    summary: `Dans une commune qui l'a instituée, le propriétaire de locaux commerciaux sans activité depuis au moins deux ans au 1er janvier doit la taxe annuelle sur les friches commerciales, de ${WASTELAND.ratePercent} % de la valeur locative la première année à ${WASTELAND_LAST.ratePercent} % à partir de la troisième, sauf vacance indépendante de sa volonté (CGI art. 1530). Elle est recouvrée comme la taxe foncière, avec la même majoration de ${ROLL_SURCHARGE.ratePercent} % en cas de retard (CGI art. 1730). Kledg l'affiche pour les locaux détenus marqués sans activité sur la page Locaux.`,
    sources: plain([...WASTELAND.sources, ...ROLL_SURCHARGE.sources]),
  },
  'taxe-amenagement': {
    id: 'taxe-amenagement',
    category: 'immobilier',
    form: 'Gérer mes biens immobiliers',
    summary: `Le titulaire d'un permis de construire ou d'aménager déclare les éléments de la taxe d'aménagement et de la taxe d'archéologie préventive dans les ${isoDaysBetween(SUMMARY_DAY, DEVELOPMENT.declarationDeadline)} jours de l'achèvement des travaux, dans l'espace Gérer mes biens immobiliers (CGI art. 1635 quater P). La base est la surface de plancher multipliée par la valeur forfaitaire au m² de l'année du permis, réduite de moitié pour certains locaux (CGI art. 1635 quater H et I) ; la taxe est la base multipliée par les taux votés par la commune, le département et la région. Kledg l'affiche pour les travaux sous permis enregistrés sur la page Locaux, avec la base et la taxe d'archéologie que calcule la loi.`,
    sources: plain(DEVELOPMENT.sources),
  },
  c3s: {
    id: 'c3s',
    category: 'taxes',
    form: 'C3S',
    summary: `Les sociétés anonymes, SAS, SARL, sociétés en commandite, SNC et GIE dont le chiffre d'affaires de l'année précédente dépasse ${euros(C3S.allowanceCents)} doivent la contribution sociale de solidarité des sociétés, de ${(C3S.rateBp / 100).toLocaleString('fr-FR')} % du chiffre d'affaires au-delà de ce seuil, déclarée et payée par voie électronique au plus tard le 15 mai (CSS art. L137-30 à L137-35). Kledg l'affiche quand le chiffre d'affaires des comptes 70 de l'année précédente dépasse le seuil.`,
    sources: plain(C3S.sources),
  },
  'imprimes-publicitaires': {
    id: 'imprimes-publicitaires',
    category: 'tva',
    form: '3310-A',
    summary: `La taxe sur la publicité diffusée au moyen d'imprimés, de ${(PRINTED_TAX.taxCents / 10_000).toLocaleString('fr-FR')} % des dépenses de l'année, se déclare et se paie avec la déclaration de TVA de mars ou du 1er trimestre de l'année suivante, déposée en avril (annexe 3310-A, ligne ${PRINTED_RETURN.line ?? '47'}), ou sur la CA12 de l'exercice qui comprend le 31 décembre au régime simplifié (CIBS art. L454-34, D454-9, D161-27 et A161-28). Kledg l'affiche quand les dépenses du compte 6236 la rendent due, à la date de la déclaration qui la porte.`,
    sources: plain([...PRINTED_TAX.sources, ...PRINTED_RETURN.sources]),
  },
  'tsca-2787': {
    id: 'tsca-2787',
    category: 'taxes',
    form: '2787',
    summary: `L'assuré dont l'assureur n'est pas établi en France et n'a pas de représentant fiscal, sans intermédiaire qui la verse, paie lui-même la taxe spéciale sur les conventions d'assurances sur les primes de risques situés en France (${INSURANCE.ratePercent} % pour la plupart des contrats, d'autres taux selon le risque), avec la déclaration 2787 au plus tard le 15 du mois qui suit l'échéance de la prime (CGI art. 1000, 1001 ; CGI ann. III art. 390). Kledg l'affiche pour les primes comptabilisées au compte 616 d'un fournisseur établi hors de France.`,
    sources: plain(INSURANCE.sources),
  },
  '3916-bis': {
    id: '3916-bis',
    category: 'liasse',
    form: '3916-bis',
    summary: `Toute personne morale établie en France déclare avec sa déclaration de résultat les comptes d'actifs numériques ouverts, détenus, utilisés ou clos auprès de prestataires établis à l'étranger (formulaire 3916-bis, CGI art. 1649 bis C). À défaut, une amende de ${euros(CRYPTO_FINE.perUndeclaredCents)} par compte non déclaré ou de ${euros(CRYPTO_FINE.perOmissionCents)} par omission s'applique, doublée au-delà de 50 000 € de valeur, dans la limite de ${euros(CRYPTO_FINE.capCents)} par déclaration (CGI art. 1736, X). Kledg l'affiche pour chaque exercice où la page Taxes diverses indique des comptes à l'étranger.`,
    sources: plain([...CRYPTO.sources, ...CRYPTO_FINE.sources]),
  },
  'ifer-1447m': {
    id: 'ifer-1447m',
    category: 'cfe',
    form: '1447-M-SD',
    summary: `L'entreprise qui exploite au 1er janvier une installation soumise à l'imposition forfaitaire sur les entreprises de réseaux (éoliennes, centrales thermiques, photovoltaïques ou hydrauliques, transformateurs électriques, stations radioélectriques) la déclare sur la 1447-M-SD au plus tard le ${formatLawDay(IFER_SUMMARY.declarationDueOn)} en ${SUMMARY_YEAR}. L'IFER est payée avec la CFE, sur le même avis. Tarifs revalorisés chaque année (${euros(IFER_SUMMARY.lines[0].tariffCents)} par kW d'éolienne en ${IFER_SUMMARY.lines[0].tariffYear}). Kledg l'affiche pour les installations saisies sur la page Impôts locaux.`,
    sources: plain(IFER_SUMMARY.sources),
  },
  tgap: {
    id: 'tgap',
    category: 'taxes',
    form: 'TGAP',
    summary: `La taxe générale sur les activités polluantes d'une année (réception de déchets, puis taxes sur les déchets du CIBS, émissions polluantes, lessives, matériaux d'extraction) est déclarée l'année suivante avec la déclaration de TVA du premier trimestre ou du mois d'avril au régime réel normal, avec la déclaration annuelle de TVA au régime simplifié, sinon au service de recouvrement au plus tard le ${dayMonthOf(TGAP_COLLECTION_DAY)}, et payée par au plus ${TGAP_CALENDAR.maxInstalments} acomptes avec une régularisation à la déclaration (C. douanes, art. 266 undecies ; CGI, art. 299 septies). Kledg l'affiche quand une activité est saisie sur la page Taxes diverses.`,
    sources: plain(TGAP_CALENDAR.sources),
  },
  'tgap-acompte': {
    id: 'tgap-acompte',
    category: 'taxes',
    form: 'TGAP',
    summary: `Jusqu'en 2019 (2020 pour les déchets), la TGAP de l'année était payée par ${TGAP_2018.instalmentsDueOn.length} acomptes, les ${TGAP_2018.instalmentsDueOn.map(dayMonthOf).join(', ')}, avant la déclaration annuelle (C. douanes, art. 266 undecies). Depuis, un acompte unique égal aux montants de l'année précédente augmentés du taux d'indexation de l'année (l'inflation, que l'entreprise saisit), payé avec la déclaration de TVA déposée en octobre au régime réel normal, au plus tard le ${dayMonthOf(TGAP_INSTALMENT_SIMPLIFIED.dueBy)} au régime simplifié, le ${dayMonthOf(TGAP_INSTALMENT_NONE.dueBy)} sinon (décret n° 2020-442, art. 5 à 7). Kledg le calcule sur l'activité de l'année précédente saisie sur la page Taxes diverses.`,
    sources: plain([...TGAP_2018.sources, ...TGAP_INSTALMENT_SIMPLIFIED.sources]),
  },
  'taxes-dechets': {
    id: 'taxes-dechets',
    category: 'taxes',
    form: 'CIBS',
    summary: `Depuis le 1er mars 2026, les taxes sur le stockage et sur le traitement thermique des déchets sont déclarées sur la déclaration commune des taxes sur les biens et services de la période du régime de l'entreprise (mois, trimestre, année ou exercice), à la date de cette déclaration, et payées par acomptes fixés par décret (CIBS, art. L433-70, L433-103, L172-3, D161-27 et A161-28). Kledg l'affiche quand des opérations sur les déchets sont saisies sur la page Taxes diverses.`,
    sources: plain(WASTE_CALENDAR?.sources ?? []),
  },
} as const satisfies Record<string, DeadlineRule>

/** Sources of the DSN deadline (CSS art. R133-14, R243-6; C. trav. L3133-1), as the modules of @kledg/law date them. */
function dsnSources() {
  return textSources('2026-03-01', [
    ['CSS, art. R133-14, I', Securite_sociale_r133_14],
    ['CSS, art. R243-6, II', Securite_sociale_r243_6],
    ['C. trav., art. L3133-1', Travail_l3133_1],
  ])
}

/** Sources of the deadlines of the signalements d'évènement (CSS art. R133-14, II; arrêté du 2 juillet 2013), as the modules of @kledg/law date them. */
function dsnEventSources() {
  return textSources('2026-03-02', [
    ['CSS, art. R133-14, I and II', Securite_sociale_r133_14],
    ['Arrêté du 2 juillet 2013 fixant le délai de transmission des événements dans le cadre de la déclaration sociale nominative, art. 1', Arrete_2013_07_02_683422_1],
    ['CSS, art. R243-6, II', Securite_sociale_r243_6],
    ['C. trav., art. L3133-1', Travail_l3133_1],
  ])
}

export type RuleId = keyof typeof RULES

/**
 * The returns of a rule filed online only (CGI art. 1649 quater B quater, Cgi_1649_quater_b_quater.declarationElectronique) and the taxes paid by
 * télérèglement (CGI art. 1681 septies and 1695 quater, Cgi_1681_septies.telereglement, Cgi_1695_quater.telereglement). The CFE is left out: only the large
 * companies of art. 1649 quater B quater, I pay it online, and Kledg does not hold that status.
 */
const DECLARATION = Cgi_1649_quater_b_quater.Declaration
const IMPOSITION = Cgi_1681_septies.Imposition
const ONLINE: Partial<Record<RuleId, { filing?: Cgi_1649_quater_b_quater.Declaration; payment?: Cgi_1681_septies.Imposition | 'vat' }>> = {
  'tva-ca3': { filing: DECLARATION.TaxeSurLaValeurAjoutee(UNIT), payment: 'vat' },
  'tva-ca12': { filing: DECLARATION.TaxeSurLaValeurAjoutee(UNIT), payment: 'vat' },
  'tva-acompte': { payment: 'vat' },
  'is-acompte': { payment: IMPOSITION.ImpotSurLesSocietes(UNIT) },
  'is-solde': { payment: IMPOSITION.ImpotSurLesSocietes(UNIT) },
  liasse: { filing: DECLARATION.ImpotSurLesSocietes(UNIT) },
  '2067': { filing: DECLARATION.ImpotSurLesSocietes(UNIT) },
  cvae: { filing: DECLARATION.CotisationSurLaValeurAjoutee(UNIT) },
  'cvae-acompte': { payment: IMPOSITION.CotisationSurLaValeurAjoutee(UNIT) },
  'cvae-solde': { filing: DECLARATION.CotisationSurLaValeurAjoutee(UNIT), payment: IMPOSITION.CotisationSurLaValeurAjoutee(UNIT) },
  'ts-releve': { payment: IMPOSITION.TaxeSurLesSalaires(UNIT) },
  'ts-2502': { filing: DECLARATION.TaxeSurLesSalaires(UNIT), payment: IMPOSITION.TaxeSurLesSalaires(UNIT) },
  'dividendes-2777': { filing: DECLARATION.PrelevementsEtRetenues(UNIT), payment: IMPOSITION.PrelevementsEtRetenues(UNIT) },
}

/** The text of the online filing of `filing` on `asOf` when it requires it (CGI art. 1649 quater B quater), else null. */
function onlineFiling(asOf: string, filing: Cgi_1649_quater_b_quater.Declaration): { label: string; url: string } | null {
  if (textInForce(Cgi_1649_quater_b_quater, asOf) === null) return null
  const required = Cgi_1649_quater_b_quater.declarationElectronique({ dateAppreciationIn: date(asOf), typeDeDeclarationIn: filing, franchiseIn: false }).obligatoire
  return required ? heldTextSource('CGI, art. 1649 quater B quater', Cgi_1649_quater_b_quater, asOf) : null
}

/** The text of the télérèglement of `payment` on `asOf` when it requires it (CGI art. 1681 septies; art. 1695 quater for the VAT), else null. */
function onlinePayment(asOf: string, payment: Cgi_1681_septies.Imposition | 'vat'): { label: string; url: string } | null {
  if (payment === 'vat') {
    if (textInForce(Cgi_1695_quater, asOf) === null) return null
    const required = Cgi_1695_quater.telereglement({ dateAppreciationIn: date(asOf), taxeSurLeChiffreDAffairesIn: true }).obligatoire
    return required ? heldTextSource('CGI, art. 1695 quater', Cgi_1695_quater, asOf) : null
  }
  if (textInForce(Cgi_1681_septies, asOf) === null) return null
  const required = Cgi_1681_septies.telereglement({ dateAppreciationIn: date(asOf), impositionIn: payment, contribuable1649QuaterBQuaterIn: false }).obligatoire
  return required ? heldTextSource('CGI, art. 1681 septies', Cgi_1681_septies, asOf) : null
}

/** A rule with the sentence that says its return is filed online and its tax paid by télérèglement, on `asOf`, and the texts of @kledg/law. */
export function withOnlineObligations(rule: DeadlineRule, asOf: string): DeadlineRule {
  const online = ONLINE[rule.id as RuleId]
  if (!online) return rule
  const filed = online.filing ? onlineFiling(asOf, online.filing) : null
  const paid = online.payment ? onlinePayment(asOf, online.payment) : null
  if (!filed && !paid) return rule
  const sentence = filed && paid
    ? 'La déclaration se dépose et l’impôt se paie par voie électronique, dans l’espace professionnel (CGI, art. 1649 quater B quater et 1681 septies)\u00a0; un autre moyen est sanctionné (CGI, art. 1738).'
    : filed
      ? 'La déclaration se dépose par voie électronique, dans l’espace professionnel (CGI, art. 1649 quater B quater)\u00a0; un autre moyen est sanctionné (CGI, art. 1738).'
      : 'Le paiement se fait par télérèglement, depuis l’espace professionnel (CGI, art. 1681 septies)\u00a0; un autre moyen est sanctionné (CGI, art. 1738).'
  const sources = [...rule.sources, ...(filed ? [filed] : []), ...(paid ? [paid] : [])].map((s) => ({ label: s.label, url: s.url })).filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  return { ...rule, summary: `${rule.summary} ${sentence}`, sources }
}

export const RULE_LIST: DeadlineRule[] = Object.values(RULES).map((rule) => withOnlineObligations(rule, SUMMARY_DAY))
