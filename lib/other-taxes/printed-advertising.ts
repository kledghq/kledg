/**
 * The tax on printed advertising of an expenses year and the VAT return that
 * carries it, from the compiled modules of @kledg/law (CGI art. 302 bis MA up
 * to the 2023 expenses, CIBS art. L454-36 and L454-37 from 2024; CIBS art.
 * D454-9 with D161-27 and A161-28 for the return from the 2025 expenses, CGI
 * art. 302 bis MA, V before). Pure, usable on both sides.
 */

import * as A3310_taxes from '@kledg/law/A3310_taxes'
import * as Ca12_cadre_iv from '@kledg/law/Ca12_cadre_iv'
import { formulaireOf, holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import * as Cgi_302_bis_ma from '@kledg/law/Cgi_302_bis_ma'
import * as Cgian2_242_septies_a from '@kledg/law/Cgian2_242_septies_a'
import * as Cgian2_242_sexies from '@kledg/law/Cgian2_242_sexies'
import * as Cibs_a161_28 from '@kledg/law/Cibs_a161_28'
import * as Cibs_d161_27 from '@kledg/law/Cibs_d161_27'
import * as Cibs_d454_9 from '@kledg/law/Cibs_d454_9'
import * as Cibs_l454_29 from '@kledg/law/Cibs_l454_29'
import * as Cibs_l454_34 from '@kledg/law/Cibs_l454_34'
import * as Cibs_l454_36 from '@kledg/law/Cibs_l454_36'
import * as Cibs_l454_37 from '@kledg/law/Cibs_l454_37'
import * as Ordonnance_2023_1210_41 from '@kledg/law/Ordonnance_2023_1210_41'
import { UNIT, absent, cents, date, integer, isoDate, money, optional, type CDate, type Option } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { printedLine } from '@/lib/vat-returns/forms'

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
  const r = Cibs_l454_37.taxeDesDepensesDeLAnnee({
    anneeDesDepensesIn: integer(input.expensesYear, 'expensesYear'),
    depensesIn: money(input.expensesCents, 'expensesCents'),
    chiffreAffairesAnneeDesDepensesIn: money(input.turnoverExpensesYearCents, 'turnoverExpensesYearCents'),
    chiffreAffairesAnneePrecedenteIn: money(input.turnoverYearBeforeCents, 'turnoverYearBeforeCents'),
    assujettiALaTvaIn: input.vatRegistered ?? true,
  })
  if (r.texte.tag === 'AucunTexteDeLaTaxe') return null
  const sources =
    r.texte.tag === 'Article302BisMA'
      ? textSources(`${input.expensesYear + 1}-03-01`, [['CGI, art. 302 bis MA', Cgi_302_bis_ma]])
      : textSources(`${input.expensesYear}-12-31`, [['CIBS, art. L454-36', Cibs_l454_36], ['CIBS, art. L454-37', Cibs_l454_37]])
  return { liable: r.due, taxCents: cents(r.taxe), marchReturnOf: isoOf(r.moisDeDeclaration), sources }
}

export interface PrintedAdvertisingReturn {
  form: 'CA3' | 'CA12'
  /** The return that carries the tax: the CA3 of March or of the first quarter of the next year (with its annex 3310-A), or the CA12. */
  return: 'CA3-march' | 'CA3-first-quarter' | 'CA12'
  annex: '3310-A' | null
  /** Last day of the period of that return: 31 March of the next year for a CA3, `exerciceEnd` for a CA12 (null when not given). */
  returnPeriodEnd: string | null
  /** CA12: the day its exercice holds (the fait générateur of CIBS art. L454-34, 31 December of the expenses year, from 2025; up to 2024, 31 March of the next year); null for a CA3. */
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
 * `filingDay` (CA3: 15 to 24, asserted by CIBS art. A161-28; the deadline settings check the day typed) date it.
 */
export function printedAdvertisingReturnOf(input: { expensesYear: number; vatRegime: PrintedAdvertisingVatRegime; exerciceEnd?: string; filingDay?: number }): PrintedAdvertisingReturn | null {
  const year = input.expensesYear
  const simplified = input.vatRegime === 'simplified'
  // Line 47, code 4213, of the annex 3310-A or of the CA12 of the millésime of the next year
  const millesime = year + 1
  const lineOf = simplified
    ? holdsMillesime(Ca12_cadre_iv, millesime) ? Ca12_cadre_iv.ligneDeTaxeSurLaPubliciteImprimee({ millesimeIn: millesimeIn(Ca12_cadre_iv, millesime, '3517-S-SD') }) : null
    : holdsMillesime(A3310_taxes, millesime) ? A3310_taxes.ligneDeTaxeSurLaPubliciteImprimee({ millesimeIn: millesimeIn(A3310_taxes, millesime, '3310-A-SD') }) : null
  const shape = {
    form: simplified ? ('CA12' as const) : ('CA3' as const),
    return: simplified ? ('CA12' as const) : input.vatRegime === 'monthly' ? ('CA3-march' as const) : ('CA3-first-quarter' as const),
    annex: simplified ? null : ('3310-A' as const),
    returnPeriodEnd: simplified ? (input.exerciceEnd ?? null) : `${year + 1}-03-31`,
    line: lineOf ? printedLine(lineOf.ligne) : null,
    code: lineOf ? Number(lineOf.code) : null,
  }
  const yearEnd = `${year}-12-31`
  const regime = { monthly: Cibs_d161_27.Regime.Mensuel, quarterly: Cibs_d161_27.Regime.Trimestriel, simplified: Cibs_d161_27.Regime.Simplifie }[input.vatRegime]
  const r = Cibs_d454_9.declarationDesDepensesDeLAnnee({ anneeDesDepensesIn: integer(year, 'expensesYear'), regimeIn: regime(UNIT), clotureExerciceIn: date(input.exerciceEnd ?? yearEnd), jourA161_29In: integer(input.filingDay ?? 15) })
  if (r.texteApplique.tag === 'AucunTexteDeLaDeclaration') return null
  // The due date needs the closing (CA12) or the filing day (CA3): unknown, Kledg shows none
  const known = simplified ? input.exerciceEnd !== undefined : input.filingDay !== undefined
  const dueDate = known ? isoOf(r.echeance) : null
  if (r.texteApplique.tag === 'ArticleD454_9') {
    // The tax falls due on 31 December of the expenses year (CIBS art. L454-34, Cibs_l454_34.faitGenerateur): the CA12 of the exercice holding that day carries it
    const due = isoDate(heldScope(Cibs_l454_34, 'CIBS, art. L454-34', yearEnd, () => Cibs_l454_34.faitGenerateur({ dateAppreciationIn: date(yearEnd), anneeDesDepensesIn: integer(year, 'expensesYear'), cessationIn: absent }).faitGenerateur))
    return { ...shape, exerciceHolding: simplified ? due : null, dueDate, sources: textSources(due, [['CIBS, art. L454-34', Cibs_l454_34], ['CIBS, art. D454-9', Cibs_d454_9], ['CIBS, art. D161-27', Cibs_d161_27], ['CIBS, art. A161-28', Cibs_a161_28]]) }
  }
  const march = `${year + 1}-03-31`
  let dueSources: TextSource[] = []
  if (dueDate !== null && simplified && input.exerciceEnd !== undefined) {
    const end = input.exerciceEnd
    const texte = Cgian2_242_septies_a.echeanceDeLaDeclarationAnnuelle({ clotureExerciceIn: date(end), anneeCivileIn: end.slice(5) === '12-31' }).texteApplique.tag
    const cited = ({ Article242Sexies: ['CGI, annexe II, art. 242 sexies', Cgian2_242_sexies], Article242SeptiesA: ['CGI, annexe II, art. 242 septies A', Cgian2_242_septies_a], ArticleA161_28: ['CIBS, art. A161-28', Cibs_a161_28], AucunTexteDeLEcheance: null } as const)[texte]
    dueSources = cited ? textSources(end, [cited]) : []
  } else if (dueDate !== null) dueSources = textSources(march, [['CIBS, art. A161-28', Cibs_a161_28]])
  return {
    ...shape,
    exerciceHolding: simplified ? march : null,
    dueDate,
    // The expenses the ordonnance n° 2023-1210, art. 41 keeps under CGI art. 302 bis MA, V (Cibs_d454_9.declarationDesDepensesDeLAnnee, maintenuParLOrdonnance2023_1210: the 2024 expenses), with CIBS art. L454-29
    sources: [...textSources(yearEnd, [['CGI, art. 302 bis MA', Cgi_302_bis_ma]]), ...(r.maintenuParLOrdonnance2023_1210 ? textSources(yearEnd, [['CIBS, art. L454-29', Cibs_l454_29], ['Ordonnance n° 2023-1210, art. 41', Ordonnance_2023_1210_41]]) : []), ...dueSources],
  }
}

/** Line 47 of the annex 3310-A of a millésime, in whole euros, for the expenses given as its base, with the form it is read from; null for a millésime not held. */
export function annex3310ALine47(millesime: number, baseCents: number): { line47: number; sources: TextSource[] } | null {
  if (!holdsMillesime(A3310_taxes, millesime)) return null
  const line47 = cents(A3310_taxes.taxePubliciteImprimes({ millesimeIn: millesimeIn(A3310_taxes, millesime, '3310-A-SD'), baseImposableIn: money(baseCents, 'printedAdvertisingBaseCents') }).ligne47) / 100
  // The form and the notice of the millésime (`formulaires` of A3310_taxes)
  const form = formulaireOf(A3310_taxes.formulaires, millesime)
  const sources: TextSource[] = form
    ? [
        { label: `Formulaire ${form.form} (cerfa n° ${form.cerfa})`, url: form.url },
        { label: `Notice 3310-NOT-CA3-SD (n° ${form.notice}), VI`, url: form.noticeUrl },
      ]
    : []
  return { line47, sources }
}
