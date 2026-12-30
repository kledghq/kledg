/**
 * The law of the dividends a company pays, from the compiled modules of
 * @kledg/law: the prélèvement forfaitaire of a natural person domiciled in
 * France with its exemption and its payment (Cgi_117_quater), the
 * prélèvements sociaux withheld at source (Securite_sociale_l136_7), the
 * obligation of the IFU (Cgi_242_ter), who benefits from the 40 % allowance
 * (Cgi_158) and the forms held by millésime.
 * Pure and client-safe.
 */

import * as Cgi_117_quater from '@kledg/law/Cgi_117_quater'
import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Cgi_1671_c from '@kledg/law/Cgi_1671_c'
import * as Cgi_235_ter from '@kledg/law/Cgi_235_ter'
import * as Cgi_242_quater from '@kledg/law/Cgi_242_quater'
import * as Cgi_242_ter from '@kledg/law/Cgi_242_ter'
import * as Cgian3_49_d from '@kledg/law/Cgian3_49_d'
import * as Cgian3_49_i from '@kledg/law/Cgian3_49_i'
import * as Ordonnance_96_50_19 from '@kledg/law/Ordonnance_96_50_19'
import * as Securite_sociale_l136_7 from '@kledg/law/Securite_sociale_l136_7'
import * as Securite_sociale_l136_8 from '@kledg/law/Securite_sociale_l136_8'
import { UNIT, absent, cents, date, decimalOf, int, integer, isoDate, money, present, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import * as Rcm2777_declaration from '@kledg/law/Rcm2777_declaration'
import * as Ifu2561_feuillet from '@kledg/law/Ifu2561_feuillet'
import { formulaireOf, holdsMillesime } from '@/lib/law/millesime'
import { heldScope } from '@/lib/law/held'

/**
 * Whether a beneficiary of a distribution may claim the 40 % allowance on it
 * (CGI art. 158, 3, 2°, `Cgi_158.beneficiaireDeLAbattement`, which reads art.
 * 4 A through `Cgi_4_a`): a natural person liable to income tax on these
 * revenues, whose distributions are in the revenu net global: not a person
 * domiciled outside France whom the retenue à la source of art. 119 bis, 2
 * discharges of income tax on them (158, 3, 1° and 199 quater A). The
 * distributions Kledg records are those of a French company at the IS
 * decided by its associés: of French source and eligible on the company's
 * side. `asOf`: the day of the payment (or of the exercice). Throws
 * LawNotHeldError before the first version held (2018-12-31).
 */
export function eligibleToDividendAllowance(beneficiary: { kind: string; resident: boolean }, asOf: string): boolean {
  const law = heldScope(Cgi_158, 'l’abattement de 40\u00a0% sur les dividendes (CGI, art. 158, 3, 2°)', asOf, () =>
    Cgi_158.beneficiaireDeLAbattement({
      dateAppreciationIn: date(asOf),
      personnePhysiqueIn: beneficiary.kind === 'natural',
      domicileFiscalEnFranceIn: beneficiary.resident,
      revenusDeSourceFrancaiseIn: true,
      // DOCTRINE: the dividends of a French company paid to a beneficiary domiciled outside France bear the retenue of art. 119 bis, 2 (withholdingOn, rules.ts); one Kledg records as exempt from it is a natural person exempted by a tax treaty (art. 119 ter is for legal persons), which leaves France no tax on them: read as discharged too, as the IFU puts every non-resident's dividends in BN and BP (notice 2561; BOI-RPPM-RCM-20-10-30-10 § 1 and 480); kept over the literal reading by the decision of 2026-12-29 (compliance/GAPS.md 292)
      revenusAyantSupporteLaRetenueIn: !beneficiary.resident,
      revenusEligiblesIn: true,
      optionBaremeIn: false,
    }),
  )
  return law.eligible
}

/** Whether @kledg/law holds the 2777-SD of the millésime (`millesimesDisponibles` of Rcm2777_declaration). */
export const holds2777 = (millesime: number): boolean => holdsMillesime(Rcm2777_declaration, millesime)

/** Whether @kledg/law holds the IFU 2561 of the millésime (`millesimesDisponibles` of Ifu2561_feuillet). */
export const holds2561 = (millesime: number): boolean => holdsMillesime(Ifu2561_feuillet, millesime)

/** The 2777-SD of the millésime and its notice (`formulaires` of Rcm2777_declaration); empty when it is not held. */
export function form2777Sources(millesime: number): TextSource[] {
  const form = formulaireOf(Rcm2777_declaration.formulaires, millesime)
  if (!form) return []
  return [
    { label: `Formulaire ${form.form} (cerfa n° ${form.cerfa}), millésime ${form.millesime}`, url: form.url },
    { label: `Notice 2777-NOT-SD (n° ${form.notice})`, url: form.noticeUrl },
  ]
}

/** The IFU 2561 of the millésime and its notice (`formulaires` of Ifu2561_feuillet); empty when it is not held. */
export function form2561Sources(millesime: number): TextSource[] {
  const form = formulaireOf(Ifu2561_feuillet.formulaires, millesime)
  if (!form) return []
  return [
    { label: `Formulaire ${form.form} (cerfa n° ${form.cerfa}), millésime ${form.millesime}`, url: form.url },
    { label: `Notice 2561-NOT (n° ${form.notice})`, url: form.noticeUrl },
  ]
}

/** The last day to ask the exemption from the prélèvement forfaitaire for the payments of the year of `asOf` (CGI art. 242 quater), and whether `requestedOn` is in time; null when the article holds no rule that day. */
export function exemptionDeadlineOf(asOf: string, requestedOn?: string | null): { deadline: string; referenceIncomeYear: number; inTime: boolean; sources: TextSource[] } | null {
  if (!textInForce(Cgi_242_quater, asOf)) return null
  const r = Cgi_242_quater.demandeDeDispense({ dateAppreciationIn: date(asOf), dateDemandeIn: date(requestedOn ?? asOf) })
  if (!r.applicable) return null
  return { deadline: isoDate(r.dateLimite), referenceIncomeYear: int(r.anneeRevenuFiscalDeReference), inTime: requestedOn != null && r.dansLeDelai, sources: textSources(asOf, [['CGI, art. 242 quater', Cgi_242_quater]]) }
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
  const r = Cgi_117_quater.prelevementDuPaiement({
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
    sources: textSources(input.asOf, [['CGI, art. 117 quater', Cgi_117_quater], ['CGI, art. 242 quater', Cgi_242_quater], ['CGI, art. 1671 C', Cgi_1671_c]]),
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
  const r = Securite_sociale_l136_7.prelevementsSociauxALaSource({
    dateAppreciationIn: date(asOf),
    natureIn: Securite_sociale_l136_7.NatureDuRevenu.RevenusDistribues(UNIT),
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
      ['CSS, art. L136-7', Securite_sociale_l136_7],
      ['CSS, art. L136-8', Securite_sociale_l136_8],
      ['Ordonnance n° 96-50 du 24 janvier 1996, art. 19', Ordonnance_96_50_19],
      ['CGI, art. 235 ter', Cgi_235_ter],
    ]),
  }
}

/** The IFU of the investment income paid in `year`: whether it is due, filed online, a copy to each beneficiary, and its last day. Null when a text is not held. */
export function ifuObligationOf(year: number): { required: boolean; electronicFiling: boolean; beneficiaryCopy: boolean; deadline: string; sources: TextSource[] } | null {
  const r = Cgi_242_ter.declarationDeLAnnee({ anneeIn: integer(year, 'year'), revenusDeCapitauxMobiliersPayesIn: true, uniquementProduitsExoneres157In: false, uniquementDistributionsIntraGroupeIn: false })
  if (!r.applicable) return null
  const asOf = `${year}-12-31`
  const filingDay = `${String(year + 1).padStart(4, '0')}-01-01`
  return {
    required: r.declarationRequise,
    electronicFiling: r.procedeInformatiqueObligatoire,
    beneficiaryCopy: r.copieAuBeneficiaire,
    deadline: isoDate(r.dateLimite),
    sources: [...textSources(asOf, [['CGI, art. 242 ter', Cgi_242_ter]]), ...textSources(filingDay, [['CGI, ann. III, art. 49 D', Cgian3_49_d], ['CGI, ann. III, art. 49 I', Cgian3_49_i]])],
  }
}
