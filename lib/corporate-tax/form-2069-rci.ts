/**
 * Réductions et crédits d'impôt, form 2069-RCI-SD, from the credits Kledg
 * computes or the user types on the impôt sur les sociétés worksheet: the
 * mécénat reduction (CGI art. 238 bis, from the gifts typed), the research
 * and innovation credit (art. 244 quater B, `researchTaxCredit` on the
 * expenses typed by category, declared on the 2069-A-SD, form-2069a.ts, and
 * carried here), the family credit (art. 244 quater F, `familyTaxCredit` on
 * the expenses typed by base)
 * and the credit for productive investments overseas (art. 244 quater W,
 * `overseasInvestmentCredit` on the base typed for the investment). Each
 * line is placed, classed and totalled by `recapitulatif` and `classeDeLaLigne` of the Rci2069 module on
 * the millésime of the return, else the nearest one it holds
 * (lib/forms/millesime.ts). Pure, client-safe.
 */

import * as Rci2069_credits from '@kledg/law/Rci2069_credits'
import * as Rci2069_credits_types from '@kledg/law/Rci2069_credits_types'
import * as Rci2069_mecenat from '@kledg/law/Rci2069_mecenat'
import { UNIT, cents, date, int, money } from '@kledg/law/valeurs'
import { nearestHeldMillesime, type MillesimeChoice } from '@/lib/forms/millesime'
import { formulaireOf, holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { liasseMillesimeOf } from './rules'

/** What the worksheet holds of each line of the form, in cents. */
export interface Form2069RciInputs {
  /** Gifts giving right to the mécénat reduction, and the turnover of the exercice (its ceiling). */
  giftsCents: number
  turnoverCents: number
  /** Research and innovation credit computed (CGI art. 244 quater B). */
  researchCreditCents: number
  /** Family credit computed (CGI art. 244 quater F, `familyTaxCredit`). */
  familyCreditCents: number
  /** Credit for productive investments overseas (CGI art. 244 quater W). */
  overseasCreditCents: number
}

export interface Form2069RciRow {
  line: Form2069RciLine
  label: string
  /** Whole euros. */
  amount: number
  frame: 1 | 2
  category: Form2069RciCategory
  /** The credit is computed on a special return of its own (2069-A-SD for the research credit...). */
  specialReturn: boolean
}

export interface Form2069RciView {
  /** The millésime used, and the one of the return (they differ until @kledg/law holds the form of the year). */
  millesime: number
  requestedMillesime: number
  rows: Form2069RciRow[]
  /** Totals by category of the form, whole euros. */
  totals: Record<Form2069RciCategory, number>
  total: number
  /** Annexe III (beneficiaries of the gifts) is due: gifts above 10 000 €. */
  annexRequired: boolean
  sources: Array<{ label: string; url: string }>
}

/** A line of the 2069-RCI-SD (`LigneDuFormulaire`). */
export type Form2069RciLine = keyof typeof Rci2069_credits_types.LigneDuFormulaire
export type Form2069RciCategory = 'nonReportableNonRefundable' | 'reportable' | 'reportableNonRefundable' | 'nonReportableRefundable'

const CATEGORIES: Record<Rci2069_credits_types.Categorie['tag'], Form2069RciCategory> = {
  NonReportableNonRestituable: 'nonReportableNonRefundable',
  Reportable: 'reportable',
  ReportableNonRestituable: 'reportableNonRefundable',
  NonReportableRestituable: 'nonReportableRefundable',
}

/** Whether @kledg/law holds the 2069-RCI-SD of the millésime, its credits and its mécénat annex (`millesimesDisponibles` of Rci2069_credits and Rci2069_mecenat). */
const holds2069Rci = (millesime: number): boolean => holdsMillesime(Rci2069_credits, millesime) && holdsMillesime(Rci2069_mecenat, millesime)

/** The 2069-RCI-SD of the millésime (`formulaires` of Rci2069_credits); empty when it is not held. */
function form2069RciSources(millesime: number): Array<{ label: string; url: string }> {
  const form = formulaireOf(Rci2069_credits.formulaires, millesime)
  return form ? [{ label: `Formulaire ${form.form} (cerfa n° ${form.cerfa}) et son annexe III`, url: form.url }] : []
}

/** The 2069-RCI-SD Kledg fills, whole euros. */
export interface Form2069RciLines extends MillesimeChoice {
  lines: Omit<Form2069RciRow, 'label'>[]
  totals: Record<Form2069RciCategory, number>
  total: number
  annexRequired: boolean
  sources: Array<{ label: string; url: string }>
}

/**
 * The lines of the 2069-RCI-SD of the millésime `wanted`, else of the nearest one held: the amounts of the other credits
 * and the mécénat gifts with the turnover (CGI art. 238 bis, read on the closing day); null when no millésime is held.
 */
export function form2069RciLines(wanted: number, input: { closingDate: string; amounts?: Array<{ line: Form2069RciLine; amountCents: number }>; donationsCents?: number; turnoverCents?: number }): Form2069RciLines | null {
  const held = nearestHeldMillesime(wanted, holds2069Rci)
  if (!held) return null
  const millesime = millesimeIn(Rci2069_credits, held.millesime, '2069-RCI-SD')
  const sources = form2069RciSources(held.millesime)
  const euros = (m: Parameters<typeof cents>[0]) => cents(m) / 100
  const amounts = input.amounts ?? []
  const zero = money(0)
  const r = Rci2069_credits.recapitulatif({
    millesimeIn: millesime,
    dateClotureIn: date(input.closingDate),
    montantsIn: amounts.map((a) => ({ ligne: Rci2069_credits_types.LigneDuFormulaire[a.line](UNIT), montant: money(a.amountCents, a.line) })),
    donsEtVersementsIn: money(input.donationsCents ?? 0, 'donationsCents'),
    versementsAideAuxPersonnesIn: zero,
    chiffreDAffairesIn: money(input.turnoverCents ?? 0, 'turnoverCents'),
    dontUnionEuropeenneIn: zero,
    dontFederationsIn: zero,
    ciceLigne1In: zero,
    ciceLigne2In: zero,
    ciceLigne3In: zero,
    dontPrefinanceIn: zero,
    dontDomIn: zero,
  })
  const annex = Rci2069_mecenat.listeDesBeneficiaires({ millesimeIn: millesime, donsEtVersementsIn: money(input.donationsCents ?? 0, 'donationsCents'), donsIn: [] })
  const shown = new Set<Form2069RciLine>(amounts.map((a) => a.line))
  if (cents(r.mecenat) !== 0 || (input.donationsCents ?? 0) > 0) shown.add('Mecenat')
  if (cents(r.competitiviteEtEmploi) !== 0) shown.add('CompetitiviteEtEmploi')
  const lines = (Object.keys(Rci2069_credits_types.LigneDuFormulaire) as Form2069RciLine[])
    .filter((l) => shown.has(l))
    .map((l) => {
      const c = Rci2069_credits.classeDeLaLigne({ millesimeIn: millesime, ligneIn: Rci2069_credits_types.LigneDuFormulaire[l](UNIT) })
      return { line: l, amount: euros(r.montantDe(Rci2069_credits_types.LigneDuFormulaire[l](UNIT))), frame: int(c.cadre) as 1 | 2, category: CATEGORIES[c.categorie.tag], specialReturn: c.declarationSpeciale }
    })
  const totals = {} as Record<Form2069RciCategory, number>
  for (const [tag, key] of Object.entries(CATEGORIES) as [Rci2069_credits_types.Categorie['tag'], Form2069RciCategory][]) {
    totals[key] = euros(r.totalDe(Rci2069_credits_types.Categorie[tag](UNIT)))
  }
  return { ...held, lines, totals, total: euros(r.total), annexRequired: annex.tableauRequis, sources }
}

const LABELS: Partial<Record<Form2069RciLine, string>> = {
  Mecenat: 'Réduction d’impôt mécénat (CGI, art. 238 bis)',
  Recherche: 'Crédit d’impôt recherche et innovation (CGI, art. 244 quater B), déclaré sur le 2069-A-SD',
  Famille: 'Crédit d’impôt famille (CGI, art. 244 quater F)',
  OutreMerSecteurProductif: 'Crédit d’impôt pour investissement productif outre-mer (CGI, art. 244 quater W)',
}

/** The 2069-RCI-SD of the exercice closed on `closing`; null when no credit is held or @kledg/law holds no millésime of the form. */
export function form2069Rci(closing: string, inputs: Form2069RciInputs): Form2069RciView | null {
  const amounts: Array<{ line: Form2069RciLine; amountCents: number }> = [
    { line: 'Recherche' as const, amountCents: inputs.researchCreditCents },
    { line: 'Famille' as const, amountCents: inputs.familyCreditCents },
    { line: 'OutreMerSecteurProductif' as const, amountCents: inputs.overseasCreditCents },
  ].filter((a) => a.amountCents > 0)
  const giftsCents = Math.max(inputs.giftsCents, 0)
  if (amounts.length === 0 && giftsCents === 0) return null
  // The form of the return's millésime, else the nearest one held: the 2069-RCI-SD of a year comes out in its spring
  const law = form2069RciLines(liasseMillesimeOf(closing), { closingDate: closing, amounts, ...(giftsCents > 0 ? { donationsCents: giftsCents, turnoverCents: Math.max(inputs.turnoverCents, 0) } : {}) })
  if (!law) return null
  return {
    millesime: law.millesime,
    requestedMillesime: law.requestedMillesime,
    rows: law.lines.map((l) => ({ line: l.line, label: LABELS[l.line] ?? l.line, amount: l.amount, frame: l.frame, category: l.category, specialReturn: l.specialReturn })),
    totals: law.totals,
    total: law.total,
    annexRequired: law.annexRequired,
    sources: law.sources,
  }
}
