/**
 * Stock options, free shares and BSPCE of the beneficiaries of the company
 * (docs/paie.md), from @kledg/law:
 *
 * - Cgian3_38_septdecies and Cgian3_41_v_bis (etatIndividuel): the individual statement of the gain the company
 *   gives each beneficiary by 1 March of the year after the exercise of the
 *   options or BSPCE or the final acquisition of the free shares (CGI ann.
 *   III art. 38 septdecies, 41 V bis), its duplicate to the tax office when
 *   the DSN does not carry the information, and its copy to the institution
 *   keeping the securities account;
 * - Cgi_182_a_ter.retenue: the withholding of CGI art. 182 A ter on
 *   the gain of a beneficiary not domiciled in France at the sale of the
 *   shares (BSPCE at 12,8 % or 30 %, final; the other gains at the yearly
 *   tariff of 182 A on the year's total with the company), with its return
 *   and due date (CGI art. 1671 A, withholdingPaymentOf).
 * - the contribution scope of Securite_sociale_l137_13: the employer contribution on stock options (at
 *   the grant) and free shares (at the final acquisition, with the exemption
 *   of SMEs that never paid a dividend), and the month whose DSN pays it
 *   (CSS art. L137-13);
 * - the contribution scope of Securite_sociale_l137_14: the employee contribution of 10 % on a gain
 *   taxed as salary (CSS art. L137-14).
 *
 * What Kledg decides: the gain of options and free shares is taken as the
 * gain at the sale (182 A ter, I, the « avantage à la cession »), the
 * beneficiary's earlier gains of the year with the company are the gains
 * recorded here sold before in the same calendar year, the beneficiary's
 * territory is cooperative and no treaty applies (the caller's, which
 * @kledg/law leaves out). When the shares are on an account kept by another
 * institution, that institution owes the withholding (182 A ter, IV, CGI
 * art. 1671 A): Kledg shows no deadline for it. Pure, client-safe.
 */

import * as Cgi_182_a_ter from '@kledg/law/Cgi_182_a_ter'
import * as Cgian3_38_septdecies from '@kledg/law/Cgian3_38_septdecies'
import * as Cgian3_41_v_bis from '@kledg/law/Cgian3_41_v_bis'
import * as Securite_sociale_l137_13 from '@kledg/law/Securite_sociale_l137_13'
import * as Securite_sociale_l137_14 from '@kledg/law/Securite_sociale_l137_14'
import { UNIT, cents, date, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { bpOf, percentOf4 } from '@/lib/law/numbers'
import { textSources, versionSource, type TextSource } from '@/lib/law/text-source'
import { socialSecurityCeiling } from '@/lib/payroll/social-security-ceiling'
import { formatEuros, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import { nonResidentThresholdWording, withholdingPaymentOf } from '@/lib/invoices/non-resident-withholding'

export const EQUITY_PLANS = ['stock_options', 'free_shares', 'bspce'] as const
export type EquityPlan = (typeof EQUITY_PLANS)[number]

export const EQUITY_PLAN_LABELS: Record<EquityPlan, string> = {
  stock_options: 'Options sur titres (stock-options)',
  free_shares: 'Actions gratuites',
  bspce: 'BSPCE',
}

/** An exercise or a final acquisition recorded by the company (EquityGain). */
export interface EquityGainFacts {
  id: string
  /** The employee, when the beneficiary is on the payroll; else null. */
  employeeId: string | null
  beneficiaryName: string
  plan: EquityPlan
  grantedOn: string | null
  acquiredOn: string
  soldOn: string | null
  gainCents: number | null
  nonResident: boolean
  threeYearsInCompany: boolean
  inDsn: boolean
  accountKeptElsewhere: boolean
  /** Employer contribution of CSS art. L137-13: the base of the options and its value at the grant, or the value of the free shares acquired. */
  optionsBase?: 'fair_value' | 'quarter_of_shares' | null
  contributionValueCents?: number | null
  /** Exemption of free shares (L137-13, II bis): no dividend since the company was created, SME or mid-cap, de minimis respected. */
  noDividendSinceCreation?: boolean
  companySize?: 'sme' | 'mid_cap' | null
  deMinimisRespected?: boolean
  /** The gain is taxed as salary (CSS art. L137-14). */
  gainTaxedAsSalary?: boolean
}

/** The employer contribution on the grant (CSS art. L137-13). */
export interface EquityEmployerContribution {
  eligibleCompany: boolean
  valueCents: number
  exemptCents: number
  baseCents: number
  rateBp: number
  contributionCents: number
  /** First day of the month whose DSN declares and pays it. */
  dueMonth: string
  sources: TextSource[]
}

/** The employee contribution of 10 % on a gain taxed as salary (CSS art. L137-14). */
export interface EquityEmployeeContribution {
  rateBp: number
  contributionCents: number
  sources: TextSource[]
}

export interface EquityStatementResult {
  due: boolean
  dueDate: string
  duplicateToTaxOffice: boolean
  copyToAccountKeeper: boolean
  copyDueDate: string | null
  sources: TextSource[]
}

export interface EquityWithholdingResult {
  /** The company withholds; false when the account keeper does (182 A ter, IV). */
  byCompany: boolean
  inScope: boolean
  atTariff: boolean
  ratePercent: number
  withholdingCents: number
  final: boolean
  withheld: boolean
  dueDate: string | null
  form: string
  sources: TextSource[]
}

export interface EquityGainObligations {
  /** Null when @kledg/law holds no rule for the day of the exercise or the acquisition. */
  statement: EquityStatementResult | null
  /** Null when no withholding is in question: a resident, no sale or no gain recorded yet. */
  withholding: EquityWithholdingResult | null
  /** Null for BSPCE, or when the value or the rule is missing (a notice says which). */
  employerContribution: EquityEmployerContribution | null
  /** Null when the gain is not taxed as salary or not known. */
  employeeContribution: EquityEmployeeContribution | null
  /** What Kledg could not decide, in French. */
  notices: string[]
}

/**
 * The individual statement of a gain acquired on `asOf`: CGI ann. III art.
 * 41 V bis for BSPCE, art. 38 septdecies for options and free shares; null
 * when the article holds no rule that day.
 */
function statementOf(gain: EquityGainFacts): EquityStatementResult | null {
  const asOf = gain.acquiredOn
  const common = {
    dateAppreciationIn: date(asOf),
    transmisDansLaDeclaration87In: gain.inDsn,
    compteTenuParUnAutreEtablissementIn: gain.accountKeptElsewhere,
    dateCessionIn: date(gain.soldOn ?? '9999-12-31'),
  }
  const resultOf = (r: Cgian3_41_v_bis.EtatIndividuel, sources: TextSource[]): EquityStatementResult => ({
    due: r.etatADelivrer,
    dueDate: isoDate(r.dateLimite),
    duplicateToTaxOffice: r.duplicataAuServiceDesImpots,
    copyToAccountKeeper: r.copieAuTeneurDeCompte,
    copyDueDate: r.copieAuTeneurDeCompte ? isoDate(r.dateLimiteCopie) : null,
    sources,
  })
  if (gain.plan === 'bspce') {
    if (!textInForce(Cgian3_41_v_bis, asOf)) return null
    return resultOf(Cgian3_41_v_bis.etatIndividuel(common), textSources(asOf, [['CGI, ann. III, art. 41 V bis', Cgian3_41_v_bis]]))
  }
  if (!textInForce(Cgian3_38_septdecies, asOf)) return null
  if (!gain.grantedOn) throw new RangeError('grantDate is required for stock options and free shares')
  const r = Cgian3_38_septdecies.etatIndividuel({
    ...common,
    objetIn: (gain.plan === 'stock_options' ? Cgian3_38_septdecies.Objet.OptionsSurTitres : Cgian3_38_septdecies.Objet.ActionsGratuites)(UNIT),
    dateAttributionIn: date(gain.grantedOn),
  })
  return r.applicable ? resultOf(r, textSources(asOf, [['CGI, ann. III, art. 38 septdecies', Cgian3_38_septdecies]])) : null
}

/** The same beneficiary: the employee, else the name typed. */
const beneficiaryKey = (g: Pick<EquityGainFacts, 'employeeId' | 'beneficiaryName'>) => g.employeeId ?? `name:${g.beneficiaryName.trim().toLowerCase()}`

/** Gains at the 182 A tariff of the same beneficiary with the company sold earlier in the calendar year of `gain`'s sale. */
function earlierGainsOfYear(gain: EquityGainFacts, all: readonly EquityGainFacts[]): number {
  if (!gain.soldOn || gain.plan === 'bspce') return 0
  const year = gain.soldOn.slice(0, 4)
  return all
    .filter((g) => g.id !== gain.id && g.plan !== 'bspce' && g.soldOn && g.gainCents !== null && beneficiaryKey(g) === beneficiaryKey(gain) && g.soldOn.slice(0, 4) === year && (g.soldOn < gain.soldOn! || (g.soldOn === gain.soldOn && g.id < gain.id)))
    .reduce((sum, g) => sum + (g.gainCents ?? 0), 0)
}

/** The statement and the withholding of one gain, `all` the gains of the company (for the earlier gains of the year). */
export function equityGainObligations(gain: EquityGainFacts, all: readonly EquityGainFacts[] = [gain]): EquityGainObligations {
  const notices: string[] = []
  const statement = statementOf(gain)
  if (!statement) notices.push(`Kledg ne connaît pas la règle de l’état individuel au ${formatLawDay(gain.acquiredOn)}.`)

  let withholding: EquityWithholdingResult | null = null
  if (gain.nonResident && gain.soldOn && gain.gainCents !== null) {
    const law = textInForce(Cgi_182_a_ter, gain.soldOn)
      ? Cgi_182_a_ter.retenue({
          dateAppreciationIn: date(gain.soldOn),
          avantageIn: (gain.plan === 'bspce' ? Cgi_182_a_ter.Avantage.GainDeBspce : Cgi_182_a_ter.Avantage.AvantageALaCession)(UNIT),
          deSourceFrancaiseIn: true,
          beneficiaireNonDomicilieIn: true,
          montantIn: money(gain.gainCents, 'gainCents'),
          gainsAnterieursDeLAnneeIn: money(earlierGainsOfYear(gain, all), 'earlierGainsOfYearCents'),
          activiteDepuisTroisAnsIn: gain.threeYearsInCompany,
          optionTraitementsEtSalairesIn: false,
          outreMerIn: false,
          territoireIn: Cgi_182_a_ter.Territoire.Cooperatif(UNIT),
          preuveDuDebiteurIn: false,
        })
      : null
    if (law?.applicable) {
      const payment = withholdingPaymentOf(gain.soldOn, law.dansLeChamp, cents(law.retenue))
      withholding = {
        byCompany: !gain.accountKeptElsewhere,
        inScope: law.dansLeChamp,
        atTariff: law.auTarif,
        ratePercent: percentOf4(law.taux),
        withholdingCents: cents(law.retenue),
        final: law.liberatoire,
        withheld: payment.withheld,
        dueDate: payment.dueDate,
        // LABELS: the number of the form of the withholding of CGI art. 182 A ter, the 2494-BIS-SD (Cgi_182_a_ter.retenue gives the rate and the amount, not the form)
        form: '2494-BIS-SD',
        sources: [...textSources(gain.soldOn, [['CGI, art. 182 A ter', Cgi_182_a_ter]]), ...payment.sources],
      }
    } else notices.push(`Kledg ne connaît pas la règle de la retenue à la source sur ce gain au ${formatLawDay(gain.soldOn)}.`)
  } else if (gain.nonResident && gain.soldOn && gain.gainCents === null) notices.push('Saisissez le montant du gain pour calculer la retenue à la source due sur la cession (CGI, art. 182 A ter).')
  const employerContribution = employerContributionOf(gain, all, notices)
  let employeeContribution: EquityEmployeeContribution | null = null
  if (gain.plan !== 'bspce' && gain.gainTaxedAsSalary && gain.gainCents !== null) {
    const asOf = gain.soldOn ?? gain.acquiredOn
    const day = date(asOf)
    const { texte } = Securite_sociale_l137_14.texteApplicable({ dateAppreciationIn: day })
    if (texte.tag !== 'AucunTexte') {
      const c = Securite_sociale_l137_14.contribution({ dateAppreciationIn: day, avantageIn: money(gain.gainCents, 'gainCents'), imposeCommeSalaireIn: true })
      const source = versionSource('CSS, art. L137-14', Securite_sociale_l137_14.versions, texte.tag)
      employeeContribution = { rateBp: bpOf(c.taux), contributionCents: cents(c.contribution), sources: source ? [source] : [] }
    } else notices.push(`Kledg ne connaît pas la règle de la contribution salariale sur ce gain au ${formatLawDay(asOf)}.`)
  }
  return { statement, withholding, employerContribution, employeeContribution, notices }
}

/** Free shares of the same beneficiary acquired before `gain`, in its year of acquisition and the three before (L137-13, II bis). */
function acquiredLastFourYears(gain: EquityGainFacts, all: readonly EquityGainFacts[]): number {
  const from = `${Number(gain.acquiredOn.slice(0, 4)) - 3}-01-01`
  return all
    .filter((g) => g.id !== gain.id && g.plan === 'free_shares' && beneficiaryKey(g) === beneficiaryKey(gain) && g.acquiredOn >= from && (g.acquiredOn < gain.acquiredOn || (g.acquiredOn === gain.acquiredOn && g.id < gain.id)))
    .reduce((sum, g) => sum + (g.contributionValueCents ?? 0), 0)
}

/**
 * The employer contribution of CSS art. L137-13 on stock options (at the grant, on the base the employer chose) and on
 * free shares (at the final acquisition, with the exemption of SMEs that never paid a dividend within the annual
 * ceiling); none on BSPCE.
 */
function employerContributionOf(gain: EquityGainFacts, all: readonly EquityGainFacts[], notices: string[]): EquityEmployerContribution | null {
  if (gain.plan === 'bspce' || !gain.grantedOn) return null
  const value = gain.contributionValueCents ?? null
  if (value === null || (gain.plan === 'stock_options' && !gain.optionsBase)) {
    notices.push(
      gain.plan === 'stock_options'
        ? 'Indiquez la base retenue (juste valeur des options ou quart de la valeur des actions) et sa valeur à l’attribution pour calculer la contribution patronale (CSS, art. L137-13).'
        : 'Indiquez la valeur des actions à leur acquisition définitive pour calculer la contribution patronale (CSS, art. L137-13).',
    )
    return null
  }
  const grantedOn = date(gain.grantedOn)
  let ceilingCents = 0
  if (gain.plan === 'free_shares') {
    const ceiling = socialSecurityCeiling(gain.acquiredOn)
    if (!ceiling) {
      notices.push(`Kledg ne connaît pas le plafond de la sécurité sociale au ${formatLawDay(gain.acquiredOn)}.`)
      return null
    }
    ceilingCents = ceiling.yearlyCents
  }
  const { texte } = Securite_sociale_l137_13.texteApplicable({ dateAppreciationIn: grantedOn })
  if (texte.tag === 'AucunTexte') {
    notices.push(`Kledg ne connaît pas la règle de la contribution patronale sur cette attribution au ${formatLawDay(gain.grantedOn)}.`)
    return null
  }
  const options = gain.plan === 'stock_options'
  const c = Securite_sociale_l137_13.contribution({
    dateAppreciationIn: grantedOn,
    natureIn: options ? Securite_sociale_l137_13.NatureAttribution.Options(UNIT) : Securite_sociale_l137_13.NatureAttribution.ActionsGratuites(UNIT),
    choixAssietteOptionsIn: options && gain.optionsBase === 'quarter_of_shares' ? Securite_sociale_l137_13.AssietteOptions.QuartValeurActions(UNIT) : Securite_sociale_l137_13.AssietteOptions.JusteValeur(UNIT),
    justeValeurOptionsIn: money(options && gain.optionsBase === 'fair_value' ? value : 0, 'optionsFairValueCents'),
    valeurActionsSousOptionsIn: money(options && gain.optionsBase === 'quarter_of_shares' ? value : 0, 'sharesUnderOptionsValueCents'),
    dateAcquisitionIn: options ? grantedOn : date(gain.acquiredOn),
    valeurActionsAcquisesIn: money(options ? 0 : value, 'acquiredSharesValueCents'),
    aucunDividendeDepuisCreationIn: !options && gain.noDividendSinceCreation === true,
    petiteOuMoyenneEntrepriseIn: !options && gain.companySize === 'sme',
    entrepriseTailleIntermediaireIn: !options && gain.companySize === 'mid_cap',
    reglementDeMinimisRespecteIn: !options && gain.deMinimisRespected === true,
    plafondSecuriteSocialeIn: money(ceilingCents, 'annualCeilingCents'),
    dejaAcquisesQuatreAnsIn: money(options ? 0 : acquiredLastFourYears(gain, all), 'acquiredLastFourYearsCents'),
  })
  const source = versionSource('CSS, art. L137-13', Securite_sociale_l137_13.versions, texte.tag)
  return { eligibleCompany: c.entrepriseEligible, valueCents: cents(c.valeur), exemptCents: cents(c.partExoneree), baseCents: cents(c.assiette), rateBp: bpOf(c.taux), contributionCents: cents(c.contribution), dueMonth: isoDate(c.moisExigibilite), sources: source ? [source] : [] }
}

/** One line of the obligations of a gain, in French, for the page. */
export function equityGainSummary(gain: EquityGainFacts, o: EquityGainObligations): string[] {
  const lines: string[] = []
  if (o.statement?.due) {
    const duplicate = o.statement.duplicateToTaxOffice ? ', son duplicata au service des impôts le même jour (l’information n’est pas transmise par la DSN)' : ''
    const copy = o.statement.copyToAccountKeeper && o.statement.copyDueDate ? `, et une copie à l’établissement teneur du compte titres au plus tard le ${formatLawDay(o.statement.copyDueDate)}` : ''
    lines.push(`État individuel à remettre à ${gain.beneficiaryName} au plus tard le ${formatLawDay(o.statement.dueDate)}${duplicate}${copy}.`)
  } else if (o.statement) lines.push('Pas d’état individuel à remettre pour cette attribution.')
  const c = o.employerContribution
  if (c) {
    const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${c.dueMonth.slice(0, 7)}-01T00:00:00Z`))
    if (c.contributionCents > 0) lines.push(`Contribution patronale de ${formatEuros(c.contributionCents)} (${formatPercent(c.rateBp / 100)} de ${formatEuros(c.baseCents)}${c.exemptCents ? `, après ${formatEuros(c.exemptCents)} exonérés` : ''}), à déclarer et payer avec la DSN de ${month} (CSS, art. L137-13).`)
    else lines.push(`Pas de contribution patronale sur cette attribution${c.exemptCents ? ` (${formatEuros(c.exemptCents)} exonérés, CSS, art. L137-13, II bis)` : ''}.`)
  }
  if (o.employeeContribution) lines.push(`Contribution salariale de ${formatEuros(o.employeeContribution.contributionCents)} (${formatPercent(o.employeeContribution.rateBp / 100)} du gain imposé comme un salaire, CSS, art. L137-14), à précompter et verser à l’URSSAF.`)
  const w = o.withholding
  if (w) {
    if (!w.byCompany) lines.push('Bénéficiaire non domicilié en France\u00a0: l’établissement qui tient le compte titres opère et verse la retenue à la source sur le gain (CGI, art. 182 A ter, IV).')
    else if (!w.inScope) lines.push('Pas de retenue à la source sur ce gain (hors du champ de l’article 182 A ter du CGI).')
    else if (!w.withheld) lines.push(`Retenue à la source de ${nonResidentThresholdWording(gain.soldOn ?? gain.acquiredOn).replace(' ', '\u00a0')} au plus\u00a0: ni opérée ni versée (CGI, art. 1671 A).`)
    else {
      const rate = w.atTariff ? 'au tarif de l’article 182 A sur les gains de l’année' : `au taux de ${formatPercent(w.ratePercent)}`
      lines.push(`Retenue à la source de ${formatEuros(w.withholdingCents)} ${rate}${w.final ? ', libératoire' : ''}, à retenir sur le gain, à déclarer sur la ${w.form} et à verser au plus tard le ${w.dueDate ? formatLawDay(w.dueDate) : '15 du mois qui suit le trimestre'} (CGI, art. 182 A ter et 1671 A), sauf convention fiscale.`)
    }
  }
  return lines
}

/** The rule ids of the deadline calendar (lib/deadlines/rules.ts) of these obligations. */
export type EquityRuleId = 'etats-gains-actions' | 'retenue-2494-bis'

/** A deadline dated by @kledg/law, as the calendar engine takes it. */
export interface EquityDeadline {
  key: string
  ruleId: EquityRuleId
  legalDate: string
  label: string
  form: string
  note: string
}

/**
 * The deadlines of the recorded gains: the individual statements of each year, by their 1 March (one deadline per
 * due day), and the withholding of each calendar quarter the company owes on the gains of non-residents (one per due
 * day of CGI art. 1671 A).
 */
export function equityDeadlines(gains: readonly EquityGainFacts[]): EquityDeadline[] {
  const statements = new Map<string, { names: string[]; duplicate: boolean; copy: boolean }>()
  const withholdings = new Map<string, { cents: number; names: string[]; form: string }>()
  for (const gain of gains) {
    const o = equityGainObligations(gain, gains)
    if (o.statement?.due) {
      const entry = statements.get(o.statement.dueDate) ?? { names: [], duplicate: false, copy: false }
      if (!entry.names.includes(gain.beneficiaryName)) entry.names.push(gain.beneficiaryName)
      entry.duplicate ||= o.statement.duplicateToTaxOffice
      entry.copy ||= o.statement.copyToAccountKeeper
      statements.set(o.statement.dueDate, entry)
    }
    const w = o.withholding
    if (w && w.byCompany && w.inScope && w.withheld && w.dueDate && w.withholdingCents > 0) {
      const entry = withholdings.get(w.dueDate) ?? { cents: 0, names: [], form: w.form }
      entry.cents += w.withholdingCents
      if (!entry.names.includes(gain.beneficiaryName)) entry.names.push(gain.beneficiaryName)
      withholdings.set(w.dueDate, entry)
    }
  }
  return [
    ...[...statements].map(([dueDate, s]) => ({
      key: dueDate,
      ruleId: 'etats-gains-actions' as const,
      legalDate: dueDate,
      label: `États individuels des gains de stock-options, d’actions gratuites et de BSPCE de ${Number(dueDate.slice(0, 4)) - 1}`,
      form: 'État individuel',
      note: `À remettre à ${s.names.join(', ')}${s.duplicate ? '\u00a0; duplicata au service des impôts pour ceux que la DSN ne transmet pas' : ''}${s.copy ? '\u00a0; copie à l’établissement teneur du compte titres' : ''}. Détail sur la page Salariés de la paie. Kledg n’envoie rien.`,
    })),
    ...[...withholdings].map(([dueDate, w]) => ({
      key: dueDate,
      ruleId: 'retenue-2494-bis' as const,
      legalDate: dueDate,
      label: `Déclaration ${w.form} et paiement de la retenue à la source sur les gains d’actions de bénéficiaires non résidents`,
      form: w.form,
      note: `Montant à verser\u00a0: ${formatEuros(w.cents)} (${w.names.join(', ')}). Kledg ne dépose ni ne paie rien.`,
    })),
  ]
}
