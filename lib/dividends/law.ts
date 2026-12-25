/**
 * The law of the dividends a company pays, where it takes several modules
 * of @kledg/law together: the prélèvement forfaitaire of a natural person
 * domiciled in France with its exemption and its payment, the prélèvements
 * sociaux withheld at source, the obligation of the IFU and the forms held
 * by millésime. A single scope is called where it is used (rules.ts,
 * load-dividends.service.ts, the page). Pure and client-safe.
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
import { UNIT, cents, date, decimalOf, int, integer, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { formulaire as form2777 } from '@kledg/law/Rcm2777_2026_declaration'
import { formulaire as form2561 } from '@kledg/law/Ifu2561_2026_feuillet'

// LAW-IN-KLEDG: the millésimes of the 2777-SD held (2026, Rcm2777_2026_declaration), with the form and its notice (from its `formulaire`)
export const FORM_2777_SOURCES: Record<number, TextSource[]> = {
  2026: [
    { label: `Formulaire ${form2777.form} (cerfa n° ${form2777.cerfa}), 01-2026`, url: form2777.url },
    { label: `Notice 2777-NOT-SD (n° ${form2777.notice}), 01-2024`, url: form2777.noticeUrl },
  ],
}

// LAW-IN-KLEDG: the millésimes of the IFU 2561 held (2026, Ifu2561_2026_feuillet), with the form and its notice (from its `formulaire`)
export const FORM_2561_SOURCES: Record<number, TextSource[]> = {
  2026: [
    { label: `Formulaire ${form2561.form} (cerfa n° ${form2561.cerfa}), 2026`, url: form2561.url },
    { label: `Notice 2561-NOT (n° ${form2561.notice})`, url: form2561.noticeUrl },
  ],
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
  // LAW-IN-KLEDG: the prélèvement forfaitaire on dividends, CGI art. 117 quater with the exemption request of art. 242 quater and the payment of art. 1671 C
  const deadline = exemptionDeadlineOf(input.asOf, input.exemptionRequestedOn ?? null)
  if (!deadline || !textInForce(Cgi117Quater, input.asOf) || !textInForce(Cgi1671C, input.asOf)) return null
  const day = date(input.asOf)
  if (!Cgi1671C.versement({ dateAppreciationIn: day }).applicable) return null
  const r = Cgi117Quater.prelevementRevenusDistribues({
    dateAppreciationIn: day,
    domicilieEnFranceIn: true,
    payeurEtabliEnFranceIn: true,
    comprisDansUnBeneficeProfessionnelIn: false,
    titresDUnPeaIn: false,
    exonere163QuinquiesIn: false,
    revenuFiscalDeReferenceIn: money(input.referenceIncomeCents, 'referenceIncomeCents'),
    impositionCommuneIn: input.jointTaxation,
    dispenseDemandeeIn: deadline.inTime,
    montantBrutIn: money(input.grossCents, 'grossCents'),
  })
  return {
    exemptionThresholdCents: cents(r.seuilDispense),
    exemptionAllowed: r.dispensePossible,
    exemptionRequestDeadline: deadline.deadline,
    exempted: r.dispense,
    withheldByPayer: r.opereParLePayeur,
    rate: decimalOf(r.taux),
    withholdingCents: cents(r.prelevement),
    sources: [...textSources(input.asOf, [['CGI, art. 117 quater', Cgi117Quater]]), ...deadline.sources, ...textSources(input.asOf, [['CGI, art. 1671 C', Cgi1671C]])],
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
  // LAW-IN-KLEDG: the prélèvements sociaux on dividends, CSS art. L136-7 (withheld by the payer) with the CSG of L136-8, the CRDS of ordonnance n° 96-50 art. 19 and the prélèvement de solidarité of CGI art. 235 ter
  if (![CssL1367, CssL1368, Ordonnance965019, Cgi235Ter].every((m) => textInForce(m, asOf))) return null
  const day = date(asOf)
  const scope = CssL1367.contributionALaSource({
    dateAppreciationIn: day,
    natureIn: CssL1367.NatureDuRevenu.RevenusDistribues(UNIT),
    domicilieEnFranceIn: true,
    payeurEtabliEnFranceIn: true,
    planDEpargneEnActionsIn: false,
    dejaSoumisCommeRevenusDActiviteIn: false,
    regimeDeSecuriteSocialeEtrangerIn: false,
    justifieAupresDuPayeurIn: false,
  })
  const base = scope.assujetti ? grossCents : 0
  const csgBase = scope.preleveeParLePayeur ? base : 0
  const csgRate = CssL1368.tauxContribution({ dateAppreciationIn: day, natureIn: CssL1368.NatureRevenu.ProduitPlacement(UNIT) }).taux
  // The CSG to the nearest cent, half up
  const csgCents = Number((BigInt(csgBase) * csgRate.num * BigInt(2) + csgRate.den) / (BigInt(2) * csgRate.den))
  const crds = Ordonnance965019.contributionRemboursementDetteSociale({ dateAppreciationIn: day, assietteIn: money(csgBase, 'csgBaseCents') })
  const solidarity = Cgi235Ter.prelevementDeSolidarite({ dateAppreciationIn: day, revenusIn: Cgi235Ter.Revenus.ProduitsDePlacement(UNIT), assietteIn: money(base, 'baseCents') })
  const rates = { csg: decimalOf(csgRate), crds: decimalOf(crds.taux), solidarity: decimalOf(solidarity.taux) }
  return {
    csgRate: rates.csg,
    csgCents,
    crdsRate: rates.crds,
    crdsCents: cents(crds.contribution),
    solidarityRate: rates.solidarity,
    solidarityCents: cents(solidarity.prelevement),
    totalRate: Math.round((rates.csg + rates.crds + rates.solidarity) * 10_000) / 10_000,
    totalCents: csgCents + cents(crds.contribution) + cents(solidarity.prelevement),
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
  // LAW-IN-KLEDG: the IFU, CGI art. 242 ter with its filing day (CGI ann. III art. 49 D) and the copy to the beneficiary (art. 49 I), read on 1 January of the next year
  const asOf = `${year}-12-31`
  const filingDay = `${String(year + 1).padStart(4, '0')}-01-01`
  if (!textInForce(Cgi242Ter, asOf) || !textInForce(Cgian349D, filingDay) || !textInForce(Cgian349I, filingDay)) return null
  const r = Cgi242Ter.declarationIFU({ dateAppreciationIn: date(asOf), revenusDeCapitauxMobiliersPayesIn: true, uniquementProduitsExoneres157In: false, uniquementDistributionsIntraGroupeIn: false })
  const filing = Cgian349D.depot({ dateAppreciationIn: date(filingDay), anneeDesPaiementsIn: integer(year, 'year') })
  const copy = Cgian349I.remiseAuClient({ dateAppreciationIn: date(filingDay) })
  if (!r.applicable || !filing.applicable || !copy.applicable) return null
  return {
    required: r.declarationRequise,
    electronicFiling: r.procedeInformatiqueObligatoire,
    beneficiaryCopy: r.copieAuBeneficiaire && copy.etatRemisAuClient,
    deadline: isoDate(filing.dateLimite),
    sources: [...textSources(asOf, [['CGI, art. 242 ter', Cgi242Ter]]), ...textSources(filingDay, [['CGI, ann. III, art. 49 D', Cgian349D], ['CGI, ann. III, art. 49 I', Cgian349I]])],
  }
}
