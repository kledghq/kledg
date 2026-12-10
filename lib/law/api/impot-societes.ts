/** Impôt sur les sociétés. */

import * as R from '../runtime'
import { art, cents, count, day, money, type Dated, type LawSource } from './common'
import * as Is from '../generated/Impot_societes_taux'

// Impôt sur les sociétés (CGI art. 219, I)

/** Whole calendar months when the exercice runs from a 1st to a month end, else days. */
export type ExerciceLength = { months: number } | { days: number }

export interface CorporateTaxInput {
  /** Closing day of the exercice. */
  asOf: string
  taxableProfitCents: number
  /** Chiffre d'affaires of the exercice (sum of the group for a parent company). */
  turnoverCents: number
  length: ExerciceLength
  capitalFullyPaidUp: boolean
  /** Held continuously for 75 % at least by natural persons (directly or through a company meeting the same conditions). */
  heldByNaturalPersons75: boolean
}

export interface CorporateTax {
  /** Taxable profit rounded to the euro (0 for a loss). */
  roundedProfitCents: number
  turnoverTwelveMonthsCents: number
  reducedRateApplies: boolean
  reducedRateCeilingCents: number
  reducedBaseCents: number
  normalBaseCents: number
  reducedTaxCents: number
  normalTaxCents: number
  taxCents: number
}

const ROUNDING = art('CGI, art. 1657, 1', 'LEGIARTI000051219510')
const IS_SOURCES: Record<Exclude<Is.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Cgi219_2023: [art('CGI, art. 219, I (version 2023-2026)', 'LEGIARTI000046868562'), ROUNDING],
  Cgi219_2026: [art('CGI, art. 219, I', 'LEGIARTI000053542939'), ROUNDING],
}

/** IS at 15 % (up to 42 500 € per twelve months, eligible SMEs) and 25 %, each rounded to the euro. */
export function corporateTax(input: CorporateTaxInput): Dated<CorporateTax> {
  const asOf = day(input.asOf)
  const { texte } = Is.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  const length = 'months' in input.length ? Is.DureeExercice.MoisEntiers(count(input.length.months, 'length.months')) : Is.DureeExercice.Jours(count(input.length.days, 'length.days'))
  const r = Is.impotSurLesSocietes({
    dateAppreciationIn: asOf,
    beneficeImposableIn: money(input.taxableProfitCents, 'taxableProfitCents'),
    chiffreAffairesIn: money(input.turnoverCents, 'turnoverCents'),
    dureeExerciceIn: length,
    capitalEntierementLibereIn: input.capitalFullyPaidUp,
    detentionPersonnesPhysiquesIn: input.heldByNaturalPersons75,
  })
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: IS_SOURCES[texte.tag],
    roundedProfitCents: cents(r.beneficeArrondi),
    turnoverTwelveMonthsCents: cents(r.chiffreAffairesDouzeMois),
    reducedRateApplies: r.tauxReduitApplicable,
    reducedRateCeilingCents: cents(r.plafondTauxReduit),
    reducedBaseCents: cents(r.baseTauxReduit),
    normalBaseCents: cents(r.baseTauxNormal),
    reducedTaxCents: cents(r.impotTauxReduit),
    normalTaxCents: cents(r.impotTauxNormal),
    taxCents: cents(r.impot),
  }
}
