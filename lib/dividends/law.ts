/**
 * The law of the dividends a company pays, from the compiled modules of
 * @kledg/law: the prélèvement forfaitaire of a natural person domiciled in
 * France with its exemption and its payment (Cgi_117_quater), the
 * prélèvements sociaux withheld at source (Securite_sociale_l136_7), the
 * obligation of the IFU (Cgi_242_ter) and the forms held by millésime.
 * Pure and client-safe.
 */

import * as Cgi117Quater from '@kledg/law/Cgi_117_quater'
import * as Cgi1671C from '@kledg/law/Cgi_1671_c'
import * as Cgi235Ter from '@kledg/law/Cgi_235_ter'
import * as Cgi242Quater from '@kledg/law/Cgi_242_quater'
import * as Cgi242Ter from '@kledg/law/Cgi_242_ter'
import * as Cgian349D from '@kledg/law/Cgian3_49_d'
import * as Cgian349I from '@kledg/law/Cgian3_49_i'
import * as Ordonnance965019 from '@kledg/law/Ordonnance_96_50_19'
import * as CssL1367 from '@kledg/law/Securite_sociale_l136_7'
import * as CssL1368 from '@kledg/law/Securite_sociale_l136_8'
import { UNIT, absent, cents, date, decimalOf, int, integer, isoDate, money, present, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import * as Rcm2777 from '@kledg/law/Rcm2777_declaration'
import * as Ifu2561 from '@kledg/law/Ifu2561_feuillet'
import { formulaireOf, holdsMillesime } from '@/lib/law/millesime'

/** Whether @kledg/law holds the 2777-SD of the millésime (`millesimesDisponibles` of Rcm2777_declaration). */
export const holds2777 = (millesime: number): boolean => holdsMillesime(Rcm2777, millesime)

/** Whether @kledg/law holds the IFU 2561 of the millésime (`millesimesDisponibles` of Ifu2561_feuillet). */
export const holds2561 = (millesime: number): boolean => holdsMillesime(Ifu2561, millesime)

/** The 2777-SD of the millésime and its notice (`formulaires` of Rcm2777_declaration); empty when it is not held. */
export function form2777Sources(millesime: number): TextSource[] {
  const form = formulaireOf(Rcm2777.formulaires, millesime)
  if (!form) return []
  return [
    { label: `Formulaire ${form.form} (cerfa n° ${form.cerfa}), millésime ${form.millesime}`, url: form.url },
    { label: `Notice 2777-NOT-SD (n° ${form.notice})`, url: form.noticeUrl },
  ]
}

/** The IFU 2561 of the millésime and its notice (`formulaires` of Ifu2561_feuillet); empty when it is not held. */
export function form2561Sources(millesime: number): TextSource[] {
  const form = formulaireOf(Ifu2561.formulaires, millesime)
  if (!form) return []
  return [
    { label: `Formulaire ${form.form} (cerfa n° ${form.cerfa}), millésime ${form.millesime}`, url: form.url },
    { label: `Notice 2561-NOT (n° ${form.notice})`, url: form.noticeUrl },
  ]
}

/** The last day to ask the exemption from the prélèvement forfaitaire for the payments of the year of `asOf` (CGI art. 242 quater), and whether `requestedOn` is in time; null when the article holds no rule that day. */
export function exemptionDeadlineOf(asOf: string, requestedOn?: string | null): { deadline: string; referenceIncomeYear: number; inTime: boolean; sources: TextSource[] } | null {
  if (!textInForce(Cgi242Quater, asOf)) return null
  const r = Cgi242Quater.demandeDeDispense({ dateAppreciationIn: date(asOf), dateDemandeIn: date(requestedOn ?? asOf) })
  if (!r.applicable) return null
  return { deadline: isoDate(r.dateLimite), referenceIncomeYear: int(r.anneeRevenuFiscalDeReference), inTime: requestedOn != null && r.dansLeDelai, sources: textSources(asOf, [['CGI, art. 242 quater', Cgi242Quater]]) }
}

export interface DividendWithholding {
  exemptionThresholdCents: number
  exemptionAllowed: boolean
  exemptionRequestDeadline: string
  exempted: boolean
  withheldByPayer: boolean
  /** Rate of the prélèvement, a fraction (0,128). */
  rate: number
  withholdingCents: number
  sources: TextSource[]
}

/**
 * The prélèvement forfaitaire on `grossCents` of dividends paid on `asOf` to
 * a natural person domiciled in France by a payer established in France:
 * exempted when the revenu fiscal de référence is under the threshold and
 * the request was in time. Null when a text is not held that day.
 */
export function dividendWithholdingOf(input: { asOf: string; referenceIncomeCents: number; jointTaxation: boolean; exemptionRequestedOn?: string | null; grossCents: number }): DividendWithholding | null {
  const requested = input.exemptionRequestedOn ?? null
  const r = Cgi117Quater.prelevementDuPaiement({
    dateAppreciationIn: date(input.asOf),
    domicilieEnFranceIn: true,
    payeurEtabliEnFranceIn: true,
    comprisDansUnBeneficeProfessionnelIn: false,
    titresDUnPeaIn: false,
    exonere163QuinquiesIn: false,
    revenuFiscalDeReferenceIn: money(input.referenceIncomeCents, 'referenceIncomeCents'),
    impositionCommuneIn: input.jointTaxation,
    dateDemandeDispenseIn: requested === null ? absent : present(date(requested)),
    montantBrutIn: money(input.grossCents, 'grossCents'),
  })
  if (!r.applicable) return null
  return {
    exemptionThresholdCents: cents(r.seuilDispense),
    exemptionAllowed: r.dispensePossible,
    exemptionRequestDeadline: isoDate(r.dateLimiteDemande),
    exempted: r.dispense,
    withheldByPayer: r.opereParLePayeur,
    rate: decimalOf(r.taux),
    withholdingCents: cents(r.prelevement),
    sources: textSources(input.asOf, [['CGI, art. 117 quater', Cgi117Quater], ['CGI, art. 242 quater', Cgi242Quater], ['CGI, art. 1671 C', Cgi1671C]]),
  }
}

export interface DividendSocialLevies {
  /** Rates, fractions (0,106). */
  csgRate: number
  csgCents: number
  crdsRate: number
  crdsCents: number
  solidarityRate: number
  solidarityCents: number
  totalRate: number
  totalCents: number
  sources: TextSource[]
}

/**
 * The prélèvements sociaux withheld at source on `grossCents` of dividends
 * paid on `asOf` to a natural person domiciled in France by a payer
 * established in France: CSG, CRDS and prélèvement de solidarité, each to
 * the cent (half up). Null when a text is not held that day.
 */
export function dividendSocialLeviesOf(asOf: string, grossCents: number): DividendSocialLevies | null {
  const r = CssL1367.prelevementsSociauxALaSource({
    dateAppreciationIn: date(asOf),
    natureIn: CssL1367.NatureDuRevenu.RevenusDistribues(UNIT),
    domicilieEnFranceIn: true,
    payeurEtabliEnFranceIn: true,
    planDEpargneEnActionsIn: false,
    dejaSoumisCommeRevenusDActiviteIn: false,
    regimeDeSecuriteSocialeEtrangerIn: false,
    justifieAupresDuPayeurIn: false,
    montantBrutIn: money(grossCents, 'grossCents'),
  })
  if (!r.applicable) return null
  const rates = { csg: decimalOf(r.tauxCsg), crds: decimalOf(r.tauxCrds), solidarity: decimalOf(r.tauxSolidarite) }
  return {
    csgRate: rates.csg,
    csgCents: cents(r.csg),
    crdsRate: rates.crds,
    crdsCents: cents(r.crds),
    solidarityRate: rates.solidarity,
    solidarityCents: cents(r.solidarite),
    totalRate: Math.round((rates.csg + rates.crds + rates.solidarity) * 10_000) / 10_000,
    totalCents: cents(r.total),
    sources: textSources(asOf, [
      ['CSS, art. L136-7', CssL1367],
      ['CSS, art. L136-8', CssL1368],
      ['Ordonnance n° 96-50 du 24 janvier 1996, art. 19', Ordonnance965019],
      ['CGI, art. 235 ter', Cgi235Ter],
    ]),
  }
}

/** The IFU of the investment income paid in `year`: whether it is due, filed online, a copy to each beneficiary, and its last day. Null when a text is not held. */
export function ifuObligationOf(year: number): { required: boolean; electronicFiling: boolean; beneficiaryCopy: boolean; deadline: string; sources: TextSource[] } | null {
  const r = Cgi242Ter.declarationDeLAnnee({ anneeIn: integer(year, 'year'), revenusDeCapitauxMobiliersPayesIn: true, uniquementProduitsExoneres157In: false, uniquementDistributionsIntraGroupeIn: false })
  if (!r.applicable) return null
  const asOf = `${year}-12-31`
  const filingDay = `${String(year + 1).padStart(4, '0')}-01-01`
  return {
    required: r.declarationRequise,
    electronicFiling: r.procedeInformatiqueObligatoire,
    beneficiaryCopy: r.copieAuBeneficiaire,
    deadline: isoDate(r.dateLimite),
    sources: [...textSources(asOf, [['CGI, art. 242 ter', Cgi242Ter]]), ...textSources(filingDay, [['CGI, ann. III, art. 49 D', Cgian349D], ['CGI, ann. III, art. 49 I', Cgian349I]])],
  }
}
