/**
 * Lines of the official forms of fixed assets and depreciation, 2026
 * editions, and the PCG accounts each line reads (pure module):
 *
 * - 2054-SD "Immobilisations" (régime réel normal, CGI art. 53 A): cadre A,
 *   gross value at the start, increases from a revaluation, acquisitions,
 *   creations, contributions and transfers; cadre B, transfers out, disposals
 *   or retirements, gross value at the end, original value of revalued items;
 * - 2055-SD "Amortissements", cadre A: depreciation at the start, allowances,
 *   decreases (items that left the assets, reversals), depreciation at the end;
 * - 2033-C-SD (régime simplifié, CGI art. 302 septies A bis), cadres I and II.
 *
 * The box of each line and column comes from @kledg/law
 * (`F2050_<millésime>_2054`, `F2050_<millésime>_2055` and `F2033_<millésime>_2033_c`, by the line ids below, for the millésime of the
 * closing: lib/annexe/movements.ts); the lines, their order and totals are
 * those of the forms.
 *
 * Account mapping (PCG art. 1121-1, chart of accounts as amended by règlement
 * ANC 2022-06): prefixes, the most specific prefix wins, like the balance
 * sheet mapping (lib/reports/statements/allocation.ts). Gross values are the
 * accounts 20 to 27, except 269 and 279 (versements restant à effectuer,
 * a debt), depreciation the accounts 28; impairments (29) are not
 * depreciation and appear on the provisions note (2056, 2033-D).
 */

export type Rubrique = 'intangible' | 'tangible' | 'financial'

/** Columns of 2054-SD: cadre A (opening, revaluation, increase), cadre B (transferOut, disposal, closing, origin). */
export type AssetColumn = 'opening' | 'revaluation' | 'increase' | 'transferOut' | 'disposal' | 'closing' | 'origin'
/** Columns of 2055-SD cadre A and 2033-C-SD cadre II. */
export type DepreciationColumn = 'opening' | 'allowance' | 'decrease' | 'closing'
/** Columns of 2033-C-SD cadre I (increases include revaluations, decreases include transfers). */
export type SimplifiedAssetColumn = 'opening' | 'increase' | 'decrease' | 'closing'

export interface FormLineDef<C extends string> {
  kind: 'line'
  id: string
  label: string
  rubrique: Rubrique
  prefixes: readonly string[]
  /** The columns of its form (type only: the boxes come from @kledg/law). */
  columns?: readonly C[]
}

export interface FormTotalDef<C extends string> {
  kind: 'total'
  id: string
  label: string
  /** Ids of the lines summed. */
  of: readonly string[]
  columns?: readonly C[]
}

export type FormEntryDef<C extends string> = FormLineDef<C> | FormTotalDef<C>

const line = <C extends string>(id: string, label: string, rubrique: Rubrique, prefixes: string[]): FormLineDef<C> => ({ kind: 'line', id, label, rubrique, prefixes })
const total = <C extends string>(id: string, label: string, of: string[]): FormTotalDef<C> => ({ kind: 'total', id, label, of })

const TANGIBLE_2054 = ['land', 'buildingsOwn', 'buildingsOther', 'buildingFixtures', 'equipment', 'generalFixtures', 'transport', 'office', 'otherTangible', 'inProgress', 'advances']
const FINANCIAL_2054 = ['equityMethod', 'otherParticipations', 'otherSecurities', 'loans']

/** Form 2054-SD 2026. Frais d'établissement (total I) and autres incorporelles (total II) are one line each. */
export const FORM_2054: readonly FormEntryDef<AssetColumn>[] = [
  line('establishment', "Frais d'établissement et de développement (total I)", 'intangible', ['201', '203']),
  line('otherIntangible', "Autres postes d'immobilisations incorporelles (total II)", 'intangible', ['20', '232', '237']),
  line('land', 'Terrains', 'tangible', ['211', '212']),
  line('buildingsOwn', 'Constructions sur sol propre', 'tangible', ['213']),
  line('buildingsOther', "Constructions sur sol d'autrui", 'tangible', ['214']),
  line('buildingFixtures', 'Installations générales, agencements, aménagements des constructions', 'tangible', ['2135', '2145']),
  line('equipment', 'Installations techniques, matériel et outillage industriels', 'tangible', ['215']),
  line('generalFixtures', 'Installations générales, agencements, aménagements divers', 'tangible', ['2181']),
  line('transport', 'Matériel de transport', 'tangible', ['2182']),
  line('office', 'Matériel de bureau et informatique, mobilier', 'tangible', ['2183', '2184']),
  line('otherTangible', 'Emballages récupérables et divers', 'tangible', ['21', '218', '22']),
  line('inProgress', 'Immobilisations corporelles en cours', 'tangible', ['23', '231']),
  line('advances', 'Avances et acomptes', 'tangible', ['238']),
  total('tangibleTotal', 'Total III (immobilisations corporelles)', TANGIBLE_2054),
  // Kledg's chart has no account for titres mis en équivalence: the line is always empty
  line('equityMethod', 'Participations évaluées par mise en équivalence', 'financial', []),
  line('otherParticipations', 'Autres participations', 'financial', ['26']),
  line('otherSecurities', 'Autres titres immobilisés', 'financial', ['271', '272', '273', '277']),
  line('loans', 'Prêts et autres immobilisations financières', 'financial', ['27', '267', '268']),
  total('financialTotal', 'Total IV (immobilisations financières)', FINANCIAL_2054),
  total('grandTotal', 'Total général (I + II + III + IV)', ['establishment', 'otherIntangible', ...TANGIBLE_2054, ...FINANCIAL_2054]),
]

const INTANGIBLE_2055 = ['establishment', 'goodwill', 'otherIntangible']
const TANGIBLE_2055 = ['land', 'buildingsOwn', 'buildingsOther', 'buildingFixtures', 'equipment', 'generalFixtures', 'transport', 'office', 'otherTangible']

/** Form 2055-SD 2026, cadre A (amortissements techniques). */
export const FORM_2055: readonly FormEntryDef<DepreciationColumn>[] = [
  line('establishment', "Frais d'établissement et de développement", 'intangible', ['2801', '2803']),
  line('goodwill', 'Fonds commercial', 'intangible', ['2806', '2807']),
  line('otherIntangible', 'Autres immobilisations incorporelles', 'intangible', ['280']),
  total('intangibleTotal', 'Total I (incorporelles)', INTANGIBLE_2055),
  line('land', 'Terrains', 'tangible', ['2811', '2812']),
  line('buildingsOwn', 'Constructions sur sol propre', 'tangible', ['2813']),
  line('buildingsOther', "Constructions sur sol d'autrui", 'tangible', ['2814']),
  line('buildingFixtures', 'Installations générales, agencements et aménagements des constructions', 'tangible', ['28135', '28145']),
  line('equipment', 'Installations techniques, matériel et outillage industriels', 'tangible', ['2815']),
  line('generalFixtures', 'Installations générales, agencements, aménagements divers', 'tangible', ['28181']),
  line('transport', 'Matériel de transport', 'tangible', ['28182']),
  line('office', 'Matériel de bureau et informatique, mobilier', 'tangible', ['28183', '28184']),
  line('otherTangible', 'Emballages récupérables et divers', 'tangible', ['28', '281', '2818', '282']),
  total('tangibleTotal', 'Total II (corporelles)', TANGIBLE_2055),
  total('grandTotal', 'Total général (I + II)', [...INTANGIBLE_2055, ...TANGIBLE_2055]),
]

/** Form 2033-C-SD 2026, cadre I (immobilisations). Goodwill (206, 207) is apart from the other intangibles here. */
export const FORM_2033C_ASSETS: readonly FormEntryDef<SimplifiedAssetColumn>[] = [
  line('goodwill', 'Fonds commercial', 'intangible', ['206', '207']),
  line('otherIntangible', 'Autres immobilisations incorporelles', 'intangible', ['20', '232', '237']),
  line('land', 'Terrains', 'tangible', ['211', '212']),
  line('buildings', 'Constructions', 'tangible', ['213', '214']),
  line('equipment', 'Installations techniques, matériel et outillage industriels', 'tangible', ['215']),
  line('generalFixtures', 'Installations générales, agencements, aménagements divers', 'tangible', ['2181']),
  line('transport', 'Matériel de transport', 'tangible', ['2182']),
  line('otherTangible', 'Autres immobilisations corporelles', 'tangible', ['21', '22', '23']),
  line('financial', 'Immobilisations financières', 'financial', ['26', '27']),
  total('grandTotal', 'Total', ['goodwill', 'otherIntangible', 'land', 'buildings', 'equipment', 'generalFixtures', 'transport', 'otherTangible', 'financial']),
]

/** Form 2033-C-SD 2026, cadre II (amortissements). */
export const FORM_2033C_DEPRECIATION: readonly FormEntryDef<DepreciationColumn>[] = [
  line('goodwill', 'Fonds commercial', 'intangible', ['2806', '2807']),
  line('otherIntangible', 'Autres immobilisations incorporelles', 'intangible', ['280']),
  line('land', 'Terrains', 'tangible', ['2811', '2812']),
  line('buildings', 'Constructions', 'tangible', ['2813', '2814']),
  line('equipment', 'Installations techniques, matériel et outillage industriels', 'tangible', ['2815']),
  line('generalFixtures', 'Installations générales, agencements, aménagements divers', 'tangible', ['28181']),
  line('transport', 'Matériel de transport', 'tangible', ['28182']),
  line('otherTangible', 'Autres immobilisations corporelles', 'tangible', ['28', '281']),
  total('grandTotal', 'Total', ['goodwill', 'otherIntangible', 'land', 'buildings', 'equipment', 'generalFixtures', 'transport', 'otherTangible']),
]

/** Accounts of gross fixed assets: 20 to 27, without 269 and 279 (amounts still to pay on securities, a debt). */
export function isGrossFixedAssetAccount(code: string): boolean {
  return /^2[0-7]/.test(code) && !code.startsWith('269') && !code.startsWith('279')
}

export function isDepreciationAccount(code: string): boolean {
  return code.startsWith('28')
}

/** The line of `form` an account belongs to: the most specific matching prefix; null when none. */
export function lineOf<C extends string>(form: readonly FormEntryDef<C>[], code: string): FormLineDef<C> | null {
  let best: FormLineDef<C> | null = null
  let bestLength = -1
  for (const entry of form) {
    if (entry.kind !== 'line') continue
    for (const prefix of entry.prefixes) {
      if (code.startsWith(prefix) && prefix.length > bestLength) {
        best = entry
        bestLength = prefix.length
      }
    }
  }
  return best
}

