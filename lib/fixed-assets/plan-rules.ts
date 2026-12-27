/**
 * Legal checks of a depreciation plan when a fixed asset is created or
 * changed (server side: reads the rules of @kledg/law). A refusal is a
 * rule the text leaves no room on; a warning is a judgment the company
 * keeps (French, shown with the saved asset).
 *
 * - Declining method (CGI ann. II art. 22,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006293688):
 *   open to the listed equipment only, and "sont exclus du bénéfice de
 *   l'amortissement dégressif les biens qui étaient déjà usagés au moment
 *   de leur acquisition par l'entreprise ainsi que ceux dont la durée
 *   normale d'utilisation est inférieure à trois ans". Used when acquired
 *   and under three years: refused. The listed categories (industrial
 *   equipment and tools, handling equipment, office machines except
 *   typewriters, research equipment, storage installations, hotel
 *   buildings and equipment...) are a judgment: Kledg refuses the accounts
 *   that are no equipment at all (intangible assets, land, financial
 *   assets) and warns on the others.
 * - Development costs and goodwill (PCG art. 214-3): development costs
 *   "sont amortis sur la durée d'utilisation estimée du projet. Si cette
 *   durée ne peut être déterminée de façon fiable, ils sont amortis sur
 *   une durée maximale de 5 ans"; goodwill whose life is limited "est
 *   amorti sur la durée d'utilisation ou, si cette durée ne peut être
 *   déterminée de manière fiable, sur 10 ans".
 * - Depreciable amount (PCG art. 214-4): "sa valeur brute sous déduction
 *   de sa valeur résiduelle", the residual value counting only "lorsqu'elle
 *   est à la fois significative et mesurable": the depreciable amount of
 *   an asset (fixed_assets.amortizableAmount) is never above its gross
 *   value.
 */

import * as Cgian2_22 from '@kledg/law/Cgian2_22'
import * as Pcg_214_3 from '@kledg/law/Pcg_214_3'
import * as Pcg_214_4 from '@kledg/law/Pcg_214_4'
import { absent, cents, date, decimal, money, optional, textInForce, UNIT } from '@kledg/law/valeurs'
import { decliningDurationRefusal } from './depreciation-plan'

/** Development costs (203). */
export const isDevelopmentCostsAccount = (code: string) => code.startsWith('203')
/** Goodwill, "fonds commercial" (207). */
export const isGoodwillAccount = (code: string) => code.startsWith('207')

/** Accounts that are never equipment of CGI ann. II art. 22: intangible assets (20), land (211, 212), financial assets (26, 27). */
function neverDecliningAccount(code: string): boolean {
  return /^(20|211|212|26|27)/.test(code)
}

/**
 * Why the declining method is refused, or null: asset used when acquired,
 * normal duration of use under three years, or an account that is no
 * equipment. `asOf` is the acquisition day (yyyy-mm-dd).
 */
export function decliningRefusal(input: { asOf: string; durationYears: number | null; acquiredUsed: boolean; assetAccountCode?: string | null }): string | null {
  const rule = textInForce(Cgian2_22, input.asOf)
    ? Cgian2_22.amortissementDegressifOuvert({
        dateAppreciationIn: date(input.asOf),
        categorieEnumereeIn: true,
        bienUsageALAcquisitionIn: input.acquiredUsed,
        dureeNormaleIn: decimal(input.durationYears ?? Number.MAX_SAFE_INTEGER),
      })
    : null
  // Before 1996-07-18 @kledg/law holds no version of the article: the same checks, read from the current text
  const excludedAsUsed = rule ? rule.excluBienUsage : input.acquiredUsed
  if (excludedAsUsed) {
    return "L'amortissement dégressif est exclu pour un bien déjà usagé au moment de son acquisition (CGI, annexe II, art. 22) : choisissez l'amortissement linéaire."
  }
  const byDuration = decliningDurationRefusal(input.durationYears, input.asOf)
  if (byDuration) return byDuration
  if (input.assetAccountCode && neverDecliningAccount(input.assetAccountCode)) {
    return `L'amortissement dégressif est réservé aux biens d'équipement énumérés par l'article 22 de l'annexe II au CGI (matériels et outillages, matériels de manutention, machines de bureau, installations...) : une immobilisation du compte ${input.assetAccountCode} n'en fait pas partie, choisissez l'amortissement linéaire.`
  }
  return null
}

/** Reminder that the listed categories of the declining method are the company's judgment; null for another method. */
export function decliningCategoryWarning(method: string, assetAccountCode: string | null | undefined): string | null {
  if (method !== 'declining') return null
  const account = assetAccountCode ? ` (compte ${assetAccountCode})` : ''
  return `Amortissement dégressif : vérifiez que le bien${account} relève d'une catégorie de l'article 22 de l'annexe II au CGI ou du 2 de l'article 39 A du CGI (matériels et outillages industriels, de manutention, machines de bureau, matériels de recherche, installations de magasinage, investissements hôteliers...). Les locaux servant à l'exercice de la profession en sont exclus.`
}

/**
 * Warnings on the useful life of development costs and goodwill (PCG
 * art. 214-3), from the account of the asset.
 */
export function usefulLifeWarnings(input: { assetAccountCode: string; method: string; durationYears: number | null }): string[] {
  const warnings: string[] = []
  const depreciated = input.method !== 'none'
  if (isDevelopmentCostsAccount(input.assetAccountCode)) {
    const cap = periodYears(Pcg_214_3.Nature.FraisDeDeveloppement(UNIT), false) ?? 5
    if (!depreciated) {
      warnings.push(`Les frais de développement s'amortissent sur la durée d'utilisation estimée du projet, sur ${cap} ans au plus quand elle ne peut pas être déterminée de façon fiable (PCG, art. 214-3) : indiquez un plan d'amortissement.`)
    } else if (input.durationYears !== null && input.durationYears > cap) {
      warnings.push(`Frais de développement amortis sur ${input.durationYears} ans : au-delà de ${cap} ans, la durée d'utilisation du projet doit pouvoir être déterminée de façon fiable (PCG, art. 214-3).`)
    }
  }
  if (isGoodwillAccount(input.assetAccountCode) && depreciated) {
    const fallback = periodYears(Pcg_214_3.Nature.FondsCommercial(UNIT), true) ?? 10
    if (input.durationYears !== null && input.durationYears > fallback) {
      warnings.push(`Fonds commercial amorti sur ${input.durationYears} ans : il ne s'amortit que si sa durée d'utilisation est limitée, sur cette durée ou sur ${fallback} ans quand elle ne peut pas être déterminée de manière fiable (PCG, art. 214-3).`)
    } else {
      warnings.push(`Le fonds commercial est présumé avoir une durée d'utilisation non limitée : il ne s'amortit que si cette durée est limitée (PCG, art. 214-1 et 214-3), ou sur ${fallback} ans sur option d'une petite entreprise (C. com., art. L123-16).`)
    }
  }
  return warnings
}

/** The depreciation period of PCG art. 214-3 (`Pcg_214_3.dureeAmortissement`) when the useful life cannot be estimated reliably, in years; null when not depreciated. */
function periodYears(natureIn: Pcg_214_3.Nature, limitedLife: boolean): number | null {
  const years = optional(Pcg_214_3.dureeAmortissement({ natureIn, dureeEstimeeIn: absent, dureeLimiteeIn: limitedLife, optionDixAnsIn: false }).dureeAnnees)
  return years === null ? null : Number(years)
}

/**
 * Refusal of a depreciable amount above the gross value (PCG art. 214-4:
 * gross value less the residual value), or null. Amounts in cents.
 */
export function depreciableAmountRefusal(grossCents: number, amortizableCents: number | null): string | null {
  if (amortizableCents === null) return null
  // The largest depreciable amount of the article: a residual value of zero
  const ceiling = cents(Pcg_214_4.montantAmortissable({ valeurBruteIn: money(grossCents, 'grossCents'), valeurResiduelleIn: money(0), residuelleSignificativeEtMesurableIn: true }).montant)
  if (amortizableCents <= ceiling) return null
  return "Le montant amortissable ne peut pas dépasser la valeur d'acquisition : c'est la valeur brute diminuée de la valeur résiduelle, quand celle-ci est significative et mesurable (PCG, art. 214-4)."
}
