/**
 * Builds the income statement (compte de résultat) from account balances and
 * a line configuration. Pure: no database access.
 *
 * - Every class 6 and 7 account with a balance is allocated to exactly one
 *   line (see allocation.ts). Charges count debit - credit, products credit
 *   - debit, so rebates and reversals reduce their line.
 * - A line with children is the sum of its children.
 * - The intermediate results of the official models (résultat
 *   d'exploitation, financier, courant, exceptionnel, bénéfice ou perte) are
 *   lines without accounts or children, identified by their form code and
 *   computed from the other lines (forms 2052 and 2033-B). They are not part
 *   of the totals.
 * - Total produits - total charges is the net result; with every account
 *   mapped it equals the result of classes 6 and 7 used by the balance sheet
 *   (PCG art. 821-2 and 821-1).
 *
 * The closing entries of the year (journal CL) must be excluded from
 * `accounts`: they bring 6 and 7 to zero.
 */

import type { AccountBalance } from '../types'
import type {
  IncomeStatementData,
  IncomeStatementLine,
  IncomeStatementLineConfig,
  IncomeStatementSection,
} from '../income-statement/types'
import * as Pcg_821_2 from '@kledg/law/Pcg_821_2'
import { cents, money } from '@kledg/law/valeurs'
import { lawToday } from '@/lib/utils/law-format'
import { formResults, resultBoxes } from './result-forms'
import { fromCents } from '@/lib/utils/money'
import {
  allocateAccounts,
  contribution,
  leafRules,
  sectionOf,
  type AccountTotals,
  type StatementLineRule,
} from './allocation'
import { flattenRules } from './balance-sheet'
import { plural, pluralWord } from '@/lib/utils/plural'

export type IncomeStatementRule = StatementLineRule &
  Partial<Pick<IncomeStatementLineConfig, 'hideLabel' | 'notes'>> & {
    lineLabel: string
    children?: IncomeStatementRule[]
  }

/**
 * The results of the simplified model that 2033-B-SD does not print
 * (financial GV, current GW and exceptional HI results, shown "hors
 * formulaire"), and the lines each one reads: computed by
 * `Pcg_821_2.compteDeResultat` when the model has one of them.
 */
// Not in the texts: 2033-B-SD (`resultatComptable` of the 2033-B module) has no box for these results, it goes from 270 to 310 directly
const OUTSIDE_2033B: Record<string, readonly string[]> = {
  GV: ['280', '294'],
  GW: ['270', '232', '264', '280', '294'],
  HI: ['290', '300'],
}
/** The totals of the model (PCG art. 821-2: every product and charge) that the forms also give. */
const STATEMENT_TOTALS = ['HL', 'HM', 'HN', '310'] as const

/** The first of `codes` the model has a value for. */
function firstOf(values: ReadonlyMap<string, number>, ...codes: string[]): number | undefined {
  for (const code of codes) if (values.has(code)) return values.get(code)
  return undefined
}

/**
 * The results of the income statement (PCG art. 821-2,
 * `Pcg_821_2.compteDeResultat`) from the lines of the model, in cents: operating
 * income and charges (FR and GF, or 232 and 264), joint operations (GH, GI),
 * financial income and charges (GP and GU, or 280 and 294), exceptional
 * income and charges (HD and HH, or 290 and 300). A result the model shows
 * on a line of its own (with accounts or children) is taken as it is.
 */
function resultsOf(values: ReadonlyMap<string, number>, produitsCents: number, chargesCents: number) {
  const ownOperating = firstOf(values, 'GG', '270')
  const ownFinancial = firstOf(values, 'GV')
  const ownExceptional = firstOf(values, 'HI')
  const m = (c: number) => money(c)
  const zero = <T extends string>(keys: readonly T[]) => Object.fromEntries(keys.map((k) => [k, money(0)])) as Record<T, ReturnType<typeof money>>
  const totals = Pcg_821_2.compteDeResultat({
    produitsDExploitationIn: { ...zero(['ventesDeMarchandises', 'productionVendue', 'productionStockee', 'productionImmobilisee', 'subventions', 'reprises', 'produitsDesCessions'] as const), autresProduits: m(ownOperating ?? firstOf(values, 'FR', '232') ?? 0) },
    chargesDExploitationIn: {
      ...zero(['achatsDeMarchandises', 'variationDeStocksDeMarchandises', 'achatsDeMatieres', 'variationDeStocksDeMatieres', 'autresAchatsEtChargesExternes', 'impotsEtTaxes', 'salaires', 'cotisationsSociales', 'dotationsAuxAmortissements', 'dotationsAuxDepreciationsDesImmobilisations', 'dotationsAuxDepreciationsDeLActifCirculant', 'dotationsAuxProvisions', 'valeursComptablesDesCessions'] as const),
      autresCharges: m(ownOperating === undefined ? (firstOf(values, 'GF', '264') ?? 0) : 0),
    },
    beneficeAttribueOuPerteTransfereeIn: m(values.get('GH') ?? 0),
    perteSupporteeOuBeneficeTransfereIn: m(values.get('GI') ?? 0),
    produitsFinanciersIn: { ...zero(['deParticipation', 'autresValeursMobilieresEtCreances', 'reprises', 'differencesPositivesDeChange', 'produitsDesCessions', 'produitsNetsSurCessionsDeVmp'] as const), autresInterets: m(ownFinancial ?? firstOf(values, 'GP', '280') ?? 0) },
    chargesFinancieresIn: { ...zero(['dotations', 'differencesNegativesDeChange', 'valeursComptablesDesCessions', 'chargesNettesSurCessionsDeVmp'] as const), interets: m(ownFinancial === undefined ? (firstOf(values, 'GU', '294') ?? 0) : 0) },
    produitsExceptionnelsIn: m(ownExceptional ?? firstOf(values, 'HD', '290') ?? 0),
    chargesExceptionnellesIn: m(ownExceptional === undefined ? (firstOf(values, 'HH', '300') ?? 0) : 0),
    participationDesSalariesIn: money(0),
    impotsSurLesBeneficesIn: money(0),
  })
  // HL, HM, HN and 310: the totals of the model's own lines, every product and charge it holds
  return {
    GV: cents(totals.resultatFinancier),
    GW: cents(totals.resultatCourantAvantImpots),
    HI: cents(totals.resultatExceptionnel),
    HL: produitsCents,
    HM: chargesCents,
    HN: produitsCents - chargesCents,
    '310': produitsCents - chargesCents,
  } as Record<string, number>
}

export interface BuildIncomeStatementInput {
  companyId: string
  fiscalYearId: string
  reportVariant: 'complete' | 'simplified'
  rules: IncomeStatementRule[]
  /** Balances of every account of the year, closing entries excluded. */
  accounts: AccountTotals[]
  /** Closing day of the fiscal year (yyyy-mm-dd): the millésime of the forms whose results are shown; today when absent. */
  closingDate?: string
}

function toAccountBalance(a: AccountTotals): AccountBalance {
  return {
    accountId: a.accountId ?? a.code,
    code: a.code,
    label: a.label ?? '',
    debit: fromCents(a.debitCents),
    credit: fromCents(a.creditCents),
    balance: fromCents(a.debitCents - a.creditCents),
  }
}

export function buildIncomeStatement(input: BuildIncomeStatementInput): IncomeStatementData & {
  warnings: string[]
  unmappedAccounts: AccountBalance[]
} {
  const rules = flattenRules(input.rules)
  const byId = new Map<string, IncomeStatementRule>(rules.map((r) => [r.id, r]))
  const leaves = leafRules(rules)
  const isAccounts = input.accounts.filter((a) => a.code.startsWith('6') || a.code.startsWith('7'))
  const allocation = allocateAccounts(rules, isAccounts, 'income-statement')

  const leafCents = new Map<string, { value: number; accounts: AccountTotals[] }>()
  for (const leaf of leaves) leafCents.set(leaf.id, { value: 0, accounts: [] })
  let produitsCents = 0
  let chargesCents = 0
  for (const a of allocation.allocations) {
    const section = sectionOf(byId.get(a.lineId)!, byId, 'income-statement')
    const value = contribution(a, section)
    const line = leafCents.get(a.lineId)!
    line.value += value
    line.accounts.push(a.account)
    if (section === 'charges') chargesCents += value
    else produitsCents += value
  }

  const childrenOf = new Map<string, IncomeStatementRule[]>()
  for (const rule of rules) {
    if (rule.parentId && byId.has(rule.parentId)) {
      const list = childrenOf.get(rule.parentId) ?? []
      list.push(rule)
      childrenOf.set(rule.parentId, list)
    }
  }
  const leafIds = new Set(leaves.map((l) => l.id))
  const closingDate = input.closingDate ?? lawToday()
  const formBoxes = resultBoxes(closingDate)
  const isFormula = (rule: IncomeStatementRule) =>
    !leafIds.has(rule.id) &&
    (childrenOf.get(rule.id)?.length ?? 0) === 0 &&
    !!rule.formCode &&
    (formBoxes.has(rule.formCode) || rule.formCode in OUTSIDE_2033B)

  // Values in cents of every non-formula line (sums bottom-up).
  const valueCents = new Map<string, number>()
  const computeValue = (rule: IncomeStatementRule, seen: Set<string>): number => {
    if (valueCents.has(rule.id)) return valueCents.get(rule.id)!
    if (seen.has(rule.id)) return 0
    seen.add(rule.id)
    let value = 0
    if (leafCents.has(rule.id)) value = leafCents.get(rule.id)!.value
    else
      for (const child of childrenOf.get(rule.id) ?? []) {
        if (!isFormula(child)) value += computeValue(child, seen)
      }
    valueCents.set(rule.id, value)
    return value
  }
  for (const rule of rules) if (!isFormula(rule)) computeValue(rule, new Set())

  // Intermediate results: an operand is the first non-formula line with that
  // form code (preferring a sum over a leaf of the same code), or a formula
  // line computed before it.
  const byFormCode = new Map<string, number>()
  for (const rule of [...rules].sort((a, b) => Number(leafIds.has(a.id)) - Number(leafIds.has(b.id)))) {
    if (rule.formCode && !isFormula(rule) && !byFormCode.has(rule.formCode)) {
      byFormCode.set(rule.formCode, valueCents.get(rule.id) ?? 0)
    }
  }
  // Every result of 2052-SD, 2053-SD and 2033-B-SD that has one of its boxes in this model (the scopes of the 2052, 2053
  // and 2033-B modules, result-forms.ts). A line of the model with that form code and children or accounts keeps
  // its own value.
  const forms = formResults(byFormCode, closingDate).results
  const fallback = resultsOf(byFormCode, produitsCents, chargesCents)
  for (const [code, cents] of forms) if (!byFormCode.has(code)) byFormCode.set(code, cents)
  // The totals of the statement (PCG art. 821-2) when the model has lines outside the boxes of the forms (a line without
  // a code, or with a code of no table): the forms then do not see every product and charge
  for (const code of STATEMENT_TOTALS) {
    if (byFormCode.has(code) && !forms.has(code)) continue
    if (forms.get(code) !== fallback[code]) byFormCode.set(code, fallback[code])
  }
  // The results 2033-B-SD does not print, on a simplified model
  const operandsHeld = new Set(byFormCode.keys())
  for (const [code, operands] of Object.entries(OUTSIDE_2033B)) {
    if (byFormCode.has(code) || !operands.some((op) => operandsHeld.has(op))) continue
    byFormCode.set(code, fallback[code])
  }
  for (const rule of rules.filter(isFormula)) {
    valueCents.set(rule.id, byFormCode.get(rule.formCode!) ?? 0)
  }

  const byOrder = (a: IncomeStatementRule, b: IncomeStatementRule) => a.order - b.order
  const build = (rule: IncomeStatementRule, seen: Set<string>): IncomeStatementLine => {
    seen.add(rule.id)
    const children = (childrenOf.get(rule.id) ?? [])
      .filter((c) => !seen.has(c.id))
      .sort(byOrder)
      .map((c) => build(c, seen))
    return {
      id: rule.id,
      lineLabel: rule.lineLabel,
      formCode: rule.formCode ?? undefined,
      value: fromCents(valueCents.get(rule.id) ?? 0),
      accounts: (leafCents.get(rule.id)?.accounts ?? []).map(toAccountBalance),
      children,
      hideLabel: rule.hideLabel ?? false,
      order: rule.order,
      notes: rule.notes ?? undefined,
    }
  }

  const seen = new Set<string>()
  const produitsLines: IncomeStatementLine[] = []
  const chargesLines: IncomeStatementLine[] = []
  for (const root of rules.filter((r) => !r.parentId || !byId.has(r.parentId)).sort(byOrder)) {
    const line = build(root, seen)
    if (sectionOf(root, byId, 'income-statement') === 'charges') chargesLines.push(line)
    else produitsLines.push(line)
  }

  const produits: IncomeStatementSection = { label: 'Produits', lines: produitsLines, total: fromCents(produitsCents) }
  const charges: IncomeStatementSection = { label: 'Charges', lines: chargesLines, total: fromCents(chargesCents) }

  const warnings: string[] = []
  const unmappedAccounts = allocation.unmapped.map(toAccountBalance)
  if (unmappedAccounts.length > 0) {
    warnings.push(
      `${plural(unmappedAccounts.length, 'compte')} ${pluralWord(unmappedAccounts.length, "n'est rattaché", 'ne sont rattachés')} à aucune ligne du compte de résultat : ${unmappedAccounts
        .map((a) => a.code)
        .join(', ')}. Rattachez-les à une ligne ou rétablissez la configuration par défaut (bouton Configuration).`
    )
  }
  for (const a of allocation.ambiguous) {
    warnings.push(
      `Le compte ${a.code} correspond à plusieurs lignes (${a.lineIds
        .map((id) => byId.get(id)?.lineLabel ?? id)
        .join(', ')}) : il n'est compté que dans la première.`
    )
  }

  const intermediate = (code: string) => (byFormCode.has(code) ? fromCents(byFormCode.get(code)!) : undefined)
  return {
    companyId: input.companyId,
    fiscalYearId: input.fiscalYearId,
    reportVariant: input.reportVariant,
    produits,
    charges,
    totalProduits: fromCents(produitsCents),
    totalCharges: fromCents(chargesCents),
    netResult: fromCents(produitsCents - chargesCents),
    intermediateResults: {
      resultatExploitation: intermediate('GG') ?? intermediate('270'),
      resultatFinancier: intermediate('GV'),
      resultatCourant: intermediate('GW'),
      resultatExceptionnel: intermediate('HI'),
    },
    warnings,
    unmappedAccounts,
    generatedAt: new Date(),
  }
}
