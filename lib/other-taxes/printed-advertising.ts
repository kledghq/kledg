/**
 * The tax on printed advertising of an expenses year and the VAT return that
 * carries it, from the compiled modules of @kledg/law (CGI art. 302 bis MA up
 * to the 2023 expenses, CIBS art. L454-36 and L454-37 from 2024; CIBS art.
 * D454-9 with D161-27 and A161-28 for the return from the 2025 expenses, CGI
 * art. 302 bis MA, V before). Pure, usable on both sides.
 */

import * as A3310_2025 from '@kledg/law/A3310_2025_taxes'
import * as A3310_2026 from '@kledg/law/A3310_2026_taxes'
import * as Ca12IV_2025 from '@kledg/law/Ca12_2025_cadre_iv'
import * as Ca12IV_2026 from '@kledg/law/Ca12_2026_cadre_iv'
import * as Cgi302BisMa from '@kledg/law/Cgi_302_bis_ma'
import * as Cgian2242SeptiesA from '@kledg/law/Cgian2_242_septies_a'
import * as Cgian2242Sexies from '@kledg/law/Cgian2_242_sexies'
import * as CibsA16128 from '@kledg/law/Cibs_a161_28'
import * as CibsD16127 from '@kledg/law/Cibs_d161_27'
import * as CibsD4549 from '@kledg/law/Cibs_d454_9'
import * as CibsL45436 from '@kledg/law/Cibs_l454_36'
import * as CibsL45437 from '@kledg/law/Cibs_l454_37'
import { UNIT, cents, date, integer, isoDate, money, optional, type CDate, type Option } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { FORM_SOURCES, printedLine } from '@/lib/vat-returns/forms'
import { CIBS_L454_29_NOTE, CIBS_L454_34 } from '@/lib/vat-returns/law-missing'

const isoOf = (d: Option<CDate>): string | null => {
  const v = optional(d)
  return v === null ? null : isoDate(v)
}

export type PrintedAdvertisingVatRegime = 'monthly' | 'quarterly' | 'simplified'

export interface PrintedAdvertisingTax {
  liable: boolean
  taxCents: number
  /** CGI art. 302 bis MA: the first day of the month whose return carries it; null under the CIBS. */
  marchReturnOf: string | null
  sources: TextSource[]
}

/**
 * The tax on advertising printed matter of the expenses of `expensesYear`: 1 % of the expenses; null when no text
 * is held for that year.
 */
export function printedAdvertisingTaxOf(input: { expensesYear: number; expensesCents: number; turnoverExpensesYearCents: number; turnoverYearBeforeCents: number; vatRegistered?: boolean }): PrintedAdvertisingTax | null {
  const r = CibsL45437.taxeDesDepensesDeLAnnee({
    anneeDesDepensesIn: integer(input.expensesYear, 'expensesYear'),
    depensesIn: money(input.expensesCents, 'expensesCents'),
    chiffreAffairesAnneeDesDepensesIn: money(input.turnoverExpensesYearCents, 'turnoverExpensesYearCents'),
    chiffreAffairesAnneePrecedenteIn: money(input.turnoverYearBeforeCents, 'turnoverYearBeforeCents'),
    assujettiALaTvaIn: input.vatRegistered ?? true,
  })
  if (r.texte.tag === 'AucunTexteDeLaTaxe') return null
  const sources =
    r.texte.tag === 'Article302BisMA'
      ? textSources(`${input.expensesYear + 1}-03-01`, [['CGI, art. 302 bis MA', Cgi302BisMa]])
      : textSources(`${input.expensesYear}-12-31`, [['CIBS, art. L454-36', CibsL45436], ['CIBS, art. L454-37', CibsL45437]])
  return { liable: r.due, taxCents: cents(r.taxe), marchReturnOf: isoOf(r.moisDeDeclaration), sources }
}

export interface PrintedAdvertisingReturn {
  form: 'CA3' | 'CA12'
  /** The return that carries the tax: the CA3 of March or of the first quarter of the next year (with its annex 3310-A), or the CA12. */
  return: 'CA3-march' | 'CA3-first-quarter' | 'CA12'
  annex: '3310-A' | null
  /** Last day of the period of that return: 31 March of the next year for a CA3, `exerciceEnd` for a CA12 (null when not given). */
  returnPeriodEnd: string | null
  /** CA12: the day its exercice holds (31 December of the expenses year from 2025; up to 2024, 31 March of the next year); null for a CA3. */
  exerciceHolding: string | null
  /** Line 47, code 4213 of the form filed (millésime of the next year), null when the form is not held. */
  line: string | null
  code: number | null
  /** Day by which the tax is declared and paid; null when an input is missing or the text sets no date. */
  dueDate: string | null
  sources: TextSource[]
}

/**
 * The return that carries the tax on printed advertising of the expenses of `expensesYear`, and its due date; null
 * when no text is held. `exerciceEnd` (simplified regime: the closing of the exercice whose CA12 carries it) and
 * `filingDay` (CA3: 15 to 24) date it.
 */
export function printedAdvertisingReturnOf(input: { expensesYear: number; vatRegime: PrintedAdvertisingVatRegime; exerciceEnd?: string; filingDay?: number }): PrintedAdvertisingReturn | null {
  const year = input.expensesYear
  const simplified = input.vatRegime === 'simplified'
  if (input.filingDay !== undefined && !(Number.isInteger(input.filingDay) && input.filingDay >= 15 && input.filingDay <= 24)) throw new RangeError(`filingDay must be a day from 15 to 24, got ${input.filingDay}`)
  // Line 47, code 4213, of the annex 3310-A or of the CA12 of the millésime of the next year
  const millesime = year + 1
  const lineOf =
    millesime === 2025
      ? simplified ? Ca12IV_2025.ligneDeTaxeSurLaPubliciteImprimee({}) : A3310_2025.ligneDeTaxeSurLaPubliciteImprimee({})
      : millesime === 2026
        ? simplified ? Ca12IV_2026.ligneDeTaxeSurLaPubliciteImprimee({}) : A3310_2026.ligneDeTaxeSurLaPubliciteImprimee({})
        : null
  const shape = {
    form: simplified ? ('CA12' as const) : ('CA3' as const),
    return: simplified ? ('CA12' as const) : input.vatRegime === 'monthly' ? ('CA3-march' as const) : ('CA3-first-quarter' as const),
    annex: simplified ? null : ('3310-A' as const),
    returnPeriodEnd: simplified ? (input.exerciceEnd ?? null) : `${year + 1}-03-31`,
    line: lineOf ? printedLine(lineOf.ligne) : null,
    code: lineOf ? Number(lineOf.code) : null,
  }
  const yearEnd = `${year}-12-31`
  const regime = { monthly: CibsD16127.Regime.Mensuel, quarterly: CibsD16127.Regime.Trimestriel, simplified: CibsD16127.Regime.Simplifie }[input.vatRegime]
  const r = CibsD4549.declarationDesDepensesDeLAnnee({ anneeDesDepensesIn: integer(year, 'expensesYear'), regimeIn: regime(UNIT), clotureExerciceIn: date(input.exerciceEnd ?? yearEnd), jourA161_29In: integer(input.filingDay ?? 15) })
  if (r.texteApplique.tag === 'AucunTexteDeLaDeclaration') return null
  // The due date needs the closing (CA12) or the filing day (CA3): unknown, Kledg shows none
  const known = simplified ? input.exerciceEnd !== undefined : input.filingDay !== undefined
  const dueDate = known ? isoOf(r.echeance) : null
  if (r.texteApplique.tag === 'ArticleD454_9') {
    return { ...shape, exerciceHolding: simplified ? yearEnd : null, dueDate, sources: [CIBS_L454_34, ...textSources(yearEnd, [['CIBS, art. D454-9', CibsD4549], ['CIBS, art. D161-27', CibsD16127], ['CIBS, art. A161-28', CibsA16128]])] }
  }
  const march = `${year + 1}-03-31`
  let dueSources: TextSource[] = []
  if (dueDate !== null && simplified && input.exerciceEnd !== undefined) {
    const end = input.exerciceEnd
    const texte = Cgian2242SeptiesA.echeanceDeLaDeclarationAnnuelle({ clotureExerciceIn: date(end), anneeCivileIn: end.slice(5) === '12-31' }).texteApplique.tag
    const cited = ({ Article242Sexies: ['CGI, annexe II, art. 242 sexies', Cgian2242Sexies], Article242SeptiesA: ['CGI, annexe II, art. 242 septies A', Cgian2242SeptiesA], ArticleA161_28: ['CIBS, art. A161-28', CibsA16128], AucunTexteDeLEcheance: null } as const)[texte]
    dueSources = cited ? textSources(end, [cited]) : []
  } else if (dueDate !== null) dueSources = textSources(march, [['CIBS, art. A161-28', CibsA16128]])
  return {
    ...shape,
    exerciceHolding: simplified ? march : null,
    dueDate,
    sources: [...textSources(yearEnd, [['CGI, art. 302 bis MA', Cgi302BisMa]]), ...(year === 2024 ? [CIBS_L454_29_NOTE] : []), ...dueSources],
  }
}

/** Line 47 of the annex 3310-A of a millésime, in whole euros, for the expenses given as its base, with the form it is read from; null for a millésime not held. */
export function annex3310ALine47(millesime: number, baseCents: number): { line47: number; sources: TextSource[] } | null {
  // LAW-IN-KLEDG: the millésimes of the annex 3310-A-SD held (2025, 2026), each to its module (TotalDeLAnnexe differs by millésime); the form and notice from the `formulaire` of each
  const base = { baseLigne47In: money(baseCents, 'printedAdvertisingBaseCents'), baseLigne90aAIn: money(0), baseLigne90aBIn: money(0), autresTaxesIn: [] }
  if (millesime === 2025) {
    return {
      line47: cents(A3310_2025.totalDeLAnnexe({ ...base, baseLigne51In: money(0) }).ligne47) / 100,
      sources: [
        { label: `Formulaire ${A3310_2025.formulaire.form} (cerfa n° ${A3310_2025.formulaire.cerfa})`, url: A3310_2025.formulaire.url },
        { label: `Notice 3310-NOT-CA3-SD (n° ${A3310_2025.formulaire.notice}), VI`, url: A3310_2025.formulaire.noticeUrl },
      ],
    }
  }
  if (millesime === 2026) return { line47: cents(A3310_2026.totalDeLAnnexe(base).ligne47) / 100, sources: [...FORM_SOURCES.a3310] }
  return null
}
