/**
 * The law of the other taxes Kledg computes, from the compiled modules of
 * @kledg/law: the C3S (CSS art. L137-30, L137-32, L137-35; L651-1, L651-3,
 * L651-5-3 before 14 June 2018), the insurance premium tax (CGI art. 1000,
 * 1001; CGI ann. III art. 390), the declaration of digital-asset accounts
 * abroad and its fine (CGI art. 1649 bis C, 1736, X). Pure, client-safe; amounts in cents; null when
 * a text holds no version that day.
 */

import * as Cgi_1000 from '@kledg/law/Cgi_1000'
import * as Cgi_1001 from '@kledg/law/Cgi_1001'
import * as Cgi_1649_bis_c from '@kledg/law/Cgi_1649_bis_c'
import * as Cgi_1736 from '@kledg/law/Cgi_1736'
import * as Cgian3_390 from '@kledg/law/Cgian3_390'
import * as Securite_sociale_l137_30 from '@kledg/law/Securite_sociale_l137_30'
import * as Securite_sociale_l137_32 from '@kledg/law/Securite_sociale_l137_32'
import * as Securite_sociale_l137_35 from '@kledg/law/Securite_sociale_l137_35'
import * as Securite_sociale_l651_1 from '@kledg/law/Securite_sociale_l651_1'
import * as Securite_sociale_l651_3 from '@kledg/law/Securite_sociale_l651_3'
import * as Securite_sociale_l651_5_3 from '@kledg/law/Securite_sociale_l651_5_3'
import { UNIT, cents, date, integer, isoDate, money, optional, percentOf, textInForce } from '@kledg/law/valeurs'
import { textSources } from '@/lib/law/text-source'
import type { InsuranceCategory } from './kinds'
import type { LegalType } from '@/lib/companies/legal-forms'
import { bpRound } from '@/lib/law/numbers'

const C3S_FORMS: Record<LegalType, keyof typeof Securite_sociale_l137_30.FormeJuridique> = { SA: 'SA', SAS: 'SAS', SASU: 'SASU', SELAS: 'SELAS', SARL: 'SARL', EURL: 'EURL', SELARL: 'SELARL', SCS: 'SCS', SCA: 'SCA', SNC: 'SNC', SCI: 'SocieteCivile', EI: 'EntrepreneurIndividuel' }

/**
 * The C3S of `year` (its 1 January), on the turnover of the year before, for a legal type (null: not set, counted
 * as another form): the form of CSS art. L137-30 it falls under (formeVisee), whether that form is liable, the
 * contribution (L137-32) and its declaration (L137-35). Null when no version is held that day.
 */
export function c3sOf(year: number, legalForm: LegalType | null, turnoverCents: number) {
  const asOf = `${year}-01-01`
  const r = Securite_sociale_l137_35.c3SDeLAnnee({ anneeIn: integer(year, 'year'), formeJuridiqueIn: Securite_sociale_l137_30.FormeJuridique[legalForm === null ? 'Autre' : C3S_FORMS[legalForm]](UNIT), chiffreAffairesIn: money(turnoverCents, 'turnoverCents') })
  const deadline = optional(r.dateLimite)
  if (r.texte.tag === 'AucunTexteDeLaC3S' || !deadline) return null
  const recent = r.texte.tag === 'ArticlesL137_30L137_32L137_35'
  return {
    liableForm: r.redevable,
    rateBp: bpRound(r.taux),
    allowanceCents: cents(r.abattement),
    baseCents: cents(r.assiette),
    contributionCents: cents(r.contribution),
    declarationRequired: r.declarationRequise,
    deadline: isoDate(deadline),
    sources: textSources(asOf, recent ? [['CSS, art. L137-30', Securite_sociale_l137_30], ['CSS, art. L137-32', Securite_sociale_l137_32], ['CSS, art. L137-35', Securite_sociale_l137_35]] : [['CSS, art. L651-1', Securite_sociale_l651_1], ['CSS, art. L651-3', Securite_sociale_l651_3], ['CSS, art. L651-5-3', Securite_sociale_l651_5_3]]),
  }
}

const INSURANCE_CATEGORY: Record<InsuranceCategory, keyof typeof Cgi_1001.Categorie> = {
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
  if (!textInForce(Cgi_1000, asOf) || !textInForce(Cgi_1001, asOf) || !textInForce(Cgian3_390, asOf)) return null
  const d = date(asOf)
  // The subscriber is the company, established in France
  const exempt = Cgi_1000.exoneration({ dateAppreciationIn: d, situationIn: Cgi_1000.SituationDuRisque[RISK_SITUATION[p.riskLocation]](UNIT), souscripteurEtabliEnFranceIn: true }).exonere
  const tariff = Cgi_1001.tarif({ dateAppreciationIn: d, categorieIn: Cgi_1001.Categorie[INSURANCE_CATEGORY[p.category]](UNIT), risqueAMayotteIn: false, primesIn: money(p.premiumsCents, 'premiumsCents') })
  const payer = Cgian3_390.versementParLAssure({ dateAppreciationIn: d, assureurTenuAuPaiementIn: p.insurerPays, intermediaireTenuAuPaiementIn: p.intermediaryPays ?? false })
  return {
    exempt,
    ratePercent: percentOf(tariff.taux),
    taxCents: exempt ? 0 : cents(tariff.taxe),
    paidByInsured: !exempt && payer.verseeParLAssure,
    paymentDeadline: isoDate(payer.dateLimite),
    sources: textSources(asOf, [['CGI, art. 1000', Cgi_1000], ['CGI, art. 1001', Cgi_1001], ['CGI, annexe III, art. 390', Cgian3_390]]),
  }
}

/** The fine of CGI art. 1736, X for digital-asset accounts abroad not declared on `asOf`; null when the text holds no version or no fine that day. */
export function cryptoFineOf(p: { asOf: string; undeclared: number; omissions: number; highestValueCents: number }) {
  if (!textInForce(Cgi_1736, p.asOf)) return null
  const r = Cgi_1736.amendeActifsNumeriques({ dateAppreciationIn: date(p.asOf), nonDeclaresIn: integer(p.undeclared, 'undeclared'), omissionsOuInexactitudesIn: integer(p.omissions, 'omissions'), valeurVenaleMaximaleIn: money(p.highestValueCents, 'highestValueCents') })
  if (!r.applicable) return null
  return { perUndeclaredCents: cents(r.montantParNonDeclare), perOmissionCents: cents(r.montantParOmission), capCents: cents(r.plafond), fineCents: cents(r.amende), sources: textSources(p.asOf, [['CGI, art. 1736, X', Cgi_1736]]) }
}

/** Whether a commercial company established in France that held digital-asset accounts abroad declares them (3916-bis) with the return due on `returnDueDate` (CGI art. 1649 bis C); null when the text holds no version that day. */
export function cryptoDeclarationOf(returnDueDate: string): { required: boolean; sources: ReturnType<typeof textSources> } | null {
  if (!textInForce(Cgi_1649_bis_c, returnDueDate)) return null
  const r = Cgi_1649_bis_c.obligationDeclarative({ dateAppreciationIn: date(returnDueDate), personneIn: Cgi_1649_bis_c.Personne.SocieteCommerciale(UNIT), domicilieeOuEtablieEnFranceIn: true, comptesALEtrangerIn: true, cryptoActifsNonFongiblesALEtrangerIn: false })
  return { required: r.tenue, sources: textSources(returnDueDate, [['CGI, art. 1649 bis C', Cgi_1649_bis_c]]) }
}
