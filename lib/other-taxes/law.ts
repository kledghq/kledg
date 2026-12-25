/**
 * The law of the other taxes Kledg computes, from the compiled modules of
 * @kledg/law: the C3S (CSS art. L137-30, L137-32, L137-35; L651-1, L651-3,
 * L651-5-3 before 14 June 2018), the insurance premium tax (CGI art. 1000,
 * 1001; CGI ann. III art. 390), the declaration of digital-asset accounts
 * abroad and its fine (CGI art. 1649 bis C, 1736, X). Pure, client-safe; amounts in cents; null when
 * a text holds no version that day.
 */

import type { CompanyLegalForm } from '@kledg/law'
import * as Cgi1000 from '@kledg/law/Cgi_1000'
import * as Cgi1001 from '@kledg/law/Cgi_1001'
import * as Cgi1649BisC from '@kledg/law/Cgi_1649_bis_c'
import * as Cgi1736 from '@kledg/law/Cgi_1736'
import * as Cgian3390 from '@kledg/law/Cgian3_390'
import * as CssL13730 from '@kledg/law/Securite_sociale_l137_30'
import * as CssL13732 from '@kledg/law/Securite_sociale_l137_32'
import * as CssL13735 from '@kledg/law/Securite_sociale_l137_35'
import * as CssL6511 from '@kledg/law/Securite_sociale_l651_1'
import * as CssL6513 from '@kledg/law/Securite_sociale_l651_3'
import * as CssL65153 from '@kledg/law/Securite_sociale_l651_5_3'
import { UNIT, cents, date, integer, isoDate, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { textSources } from '@/lib/law/text-source'
import type { InsuranceCategory } from './kinds'

const C3S_FORMS: Record<CompanyLegalForm, keyof typeof CssL13730.FormeJuridique> = { SA: 'SA', SAS: 'SAS', SASU: 'SASU', SELAS: 'SELAS', SARL: 'SARL', EURL: 'EURL', SELARL: 'SELARL', SCS: 'SCS', SCA: 'SCA', SNC: 'SNC', SCI: 'SocieteCivile', EI: 'EntrepreneurIndividuel' }

/**
 * The C3S of `year` (its 1 January), on the turnover of the year before, for a legal type (null: not set, counted
 * as another form): the form of CSS art. L137-30 it falls under (formeVisee), whether that form is liable, the
 * contribution (L137-32) and its declaration (L137-35). Null when no version is held that day.
 */
export function c3sOf(year: number, legalForm: CompanyLegalForm | null, turnoverCents: number) {
  const asOf = `${year}-01-01`
  const d = date(asOf)
  // LAW-IN-KLEDG: the C3S, CSS art. L137-30, L137-32 and L137-35 from 14 June 2018, L651-1, L651-3 and L651-5-3 before
  const recent = textInForce(CssL13730, asOf) !== null
  if (!textInForce(recent ? CssL13732 : CssL6513, asOf) || !textInForce(recent ? CssL13735 : CssL65153, asOf)) return null
  if (legalForm !== null && !recent && textInForce(CssL6511, asOf)?.version !== 'Securitesocialel6511_2017_04_08') return null
  const juridique = legalForm === null ? null : C3S_FORMS[legalForm]
  const liable = recent
    ? CssL13730.redevable({ dateAppreciationIn: d, formeIn: juridique === null ? CssL13730.Forme.AutreForme(UNIT) : CssL13730.formeVisee({ dateAppreciationIn: d, formeJuridiqueIn: CssL13730.FormeJuridique[juridique](UNIT) }).forme }).redevable
    : CssL6511.redevable({ dateAppreciationIn: d, formeIn: juridique === null ? CssL6511.Forme.AutreForme(UNIT) : CssL6511.formeVisee({ dateAppreciationIn: d, formeJuridiqueIn: CssL6511.FormeJuridique[juridique](UNIT) }).forme }).redevable
  const turnover = money(turnoverCents, 'turnoverCents')
  const amount = recent ? CssL13732.contribution({ dateAppreciationIn: d, chiffreAffairesIn: turnover }) : CssL6513.contribution({ dateAppreciationIn: d, chiffreAffairesIn: turnover })
  const filingIn = { dateAppreciationIn: d, chiffreAffairesIn: turnover, contributionIn: amount.contribution, declarationDematerialiseeIn: true, sommesVerseesAutrementIn: money(0) }
  const filing = recent ? CssL13735.declarationEtPaiement(filingIn) : CssL65153.declarationEtPaiement(filingIn)
  const label = recent ? ['CSS, art. L137-30', 'CSS, art. L137-32', 'CSS, art. L137-35'] : ['CSS, art. L651-1', 'CSS, art. L651-3', 'CSS, art. L651-5-3']
  return {
    liableForm: liable,
    rateBp: Math.round(percentOf(amount.taux) * 100),
    allowanceCents: cents(amount.abattement),
    baseCents: liable ? cents(amount.assiette) : 0,
    contributionCents: liable ? cents(amount.contribution) : 0,
    declarationRequired: liable && filing.tenue,
    deadline: isoDate(filing.dateLimite),
    sources: textSources(asOf, recent ? [[label[0]!, CssL13730], [label[1]!, CssL13732], [label[2]!, CssL13735]] : [[label[0]!, CssL6511], [label[1]!, CssL6513], [label[2]!, CssL65153]]),
  }
}

const INSURANCE_CATEGORY: Record<InsuranceCategory, keyof typeof Cgi1001.Categorie> = {
  fireAgricultural: 'IncendieRisquesAgricoles',
  fireDepartmentalFund: 'IncendieCaissesDepartementales',
  firePublicAdministrativeBuildings: 'IncendieBatimentsAdministratifs',
  fireIndustrialCommercialCraftProperty: 'IncendieBiensIndustrielsCommerciauxArtisanaux',
  fireOtherProfessionalProperty: 'IncendieBiensAutresUsagesProfessionnels',
  fireOther: 'IncendieAutres',
  businessInterruptionAgricultural: 'PertesExploitationAgricoles',
  businessInterruptionIndustrialCommercialCraft: 'PertesExploitationIndustriellesCommercialesArtisanales',
  businessInterruptionOtherProfessional: 'PertesExploitationAutresActivitesProfessionnelles',
  pleasureBoats: 'NavigationPlaisance',
  motorVehiclesOptionalCover: 'VehiculesHorsAssuranceObligatoire',
  legalProtection: 'ProtectionJuridique',
  motorLiabilityHeavyUtility: 'AssuranceObligatoireUtilitairesLourds',
  motorLiabilityOther: 'AssuranceObligatoireAutresVehicules',
  other: 'AutresAssurances',
}
const RISK_SITUATION = { france: 'RisqueSitueEnFrance', abroad: 'RisqueSitueHorsDeFrance', uncertain: 'RisqueSansSituationCertaine' } as const

/**
 * The insurance premium tax on a premium due on `premiumDueDate` and whether the insured pays it himself (2787) by
 * the 15th of the next month: the exemption of CGI art. 1000, the rate of art. 1001, the payer of ann. III art.
 * 390. Null when one of them holds no version that day.
 */
export function insurancePremiumTaxOf(p: { premiumDueDate: string; category: InsuranceCategory; premiumsCents: number; riskLocation: keyof typeof RISK_SITUATION; insurerPays: boolean; intermediaryPays?: boolean }) {
  const asOf = p.premiumDueDate
  if (!textInForce(Cgi1000, asOf) || !textInForce(Cgi1001, asOf) || !textInForce(Cgian3390, asOf)) return null
  const d = date(asOf)
  // The subscriber is the company, established in France
  const exempt = Cgi1000.exoneration({ dateAppreciationIn: d, situationIn: Cgi1000.SituationDuRisque[RISK_SITUATION[p.riskLocation]](UNIT), souscripteurEtabliEnFranceIn: true }).exonere
  const tariff = Cgi1001.tarif({ dateAppreciationIn: d, categorieIn: Cgi1001.Categorie[INSURANCE_CATEGORY[p.category]](UNIT), risqueAMayotteIn: false, primesIn: money(p.premiumsCents, 'premiumsCents') })
  const payer = Cgian3390.versementParLAssure({ dateAppreciationIn: d, assureurTenuAuPaiementIn: p.insurerPays, intermediaireTenuAuPaiementIn: p.intermediaryPays ?? false })
  return {
    exempt,
    ratePercent: percentOf(tariff.taux),
    taxCents: exempt ? 0 : cents(tariff.taxe),
    paidByInsured: !exempt && payer.verseeParLAssure,
    paymentDeadline: isoDate(payer.dateLimite),
    sources: textSources(asOf, [['CGI, art. 1000', Cgi1000], ['CGI, art. 1001', Cgi1001], ['CGI, annexe III, art. 390', Cgian3390]]),
  }
}

/** The fine of CGI art. 1736, X for digital-asset accounts abroad not declared on `asOf`; null when the text holds no version or no fine that day. */
export function cryptoFineOf(p: { asOf: string; undeclared: number; omissions: number; highestValueCents: number }) {
  if (!textInForce(Cgi1736, p.asOf)) return null
  const r = Cgi1736.amendeActifsNumeriques({ dateAppreciationIn: date(p.asOf), nonDeclaresIn: integer(p.undeclared, 'undeclared'), omissionsOuInexactitudesIn: integer(p.omissions, 'omissions'), valeurVenaleMaximaleIn: money(p.highestValueCents, 'highestValueCents') })
  if (!r.applicable) return null
  return { perUndeclaredCents: cents(r.montantParNonDeclare), perOmissionCents: cents(r.montantParOmission), capCents: cents(r.plafond), fineCents: cents(r.amende), sources: textSources(p.asOf, [['CGI, art. 1736, X', Cgi1736]]) }
}

/** Whether a commercial company established in France that held digital-asset accounts abroad declares them (3916-bis) with the return due on `returnDueDate` (CGI art. 1649 bis C); null when the text holds no version that day. */
export function cryptoDeclarationOf(returnDueDate: string): { required: boolean; sources: ReturnType<typeof textSources> } | null {
  if (!textInForce(Cgi1649BisC, returnDueDate)) return null
  const r = Cgi1649BisC.obligationDeclarative({ dateAppreciationIn: date(returnDueDate), personneIn: Cgi1649BisC.Personne.SocieteCommerciale(UNIT), domicilieeOuEtablieEnFranceIn: true, comptesALEtrangerIn: true, cryptoActifsNonFongiblesALEtrangerIn: false })
  return { required: r.tenue, sources: textSources(returnDueDate, [['CGI, art. 1649 bis C', Cgi1649BisC]]) }
}
