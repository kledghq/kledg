/**
 * Taxe sur les actifs non professionnels (CGI art. 235 ter C, created by
 * the loi n° 2026-103 du 19 février 2026 de finances pour 2026, art. 7;
 * version in force from 21 February 2026, LEGIARTI000053542687). Pure: the
 * loader passes the balances of the year's accounts.
 *
 * The tax (20 %, IV) is due for the exercices closed from 31 December 2026
 * (LF 2026, art. 7, II) by a company subject to IS which, at the closing,
 * meets three conditions (I, A):
 * 1° the market value of all its assets is 5 000 000 € or more ("égale ou
 *    supérieure");
 * 2° a natural person (with spouse, partner, ascendants, descendants and
 *    siblings counted as one) holds 50 % or more of the votes or financial
 *    rights, directly or indirectly, or controls it in fact;
 * 3° its passive income is more than 50 % ("plus de") of its operating and
 *    financial products of the exercice, reversals of provisions and
 *    depreciation left out. Passive income (I, B, 2): dividends, interest,
 *    royalties, author's rights, rents, and the proceeds of disposals of
 *    the assets that give them.
 * It is declared on an annex to the results return (V, 1°), paid at the
 * latest with the IS balance (VII, 1°, CGI art. 1668, 2), and is not
 * deductible (IX; CGI art. 39, 1, 4°).
 *
 * Kledg reads what the books say: the net book value of the assets (a
 * proxy of their market value, which the books do not hold) and the
 * passive share of the products. It cannot know who controls the company
 * nor value the assets taxed (II): the check says what to confirm. Passive
 * income read from the accounts:
 * - 751 redevances (concessions, brevets, licences, marques, droits
 *   d'auteur), 752 revenus des immeubles non affectés, 7083 locations
 *   diverses;
 * - 761 to 764 (participations, autres immobilisations financières,
 *   créances, valeurs mobilières), 767 produits nets sur cessions de
 *   valeurs mobilières, 768 autres produits financiers;
 * - 706 of an SCI, whose prestations de services are its rents.
 */

import { z } from 'zod'
import * as Cgi235terc from '@kledg/law/Cgi_235_ter_c'
import { exercicesConcernes } from '@kledg/law/Loi_2026_103_7'
import { cents, date, decimal, decimalOf, isoDate, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { formatLawDay } from '@/lib/utils/law-format'
import { MAX_AMOUNT_CENTS } from '@/lib/utils/money'

import type { AccountTotals } from '@/lib/reports/statements/allocation'

/**
 * Sub-account where Kledg expects the tax when it is booked: 6351 impôts
 * directs (sauf impôts sur les bénéfices), a sub-account the PCG leaves
 * free (63511 to 63514 and 63518 are used).
 */
export const NON_PROFESSIONAL_ASSETS_ACCOUNT = '63516'

const PASSIVE_ROOTS = ['751', '752', '7083', '761', '762', '763', '764', '767', '768']

/** Credit balance of the accounts matching `test`. */
const credit = (accounts: readonly AccountTotals[], test: (code: string) => boolean) =>
  accounts.filter((a) => test(a.code)).reduce((s, a) => s + a.creditCents - a.debitCents, 0)

/**
 * Passive income and the operating and financial products of the year
 * (classes 70 to 76, reversals of class 78 left out), credit balances.
 */
export function passiveIncomeOf(accounts: readonly AccountTotals[], options: { rentsIn706: boolean }): { passiveCents: number; productsCents: number } {
  const isProduct = (code: string) => /^7[0-6]/.test(code)
  const isPassive = (code: string) => PASSIVE_ROOTS.some((root) => code.startsWith(root)) || (options.rentsIn706 && code.startsWith('706'))
  return { passiveCents: Math.max(credit(accounts, isPassive), 0), productsCents: Math.max(credit(accounts, isProduct), 0) }
}

/**
 * Net book value of the assets at the closing: fixed assets, stocks and
 * cash net of their depreciation (classes 2, 3 and 5 with 28, 29, 39, 59),
 * the debit balances of class 4 net of the impairments of 49. The accounts
 * of the year carry the opening entries, so the balances are those of the
 * closing.
 */
export function bookAssetsCents(accounts: readonly AccountTotals[]): number {
  let total = 0
  let receivables = 0
  let impairments = 0
  for (const a of accounts) {
    const balance = a.debitCents - a.creditCents
    const cls = a.code[0]
    if (cls === '2' || cls === '3' || cls === '5') total += balance
    else if (a.code.startsWith('49')) impairments += balance
    else if (cls === '4' && balance > 0) receivables += balance
  }
  return Math.max(total + Math.max(receivables + impairments, 0), 0)
}

export interface NonProfessionalAssetsInput {
  /** Last day of the exercice. */
  endDate: string
  accounts: readonly AccountTotals[]
  /** The company is an SCI: its 706 holds rents. */
  rentsIn706: boolean
}

export interface NonProfessionalAssetsTest {
  /** The exercice closes before 31 December 2026: the tax does not exist for it. */
  applies: boolean
  assetsCents: number
  passiveCents: number
  productsCents: number
  /** Assets of 5 M€ or more by their book value. */
  assetsOver: boolean
  /** Passive income above half the products (strictly). */
  passiveOver: boolean
  /** The two conditions Kledg can read are met: the user confirms the third. */
  possible: boolean
  /** First closing day the tax is due for (`firstClosing`); null when @kledg/law holds no text for the day. */
  firstClosing: string | null
}

export function nonProfessionalAssetsTest(input: NonProfessionalAssetsInput): NonProfessionalAssetsTest {
  const assetsCents = bookAssetsCents(input.accounts)
  const { passiveCents, productsCents } = passiveIncomeOf(input.accounts, { rentsIn706: input.rentsIn706 })
  // The conditions of I, A, 1° and 3° from @kledg/law (the holding of 2° is the user's to confirm)
  const rule = taxOf(input.endDate, { assetsCents, naturalPersonShare: 0, decisionPowerInFact: false, passiveCents, productsCents, baseCents: 0 })
  // The exercices closed from `firstClosing` (loi n° 2026-103 du 19 février 2026, art. 7, II)
  const applies = rule !== null && rule.exerciceConcerne
  const assetsOver = rule !== null && rule.conditionActifs
  const passiveOver = rule !== null && productsCents > 0 && rule.conditionRevenusPassifs
  return { applies, assetsCents, passiveCents, productsCents, assetsOver, passiveOver, possible: applies && assetsOver && passiveOver, firstClosing: rule ? firstClosingOf(input.endDate) : null }
}

/** Passive share in whole percent, rounded down (shown in the check). */
export function passiveSharePercent(test: Pick<NonProfessionalAssetsTest, 'passiveCents' | 'productsCents'>): number {
  return test.productsCents > 0 ? Math.floor((test.passiveCents * 100) / test.productsCents) : 0
}

/**
 * The figures of the tax on `asOf` the check cites, from @kledg/law
 * `Cgi_235_ter_c.taxeActifsNonProfessionnels`: its rate (a fraction), the market value
 * of the assets from which it may be due (I, A, 1°), and the share of the
 * rights held by a natural person from which it is (I, A, 2°), in basis
 * points. Null when the law holds no text on that day.
 */
export function nonProfessionalAssetsFigures(asOf: string): { rate: number; assetsFromCents: number; holdingFromBp: number } | null {
  const rules = taxOf(asOf, { assetsCents: 0, naturalPersonShare: 0, decisionPowerInFact: false, passiveCents: 0, productsCents: 0, baseCents: 0 })
  if (!rules) return null
  return { rate: percentOf(rules.taux) / 100, assetsFromCents: cents(rules.seuilActifs), holdingFromBp: Math.round(percentOf(rules.seuilDetention) * 100) }
}

/**
 * What the books cannot tell about the tax (CorporateTaxReturn.nonProfessionalAssets),
 * typed by the user on the IS page: the market value of all the assets at the closing
 * (I, A, 1°; absent: their net book value), the highest share of the rights held by a
 * natural person with the family of I, B, 1 (absent: the largest natural person
 * shareholder recorded), control in fact, and the base of II (market value of the
 * non-professional assets, after their debts and professional use; absent: the tax is
 * not computed).
 */
export const NonProfessionalAssetsFactsSchema = z.object({
  assetsMarketValueCents: z.number({ error: 'Montant invalide' }).int('Montant en centimes entiers').min(0, 'Le montant ne peut pas être négatif').max(MAX_AMOUNT_CENTS, 'Montant trop élevé').optional(),
  naturalPersonSharePercent: z.number({ error: 'Pourcentage invalide' }).min(0, 'Pourcentage invalide').max(100, 'Pourcentage invalide').optional(),
  decisionPowerInFact: z.boolean().optional(),
  baseCents: z.number({ error: 'Montant invalide' }).int('Montant en centimes entiers').min(0, 'Le montant ne peut pas être négatif').max(MAX_AMOUNT_CENTS, 'Montant trop élevé').optional(),
})
export type NonProfessionalAssetsFacts = z.infer<typeof NonProfessionalAssetsFactsSchema>

/** The stored facts, or none when the JSON is not valid (an older shape): never a guess. */
export function parseNonProfessionalAssetsFacts(value: unknown): NonProfessionalAssetsFacts {
  const parsed = NonProfessionalAssetsFactsSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : {}
}

export interface NonProfessionalAssetsTaxResult {
  /** Market value of the assets used, and whether it is the user's (else the net book value). */
  assetsCents: number
  assetsFrom: 'typed' | 'books'
  /** Share of a natural person used, in percent, and where it comes from; null: unknown (counted as 0). */
  sharePercent: number | null
  shareFrom: 'typed' | 'shareholders' | null
  decisionPowerInFact: boolean
  passiveCents: number
  productsCents: number
  assetsConditionMet: boolean
  holdingConditionMet: boolean
  passiveIncomeConditionMet: boolean
  /** The three conditions are met. */
  due: boolean
  ratePercent: number
  /** Base typed, and the tax at the rate of IV; null when the base is not typed. */
  baseCents: number | null
  taxCents: number | null
  /** How the tax is declared and paid (`Cgi_235_ter_c.paiement`): an annex to the result return details its computation, paid spontaneously by the IS balance day; null when @kledg/law holds no text. */
  filing: { annexToResultReturn: boolean; paymentDeadline: string } | null
}

/**
 * The tax of CGI art. 235 ter C for the exercice closed on `endDate`
 * (`Cgi_235_ter_c.taxeActifsNonProfessionnels` of @kledg/law), on the facts typed and what
 * Kledg reads in the books. Null when the exercice is not one the tax
 * concerns (closed before `firstClosing`) or @kledg/law holds no text.
 */
export function nonProfessionalAssetsTaxOf(input: NonProfessionalAssetsInput & { facts: NonProfessionalAssetsFacts; largestNaturalPersonPercent: number | null }): NonProfessionalAssetsTaxResult | null {
  const { facts } = input
  const assetsFrom = facts.assetsMarketValueCents !== undefined ? 'typed' : 'books'
  const assetsCents = facts.assetsMarketValueCents ?? bookAssetsCents(input.accounts)
  const shareFrom = facts.naturalPersonSharePercent !== undefined ? 'typed' : input.largestNaturalPersonPercent !== null ? 'shareholders' : null
  const sharePercent = facts.naturalPersonSharePercent ?? input.largestNaturalPersonPercent
  const { passiveCents, productsCents } = passiveIncomeOf(input.accounts, { rentsIn706: input.rentsIn706 })
  const decisionPowerInFact = facts.decisionPowerInFact ?? false
  const rule = taxOf(input.endDate, { assetsCents, naturalPersonShare: (sharePercent ?? 0) / 100, decisionPowerInFact, passiveCents, productsCents, baseCents: facts.baseCents ?? 0 })
  if (!rule || !rule.exerciceConcerne) return null
  const passiveIncomeConditionMet = productsCents > 0 && rule.conditionRevenusPassifs
  const due = rule.conditionActifs && rule.conditionDetention && passiveIncomeConditionMet
  return {
    assetsCents,
    assetsFrom,
    sharePercent,
    shareFrom,
    decisionPowerInFact,
    passiveCents,
    productsCents,
    assetsConditionMet: rule.conditionActifs,
    holdingConditionMet: rule.conditionDetention,
    passiveIncomeConditionMet,
    due,
    ratePercent: Math.round(decimalOf(rule.taux) * 10_000) / 100,
    baseCents: facts.baseCents ?? null,
    taxCents: facts.baseCents === undefined ? null : due ? cents(rule.taxe) : 0,
    filing: filingOf(input.endDate),
  }
}

/** How the tax of the exercice closed on `endDate` is declared and paid (CGI art. 235 ter C, V, 1° and VII, 1°; CGI art. 1668, 2). The article names no form and the relevé de solde 2572-SD no line: the annex is drafted by the company. */
function filingOf(endDate: string): NonProfessionalAssetsTaxResult['filing'] {
  if (textInForce(Cgi235terc, endDate) === null) return null
  const law = Cgi235terc.paiement({ dateAppreciationIn: date(endDate) })
  return { annexToResultReturn: law.annexeALaDeclarationDeResultat, paymentDeadline: isoDate(law.dateLimiteDePaiement) }
}

/** Cgi_235_ter_c.taxeActifsNonProfessionnels on the closing day; null when @kledg/law holds no text for it. */
function taxOf(endDate: string, f: { assetsCents: number; naturalPersonShare: number; decisionPowerInFact: boolean; passiveCents: number; productsCents: number; baseCents: number }) {
  if (textInForce(Cgi235terc, endDate) === null) return null
  if (f.naturalPersonShare < 0 || f.naturalPersonShare > 1) throw new RangeError(`naturalPersonShare must be between 0 and 1, got ${f.naturalPersonShare}`)
  return Cgi235terc.taxeActifsNonProfessionnels({
    dateAppreciationIn: date(endDate),
    valeurVenaleDesActifsIn: positiveMoney(f.assetsCents, 'assetsMarketValueCents'),
    partDetenueParUnePersonnePhysiqueIn: decimal(f.naturalPersonShare),
    pouvoirDeDecisionEnFaitIn: f.decisionPowerInFact,
    revenusPassifsIn: positiveMoney(f.passiveCents, 'passiveIncomeCents'),
    produitsExploitationEtFinanciersIn: positiveMoney(f.productsCents, 'operatingAndFinancialIncomeCents'),
    assietteIn: positiveMoney(f.baseCents, 'baseCents'),
  })
}

// LAW-IN-KLEDG: the first exercice of the tax read beside CGI art. 235 ter C, loi n° 2026-103, art. 7, II (Loi_2026_103_7.exercicesConcernes)
/** First closing day the tax concerns (loi n° 2026-103 du 19 février 2026, art. 7, II). */
const firstClosingOf = (endDate: string) => isoDate(exercicesConcernes({ dateAppreciationIn: date(endDate) }).premiereCloture)

const positiveMoney = (amountCents: number, name: string) => {
  if (amountCents < 0) throw new RangeError(`${name} must not be negative, got ${amountCents}`)
  return money(amountCents, name)
}

/** A payment date of the deadline calendar (lib/deadlines/rules.ts, rule taxe-actifs-non-professionnels). */
export interface NonProfessionalAssetsDeadline {
  key: string
  ruleId: 'taxe-actifs-non-professionnels'
  legalDate: string
  label: string
  form: string
  note: string
}

/**
 * The payment of the tax of an exercice whose base is typed on the IS page
 * (the company reckons it is due): its last day from
 * `Cgi_235_ter_c.paiement`. None for an exercice the tax does not
 * concern, or a day @kledg/law holds no text for.
 */
export function nonProfessionalAssetsDeadline(endDate: string, facts: NonProfessionalAssetsFacts): NonProfessionalAssetsDeadline | null {
  if (!facts.baseCents || facts.baseCents <= 0) return null
  if (textInForce(Cgi235terc, endDate) === null || endDate < firstClosingOf(endDate)) return null
  const filing = filingOf(endDate)
  if (!filing) return null
  return {
    key: endDate,
    ruleId: 'taxe-actifs-non-professionnels',
    legalDate: filing.paymentDeadline,
    label: `Taxe sur les actifs non professionnels de l’exercice clos le ${formatLawDay(endDate)}`,
    form: 'Annexe à la déclaration de résultat',
    note: `Payée spontanément au plus tard à la date du solde de l’impôt sur les sociétés, déclarée sur une annexe à la déclaration de résultat qui détaille son calcul (CGI, art. 235 ter C, V et VII). Base saisie\u00a0: Kledg calcule la taxe sur la page Impôt sur les sociétés.`,
  }
}
