/**
 * Réductions et crédits d'impôt, form 2069-RCI-SD, from the credits Kledg
 * computes or the user types on the impôt sur les sociétés worksheet: the
 * mécénat reduction (CGI art. 238 bis, from the gifts typed), the research
 * and innovation credit (art. 244 quater B, `researchTaxCredit` on the
 * expenses typed by category, declared on the 2069-A-SD and carried here),
 * the family credit (art. 244 quater F, typed: Kledg does not compute it)
 * and the credit for productive investments overseas (art. 244 quater W,
 * `overseasInvestmentCredit` on the base typed for the investment). Each
 * line is placed, classed and totalled by @kledg/law `form2069RciLines` on
 * the millésime of the return, else the nearest one it holds
 * (lib/forms/millesime.ts). Pure, client-safe.
 */

import { form2069RciLines, type Form2069RciCategory, type Form2069RciLine } from '@kledg/law'
import { readNearestMillesime } from '@/lib/forms/millesime'
import { liasseMillesimeOf } from './rules'

/** What the worksheet holds of each line of the form, in cents. */
export interface Form2069RciInputs {
  /** Gifts giving right to the mécénat reduction, and the turnover of the exercice (its ceiling). */
  giftsCents: number
  turnoverCents: number
  /** Research and innovation credit computed (CGI art. 244 quater B). */
  researchCreditCents: number
  /** Family credit typed (CGI art. 244 quater F). */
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

const LABELS: Partial<Record<Form2069RciLine, string>> = {
  Mecenat: 'Réduction d’impôt mécénat (CGI, art. 238 bis)',
  Recherche: 'Crédit d’impôt recherche et innovation (CGI, art. 244 quater B), déclaré sur le 2069-A-SD',
  Famille: 'Crédit d’impôt famille (CGI, art. 244 quater F)',
  OutreMerSecteurProductif: 'Crédit d’impôt pour investissement productif outre-mer (CGI, art. 244 quater W)',
}

// LAW-MISSING: no function of @kledg/law gives the boxes of the 2069-A-SD (crédit d'impôt recherche and innovation, CGI art. 244 quater B; form 2069-A-SD of millésime 2026): Kledg carries its total on the 2069-RCI-SD line Recherche, the special return is filled by hand.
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
  const law = readNearestMillesime(liasseMillesimeOf(closing), (millesime) =>
    form2069RciLines({ millesime, closingDate: closing, amounts, ...(giftsCents > 0 ? { donationsCents: giftsCents, turnoverCents: Math.max(inputs.turnoverCents, 0) } : {}) }),
  )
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
