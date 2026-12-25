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

import * as Cgi257Bis from '@kledg/law/Cgi_257_bis'
import * as Cgi286 from '@kledg/law/Cgi_286'
import * as Cgi287 from '@kledg/law/Cgi_287'
import * as Cgi635 from '@kledg/law/Cgi_635'
import * as Cgi638 from '@kledg/law/Cgi_638'
import * as Cgi638A from '@kledg/law/Cgi_638_a'
import * as Cgi639 from '@kledg/law/Cgi_639'
import * as Cgi674 from '@kledg/law/Cgi_674'
import * as Cgi675 from '@kledg/law/Cgi_675'
import * as Cgi719 from '@kledg/law/Cgi_719'
import * as Cgi722Bis from '@kledg/law/Cgi_722_bis'
import * as Cgi726 from '@kledg/law/Cgi_726'
import * as Cgi810 from '@kledg/law/Cgi_810'
import * as Cgi811 from '@kledg/law/Cgi_811'
import * as Cgi812 from '@kledg/law/Cgi_812'
import * as Cgi814C from '@kledg/law/Cgi_814_c'
import * as Cgi816 from '@kledg/law/Cgi_816'
import * as Cgi1584 from '@kledg/law/Cgi_1584'
import * as Cgi1595 from '@kledg/law/Cgi_1595'
import * as Cgi1595Bis from '@kledg/law/Cgi_1595_bis'
import * as Cgi1705 from '@kledg/law/Cgi_1705'
import * as Cgi1712 from '@kledg/law/Cgi_1712'
import * as CibsL211107 from '@kledg/law/Cibs_l211_107'
import * as CibsL211108 from '@kledg/law/Cibs_l211_108'
import { UNIT, cents, date, integer, isoDate, money, percentOf, textInForce, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

/** The texts in force on `asOf`, by label (those without a version that day left out). */
const cite = (asOf: string, ...texts: [string, Versioned<string>][]): TextSource[] => texts.flatMap(([label, m]) => textSource(label, m, asOf) ?? [])

/** Who bears the duties between the parties (CGI 1712). */
export type DutyBearer = 'new-owner' | 'party-benefiting' | 'as-stipulated'

function bearer(asOf: string, transfer: boolean, stipulated: boolean): DutyBearer {
  const d = Cgi1712.chargeDesDroits({ dateAppreciationIn: date(asOf), translationIn: transfer, stipulationContraireIn: stipulated }).debiteur.tag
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

const CASE: Record<ShareTransferCase, keyof typeof Cgi726.Cas> = {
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
  if (!textInForce(Cgi726, asOf)) return null
  const d = date(asOf)
  const s = input.shares
  if (s.kind === 'parts' && s.transferred > s.total) throw new RangeError('transferred parts cannot exceed the total')
  const droits = s.kind === 'shares' ? Cgi726.Droits.Actions(UNIT) : s.kind === 'parts' ? Cgi726.Droits.Parts({ partsCedees: integer(s.transferred, 'transferred'), partsTotales: integer(s.total, 'total') }) : Cgi726.Droits.PreponderanceImmobiliere(UNIT)
  const r = Cgi726.droitDeCession({ dateAppreciationIn: d, droitsIn: droits, casIn: Cgi726.Cas[CASE[input.case ?? 'taxable']](UNIT), prixIn: money(input.priceCents, 'priceCents'), chargesIn: money(input.chargesCents ?? 0, 'chargesCents'), estimationIn: money(input.estimateCents ?? 0, 'estimateCents') })
  let filing: RegistrationFiling
  let filingSource: TextSource[]
  if (input.byAct) {
    const a = Cgi635.enregistrement({ dateAppreciationIn: d, acteIn: s.kind === 'real-estate-company' ? Cgi635.Acte.CessionPreponderanceImmobiliere(UNIT) : Cgi635.Acte.CessionDeDroitsSociaux(UNIT) })
    filing = { required: a.obligatoire, deadline: isoDate(a.dateLimite), by: 'act', form: null }
    filingSource = cite(asOf, ['CGI, art. 635', Cgi635])
  } else {
    const n = Cgi639.declarationDeCession({ dateAppreciationIn: d, droitsIn: s.kind === 'shares' ? Cgi639.DroitsCedes.Actions(s.listed ?? false) : s.kind === 'parts' ? Cgi639.DroitsCedes.PartsSociales(UNIT) : Cgi639.DroitsCedes.PreponderanceImmobiliere(UNIT) })
    filing = { required: n.declarationDue, deadline: isoDate(n.dateLimite), by: 'declaration', form: n.declarationDue ? '2759' : null }
    filingSource = cite(asOf, ['CGI, art. 639', Cgi639])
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
    sources: [...cite(asOf, ['CGI, art. 726', Cgi726], ['CGI, art. 675', Cgi675], ['CGI, art. 674', Cgi674]), ...filingSource, ...cite(asOf, ['CGI, art. 1712', Cgi1712], ['CGI, art. 1705', Cgi1705])],
  }
}

/** Who pays the duties of an act to the administration (CGI 1705): the notary for a notarial act, the parties for an act under private signature or passed abroad. */
export function registrationDutyPayerOf(asOf: string, form: 'notarial' | 'private' | 'foreign'): { payer: 'notary' | 'parties'; sources: TextSource[] } | null {
  if (!textInForce(Cgi1705, asOf)) return null
  const forme = { notarial: Cgi1705.FormeDeLActe.ActeNotarie, private: Cgi1705.FormeDeLActe.SousSignaturePrivee, foreign: Cgi1705.FormeDeLActe.PasseALEtranger }[form]
  const r = Cgi1705.paiement({ dateAppreciationIn: date(asOf), formeIn: forme(UNIT) })
  return { payer: r.payeur.tag === 'Notaire' ? 'notary' : 'parties', sources: cite(asOf, ['CGI, art. 1705', Cgi1705]) }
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
  if (!textInForce(Cgi635, asOf)) return null
  const d = date(asOf)
  // LAW-IN-KLEDG: which article of CGI 810 to 816 sets the duty of each act, and the act of 635 or the operation of 638 A it is
  const mode = act === 'capital-increase-cash' ? 'Numeraire' : act === 'capital-increase-reserves' ? 'Incorporation' : act === 'capital-increase-variable-capital' ? 'CapitalVariable' : 'AutreAugmentation'
  const increase = act.startsWith('capital-increase')
  const sources: TextSource[] = []
  let filing: RegistrationFiling
  if (input.byAct) {
    const acte = act === 'transformation' ? Cgi635.Acte.Transformation(UNIT) : increase ? Cgi635.Acte.AugmentationDeCapital(Cgi635.ModeAugmentation[mode](UNIT)) : Cgi635.Acte.AutreActe(UNIT)
    const r = Cgi635.enregistrement({ dateAppreciationIn: d, acteIn: acte })
    filing = { required: r.obligatoire, deadline: isoDate(r.dateLimite), by: 'act', form: null }
    sources.push(...cite(asOf, ['CGI, art. 635', Cgi635]))
  } else {
    const op = act === 'formation' ? Cgi638A.Operation.Formation(UNIT) : act === 'transformation' ? Cgi638A.Operation.Transformation(UNIT) : increase ? Cgi638A.Operation.AugmentationDeCapital(Cgi638A.ModeAugmentation[mode](UNIT)) : null
    if (op) {
      const r = Cgi638A.declarationDOperation({ dateAppreciationIn: d, operationIn: op })
      filing = { required: r.declarationDue, deadline: isoDate(r.dateLimite), by: 'declaration', form: null }
    } else filing = { required: false, deadline: asOf, by: 'declaration', form: null }
    sources.push(...cite(asOf, ['CGI, art. 638 A', Cgi638A]))
  }
  let duty: CorporateActDuty = { kind: 'not-covered' }
  if (act === 'formation' || act === 'capital-increase-in-kind' || act === 'capital-increase-cash') {
    const c = input.article809
    const objet = { business: 'FondsDeCommerce', 'building-with-activity': 'ImmeubleAvecActivite', building: 'ImmeubleIsole', other: 'AutreBien' } as const
    const r = Cgi810.apport({ dateAppreciationIn: d, objetIn: Cgi810.ObjetDeLApport[c ? objet[c.object] : 'AutreBien'](UNIT), apportArticle809In: c != null, engagementConservationTroisAnsIn: c?.threeYearHolding ?? false, immeubleSoumisTvaIn: c?.vatBuilding ?? false })
    if (r.applicable) {
      duty = r.regime.tag === 'Gratuit' ? { kind: 'free' } : r.regime.tag === 'TarifArticle719' ? { kind: 'business-scale' } : { kind: 'rate', ratePercent: percentOf(r.regime.value) }
      sources.push(...cite(asOf, ['CGI, art. 810', Cgi810]))
    }
  } else if (act === 'capital-increase-reserves') {
    if (Cgi812.enregistrementGratuit({ dateAppreciationIn: d, parIncorporationIn: true }).applicable) {
      duty = { kind: 'free' }
      sources.push(...cite(asOf, ['CGI, art. 812', Cgi812]))
    }
  } else if (act === 'capital-reduction' || act === 'capital-reduction-own-shares') {
    const r = Cgi814C.enregistrementGratuit({ dateAppreciationIn: d, reserveArticle810In: input.allotmentToOtherPartner ?? false, reductionIn: (act === 'capital-reduction' ? Cgi814C.Reduction.AnnulationOuReductionDuNominal : Cgi814C.Reduction.RachatDeSesPropresTitres)(UNIT) })
    if (r.applicable) {
      duty = r.gratuit ? { kind: 'free' } : { kind: 'not-covered' }
      sources.push(...cite(asOf, ['CGI, art. 814 C', Cgi814C]))
    }
  } else if (act === 'merger') {
    const r = Cgi816.enregistrementGratuit({ dateAppreciationIn: d, participantsTousPassiblesIsIn: input.allParticipantsAtIS ?? false })
    if (r.applicable) {
      duty = r.gratuit ? { kind: 'free' } : { kind: 'not-covered' }
      sources.push(...cite(asOf, ['CGI, art. 816', Cgi816]))
    }
  } else if (act === 'extension' || act === 'dissolution' || act === 'dissolution-with-transfer') {
    const a = act === 'extension' ? Cgi811.Acte.ProrogationPureEtSimple : act === 'dissolution' ? Cgi811.Acte.DissolutionSansTransmission : Cgi811.Acte.DissolutionAvecTransmission
    const r = Cgi811.enregistrementGratuit({ dateAppreciationIn: d, acteIn: a(UNIT) })
    if (r.applicable) {
      duty = r.gratuit ? { kind: 'free' } : { kind: 'not-covered' }
      sources.push(...cite(asOf, ['CGI, art. 811', Cgi811]))
    }
  }
  return { filing, duty, sources }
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
  if (!textInForce(Cgi719, asOf) || !textInForce(Cgi1584, asOf)) return null
  const d = date(asOf)
  // LAW-IN-KLEDG: the state duty of CGI 719 with the additional taxes of 1595 and 1584 (or 1595 bis) and the minimum of 674, each a module
  const value = money(input.taxableValueCents, 'taxableValueCents')
  const sources: TextSource[] = cite(asOf, ['CGI, art. 719', Cgi719])
  let reducedRate = false
  if (input.zone) {
    const zone = { zfu: 'ZoneFrancheUrbaine', zrr: 'ZoneRevitalisationRurale', frr: 'ZoneFranceRuralitesRevitalisation' } as const
    reducedRate = Cgi722Bis.tauxReduit({ dateAppreciationIn: d, zoneIn: Cgi722Bis.Zone[zone[input.zone]](UNIT), engagementCinqAnsIn: input.fiveYearUndertaking ?? false, deMinimisRespecteIn: input.deMinimisRespected ?? false }).reduction
    sources.push(...cite(asOf, ['CGI, art. 722 bis', Cgi722Bis]))
  }
  const state = cents(Cgi719.droitDeMutation({ dateAppreciationIn: d, valeurTaxableIn: value, tauxReduit722BisIn: reducedRate }).droit)
  const departmental = cents(Cgi1595.taxeAdditionnelle({ dateAppreciationIn: d, mutationIn: Cgi1595.Mutation.FondsDeCommerce(UNIT), valeurTaxableIn: value }).taxe)
  const communal = input.communeOver5000
    ? cents(Cgi1584.taxeAdditionnelle({ dateAppreciationIn: d, mutationIn: Cgi1584.Mutation.FondsDeCommerce(UNIT), valeurTaxableIn: value, communeDePlusDe5000HabitantsIn: true }).taxe)
    : cents(Cgi1595Bis.taxeAdditionnelle({ dateAppreciationIn: d, mutationIn: Cgi1595Bis.Mutation.FondsDeCommerce(UNIT), valeurTaxableIn: value, communeDePlusDe5000HabitantsIn: false }).taxe)
  sources.push(...cite(asOf, ['CGI, art. 1595', Cgi1595], input.communeOver5000 ? ['CGI, art. 1584', Cgi1584] : ['CGI, art. 1595 bis', Cgi1595Bis], ['CGI, art. 675', Cgi675], ['CGI, art. 674', Cgi674]))
  const total = state + departmental + communal
  const due = cents(Cgi674.minimumDePerception({ dateAppreciationIn: d, droitsProportionnelsIn: money(total), tarifProportionnelIn: true }).montantPercu)
  let filing: RegistrationFiling
  if (input.byAct) {
    const a = Cgi635.enregistrement({ dateAppreciationIn: d, acteIn: Cgi635.Acte.FondsDeCommerce(UNIT) })
    filing = { required: a.obligatoire, deadline: isoDate(a.dateLimite), by: 'act', form: null }
    sources.push(...cite(asOf, ['CGI, art. 635', Cgi635]))
  } else {
    const n = Cgi638.declarationDeMutation({ dateAppreciationIn: d, mutationIn: Cgi638.Mutation.FondsDeCommerce(UNIT) })
    filing = { required: n.declarationDue, deadline: isoDate(n.dateLimite), by: 'declaration', form: '2672' }
    sources.push(...cite(asOf, ['CGI, art. 638', Cgi638]))
  }
  sources.push(...cite(asOf, ['CGI, art. 1712', Cgi1712]))
  return { reducedRate, stateDutyCents: state, departmentalTaxCents: departmental, communalTaxCents: communal, totalCents: total, amountDueCents: due, filing, borneBy: bearer(asOf, true, input.stipulatedBearer ?? false), sources }
}

// ---------------------------------------------------------------- VAT on a sale or cessation

/** The declaration of cessation (CGI 286, I, 1°) and the last VAT return within thirty days, sixty at the simplified regime (CGI 287, 4). */
export function vatCessationLaw(asOf: string, simplifiedRegime: boolean): { cessationDeclarationRequired: boolean; returnDays: number; returnDeadline: string; sources: TextSource[] } | null {
  if (!textInForce(Cgi287, asOf)) return null
  const d = date(asOf)
  const r = Cgi287.declarationDeCessation({ dateAppreciationIn: d, regimeSimplifieIn: simplifiedRegime })
  const declaration = textInForce(Cgi286, asOf) ? Cgi286.declarationDExistence({ dateAppreciationIn: d, commencementDesOperationsIn: d }).declarationDeCessation : false
  return { cessationDeclarationRequired: declaration, returnDays: Number(r.delaiJours), returnDeadline: isoDate(r.dateLimite), sources: cite(asOf, ['CGI, art. 287, 4', Cgi287], ['CGI, art. 286, I, 1°', Cgi286]) }
}

/**
 * The transfer of a universality of goods: no VAT supply, and the beneficiary takes over the regularisations.
 * `continuesActivity` and `sufficientForAutonomousActivity` are the two conditions of CIBS L211-107.
 */
export function vatBusinessTransferOf(input: { asOf: string; continuesActivity: boolean; sufficientForAutonomousActivity: boolean; betweenTaxablePersons: boolean }): { noSupply: boolean; beneficiaryContinues: boolean; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  // LAW-IN-KLEDG: CGI art. 257 bis until 2026, CIBS art. L211-107 and L211-108 from 2027
  if (textInForce(CibsL211108, asOf)) {
    const r = CibsL211108.transmissionActivite({ dateAppreciationIn: d, poursuiteActiviteIn: input.continuesActivity, ensembleSuffisantIn: input.sufficientForAutonomousActivity })
    return { noSupply: r.operationsReputeesNonIntervenues, beneficiaryContinues: r.beneficiaireContinueLAuteur, sources: cite(asOf, ['CIBS, art. L211-108', CibsL211108], ['CIBS, art. L211-107', CibsL211107]) }
  }
  if (!textInForce(Cgi257Bis, asOf)) return null
  const r = Cgi257Bis.transmissionUniversalite({ dateAppreciationIn: d, universaliteIn: input.continuesActivity && input.sufficientForAutonomousActivity, entreRedevablesIn: input.betweenTaxablePersons })
  return { noSupply: r.aucuneLivraison, beneficiaryContinues: r.beneficiaireContinueLeCedant, sources: cite(asOf, ['CGI, art. 257 bis', Cgi257Bis]) }
}
