/**
 * What a company owes for the CVAE of a year and why, in French, for the
 * page, the exports and the MCP tool. Pure.
 */

import { formatCentsFr } from '@/lib/utils/money'
import { cvaeAbolishedFrom, type CvaeComputation, type CvaeYearStatus } from './cvae'

export interface CvaeObligation {
  declaration: 'not-required' | 'results-return-frame' | 'required' | 'unknown'
  cvaeDue: boolean
  text: string
}

export interface CvaeObligationInput {
  year: number
  status: CvaeYearStatus
  turnoverAnnualCents: number | null
  computation: CvaeComputation | null
}

/** Whole euros: "152 500 €". */
const wholeEuros = (cents: number) => formatCentsFr(cents).replace(/,00\s€$/, ' €')

/**
 * What the company owes for the CVAE of a year and why, in French: the
 * thresholds are the computation's (CGI art. 1586 ter, `cvaeLiability`;
 * art. 1586 quater, `cvaeRate`), the dispense of the 1330 is the caller's
 * reading of `cvaeDeclaration1330` (employeeSplitRequired).
 */
export function cvaeObligation(view: CvaeObligationInput, dispensed: boolean): CvaeObligation {
  const c = view.computation
  if (view.status === 'abolished') return { declaration: 'not-required', cvaeDue: false, text: `La CVAE est supprimée à partir de ${cvaeAbolishedFrom(view.year)} : ni déclaration ni CVAE pour ${view.year}.` }
  if (view.status !== 'in-force' || !c || view.turnoverAnnualCents === null) return { declaration: 'unknown', cvaeDue: false, text: 'Aucun exercice clos dans l’année : Kledg ne peut pas encore dire si la CVAE vous concerne.' }
  const turnover = wholeEuros(view.turnoverAnnualCents)
  const threshold = wholeEuros(c.declarationThresholdCents ?? 0)
  const zeroRate = c.zeroRateBelowCents !== null ? wholeEuros(c.zeroRateBelowCents) : null
  if (!c.declarationRequired) {
    return { declaration: 'not-required', cvaeDue: false, text: `Chiffre d’affaires de ${turnover}, pas au-delà de ${threshold} : ni déclaration 1330-CVAE ni CVAE (CGI, art. 1586 ter et 1586 octies). Rien à déposer.` }
  }
  const noCvae = !c.taxable && zeroRate ? ` Pas de CVAE à payer : le taux est nul jusqu’à ${zeroRate} de chiffre d’affaires (CGI, art. 1586 quater).` : ''
  if (dispensed) {
    return { declaration: 'results-return-frame', cvaeDue: c.taxable, text: `Chiffre d’affaires de ${turnover}, au-delà de ${threshold} : la valeur ajoutée se déclare. Avec un seul établissement et sans salarié travaillant plus de trois mois hors de l’entreprise, le cadre CVAE de la 2033-E ou de la 2059-E remplace la 1330-CVAE (BOI-CVAE-DECLA-10, § 20).${noCvae}` }
  }
  return { declaration: 'required', cvaeDue: c.taxable, text: `Chiffre d’affaires de ${turnover}, au-delà de ${threshold} : la déclaration 1330-CVAE est due, avec les effectifs par établissement (CGI, art. 1586 octies).${noCvae}` }
}

