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

import { nonProfessionalAssetsTax } from '@kledg/law'
import { largestWhere } from '@/lib/utils/largest-where'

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
  const rule = nonProfessionalAssetsTax({ asOf: input.endDate, assetsMarketValueCents: assetsCents, naturalPersonShare: 0, passiveIncomeCents: passiveCents, operatingAndFinancialIncomeCents: productsCents, baseCents: 0 })
  // The exercices closed from `firstClosing` (loi n° 2026-103 du 19 février 2026, art. 7, II)
  const applies = rule.applicable && rule.exerciceConcerned
  const assetsOver = rule.applicable && rule.assetsConditionMet
  const passiveOver = rule.applicable && productsCents > 0 && rule.passiveIncomeConditionMet
  return { applies, assetsCents, passiveCents, productsCents, assetsOver, passiveOver, possible: applies && assetsOver && passiveOver, firstClosing: rule.applicable ? rule.firstClosing : null }
}

/** Passive share in whole percent, rounded down (shown in the check). */
export function passiveSharePercent(test: Pick<NonProfessionalAssetsTest, 'passiveCents' | 'productsCents'>): number {
  return test.productsCents > 0 ? Math.floor((test.passiveCents * 100) / test.productsCents) : 0
}

/** Upper bound of the search of the assets threshold, in euros (10 Md€). */
const SEARCH_MAX_EUROS = 10_000_000_000

// LAW-MISSING: a parameter function giving the figures of the tax on non-professional assets (CGI art. 235 ter C: its rate, the 5 000 000 € of assets of I, A, 1° and the 50 % held by a natural person of I, A, 2°), e.g. nonProfessionalAssetsTaxRules({ asOf }); read meanwhile from nonProfessionalAssetsTax
/**
 * The figures of the tax on `asOf` the check cites, read from @kledg/law
 * `nonProfessionalAssetsTax`: its rate (a fraction), the market value of
 * the assets from which it may be due (I, A, 1°), and the share of the
 * rights held by a natural person from which it is (I, A, 2°), in basis
 * points. Null when the law holds no text on that day.
 */
export function nonProfessionalAssetsFigures(asOf: string): { rate: number; assetsFromCents: number; holdingFromBp: number } | null {
  const run = (assetsCents: number, share: number) => nonProfessionalAssetsTax({ asOf, assetsMarketValueCents: assetsCents, naturalPersonShare: share, passiveIncomeCents: 0, operatingAndFinancialIncomeCents: 0, baseCents: 0 })
  const probe = run(0, 0)
  if (!probe.applicable) return null
  const assetsBelow = largestWhere(SEARCH_MAX_EUROS, (euros) => {
    const r = run(euros * 100, 0)
    return r.applicable && !r.assetsConditionMet
  })
  const holdingBelow = largestWhere(10_000, (bp) => {
    const r = run(0, bp / 10_000)
    return r.applicable && !r.holdingConditionMet
  })
  if (assetsBelow === null || assetsBelow >= SEARCH_MAX_EUROS || holdingBelow === null || holdingBelow >= 10_000) return null
  return { rate: probe.rate, assetsFromCents: (assetsBelow + 1) * 100, holdingFromBp: holdingBelow + 1 }
}
