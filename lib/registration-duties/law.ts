/**
 * Registration duties and the VAT of a sale or cessation, from the compiled
 * modules of @kledg/law: a transfer of shares (CGI art. 726, 635, 639, 674,
 * 675, 1705, 1712), a corporate act (CGI art. 635, 638 A, 810 to 816), the
 * purchase of a fonds de commerce (CGI art. 719, 722 bis, 1584, 1595, 1595
 * bis, 638), the last VAT return of a cessation (CGI art. 286, I, 1°, 287,
 * 4) and the transfer of a universality (CGI art. 257 bis until 2026, CIBS
 * art. L211-107 and L211-108 from 2027). Pure, client-safe; amounts in
 * cents; null when the main text holds no version that day.
 */

import * as Cgi_257_bis from '@kledg/law/Cgi_257_bis'
import * as Cgi_286 from '@kledg/law/Cgi_286'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Cgi_635 from '@kledg/law/Cgi_635'
import * as Cgi_638 from '@kledg/law/Cgi_638'
import * as Cgi_638_a from '@kledg/law/Cgi_638_a'
import * as Cgi_639 from '@kledg/law/Cgi_639'
import * as Cgi_674 from '@kledg/law/Cgi_674'
import * as Cgi_675 from '@kledg/law/Cgi_675'
import * as Cgi_719 from '@kledg/law/Cgi_719'
import * as Cgi_722_bis from '@kledg/law/Cgi_722_bis'
import * as Cgi_726 from '@kledg/law/Cgi_726'
import * as Cgi_810 from '@kledg/law/Cgi_810'
import * as Cgi_811 from '@kledg/law/Cgi_811'
import * as Cgi_812 from '@kledg/law/Cgi_812'
import * as Cgi_814_c from '@kledg/law/Cgi_814_c'
import * as Cgi_816 from '@kledg/law/Cgi_816'
import * as Cgi_1584 from '@kledg/law/Cgi_1584'
import * as Cgi_1595 from '@kledg/law/Cgi_1595'
import * as Cgi_1595_bis from '@kledg/law/Cgi_1595_bis'
import * as Cgi_1705 from '@kledg/law/Cgi_1705'
import * as Cgi_1712 from '@kledg/law/Cgi_1712'
import * as Cibs_l211_107 from '@kledg/law/Cibs_l211_107'
import * as Cibs_l211_108 from '@kledg/law/Cibs_l211_108'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { UNIT, cents, date, integer, isoDate, money, optional, percentOf, textInForce, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

/** The texts in force on `asOf`, by label (those without a version that day left out). */
const cite = (asOf: string, ...texts: [string, Versioned<string>][]): TextSource[] => texts.flatMap(([label, m]) => textSource(label, m, asOf) ?? [])

/** Who bears the duties between the parties (CGI 1712). */
export type DutyBearer = 'new-owner' | 'party-benefiting' | 'as-stipulated'

function bearer(asOf: string, transfer: boolean, stipulated: boolean): DutyBearer {
  const d = Cgi_1712.chargeDesDroits({ dateAppreciationIn: date(asOf), translationIn: transfer, stipulationContraireIn: stipulated }).debiteur.tag
  return d === 'NouveauxPossesseurs' ? 'new-owner' : d === 'SelonLesStipulationsDeLActe' ? 'as-stipulated' : 'party-benefiting'
}

/** The filing that makes the duty due: the act registered, or a declaration when there is none. */
export interface RegistrationFiling {
  required: boolean
  /** Last day: one month from the date. */
  deadline: string
  by: 'act' | 'declaration'
  /** The DGFiP form of the declaration (2759 for shares, 2672 for a fonds de commerce), null for an act or without one. Not in the CGI: BOFiP and the forms. */
  form: string | null
}

// ---------------------------------------------------------------- transfer of shares

export type TransferredShares = { kind: 'shares'; listed?: boolean } | { kind: 'parts'; transferred: number; total: number } | { kind: 'real-estate-company' }

/** The cases where the duty is not levied (726, II). */
export type ShareTransferCase = 'taxable' | 'repo' | 'buyback-for-savings-plan-or-increase' | 'safeguard-or-receivership' | 'same-group' | 'financial-transactions-tax'

const CASE: Record<ShareTransferCase, keyof typeof Cgi_726.Cas> = {
  taxable: 'CessionTaxable',
  repo: 'Pension',
  'buyback-for-savings-plan-or-increase': 'RachatPlanEpargneOuAugmentation',
  'safeguard-or-receivership': 'SauvegardeOuRedressement',
  'same-group': 'MemeGroupe',
  'financial-transactions-tax': 'TaxeTransactionsFinancieres',
}

export interface ShareTransferDuty {
  ratePercent: number
  baseCents: number
  /** Allowance of 23 000 € prorated to the parts transferred (726, I, 1° bis). */
  allowanceCents: number
  taxableBaseCents: number
  /** False in a case of 726, II where the duty is not levied. */
  levied: boolean
  /** The duty rounded to the euro (CGI 675). */
  dutyCents: number
  /** What is paid: at least 25 € when the duty is levied (CGI 674). */
  amountDueCents: number
  filing: RegistrationFiling
  borneBy: DutyBearer
  sources: TextSource[]
}

/** The duty on a transfer of shares (CGI 726) and its registration (635) or declaration (639, form 2759). */
export function shareTransferDutyOf(input: { asOf: string; shares: TransferredShares; case?: ShareTransferCase; priceCents: number; chargesCents?: number; estimateCents?: number; byAct: boolean; stipulatedBearer?: boolean }): ShareTransferDuty | null {
  const { asOf } = input
  if (!textInForce(Cgi_726, asOf)) return null
  const d = date(asOf)
  const s = input.shares
  if (s.kind === 'parts' && s.transferred > s.total) throw new RangeError('transferred parts cannot exceed the total')
  const droits = s.kind === 'shares' ? Cgi_726.Droits.Actions(UNIT) : s.kind === 'parts' ? Cgi_726.Droits.Parts({ partsCedees: integer(s.transferred, 'transferred'), partsTotales: integer(s.total, 'total') }) : Cgi_726.Droits.PreponderanceImmobiliere(UNIT)
  const r = Cgi_726.droitDeCession({ dateAppreciationIn: d, droitsIn: droits, casIn: Cgi_726.Cas[CASE[input.case ?? 'taxable']](UNIT), prixIn: money(input.priceCents, 'priceCents'), chargesIn: money(input.chargesCents ?? 0, 'chargesCents'), estimationIn: money(input.estimateCents ?? 0, 'estimateCents') })
  let filing: RegistrationFiling
  let filingSource: TextSource[]
  if (input.byAct) {
    const a = Cgi_635.enregistrement({ dateAppreciationIn: d, acteIn: s.kind === 'real-estate-company' ? Cgi_635.Acte.CessionPreponderanceImmobiliere(UNIT) : Cgi_635.Acte.CessionDeDroitsSociaux(UNIT) })
    filing = { required: a.obligatoire, deadline: isoDate(a.dateLimite), by: 'act', form: null }
    filingSource = cite(asOf, ['CGI, art. 635', Cgi_635])
  } else {
    const n = Cgi_639.declarationDeCession({ dateAppreciationIn: d, droitsIn: s.kind === 'shares' ? Cgi_639.DroitsCedes.Actions(s.listed ?? false) : s.kind === 'parts' ? Cgi_639.DroitsCedes.PartsSociales(UNIT) : Cgi_639.DroitsCedes.PreponderanceImmobiliere(UNIT) })
    filing = { required: n.declarationDue, deadline: isoDate(n.dateLimite), by: 'declaration', form: n.declarationDue ? '2759' : null }
    filingSource = cite(asOf, ['CGI, art. 639', Cgi_639])
  }
  return {
    ratePercent: percentOf(r.taux),
    baseCents: cents(r.assiette),
    allowanceCents: cents(r.abattement),
    taxableBaseCents: cents(r.assietteTaxable),
    levied: r.droitPercu,
    dutyCents: cents(r.droit),
    amountDueCents: cents(r.montantPercu),
    filing,
    borneBy: bearer(asOf, true, input.stipulatedBearer ?? false),
    sources: [...cite(asOf, ['CGI, art. 726', Cgi_726], ['CGI, art. 675', Cgi_675], ['CGI, art. 674', Cgi_674]), ...filingSource, ...cite(asOf, ['CGI, art. 1712', Cgi_1712], ['CGI, art. 1705', Cgi_1705])],
  }
}

/** Who pays the duties of an act to the administration (CGI 1705): the notary for a notarial act, the parties for an act under private signature or passed abroad. */
export function registrationDutyPayerOf(asOf: string, form: 'notarial' | 'private' | 'foreign'): { payer: 'notary' | 'parties'; sources: TextSource[] } | null {
  if (!textInForce(Cgi_1705, asOf)) return null
  const forme = { notarial: Cgi_1705.FormeDeLActe.ActeNotarie, private: Cgi_1705.FormeDeLActe.SousSignaturePrivee, foreign: Cgi_1705.FormeDeLActe.PasseALEtranger }[form]
  const r = Cgi_1705.paiement({ dateAppreciationIn: date(asOf), formeIn: forme(UNIT) })
  return { payer: r.payeur.tag === 'Notaire' ? 'notary' : 'parties', sources: cite(asOf, ['CGI, art. 1705', Cgi_1705]) }
}

// ---------------------------------------------------------------- corporate acts

export type CorporateAct =
  | 'formation'
  | 'transformation'
  | 'capital-increase-cash'
  | 'capital-increase-reserves'
  | 'capital-increase-variable-capital'
  | 'capital-increase-in-kind'
  | 'capital-reduction'
  | 'capital-reduction-own-shares'
  | 'merger'
  | 'extension'
  | 'dissolution'
  | 'dissolution-with-transfer'

/** A contribution of CGI 809 (by a person not at IS to an IS company). */
export interface Article809Contribution {
  object: 'business' | 'building-with-activity' | 'building' | 'other'
  /** The contributor undertakes to keep the shares received three years (810, III). */
  threeYearHolding: boolean
  /** A building within the scope of VAT (810, IV). */
  vatBuilding?: boolean
}

/** The duty of the act: free registration, a proportional rate, the scale of CGI 719, or not written here. */
export type CorporateActDuty = { kind: 'free' } | { kind: 'rate'; ratePercent: number } | { kind: 'business-scale' } | { kind: 'not-covered' }

/**
 * The registration of a corporate act: within one month by an act (CGI 635, 1, 5°) or a declaration without one
 * (638 A), and its duty (810, 811, 812, 814 C, 816).
 */
export function corporateActRegistrationOf(input: { asOf: string; act: CorporateAct; byAct: boolean; allParticipantsAtIS?: boolean; article809?: Article809Contribution; allotmentToOtherPartner?: boolean }): { filing: RegistrationFiling; duty: CorporateActDuty; sources: TextSource[] } | null {
  const { asOf, act } = input
  const c = input.article809
  const objet = { business: 'FondsDeCommerce', 'building-with-activity': 'ImmeubleAvecActivite', building: 'ImmeubleIsole', other: 'AutreBien' } as const
  const r = Cgi_635.acteDeSociete({
    dateAppreciationIn: date(asOf),
    acteIn: Cgi_635.ActeDUneSociete[ACT[act]](UNIT),
    parActeIn: input.byAct,
    apportArticle809In: c != null,
    objetDeLApportIn: Cgi_810.ObjetDeLApport[c ? objet[c.object] : 'AutreBien'](UNIT),
    engagementConservationTroisAnsIn: c?.threeYearHolding ?? false,
    immeubleSoumisTvaIn: c?.vatBuilding ?? false,
    attributionAUnAutreAssocieIn: input.allotmentToOtherPartner ?? false,
    participantsTousPassiblesIsIn: input.allParticipantsAtIS ?? false,
  })
  if (!r.applicable) return null
  const deadline = optional(r.dateLimite)
  const filing: RegistrationFiling = { required: r.formaliteDue, deadline: deadline ? isoDate(deadline) : asOf, by: r.parDeclaration ? 'declaration' : 'act', form: null }
  const sources: TextSource[] = r.parDeclaration ? cite(asOf, ['CGI, art. 638 A', Cgi_638_a]) : cite(asOf, ['CGI, art. 635', Cgi_635])
  const article = DUTY_ARTICLE[r.articleDuDroit.tag]
  if (article) sources.push(...cite(asOf, article))
  const v = r.droit
  const duty: CorporateActDuty = v.tag === 'EnregistrementGratuit' ? { kind: 'free' } : v.tag === 'TarifDeLArticle719' ? { kind: 'business-scale' } : v.tag === 'TauxProportionnel' ? { kind: 'rate', ratePercent: percentOf(v.value) } : { kind: 'not-covered' }
  return { filing, duty, sources }
}

const ACT: Record<CorporateAct, keyof typeof Cgi_635.ActeDUneSociete> = {
  formation: 'Formation',
  transformation: 'TransformationDeLaSociete',
  'capital-increase-cash': 'AugmentationEnNumeraire',
  'capital-increase-reserves': 'AugmentationParIncorporation',
  'capital-increase-variable-capital': 'AugmentationDuCapitalVariable',
  'capital-increase-in-kind': 'AugmentationEnNature',
  'capital-reduction': 'ReductionDeCapital',
  'capital-reduction-own-shares': 'ReductionParRachatDeTitres',
  merger: 'Fusion',
  extension: 'Prorogation',
  dissolution: 'Dissolution',
  'dissolution-with-transfer': 'DissolutionAvecTransmission',
}

/** The citation of the article that sets the duty (Cgi_635.acteDeSociete, articleDuDroit). */
const DUTY_ARTICLE: Record<Cgi_635.ActeDeSociete['articleDuDroit']['tag'], [string, Versioned<string>] | null> = {
  AucunArticle: null,
  Article810: ['CGI, art. 810', Cgi_810],
  Article811: ['CGI, art. 811', Cgi_811],
  Article812: ['CGI, art. 812', Cgi_812],
  Article814C: ['CGI, art. 814 C', Cgi_814_c],
  Article816: ['CGI, art. 816', Cgi_816],
}

// ---------------------------------------------------------------- purchase of a fonds de commerce

export type BusinessZone = 'zfu' | 'zrr' | 'frr'

export interface BusinessPurchaseDuty {
  /** 0 % (2 % reduced) of 722 bis applies. */
  reducedRate: boolean
  stateDutyCents: number
  departmentalTaxCents: number
  communalTaxCents: number
  totalCents: number
  /** At least 25 € (674). */
  amountDueCents: number
  filing: RegistrationFiling
  borneBy: DutyBearer
  sources: TextSource[]
}

/**
 * The duties on the purchase of a fonds de commerce: the state duty of CGI 719 (reduced in a zone of 722 bis), the
 * departmental tax of 1595 and the communal tax of 1584 or 1595 bis, 25 € at least (674); registered within one
 * month (635) or declared without act (638, form 2672); borne by the buyer (1712).
 */
export function businessPurchaseDutyOf(input: { asOf: string; taxableValueCents: number; communeOver5000: boolean; byAct: boolean; zone?: BusinessZone | null; fiveYearUndertaking?: boolean; deMinimisRespected?: boolean; stipulatedBearer?: boolean }): BusinessPurchaseDuty | null {
  const { asOf } = input
  const d = date(asOf)
  const zone = { zfu: 'ZoneFrancheUrbaine', zrr: 'ZoneRevitalisationRurale', frr: 'ZoneFranceRuralitesRevitalisation' } as const
  const r = Cgi_719.droitsDeLaMutation({
    dateAppreciationIn: d,
    valeurTaxableIn: money(input.taxableValueCents, 'taxableValueCents'),
    communeDePlusDe5000HabitantsIn: input.communeOver5000,
    zoneIn: Cgi_722_bis.Zone[input.zone ? zone[input.zone] : 'AutreZone'](UNIT),
    engagementCinqAnsIn: input.fiveYearUndertaking ?? false,
    deMinimisRespecteIn: input.deMinimisRespected ?? false,
  })
  if (!r.applicable) return null
  const sources: TextSource[] = cite(asOf, ['CGI, art. 719', Cgi_719])
  if (input.zone) sources.push(...cite(asOf, ['CGI, art. 722 bis', Cgi_722_bis]))
  sources.push(...cite(asOf, ['CGI, art. 1595', Cgi_1595], input.communeOver5000 ? ['CGI, art. 1584', Cgi_1584] : ['CGI, art. 1595 bis', Cgi_1595_bis], ['CGI, art. 675', Cgi_675], ['CGI, art. 674', Cgi_674]))
  let filing: RegistrationFiling
  if (input.byAct) {
    const a = Cgi_635.enregistrement({ dateAppreciationIn: d, acteIn: Cgi_635.Acte.FondsDeCommerce(UNIT) })
    filing = { required: a.obligatoire, deadline: isoDate(a.dateLimite), by: 'act', form: null }
    sources.push(...cite(asOf, ['CGI, art. 635', Cgi_635]))
  } else {
    const n = Cgi_638.declarationDeMutation({ dateAppreciationIn: d, mutationIn: Cgi_638.Mutation.FondsDeCommerce(UNIT) })
    filing = { required: n.declarationDue, deadline: isoDate(n.dateLimite), by: 'declaration', form: '2672' }
    sources.push(...cite(asOf, ['CGI, art. 638', Cgi_638]))
  }
  sources.push(...cite(asOf, ['CGI, art. 1712', Cgi_1712]))
  return { reducedRate: r.tauxReduit, stateDutyCents: cents(r.droitDeLEtat), departmentalTaxCents: cents(r.taxeDepartementale), communalTaxCents: cents(r.taxeCommunale), totalCents: cents(r.total), amountDueCents: cents(r.montantPercu), filing, borneBy: bearer(asOf, true, input.stipulatedBearer ?? false), sources }
}

// ---------------------------------------------------------------- VAT on a sale or cessation

/** The declaration of cessation (CGI 286, I, 1°) and the last VAT return within thirty days, sixty at the simplified regime (CGI 287, 4). */
export function vatCessationLaw(asOf: string, simplifiedRegime: boolean): { cessationDeclarationRequired: boolean; returnDays: number; returnDeadline: string; sources: TextSource[] } | null {
  if (!textInForce(Cgi_287, asOf)) return null
  const d = date(asOf)
  const r = Cgi_287.declarationDeCessation({ dateAppreciationIn: d, regimeSimplifieIn: simplifiedRegime })
  const declaration = textInForce(Cgi_286, asOf) ? Cgi_286.declarationDExistence({ dateAppreciationIn: d, commencementDesOperationsIn: d }).declarationDeCessation : false
  return { cessationDeclarationRequired: declaration, returnDays: Number(r.delaiJours), returnDeadline: isoDate(r.dateLimite), sources: cite(asOf, ['CGI, art. 287, 4', Cgi_287], ['CGI, art. 286, I, 1°', Cgi_286]) }
}

/**
 * The transfer of a universality of goods: no VAT supply, and the beneficiary takes over the regularisations.
 * `continuesActivity` and `sufficientForAutonomousActivity` are the two conditions of CIBS L211-107.
 */
export function vatBusinessTransferOf(input: { asOf: string; continuesActivity: boolean; sufficientForAutonomousActivity: boolean; betweenTaxablePersons: boolean }): { noSupply: boolean; beneficiaryContinues: boolean; sources: TextSource[] } | null {
  const { asOf } = input
  const r = Ordonnance_2025_1247_49.transmissionUniversalite({ dateAppreciationIn: date(asOf), poursuiteActiviteIn: input.continuesActivity, ensembleSuffisantIn: input.sufficientForAutonomousActivity, entreRedevablesIn: input.betweenTaxablePersons })
  if (r.code.tag === 'AucunCode') return null
  const sources = r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? cite(asOf, ['CIBS, art. L211-108', Cibs_l211_108], ['CIBS, art. L211-107', Cibs_l211_107]) : cite(asOf, ['CGI, art. 257 bis', Cgi_257_bis])
  return { noSupply: r.aucuneLivraison, beneficiaryContinues: r.beneficiaireContinue, sources }
}
