/**
 * Stock options, free shares and BSPCE of the beneficiaries of the company
 * (docs/paie.md), from @kledg/law (retenues-non-residents.ts):
 *
 * - equityGainStatement: the individual statement of the gain the company
 *   gives each beneficiary by 1 March of the year after the exercise of the
 *   options or BSPCE or the final acquisition of the free shares (CGI ann.
 *   III art. 38 septdecies, 41 V bis), its duplicate to the tax office when
 *   the DSN does not carry the information, and its copy to the institution
 *   keeping the securities account;
 * - nonResidentEquityWithholding: the withholding of CGI art. 182 A ter on
 *   the gain of a beneficiary not domiciled in France at the sale of the
 *   shares (BSPCE at 12,8 % or 30 %, final; the other gains at the yearly
 *   tariff of 182 A on the year's total with the company), with its return
 *   and due date (CGI art. 1671 A).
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

import { equityGainStatement, nonResidentEquityWithholding, type EquityStatementKind, type LawSource } from '@kledg/law'
import { formatEuros, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import { NON_RESIDENT_THRESHOLD_WORDING } from '@/lib/invoices/non-resident-withholding'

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
}

export interface EquityStatementResult {
  due: boolean
  dueDate: string
  duplicateToTaxOffice: boolean
  copyToAccountKeeper: boolean
  copyDueDate: string | null
  sources: LawSource[]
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
  sources: LawSource[]
}

export interface EquityGainObligations {
  /** Null when @kledg/law holds no rule for the day of the exercise or the acquisition. */
  statement: EquityStatementResult | null
  /** Null when no withholding is in question: a resident, no sale or no gain recorded yet. */
  withholding: EquityWithholdingResult | null
  /** What Kledg could not decide, in French. */
  notices: string[]
}

const STATEMENT_KINDS: Record<EquityPlan, EquityStatementKind> = { stock_options: 'stockOptions', free_shares: 'freeShares', bspce: 'bspce' }

const sourcesOf = (sources: readonly LawSource[]) => sources.map((s) => ({ ...s }))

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
  const statementLaw = equityGainStatement({
    asOf: gain.acquiredOn,
    kind: STATEMENT_KINDS[gain.plan],
    ...(gain.plan !== 'bspce' && gain.grantedOn ? { grantDate: gain.grantedOn } : {}),
    inDsn: gain.inDsn,
    accountKeptElsewhere: gain.accountKeptElsewhere,
    ...(gain.soldOn ? { saleDate: gain.soldOn } : {}),
  })
  const statement: EquityStatementResult | null = statementLaw.applicable
    ? { due: statementLaw.statementDue, dueDate: statementLaw.dueDate, duplicateToTaxOffice: statementLaw.duplicateToTaxOffice, copyToAccountKeeper: statementLaw.copyToAccountKeeper, copyDueDate: statementLaw.copyDueDate, sources: sourcesOf(statementLaw.sources) }
    : null
  if (!statement) notices.push(`Kledg ne connaît pas la règle de l’état individuel au ${formatLawDay(gain.acquiredOn)}.`)

  let withholding: EquityWithholdingResult | null = null
  if (gain.nonResident && gain.soldOn && gain.gainCents !== null) {
    const law = nonResidentEquityWithholding({
      asOf: gain.soldOn,
      kind: gain.plan === 'bspce' ? 'bspce' : 'optionOrFreeShareGain',
      amountCents: gain.gainCents,
      earlierGainsOfYearCents: earlierGainsOfYear(gain, all),
      threeYearsInCompany: gain.threeYearsInCompany,
    })
    if (law.applicable) {
      withholding = {
        byCompany: !gain.accountKeptElsewhere,
        inScope: law.inScope,
        atTariff: law.atTariff,
        ratePercent: law.ratePercent,
        withholdingCents: law.withholdingCents,
        final: law.final,
        withheld: law.withheld,
        dueDate: law.dueDate,
        form: law.form,
        sources: sourcesOf(law.sources),
      }
    } else notices.push(`Kledg ne connaît pas la règle de la retenue à la source sur ce gain au ${formatLawDay(gain.soldOn)}.`)
  } else if (gain.nonResident && gain.soldOn && gain.gainCents === null) notices.push('Saisissez le montant du gain pour calculer la retenue à la source due sur la cession (CGI, art. 182 A ter).')
  return { statement, withholding, notices }
}

/** One line of the obligations of a gain, in French, for the page. */
export function equityGainSummary(gain: EquityGainFacts, o: EquityGainObligations): string[] {
  const lines: string[] = []
  if (o.statement?.due) {
    const duplicate = o.statement.duplicateToTaxOffice ? ', son duplicata au service des impôts le même jour (l’information n’est pas transmise par la DSN)' : ''
    const copy = o.statement.copyToAccountKeeper && o.statement.copyDueDate ? `, et une copie à l’établissement teneur du compte titres au plus tard le ${formatLawDay(o.statement.copyDueDate)}` : ''
    lines.push(`État individuel à remettre à ${gain.beneficiaryName} au plus tard le ${formatLawDay(o.statement.dueDate)}${duplicate}${copy}.`)
  } else if (o.statement) lines.push('Pas d’état individuel à remettre pour cette attribution.')
  const w = o.withholding
  if (w) {
    if (!w.byCompany) lines.push('Bénéficiaire non domicilié en France\u00a0: l’établissement qui tient le compte titres opère et verse la retenue à la source sur le gain (CGI, art. 182 A ter, IV).')
    else if (!w.inScope) lines.push('Pas de retenue à la source sur ce gain (hors du champ de l’article 182 A ter du CGI).')
    else if (!w.withheld) lines.push(`Retenue à la source de ${NON_RESIDENT_THRESHOLD_WORDING.replace(' ', '\u00a0')} au plus\u00a0: ni opérée ni versée (CGI, art. 1671 A).`)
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
