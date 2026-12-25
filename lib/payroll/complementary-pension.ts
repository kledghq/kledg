/**
 * AGIRC-ARRCO contributions on a gross pay, employer and employee shares, for the payslip and the remuneration
 * simulator: pension and CEG on tranches 1 and 2 (agreement of 17 November 2017, art. 32), CET on both when the pay
 * exceeds the ceiling (art. 37), at the rates split by the circular 2019-1-DRJ, fiche 4, and APEC of a cadre up to
 * its multiple of the ceiling (Agirc-Arrco circulars, from 2021). Pure, usable on both sides.
 * Amounts from Agirc_arrco_circulaire_fiche_4.Cotisations.
 */

import * as Agirc_arrco_32 from '@kledg/law/Agirc_arrco_32'
import * as Agirc_arrco_35 from '@kledg/law/Agirc_arrco_35'
import * as Agirc_arrco_37 from '@kledg/law/Agirc_arrco_37'
import * as Agirc_arrco_circulaire_fiche_4 from '@kledg/law/Agirc_arrco_circulaire_fiche_4'
import { cents, date, money, textInForce, type Decimal } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'

export interface ComplementaryPensionShare {
  tranche1Cents: number
  tranche2Cents: number
  cegTranche1Cents: number
  cegTranche2Cents: number
  cetCents: number
  apecCents: number
}

export interface ComplementaryPensionRateShare {
  /** Rates in percent, to four decimals. */
  tranche1Percent: number
  tranche2Percent: number
  cegTranche1Percent: number
  cegTranche2Percent: number
  cetPercent: number
  apecPercent: number
}

export interface ComplementaryPension {
  tranche1BaseCents: number
  tranche2BaseCents: number
  employer: ComplementaryPensionShare
  employee: ComplementaryPensionShare
  rates: { employer: ComplementaryPensionRateShare; employee: ComplementaryPensionRateShare }
  /** Employer rate of pension and CEG on tranche 1, the part of the réduction générale imputed on AGIRC-ARRCO (CSS art. D241-7), percent. */
  generalReductionPercent: number
  version: string
  sources: TextSource[]
}

const ANI_2017 = 'Accord national interprofessionnel du 17 novembre 2017 relatif au régime AGIRC-ARRCO de retraite complémentaire'

/** A rate as a percentage cut to four decimals: 0,0055 gives 0.55. */
const percent = (d: Decimal): number => Number((d.num * BigInt(1_000_000)) / d.den) / 10_000

/** The AGIRC-ARRCO contributions of a pay of `grossCents` under the ceiling of the period `ceilingCents`; null when the texts are not held on `asOf` (before 2019). */
export function complementaryPension(asOf: string, grossCents: number, ceilingCents: number, executive: boolean): ComplementaryPension | null {
  const day = date(asOf)
  const scheme = textInForce(Agirc_arrco_32, asOf)
  const rates = Agirc_arrco_circulaire_fiche_4.tauxRepartis({ dateAppreciationIn: day })
  const c = Agirc_arrco_circulaire_fiche_4.cotisations({
    dateAppreciationIn: day,
    remunerationIn: money(grossCents, 'grossCents'),
    plafondIn: money(ceilingCents, 'ceilingCents'),
    cadreIn: executive,
  })
  if (!scheme || !rates.applicable || !c.applicable) return null
  const share = (m: Agirc_arrco_circulaire_fiche_4.Montants): ComplementaryPensionShare => ({
    tranche1Cents: cents(m.tranche1),
    tranche2Cents: cents(m.tranche2),
    cegTranche1Cents: cents(m.cegTranche1),
    cegTranche2Cents: cents(m.cegTranche2),
    cetCents: cents(m.cet),
    apecCents: cents(m.apec),
  })
  const rateShare = (s: 'employeur' | 'salarie'): ComplementaryPensionRateShare => ({
    tranche1Percent: percent(rates.tranche1[s]),
    tranche2Percent: percent(rates.tranche2[s]),
    cegTranche1Percent: percent(rates.cegTranche1[s]),
    cegTranche2Percent: percent(rates.cegTranche2[s]),
    cetPercent: percent(rates.cet[s]),
    apecPercent: percent(c.tauxApec[s]),
  })
  return {
    tranche1BaseCents: cents(c.assietteTranche1),
    tranche2BaseCents: cents(c.assietteTranche2),
    employer: share(c.employeur),
    employee: share(c.salarie),
    rates: { employer: rateShare('employeur'), employee: rateShare('salarie') },
    generalReductionPercent: percent(c.tauxEmployeurTranche1),
    version: scheme.version,
    sources: textSources(asOf, [
      [`${ANI_2017}, art. 32`, Agirc_arrco_32],
      [`${ANI_2017}, art. 35`, Agirc_arrco_35],
      [`${ANI_2017}, art. 37`, Agirc_arrco_37],
    ]),
  }
}
