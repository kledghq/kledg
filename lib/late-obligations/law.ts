/**
 * The one door of lib/late-obligations to @kledg/law: every rate, amount,
 * stage, day count and deadline of the risk of a late obligation comes from
 * a rule of @kledg/law called here: the compiled Catala modules of the
 * texts (Cgi_1727, Lpf_l169...), and for company law and the fines of the
 * other domains, the functions of the package that still answer them.
 * Kledg writes none of these rules: this file converts the values (cents,
 * days) and says which text answered.
 *
 * Each function answers a LawResult: the value with the sources of the
 * version that gave it (its page on Légifrance, from the module's versions),
 * or `available: false` with reason `no-rule` when the library holds no
 * rule for the case asked (a day before its first version, a tax the article
 * does not cover, such as the CVAE for LPF L66, or a CFE payment whose roll
 * or instalment is not given). The page and the MCP tool show that as "Kledg
 * ne calcule pas ce cas", with the article, never a figure.
 *
 * Amounts in cents, days as yyyy-mm-dd, rates as basis points (`Bp`) or
 * percents (`Percent`). Pure and client-safe.
 */

import { socialSecurityCeiling } from '@kledg/law'
import type { Dated, LawSource } from '@kledg/law'
import * as Cgi1727 from '@kledg/law/Cgi_1727'
import * as Cgi1728 from '@kledg/law/Cgi_1728'
import * as Cgi1729 from '@kledg/law/Cgi_1729'
import * as Cgi1729b from '@kledg/law/Cgi_1729_b'
import * as Cgi1731 from '@kledg/law/Cgi_1731'
import * as Cgi1736 from '@kledg/law/Cgi_1736'
import * as Cgi1731b from '@kledg/law/Cgi_1731_b'
import * as Cgi1741 from '@kledg/law/Cgi_1741'
import * as Cgi1763 from '@kledg/law/Cgi_1763'
import * as CibsL1801 from '@kledg/law/Cibs_l180_1'
import * as LpfL62 from '@kledg/law/Lpf_l62'
import * as LpfL66 from '@kledg/law/Lpf_l66'
import * as LpfL67 from '@kledg/law/Lpf_l67'
import * as LpfL68 from '@kledg/law/Lpf_l68'
import * as LpfL169 from '@kledg/law/Lpf_l169'
import * as LpfL169a from '@kledg/law/Lpf_l169_a'
import * as LpfL174 from '@kledg/law/Lpf_l174'
import * as LpfL176 from '@kledg/law/Lpf_l176'
import * as LpfL180 from '@kledg/law/Lpf_l180'
import * as LpfL186 from '@kledg/law/Lpf_l186'
import * as LpfL247 from '@kledg/law/Lpf_l247'
import * as LpfL251 from '@kledg/law/Lpf_l251'
import * as LpfL267 from '@kledg/law/Lpf_l267'
import * as LpfR1961 from '@kledg/law/Lpf_r_196_1'
import * as LpfR1962 from '@kledg/law/Lpf_r_196_2'
import * as CrpaL1231 from '@kledg/law/Relations_entre_le_public_et_l_administration_l123_1'
import * as CssR24312 from '@kledg/law/Securite_sociale_r243_12'
import * as CssR24316 from '@kledg/law/Securite_sociale_r243_16'
import * as CssR24318 from '@kledg/law/Securite_sociale_r243_18'
import * as CssR24320 from '@kledg/law/Securite_sociale_r243_20'
import * as CcomL12351 from '@kledg/law/Ccom_l123_5_1'
import * as CcomR2473 from '@kledg/law/Ccom_r247_3'
import * as Penal13113 from '@kledg/law/Penal_131_13'
import { UNIT, cents, date, decimal, integer, isoDate, money, percentOf, textInForce, type Versioned } from '@kledg/law/valeurs'
import * as Cgi1788A from '@kledg/law/Cgi_1788_a'
import { bpOf } from '@/lib/law/numbers'
import { approvalDeadlineLaw, type ApprovalDeadlineForm } from '@/lib/approval/approval-deadline'

/** The rule exists in @kledg/law but gives nothing for the case asked. */
export interface NoRuleForCase {
  available: false
  reason: 'no-rule'
  /** The rule of @kledg/law, as Kledg names it ("latePaymentSurcharge"). */
  rule: string
  /** The texts of the case, as the notice names them ("CGI, art. 1731 B"). */
  text: string
  asOf: string
}

export interface LawAnswer<T> {
  available: true
  rule: string
  sources: LawSource[]
  value: T
}

export type LawResult<T> = LawAnswer<T> | NoRuleForCase

const noRule = (rule: string, text: string, asOf: string): NoRuleForCase => ({ available: false, reason: 'no-rule', rule, text, asOf })
const answer = <T>(rule: string, sources: LawSource[], value: T): LawAnswer<T> => ({ available: true, rule, sources, value })

/** The article `label` in the version of `module` in force on `day`, with its page on Légifrance; none before its first version. */
function cite<Tag extends string>(label: string, module: Versioned<Tag>, day: string): LawSource[] {
  const url = textInForce(module, day)?.text?.url
  return url ? [{ label, url }] : []
}

/** What a Dated result of the package holds besides its version and sources. */
type Value<D> = Omit<Extract<D, { applicable: true }>, 'applicable' | 'asOf' | 'version' | 'sources'>

function fromDated<D extends Dated<object>>(rule: string, text: string, dated: D): LawResult<Value<D>> {
  if (!dated.applicable) return noRule(rule, text, dated.asOf)
  const { applicable, asOf, version, sources, ...value } = dated as Extract<D, { applicable: true }>
  void applicable
  void asOf
  void version
  return { available: true, rule, sources, value: value as unknown as Value<D> }
}

type In<F extends (input: never) => unknown> = Parameters<F>[0]

function nonNegative(c: number, name: string) {
  if (c < 0) throw new RangeError(`${name} must be zero or more, got ${c}`)
  return money(c, name)
}

function whole(n: number, name: string) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${name} must be a whole number, zero or more, got ${n}`)
  return integer(n, name)
}

/** A Catala rate as basis points (0.20 % is 20). */
const bp = (d: Parameters<typeof percentOf>[0]) => Math.round(percentOf(d) * 100)

/** `d` plus `n` calendar days, yyyy-mm-dd. */
function plusDays(d: string, n: number): string {
  const [y, m, dd] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10)
}

// ---------------------------------------------------------------- tax (CGI, LPF)

/** Where an error is regularised during an audit (LPF L62). */
export type AuditFrame = 'accounts-audit' | 'personal-tax-review' | 'remote-accounts-review' | 'rectification-proposal' | 'administration-request'

const FRAME: Record<AuditFrame, LpfL62.Cadre> = {
  'accounts-audit': LpfL62.Cadre.VerificationDeComptabilite(UNIT),
  'personal-tax-review': LpfL62.Cadre.ExamenDeSituationFiscalePersonnelle(UNIT),
  'remote-accounts-review': LpfL62.Cadre.ExamenDeComptabilite(UNIT),
  'rectification-proposal': LpfL62.Cadre.PropositionDeRectification(UNIT),
  'administration-request': LpfL62.Cadre.DemandeDeLAdministration(UNIT),
}

export interface AuditRegularisation {
  frame: AuditFrame
  /** Day the proposition or the request was received (the 30 days run from it). */
  receivedOn?: string
  /** No proposition de rectification yet (vérification, ESFP). */
  beforeAnyProposal?: boolean
  returnsFiledOnTime: boolean
  /** Day the regularisation is asked for; default asOf. */
  requestedOn?: string
  /** Day the complementary return was filed. */
  complementaryReturnOn: string
  paidInFull: boolean
  /** A payment plan was accepted instead (from 12 August 2018). */
  paymentPlanAccepted?: boolean
}

export interface LateInterestInput {
  asOf: string
  dueDate: string
  paidOn?: string | null
  baseCents: number
  correction?: 'none' | 'spontaneous-return' | 'audit-regularisation'
  /** II 1: the element was flagged by an express mention on the return. */
  expressMention?: boolean
  /** IR or IS, for II 4. */
  incomeOrCorporateTax?: boolean
  /** Manquement délibéré: no II 4 exemption, no 1727 V or L62 reduction. */
  deliberate?: boolean
  shortfallCents?: number
  taxBaseCents?: number
  /** 1727 V: the duties were paid with the corrective return (or a plan accepted). Default true. */
  dutiesPaid?: boolean
  /** 1727 V: filed before the reassessment limit ran out. Default true. */
  beforeLimitationEnds?: boolean
  audit?: AuditRegularisation
}

/**
 * Intérêt de retard (CGI 1727, `Cgi_1727.interetDeRetard`); for a
 * regularisation during an audit, the 30 % reduction of LPF L62
 * (`Lpf_l62.regularisation`) on the interest before reduction. No rule when
 * the count would start before 2018.
 */
export function lateInterest(input: LateInterestInput) {
  const rule = 'lateInterest'
  const text = 'CGI, art. 1727'
  if (!textInForce(Cgi1727, input.asOf)) return noRule(rule, text, input.asOf)
  const asOf = date(input.asOf)
  const correction = input.correction ?? 'none'
  const stop = input.paidOn ?? input.asOf
  const r = Cgi1727.interetDeRetard({
    dateAppreciationIn: asOf,
    dateExigibiliteIn: date(input.dueDate),
    dateArretIn: date(stop),
    montantIn: nonNegative(input.baseCents, 'baseCents'),
    indicationExpresseIn: input.expressMention ?? false,
    impotSurLeRevenuOuLesSocietesIn: input.incomeOrCorporateTax ?? true,
    manquementDelibereIn: input.deliberate ?? false,
    insuffisanceIn: nonNegative(input.shortfallCents ?? 0, 'shortfallCents'),
    baseImpositionIn: nonNegative(input.taxBaseCents ?? 0, 'taxBaseCents'),
    declarationRectificativeSpontaneeIn: correction === 'spontaneous-return',
    avantExpirationDuDroitDeRepriseIn: input.beforeLimitationEnds ?? true,
    droitsPayesOuPlanAccepteIn: input.dutiesPaid ?? true,
  })
  if (r.horsVersions) return noRule(rule, text, input.asOf)
  let reductionPercent = percentOf(r.reduction)
  let interest = r.interet
  let auditApplies: boolean | null = null
  const sources = cite(text, Cgi1727, input.asOf)
  if (correction === 'audit-regularisation') {
    if (!input.audit) throw new RangeError('audit is required with correction audit-regularisation')
    const a = input.audit
    // LAW-IN-KLEDG: the reduction of LPF L62 replaces that of CGI 1727 V on a regularisation in audit (CGI 1727, LPF L62).
    const requested = a.requestedOn ?? input.asOf
    if (!textInForce(LpfL62, requested)) return noRule(rule, text, input.asOf)
    const g = LpfL62.regularisation({
      dateAppreciationIn: date(requested),
      cadreIn: FRAME[a.frame],
      dateReceptionIn: date(a.receivedOn ?? a.requestedOn ?? input.asOf),
      avantToutePropositionIn: a.beforeAnyProposal ?? false,
      declarationsSouscritesDansLesDelaisIn: a.returnsFiledOnTime,
      manquementDelibereIn: input.deliberate ?? false,
      dateDeclarationComplementaireIn: date(a.complementaryReturnOn),
      paiementIntegralIn: a.paidInFull,
      planDeReglementAccepteIn: a.paymentPlanAccepted ?? false,
      interetDeRetardIn: r.interetAvantReduction,
    })
    auditApplies = g.applicable
    interest = g.interetDu
    reductionPercent = g.applicable ? 30 : 0
    sources.push(...cite('LPF, art. L62', LpfL62, requested))
  }
  return answer(rule, sources, {
    monthlyRateBp: bp(r.tauxMensuel),
    months: Number(r.nombreDeMois),
    countFrom: isoDate(r.debutDuDecompte),
    countTo: stop,
    exempt: r.exonere,
    interestBeforeReductionCents: cents(r.interetAvantReduction),
    reductionPercent,
    interestCents: cents(interest),
    auditRegularisationApplies: auditApplies,
  })
}

export type LateFilingStage = 'on-time' | 'late' | 'late-after-notice' | 'hidden-activity'

const STAGE: Record<Cgi1728.Stade['tag'], LateFilingStage> = {
  DansLeDelai: 'on-time',
  DepotTardif: 'late',
  ApresMiseEnDemeure: 'late-after-notice',
  ActiviteOcculte: 'hidden-activity',
}

/** Majoration pour dépôt tardif (CGI 1728, `Cgi_1728.majoration`): its stage, rate, amount and the last day after a mise en demeure. */
export function lateFilingSurcharge(input: { asOf: string; dueDate: string; filedOn?: string | null; formalNoticeReceivedOn?: string | null; dutiesCents: number; hiddenActivity?: boolean }) {
  const rule = 'lateFilingSurcharge'
  const text = 'CGI, art. 1728'
  if (!textInForce(Cgi1728, input.asOf)) return noRule(rule, text, input.asOf)
  const notice = input.formalNoticeReceivedOn ?? null
  const r = Cgi1728.majoration({
    dateAppreciationIn: date(input.asOf),
    dateLimiteIn: date(input.dueDate),
    deposeeIn: input.filedOn != null,
    dateDepotIn: date(input.filedOn ?? input.asOf),
    miseEnDemeureRecueIn: notice != null,
    dateReceptionMiseEnDemeureIn: date(notice ?? input.dueDate),
    activiteOcculteIn: input.hiddenActivity ?? false,
    droitsIn: nonNegative(input.dutiesCents, 'dutiesCents'),
  })
  return answer(rule, cite(text, Cgi1728, input.asOf), {
    stage: STAGE[r.stade.tag],
    ratePercent: percentOf(r.taux),
    surchargeCents: cents(r.majoration),
    noticeDeadline: notice != null ? isoDate(r.dateLimiteMiseEnDemeure) : null,
  })
}

/** The conduct behind an inaccuracy of a return (CGI 1729), as the caller states it. */
export type TaxConduct = 'good-faith' | 'deliberate' | 'abuse-of-law' | 'fraud'

const CONDUCT: Record<TaxConduct, Cgi1729.Comportement> = {
  'good-faith': Cgi1729.Comportement.BonneFoi(UNIT),
  deliberate: Cgi1729.Comportement.ManquementDelibere(UNIT),
  'abuse-of-law': Cgi1729.Comportement.AbusDeDroit(UNIT),
  fraud: Cgi1729.Comportement.ManoeuvresFrauduleuses(UNIT),
}

/** Majoration pour insuffisance (CGI 1729, `Cgi_1729.majoration`), by the conduct the caller states. */
export function inaccuracySurcharge(input: { asOf: string; conduct: TaxConduct; dutiesCents: number; instigatorOrMainBeneficiary?: boolean }) {
  const rule = 'inaccuracySurcharge'
  const text = 'CGI, art. 1729'
  if (!textInForce(Cgi1729, input.asOf)) return noRule(rule, text, input.asOf)
  const r = Cgi1729.majoration({
    dateAppreciationIn: date(input.asOf),
    comportementIn: CONDUCT[input.conduct],
    initiativeOuPrincipalBeneficiaireIn: input.instigatorOrMainBeneficiary ?? true,
    droitsIn: nonNegative(input.dutiesCents, 'dutiesCents'),
  })
  return answer(rule, cite(text, Cgi1729, input.asOf), { ratePercent: percentOf(r.taux), surchargeCents: cents(r.majoration) })
}

/**
 * A tax as the calendar names it, paid without a roll (CGI 1731, 1); 'withholding'
 * is the prélèvement à la source of CGI 1671; 'cfe' takes CGI 1731 B.
 */
export type RecoveredTax = 'is' | 'vat' | 'cvae' | 'cfe' | 'tvs' | 'payroll-tax' | 'vehicle-taxes' | 'withholding' | 'other'

/** The sums of CFE in question, as CGI 1731 B names them (besides `rollCollectionDate` for the sums of a roll). */
export type CfeLateInstalment = { dueSince: string } | { waived: true; paymentsShortByMoreThanTenth: boolean; lawAfterReductionNotice?: boolean }

export interface LatePaymentSurchargeInput {
  asOf: string
  tax: RecoveredTax
  dueDate: string
  paidOn?: string | null
  unpaidCents: number
  /** The late return was filed with the payment of all its duties (1731, 2). */
  lateReturnWithFullPayment?: boolean
  /** 1731, 3: instalments reduced by the company, short by more than a tenth. */
  underpaidInstalments?: boolean
  /** CFE, sums of a roll (1731 B, 1°): day the roll was put into collection. */
  rollCollectionDate?: string
  /** CFE, roll: the tax of the year the roll was put into collection; default true. */
  currentYearTax?: boolean
  /** CFE, roll: the sums were already surcharged as an unpaid instalment (1731 B, 2°). */
  alreadySurchargedAsInstalment?: boolean
  /** CFE: the sums are an instalment (1731 B, 2° and 3°). */
  instalment?: CfeLateInstalment
}

/**
 * Majoration pour paiement tardif (CGI 1731, `Cgi_1731.majoration`). For the
 * CFE, CGI 1731 B (`Cgi_1731_b.majorationCfe`): the 5 % on the sums of a
 * roll unpaid 45 days after `rollCollectionDate`, or on an `instalment`
 * unpaid on the 15th of the month after it became due, with the last day
 * without surcharge (`lastDayWithoutSurcharge`); without either input the
 * library has no rule to apply.
 */
export function latePaymentSurcharge(input: LatePaymentSurchargeInput): LawResult<{ ratePercent: number; surchargeCents: number; lastDayWithoutSurcharge: string | null }> {
  const rule = 'latePaymentSurcharge'
  if (input.tax === 'cfe') {
    const text = 'CGI, art. 1731 B (CFE)'
    const on = input.paidOn ?? input.asOf
    const inst = input.instalment
    if (!textInForce(Cgi1731b, on) || (inst === undefined && input.rollCollectionDate === undefined)) return noRule(rule, text, input.asOf)
    const waived = inst !== undefined && 'waived' in inst ? inst : null
    const r = Cgi1731b.majorationCfe({
      dateAppreciationIn: date(on),
      casIn: inst === undefined ? Cgi1731b.CasCfe.SommesDuRole(UNIT) : waived ? Cgi1731b.CasCfe.AcompteDispense(UNIT) : Cgi1731b.CasCfe.AcompteNonVerse(UNIT),
      dateDeDepartIn: date(inst === undefined ? (input.rollCollectionDate as string) : waived ? on : (inst as { dueSince: string }).dueSince),
      impotDeLAnneeEnCoursIn: input.currentYearTax ?? true,
      montantIn: nonNegative(input.unpaidCents, 'unpaidCents'),
      dejaMajoreesAu2In: input.alreadySurchargedAsInstalment ?? false,
      inexactsDePlusDuDixiemeIn: waived ? waived.paymentsShortByMoreThanTenth : false,
      differenceDueAUneLoiPosterieureIn: waived ? (waived.lawAfterReductionNotice ?? false) : false,
    })
    return answer(rule, [...cite('CGI, art. 1731 B', Cgi1731b, on), ...cite('CGI, art. 1731', Cgi1731, on)], {
      ratePercent: percentOf(r.taux),
      surchargeCents: cents(r.majoration),
      lastDayWithoutSurcharge: waived ? null : isoDate(r.dernierJourSansMajoration),
    })
  }
  const text = 'CGI, art. 1731'
  if (!textInForce(Cgi1731, input.asOf)) return noRule(rule, text, input.asOf)
  const versement = input.underpaidInstalments
    ? Cgi1731.Versement.AcomptesMinores(UNIT)
    : input.tax === 'withholding'
      ? Cgi1731.Versement.VersementDeLArticle1671(UNIT)
      : Cgi1731.Versement.ImpositionAutreQueLArticle1730(UNIT)
  const r = Cgi1731.majoration({
    dateAppreciationIn: date(input.asOf),
    versementIn: versement,
    dateLimiteIn: date(input.dueDate),
    datePaiementIn: date(input.paidOn ?? input.asOf),
    montantIn: nonNegative(input.unpaidCents, 'unpaidCents'),
    depotTardifAvecPaiementIntegralIn: input.lateReturnWithFullPayment ?? false,
    inexactsDePlusDuDixiemeIn: input.underpaidInstalments ?? false,
  })
  return answer(rule, cite(text, Cgi1731, input.asOf), {
    ratePercent: percentOf(r.taux),
    surchargeCents: cents(r.majoration),
    lastDayWithoutSurcharge: input.underpaidInstalments ? null : input.dueDate,
  })
}

/** The return not filed (LPF L66). The vehicle taxes follow the procedures of the taxes on turnover (CIBS L180-1). */
export type OfficialAssessmentReturn = 'is' | 'income-tax' | 'vat' | 'registration' | 'payroll-tax' | 'development-tax' | 'cvae' | 'cfe' | 'withholding' | 'vehicle-taxes'

const RETURN_KIND: Partial<Record<OfficialAssessmentReturn, LpfL66.Declaration>> = {
  is: LpfL66.Declaration.ImpotSurLesSocietes(UNIT),
  'income-tax': LpfL66.Declaration.ImpotSurLeRevenu(UNIT),
  vat: LpfL66.Declaration.TaxesSurLeChiffreDAffaires(UNIT),
  registration: LpfL66.Declaration.DroitsDEnregistrement(UNIT),
  'payroll-tax': LpfL66.Declaration.TaxesSurLesSalaires(UNIT),
  'development-tax': LpfL66.Declaration.TaxeDAmenagement(UNIT),
}

/** CIBS L180-1: the procedures of the taxes on turnover apply to a tax of the CIBS; null before 2022. */
const cibsProcedures = (asOf: string): LawSource[] | null => (textInForce(CibsL1801, asOf) ? cite('CIBS, art. L180-1', CibsL1801, asOf) : null)

/**
 * Taxation d'office of a return not filed (LPF L66, `Lpf_l66.taxationDOffice`),
 * and the mise en demeure it waits for (L67, L68, `miseEnDemeure`). No rule
 * for the CVAE, the CFE and the withholding.
 */
export function officialAssessment(input: { asOf: string; returnKind: OfficialAssessmentReturn; dueDate: string; filedOn?: string | null; formalNoticeReceivedOn?: string | null; noticeNotRequired?: boolean }) {
  const rule = 'officialAssessment'
  const text = 'LPF, art. L66, L67 et L68'
  const none = noRule(rule, text, input.asOf)
  // LAW-IN-KLEDG: the vehicle taxes take the L66 case of the taxes on turnover through CIBS L180-1 (LPF L66, CIBS L180-1).
  const cibs = input.returnKind === 'vehicle-taxes' ? cibsProcedures(input.asOf) : null
  const nature = cibs ? LpfL66.Declaration.TaxesSurLeChiffreDAffaires(UNIT) : RETURN_KIND[input.returnKind]
  if (!textInForce(LpfL66, input.asOf) || !nature) return none
  const asOf = date(input.asOf)
  const filed = input.filedOn ?? null
  const inTime = filed != null && filed <= input.dueDate
  const t = LpfL66.taxationDOffice({ dateAppreciationIn: asOf, natureIn: nature, deposeeDansLeDelaiLegalIn: inTime })
  const sources = [...cite('LPF, art. L66', LpfL66, input.asOf), ...(cibs ?? [])]
  const notice = input.formalNoticeReceivedOn ?? null
  const base = { notFiledInTime: t.taxeDOffice }
  if (!t.taxeDOffice) return answer(rule, sources, { ...base, formalNoticeRequired: false, formalNoticeArticle: null as 'L67' | 'L68' | null, taxationOfficeOpen: false, regularisationDeadline: null as string | null })
  const common = {
    dateAppreciationIn: asOf,
    dispenseIn: input.noticeNotRequired ?? false,
    miseEnDemeureNotifieeIn: notice != null,
    dateNotificationIn: date(notice ?? input.dueDate),
    regulariseeIn: filed != null,
    dateRegularisationIn: date(filed ?? input.asOf),
  }
  switch (t.sousReserveDe.tag) {
    case 'ArticleL67': {
      if (!textInForce(LpfL67, input.asOf)) return none
      const m = LpfL67.miseEnDemeure({ ...common, declarationDeSuccessionIn: false })
      sources.push(...cite('LPF, art. L67', LpfL67, input.asOf))
      return answer(rule, sources, { ...base, formalNoticeRequired: m.miseEnDemeureRequise, formalNoticeArticle: 'L67' as 'L67' | 'L68' | null, taxationOfficeOpen: m.taxationDOfficeOuverte, regularisationDeadline: notice != null && m.miseEnDemeureRequise ? isoDate(m.dateLimite) : null })
    }
    case 'ArticleL68': {
      if (!textInForce(LpfL68, input.asOf)) return none
      const m = LpfL68.miseEnDemeure(common)
      sources.push(...cite('LPF, art. L68', LpfL68, input.asOf))
      return answer(rule, sources, { ...base, formalNoticeRequired: m.miseEnDemeureRequise, formalNoticeArticle: 'L68' as 'L67' | 'L68' | null, taxationOfficeOpen: m.taxationDOfficeOuverte, regularisationDeadline: notice != null && m.miseEnDemeureRequise ? isoDate(m.dateLimite) : null })
    }
    case 'AucuneRegularisation':
      return answer(rule, sources, { ...base, formalNoticeRequired: false, formalNoticeArticle: null as 'L67' | 'L68' | null, taxationOfficeOpen: true, regularisationDeadline: null as string | null })
  }
}

/** The tax reassessed: the RecoveredTax of the calendar, with 'income-tax' and 'registration'. */
export type ReassessedTax = RecoveredTax | 'income-tax' | 'registration'

/** The withholding reassessed (CGI 117 quater and 125 A; 119 bis; 182 A, 182 A bis, 182 B). */
export type ReassessedWithholding = 'levy-117-quater-125-a' | 'withholding-119-bis' | 'non-resident-182'

export interface ReassessmentLimitInput {
  asOf: string
  tax: ReassessedTax
  periodEnd: string
  /** Hidden activity (L169, L174, L176) or flagrance fiscale report (L174, L176). */
  hiddenActivity?: boolean
  /** VAT: closing of the exercice, when it is not the calendar year. */
  fiscalYearEnd?: string
  /** Registration: the deed revealed the duties without further search (L180). Default true. */
  dutiesRevealed?: boolean
  /** 'withholding': which one. Default 'levy-117-quater-125-a'. */
  withholding?: ReassessedWithholding
}

type ReassessmentLimit = { lastDay: string; article: 'L169' | 'L169 A' | 'L174' | 'L176' | 'L180' | 'L186' }

/** BOI-CF-PGR-10-20, § 290: the withholdings of CGI 182 A and 182 B take the limit of LPF L169, first paragraph, « à défaut d'autres précisions ». */
const NON_RESIDENT_WITHHOLDING_DOCTRINE: LawSource = { label: 'BOI-CF-PGR-10-20, § 290 (doctrine)', url: 'https://bofip.impots.gouv.fr/bofip/1396-PGP.html/identifiant=BOI-CF-PGR-10-20-20160203' }

/**
 * Last day of the droit de reprise (LPF L169, L169 A, L174, L176, L180, L186,
 * their `droitDeReprise`): the taxe sur les salaires and the 2777 levies
 * (L169 A), the withholding of the 2494 (`withholding: 'non-resident-182'`,
 * doctrine), the vehicle taxes as VAT (CIBS L180-1, L176). No rule for the
 * TVS of CGI 1010 (before 2022).
 */
export function reassessmentLimit(input: ReassessmentLimitInput): LawResult<ReassessmentLimit> {
  const rule = 'reassessmentLimit'
  const none = noRule(rule, 'LPF, art. L169 à L186', input.asOf)
  const asOf = date(input.asOf)
  const end = date(input.periodEnd)
  const year = integer(Number(input.periodEnd.slice(0, 4)))
  const general = (): LawResult<ReassessmentLimit> => {
    if (!textInForce(LpfL186, input.asOf)) return none
    const r = LpfL186.droitDeReprise({ dateAppreciationIn: asOf, dateFaitGenerateurIn: end })
    return answer(rule, cite('LPF, art. L186', LpfL186, input.asOf), { lastDay: isoDate(r.dernierJour), article: 'L186' })
  }
  // LAW-IN-KLEDG: which article of the LPF sets the droit de reprise of each tax (LPF L169 to L186, CIBS L180-1, BOI-CF-PGR-10-20 § 290).
  switch (input.tax) {
    case 'is':
    case 'income-tax': {
      if (!textInForce(LpfL169, input.asOf)) return none
      const r = LpfL169.droitDeReprise({ dateAppreciationIn: asOf, anneeImpositionIn: year, activiteOcculteIn: input.hiddenActivity ?? false })
      return answer(rule, cite('LPF, art. L169', LpfL169, input.asOf), { lastDay: isoDate(r.dernierJour), article: 'L169' })
    }
    case 'cfe':
    case 'cvae': {
      if (!textInForce(LpfL174, input.asOf)) return none
      const r = LpfL174.droitDeReprise({
        dateAppreciationIn: asOf,
        impositionIn: input.tax === 'cfe' ? LpfL174.Imposition.CotisationFonciereDesEntreprises(UNIT) : LpfL174.Imposition.CotisationSurLaValeurAjouteeDesEntreprises(UNIT),
        anneeImpositionIn: year,
        activiteOcculteOuFlagranceIn: input.hiddenActivity ?? false,
      })
      if (!r.concerne) return none
      return answer(rule, cite('LPF, art. L174', LpfL174, input.asOf), { lastDay: isoDate(r.dernierJour), article: 'L174' })
    }
    case 'vat': {
      if (!textInForce(LpfL176, input.asOf)) return none
      const fy = input.fiscalYearEnd ?? null
      const r = LpfL176.droitDeReprise({
        dateAppreciationIn: asOf,
        dateExigibiliteIn: end,
        exerciceNonCivilIn: fy != null && !fy.endsWith('-12-31'),
        clotureDeLExerciceIn: date(fy ?? input.periodEnd),
        activiteOcculteOuFlagranceIn: input.hiddenActivity ?? false,
      })
      return answer(rule, cite('LPF, art. L176', LpfL176, input.asOf), { lastDay: isoDate(r.dernierJour), article: 'L176' })
    }
    case 'registration': {
      if (!textInForce(LpfL180, input.asOf)) return none
      const r = LpfL180.droitDeReprise({ dateAppreciationIn: asOf, dateEnregistrementIn: end, exigibiliteSuffisammentReveleeIn: input.dutiesRevealed ?? true })
      const l180 = cite('LPF, art. L180', LpfL180, input.asOf)
      if (!r.delaiOpposable) {
        const g = general()
        return g.available ? { ...g, sources: [...l180, ...g.sources] } : g
      }
      return answer(rule, l180, { lastDay: isoDate(r.dernierJour), article: 'L180' })
    }
    case 'payroll-tax':
    case 'withholding': {
      const kind = input.tax === 'payroll-tax' ? 'payroll-tax' : (input.withholding ?? 'levy-117-quater-125-a')
      if (kind === 'non-resident-182') {
        if (!textInForce(LpfL169, input.asOf)) return none
        const r = LpfL169.droitDeReprise({ dateAppreciationIn: asOf, anneeImpositionIn: year, activiteOcculteIn: false })
        return answer(rule, [...cite('LPF, art. L169', LpfL169, input.asOf), NON_RESIDENT_WITHHOLDING_DOCTRINE], { lastDay: isoDate(r.dernierJour), article: 'L169' })
      }
      if (!textInForce(LpfL169a, input.asOf)) return none
      const imposition =
        kind === 'payroll-tax' ? LpfL169a.Imposition.TaxeSurLesSalaires(UNIT)
        : kind === 'withholding-119-bis' ? LpfL169a.Imposition.RetenueALaSource119Bis(UNIT)
        : LpfL169a.Imposition.Prelevements117QuaterEt125A(UNIT)
      const r = LpfL169a.droitDeReprise({ dateAppreciationIn: asOf, impositionIn: imposition, anneeImpositionIn: year, activiteOcculteIn: input.hiddenActivity ?? false })
      if (!r.concerne) return none
      return answer(rule, [...cite('LPF, art. L169 A', LpfL169a, input.asOf), ...cite('LPF, art. L169', LpfL169, input.asOf)], { lastDay: isoDate(r.dernierJour), article: 'L169 A' })
    }
    case 'vehicle-taxes': {
      const cibs = cibsProcedures(input.asOf)
      if (!cibs) return none
      const v = reassessmentLimit({ ...input, tax: 'vat', withholding: undefined })
      return v.available ? { ...v, sources: [...cibs, ...v.sources] } : v
    }
    case 'other':
      return general()
    default:
      return none
  }
}

export type RemissionItem = 'interest' | 'surcharge' | 'fine' | 'duty' | 'collection-costs'

/** What the administration may grant on an item of the debt: remise gracieuse, transaction (LPF L247 `remise`, L251 `transaction`). */
export function penaltyRemission(input: { asOf: string; item: RemissionItem; final?: boolean; indirectTax?: boolean; hardship?: boolean; dilatoryManoeuvres?: boolean; criminalProceedingsConsidered?: boolean }) {
  const rule = 'penaltyRemission'
  const text = 'LPF, art. L247 et L251'
  if (!textInForce(LpfL247, input.asOf)) return noRule(rule, text, input.asOf)
  const asOf = date(input.asOf)
  const element =
    input.item === 'interest' ? LpfL247.Element.InteretDeRetard(UNIT)
    : input.item === 'surcharge' || input.item === 'fine' ? LpfL247.Element.AmendeOuMajoration(UNIT)
    : input.item === 'collection-costs' ? LpfL247.Element.FraisDePoursuites(UNIT)
    : input.indirectTax ? LpfL247.Element.ImpotSansRemise(UNIT)
    : LpfL247.Element.ImpotDirect(UNIT)
  const r = LpfL247.remise({
    dateAppreciationIn: asOf,
    elementIn: element,
    definitivesIn: input.final ?? true,
    geneOuIndigenceIn: input.hardship ?? false,
    manoeuvresDilatoiresIn: input.dilatoryManoeuvres ?? false,
    actionPubliqueEnvisageeIn: input.criminalProceedingsConsidered ?? false,
  })
  const sources = cite('LPF, art. L247', LpfL247, input.asOf)
  let closes = false
  if (textInForce(LpfL251, input.asOf) && r.transactionPossible) {
    closes = LpfL251.transaction({ dateAppreciationIn: asOf, definitiveIn: true, refuseeEtPorteeAuTribunalIn: false }).contentieuxFerme
    sources.push(...cite('LPF, art. L251', LpfL251, input.asOf))
  }
  return answer(rule, sources, { graciousRemissionPossible: r.remiseGracieusePossible, transactionPossible: r.transactionPossible, transactionClosesLitigation: closes })
}

/** Starting point of a réclamation (LPF R*196-1, R*196-2). */
export type ClaimStart = 'assessment' | 'payment' | 'event' | 'new-notice' | 'withholding' | 'wrong-assessment'

const CLAIM_START: Record<ClaimStart, LpfR1961.Point> = {
  assessment: LpfR1961.Point.MiseEnRecouvrement(UNIT),
  payment: LpfR1961.Point.Versement(UNIT),
  event: LpfR1961.Point.Evenement(UNIT),
  'new-notice': LpfR1961.Point.NouvelAvis(UNIT),
  withholding: LpfR1961.Point.RetenueALaSource(UNIT),
  'wrong-assessment': LpfR1961.Point.CotisationATort(UNIT),
}

const LOCAL_CLAIM_START: Record<ClaimStart, LpfR1962.Point | null> = {
  assessment: LpfR1962.Point.MiseEnRecouvrement(UNIT),
  event: LpfR1962.Point.Evenement(UNIT),
  'new-notice': LpfR1962.Point.NouvelAvis(UNIT),
  'wrong-assessment': LpfR1962.Point.CotisationATort(UNIT),
  payment: LpfR1962.Point.Versement(UNIT),
  withholding: null,
}

/** Last day of a réclamation (LPF R*196-1; R*196-2 for the local direct taxes, the CFE among them, `localDirectTax`). `lastDay` null when the article gives none for the case. */
export function claimDeadline(input: { asOf: string; kind: ClaimStart; eventDate: string; localDirectTax?: boolean }) {
  const rule = 'claimDeadline'
  const asOf = date(input.asOf)
  if (input.localDirectTax) {
    const text = 'LPF, art. R*196-2'
    if (!textInForce(LpfR1962, input.asOf)) return noRule(rule, text, input.asOf)
    const point = LOCAL_CLAIM_START[input.kind]
    const r = point === null ? null : LpfR1962.delai({ dateAppreciationIn: asOf, pointDeDepartIn: point, datePointDeDepartIn: date(input.eventDate) })
    return answer(rule, cite(text, LpfR1962, input.asOf), { lastDay: r !== null && r.concerne ? isoDate(r.dernierJour) : null })
  }
  const text = 'LPF, art. R*196-1'
  if (!textInForce(LpfR1961, input.asOf)) return noRule(rule, text, input.asOf)
  const r = LpfR1961.delai({ dateAppreciationIn: asOf, pointDeDepartIn: CLAIM_START[input.kind], datePointDeDepartIn: date(input.eventDate), impotDirectLocalIn: false })
  return answer(rule, cite(text, LpfR1961, input.asOf), { lastDay: r.concerne ? isoDate(r.dernierJour) : null })
}

/** Droit à l'erreur (CRPA L123-1, `sanction`); for the interest, the reduction of CGI 1727 V (`Cgi_1727.interetDeRetard`). */
export function rightToError(input: { asOf: string; firstOffence: boolean; goodFaith: boolean; regularisedSpontaneously: boolean; excludedSanction?: boolean; dutiesPaid?: boolean }) {
  const rule = 'rightToError'
  const text = 'CRPA, art. L123-1'
  if (!textInForce(CrpaL1231, input.asOf)) return noRule(rule, text, input.asOf)
  const asOf = date(input.asOf)
  const r = CrpaL1231.sanction({
    dateAppreciationIn: asOf,
    premiereFoisOuErreurMaterielleIn: input.firstOffence,
    regulariseeIn: input.regularisedSpontaneously,
    mauvaiseFoiOuFraudeIn: !input.goodFaith,
    sanctionExclueDuDroitALErreurIn: input.excludedSanction ?? false,
  })
  const sources = cite("Code des relations entre le public et l'administration, art. L123-1", CrpaL1231, input.asOf)
  let reduction = 0
  // LAW-IN-KLEDG: the droit à l'erreur on the intérêt de retard is the reduction of CGI 1727 V (CRPA L123-1, CGI 1727).
  if (textInForce(Cgi1727, input.asOf)) {
    const i = Cgi1727.interetDeRetard({
      dateAppreciationIn: asOf,
      dateExigibiliteIn: asOf,
      dateArretIn: asOf,
      montantIn: money(0),
      indicationExpresseIn: false,
      impotSurLeRevenuOuLesSocietesIn: true,
      manquementDelibereIn: !input.goodFaith,
      insuffisanceIn: money(0),
      baseImpositionIn: money(0),
      declarationRectificativeSpontaneeIn: input.regularisedSpontaneously,
      avantExpirationDuDroitDeRepriseIn: true,
      droitsPayesOuPlanAccepteIn: input.dutiesPaid ?? true,
    })
    reduction = percentOf(i.reduction)
    sources.push(...cite('CGI, art. 1727', Cgi1727, input.asOf))
  }
  return answer(rule, sources, { surchargeWaived: r.sanctionEcartee, interestReductionPercent: reduction })
}

/** Director held jointly liable for the company's taxes (LPF L267, `responsabilite`): the conditions, for the court to judge. */
export function directorTaxLiability(input: { asOf: string; fraudOrSeriousRepeatedBreach?: boolean; recoveryMadeImpossible?: boolean; alreadyLiableUnderAnotherText?: boolean }) {
  const rule = 'directorTaxLiability'
  const text = 'LPF, art. L267'
  if (!textInForce(LpfL267, input.asOf)) return noRule(rule, text, input.asOf)
  const r = LpfL267.responsabilite({
    dateAppreciationIn: date(input.asOf),
    manoeuvresOuInobservationGraveEtRepeteeIn: input.fraudOrSeriousRepeatedBreach ?? false,
    recouvrementRenduImpossibleIn: input.recoveryMadeImpossible ?? false,
    dejaTenuParUneAutreDispositionIn: input.alreadyLiableUnderAnotherText ?? false,
  })
  return answer(rule, cite(text, LpfL267, input.asOf), {
    jointLiabilityPossible: r.responsabiliteSolidairePossible,
    court: (r.juridiction.tag === 'TribunalDeGrandeInstance' ? 'tribunal-de-grande-instance' : 'tribunal-judiciaire') as 'tribunal-de-grande-instance' | 'tribunal-judiciaire',
    conditions: ['fraudulent-manoeuvres-or-serious-repeated-breach', 'recovery-made-impossible', 'not-already-liable-under-another-text'],
  })
}

/** Tax fraud offence (CGI 1741, `peines`), as information only: threshold and penalties. */
export function taxFraudOffence(input: { asOf: string; dutiesCents: number; dutiesShareBp: number; aggravated?: boolean }) {
  const rule = 'taxFraudOffence'
  const text = 'CGI, art. 1741'
  if (!textInForce(Cgi1741, input.asOf)) return noRule(rule, text, input.asOf)
  if (!Number.isSafeInteger(input.dutiesShareBp) || input.dutiesShareBp < 0) throw new RangeError(`dutiesShareBp must be a whole number of basis points, got ${input.dutiesShareBp}`)
  const r = Cgi1741.peines({
    dateAppreciationIn: date(input.asOf),
    dissimulationIn: nonNegative(input.dutiesCents, 'dutiesCents'),
    partDeLaSommeImposableIn: decimal(input.dutiesShareBp / 10_000),
    circonstanceAggravanteIn: input.aggravated ?? false,
  })
  return answer(rule, cite(text, Cgi1741, input.asOf), {
    thresholdExceeded: r.seuilDeDissimulationDepasse,
    maxPrisonYears: Number(r.emprisonnementAnnees),
    maxFineCents: cents(r.amendeMaximale),
    fineUpToTwiceProceeds: r.amendeDoublableAuProduit,
  })
}

// ---------------------------------------------------------------- social (CSS)

/**
 * Majorations de retard on URSSAF contributions (CSS R243-16 from 2020,
 * R243-18 before, `majorationDeRetard`). Not applicable before 2018.
 */
export function socialLateSurcharge(input: { asOf: string; dueDate: string; paidOn?: string | null; contributionsCents: number }) {
  const rule = 'socialLateSurcharge'
  const text = 'CSS, art. R243-16'
  if (input.asOf < '2018-01-01') return noRule(rule, text, input.asOf)
  const args = {
    dateAppreciationIn: date(input.asOf),
    dateExigibiliteIn: date(input.dueDate),
    datePaiementIn: date(input.paidOn ?? input.asOf),
    cotisationsIn: nonNegative(input.contributionsCents, 'contributionsCents'),
  }
  const shape = (r: ReturnType<typeof CssR24316.majorationDeRetard> | ReturnType<typeof CssR24318.majorationDeRetard>) => ({
    initialRateBp: bp(r.tauxInitial),
    monthlyRateBp: bp(r.tauxMensuel),
    months: Number(r.nombreDeMois),
    initialSurchargeCents: cents(r.majorationInitiale),
    complementarySurchargeCents: cents(r.majorationComplementaire),
    surchargeCents: cents(r.majoration),
  })
  // LAW-IN-KLEDG: R243-16 from its version of 2020, R243-18 before (CSS R243-16, R243-18).
  const t16 = textInForce(CssR24316, input.asOf)
  if (t16?.version === 'Securitesocialer24316_2020_01_01') return answer(rule, cite('CSS, art. R243-16', CssR24316, input.asOf), shape(CssR24316.majorationDeRetard(args)))
  if (!textInForce(CssR24318, input.asOf)) return noRule(rule, text, input.asOf)
  return answer(rule, [...cite('CSS, art. R243-18', CssR24318, input.asOf), ...cite('CSS, art. R243-16', CssR24316, input.asOf)], shape(CssR24318.majorationDeRetard(args)))
}

export type SocialSurchargeItem = 'initial' | 'complementary' | 'declaration-penalty' | 'undeclared-work'

const SOCIAL_ITEM: Record<SocialSurchargeItem, CssR24320.Majoration> = {
  initial: CssR24320.Majoration.MajorationInitiale(UNIT),
  complementary: CssR24320.Majoration.MajorationComplementaire(UNIT),
  'declaration-penalty': CssR24320.Majoration.PenaliteDeclarative(UNIT),
  'undeclared-work': CssR24320.Majoration.TravailDissimuleOuReiteration(UNIT),
}

/** Whether the URSSAF can remit a surcharge (CSS R243-20, `remise`). */
export function socialSurchargeRemission(input: {
  asOf: string
  item?: SocialSurchargeItem
  paidWithinDays?: number
  dueDate?: string
  paidOn?: string
  contributionsPaid?: boolean
  paymentPlan?: boolean
  forceMajeure?: boolean
  /** Accepted, without effect: the automatic remission of CSS R243-19-1 was repealed on 1 January 2020. */
  dsnFiledOnTime?: boolean
}) {
  const rule = 'socialSurchargeRemission'
  const text = 'CSS, art. R243-20'
  if (!textInForce(CssR24320, input.asOf)) return noRule(rule, text, input.asOf)
  const due = input.dueDate ?? input.asOf
  const paid = input.paidOn ?? (input.paidWithinDays != null ? plusDays(due, Number(whole(input.paidWithinDays, 'paidWithinDays'))) : input.asOf)
  const r = CssR24320.remise({
    dateAppreciationIn: date(input.asOf),
    majorationIn: SOCIAL_ITEM[input.item ?? 'complementary'],
    cotisationsRegleesIn: input.contributionsPaid ?? true,
    planDApurementIn: input.paymentPlan ?? false,
    dateLimiteExigibiliteIn: date(due),
    datePaiementIn: date(paid),
    forceMajeureIn: input.forceMajeure ?? false,
  })
  return answer(rule, cite(text, CssR24320, input.asOf), { requestAdmissible: r.demandeRecevable, remissionPossible: r.remisePossible, fullRemission: r.remiseTotalePossible })
}

/**
 * Pénalité pour DSN tardive (CSS R243-12 from 2020, `penalite`): on the
 * monthly social security ceiling in force on the due date unless given.
 */
export function dsnLatePenalty(input: { asOf: string; employees?: number; dueDate: string; filedOn?: string | null; capUsedThisYear?: boolean; monthlyCeilingCents?: number }) {
  const rule = 'dsnLatePenalty'
  const text = 'CSS, art. R243-12'
  if (textInForce(CssR24312, input.asOf)?.version !== 'Securitesocialer24312_2020_01_01') return noRule(rule, text, input.asOf)
  let ceilingCents = input.monthlyCeilingCents
  if (ceilingCents == null) {
    const pass = socialSecurityCeiling({ asOf: input.dueDate })
    if (!pass.applicable) return noRule(rule, text, input.asOf)
    ceilingCents = pass.monthlyCents
  }
  const r = CssR24312.penalite({
    dateAppreciationIn: date(input.asOf),
    dateEcheanceIn: date(input.dueDate),
    dateProductionIn: date(input.filedOn ?? input.asOf),
    salariesIn: whole(input.employees ?? 1, 'employees'),
    plafondMensuelIn: nonNegative(ceilingCents, 'monthlyCeilingCents'),
    plafonnementDejaUtiliseIn: input.capUsedThisYear ?? false,
  })
  return answer(rule, cite(text, CssR24312, input.asOf), {
    monthsLate: Number(r.nombreDeMois),
    withinFiveDays: r.cinqJoursAuPlus,
    capped: r.plafonnee,
    monthlyCeilingCents: ceilingCents,
    penaltyCents: cents(r.penalite),
  })
}

// ---------------------------------------------------------------- company law (C. com.)

/** Last day to approve the accounts and whether a court may extend it (C. com. L221-7, L223-26, L223-31, L225-100, L227-9: approvalDeadlineLaw). */
export function accountsApprovalDeadline(input: { form?: ApprovalDeadlineForm; closing: string }) {
  const rule = 'accountsApprovalDeadline'
  const law = approvalDeadlineLaw(input.form ?? 'SASU', input.closing)
  if (!law) return noRule(rule, 'C. com., art. L227-9 et L225-100', input.closing)
  return answer(rule, law.sources, { deadline: law.deadline, monthsAfterClosing: law.monthsAfterClosing, extendableByCourt: law.extendableByCourt, approvalBy: law.deadline, extensionPossible: law.extendableByCourt })
}

/** Failure to file the accounts at the greffe (C. com. R247-3 with C. pén. 131-13, `Ccom_r247_3.defautDeDepot`; the injunction of L123-5-1, `Ccom_l123_5_1.injonction`). */
export function accountsFilingSanction(input: { asOf: string; filingMissing: boolean; recidivism?: boolean }) {
  const rule = 'accountsFilingSanction'
  const day = date(input.asOf)
  const r = CcomR2473.defautDeDepot({ dateAppreciationIn: day, depotManquantIn: input.filingMissing, recidiveIn: input.recidivism ?? false })
  if (!r.applicable) return noRule(rule, 'C. com., art. R247-3 et L123-5-1', input.asOf)
  const injunction = CcomL12351.injonction({ dateAppreciationIn: day, depotManquantIn: input.filingMissing })
  return answer(rule, [...cite('Code de commerce, art. R247-3', CcomR2473, input.asOf), ...cite('Code pénal, art. 131-13', Penal13113, input.asOf), ...cite('Code de commerce, art. L123-5-1', CcomL12351, input.asOf)], {
    fifthClassContravention: r.contraventionDeCinquiemeClasse,
    maximumFineCents: cents(r.amendeMaximale),
    injunctionPossible: injunction.injonctionSousAstreintePossible,
  })
}

// ---------------------------------------------------------------- fines

/** A document due to the tax administration (other than the returns of CGI 1728 and 1729), by the case of CGI 1729 B, 1 it falls in. */
export type FinedDocument = 'ordinary' | 'patronage-238-bis' | 'return-242-sexies' | 'statement-244-quater-b' | 'return-222-bis-second-year'

const DOCUMENT: Record<FinedDocument, Cgi1729b.Document> = {
  ordinary: Cgi1729b.Document.DocumentOrdinaire(UNIT),
  'patronage-238-bis': Cgi1729b.Document.Declaration238Bis(UNIT),
  'return-242-sexies': Cgi1729b.Document.Declaration242Sexies(UNIT),
  'statement-244-quater-b': Cgi1729b.Document.Etat244QuaterB(UNIT),
  'return-222-bis-second-year': Cgi1729b.Document.Declaration222BisDeuxiemeAnnee(UNIT),
}

/** A document due to the tax administration not filed in time (CGI 1729 B, `Cgi_1729_b.amende`). */
export function lateDocumentFine(input: { asOf: string; document: FinedDocument; notFiled: boolean; omissions: number; firstOffenceRepaired: boolean }) {
  const rule = 'lateDocumentFine'
  const text = 'CGI, art. 1729 B'
  if (!textInForce(Cgi1729b, input.asOf)) return noRule(rule, text, input.asOf)
  const r = Cgi1729b.amende({
    dateAppreciationIn: date(input.asOf),
    documentIn: DOCUMENT[input.document],
    defautDeProductionIn: input.notFiled,
    omissionsIn: whole(input.omissions, 'omissions'),
    premiereInfractionRepareeIn: input.firstOffenceRepaired,
  })
  return answer(rule, cite(text, Cgi1729b, input.asOf), {
    notFiledCents: cents(r.amendeDefautDeProduction),
    perOmissionCents: cents(r.amendeParOmission),
    omissionsCents: cents(r.amendeOmissions),
    fineCents: cents(r.amende),
  })
}

/** The documents of CGI art. 1763, I, by their letter. */
export type StatementFineDocument =
  | 'provisions-table'
  | 'expenses-statement'
  | 'statement-223-q'
  | 'register-54-septies'
  | 'deferral-statement'
  | 'statement-219-a-ter'
  | 'statement-219-a-septies'
  | 'statement-221'
  | 'statement-151-septies-a'
  | 'statement-238-bis-jb'
  | 'statements-151-octies-d'
  | 'statements-210-e-bis'

const STATEMENTS: Record<StatementFineDocument, Cgi1763.Document> = {
  'provisions-table': Cgi1763.Document.TableauDesProvisions(UNIT),
  'expenses-statement': Cgi1763.Document.ReleveDesDepenses(UNIT),
  'statement-223-q': Cgi1763.Document.Etat223Q(UNIT),
  'register-54-septies': Cgi1763.Document.Registre54Septies(UNIT),
  'deferral-statement': Cgi1763.Document.EtatDeSuivi(UNIT),
  'statement-219-a-ter': Cgi1763.Document.Etat219ATer(UNIT),
  'statement-219-a-septies': Cgi1763.Document.Etat219ASepties(UNIT),
  'statement-221': Cgi1763.Document.Etat221(UNIT),
  'statement-151-septies-a': Cgi1763.Document.Etat151SeptiesA(UNIT),
  'statement-238-bis-jb': Cgi1763.Document.Etat238BisJB(UNIT),
  'statements-151-octies-d': Cgi1763.Document.Etats151OctiesD(UNIT),
  'statements-210-e-bis': Cgi1763.Document.Etats210EBis(UNIT),
}

/** A statement of CGI 1763, I (relevé des frais généraux...) not filed (`Cgi_1763.amendeDocument`). `asOf`: the day it was due. */
export function missingStatementFine(input: { asOf: string; document: StatementFineDocument; omittedCents: number; reallyDeductible?: boolean; firstOffence?: boolean; repairedOn?: string }) {
  const rule = 'missingStatementFine'
  const text = 'CGI, art. 1763'
  if (!textInForce(Cgi1763, input.asOf)) return noRule(rule, text, input.asOf)
  const r = Cgi1763.amendeDocument({
    dateAppreciationIn: date(input.asOf),
    documentIn: STATEMENTS[input.document],
    sommesOmisesIn: money(input.omittedCents, 'omittedCents'),
    sommesReellementDeductiblesIn: input.reallyDeductible ?? false,
    premiereInfractionIn: input.firstOffence ?? false,
    reparationIn: input.repairedOn ? Cgi1763.Reparation.RepareeLe(date(input.repairedOn)) : Cgi1763.Reparation.NonReparee(UNIT),
  })
  return answer(rule, cite(text, Cgi1763, input.asOf), { covered: r.documentVise, ratePercent: percentOf(r.taux), repairedInTime: r.repareeATemps, fineCents: cents(r.amende) })
}

/** A breach of the VAT formalities of intra-EU trade, or VAT due and deductible left off the return (CGI 1788 A). */
export interface VatFineInput {
  asOf: string
  breach: 'statementLate' | 'registersNotKept' | 'statementErrors' | 'registerErrors' | 'informationBreach' | 'shortagesOrSurpluses' | 'undeclaredVat'
  formalNoticeIgnored?: boolean
  count?: number
  computedVatCents?: number
  deductibleCents?: number
  selfSupply?: boolean
  untaxedCostsCents?: number
  baseCents?: number
}

const M = Cgi1788A.Manquement
const BREACHES = { statementLate: M.EtatNonProduit, registersNotKept: M.RegistresNonTenus, statementErrors: M.OmissionDansLesEtats, registerErrors: M.OmissionDansLesRegistres, informationBreach: M.ManquementALInformation, shortagesOrSurpluses: M.ManquantsOuExcedents, undeclaredVat: M.TaxeNonMentionnee }

/** A VAT statement of intra-EU trade filed late (CGI 1788 A): the fine, `provided: false` when the version of the day has none. */
export function vatFormalityFine(input: VatFineInput): LawResult<{ provided: boolean; fineCents: number }> {
  const rule = 'Cgi_1788_a.amende'
  const day = date(input.asOf)
  const text = textInForce(Cgi1788A, day)
  if (!text) return { available: false, reason: 'no-rule', rule, text: 'CGI, art. 1788 A', asOf: input.asOf }
  const count = input.count ?? 0
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError(`count must be a whole number, got ${count}`)
  const r = Cgi1788A.amende({
    dateAppreciationIn: day,
    manquementIn: BREACHES[input.breach](UNIT),
    miseEnDemeureSansEffetIn: input.formalNoticeIgnored ?? false,
    nombreDeManquementsIn: BigInt(count),
    taxeCalculeeIn: money(input.computedVatCents ?? 0, 'computedVatCents'),
    sommeDeductibleIn: money(input.deductibleCents ?? 0, 'deductibleCents'),
    livraisonASoiMemeIn: input.selfSupply ?? false,
    coutsNonGrevesIn: money(input.untaxedCostsCents ?? 0, 'untaxedCostsCents'),
    baseDImpositionIn: money(input.baseCents ?? 0, 'baseCents'),
  })
  return { available: true, rule, sources: [{ label: 'CGI, art. 1788 A', url: text.text?.url ?? '' }], value: { provided: r.prevue, fineCents: cents(r.amende) } }
}

export interface UndeclaredSumsFineInput {
  asOf: string
  undeclaredCents: number
  firstBreach: boolean
  madeGoodWithinYear: boolean
  regularisationAccepted?: boolean
  wronglyDeclaredIneligible?: boolean
}

/** Sums not declared on the DAS2 or the IFU (CGI 1736, I, 1): 50 %, waived for a first breach made good within the year; capped at 750 € per return for distributed income wrongly declared not eligible to the 40 % allowance (I, 2). */
export function undeclaredSumsFine(input: UndeclaredSumsFineInput): LawResult<{ rateBp: number; waived: boolean; fineCents: number; capCents: number | null }> {
  const rule = 'undeclaredSumsFine'
  const day = date(input.asOf)
  const text = textInForce(Cgi1736, day)
  if (!text) return noRule(rule, 'CGI, art. 1736, I', input.asOf)
  const r = Cgi1736.amendeSommesNonDeclarees({
    dateAppreciationIn: day,
    sommesNonDeclareesIn: money(input.undeclaredCents, 'undeclaredCents'),
    premiereInfractionIn: input.firstBreach,
    omissionRepareeDansLAnneeIn: input.madeGoodWithinYear,
    regularisationAdmiseIn: input.regularisationAccepted ?? false,
  })
  const url = text.text?.url ?? ''
  const sources: LawSource[] = [{ label: 'CGI, art. 1736, I, 1', url }]
  const value = { rateBp: bpOf(r.taux), waived: r.amendeEcartee, fineCents: cents(r.amende), capCents: null as number | null }
  if (!input.wronglyDeclaredIneligible) return { available: true, rule, sources, value }
  const c = Cgi1736.plafondAbattement({ dateAppreciationIn: day, amendeDu1In: r.amende, declaresATortNonEligiblesIn: true })
  return { available: true, rule, sources: [...sources, { label: 'CGI, art. 1736, I, 2', url }], value: { ...value, fineCents: cents(c.amende), capCents: cents(c.plafond) } }
}

/** The cases of this adapter answered without a rule, once each, as the page lists them. */
export function notComputedOf(results: ReadonlyArray<{ rule: string; text: string }>): Array<{ rule: string; text: string }> {
  const byKey = new Map<string, { rule: string; text: string }>()
  for (const r of results) byKey.set(`${r.rule}|${r.text}`, { rule: r.rule, text: r.text })
  return [...byKey.values()].sort((a, b) => a.rule.localeCompare(b.rule) || a.text.localeCompare(b.text))
}
