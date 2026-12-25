/**
 * AGIRC-ARRCO contributions on a gross pay, employer and employee shares, for the payslip and the remuneration
 * simulator: pension and CEG on tranches 1 and 2 (agreement of 17 November 2017, art. 32), CET on both when the pay
 * exceeds the ceiling (art. 37), at the rates split by the circular 2019-1-DRJ, fiche 4, and APEC of a cadre up to
 * its multiple of the ceiling (Agirc-Arrco circulars, from 2021). Pure, usable on both sides.
 *
 * LAW-IN-KLEDG: the amounts of each line from the tranches of art. 32, the CET due of art. 37, the split rates of
 * the circular and the APEC rates, each rounded to the cent; the employer rate of tranche 1 within the réduction
 * générale (pension and CEG, CSS art. D241-7, I); agreement of 17 November 2017 art. 32, 35 to 38, circular
 * 2019-1-DRJ, Apec circulars.
 */

import * as Agirc_arrco_32 from '@kledg/law/Agirc_arrco_32'
import * as Agirc_arrco_35 from '@kledg/law/Agirc_arrco_35'
import * as Agirc_arrco_37 from '@kledg/law/Agirc_arrco_37'
import * as Agirc_arrco_apec from '@kledg/law/Agirc_arrco_apec'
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

/** A money times a rate, rounded to the nearest cent as Catala rounds it (both zero or more). */
const times = (amount: bigint, r: Decimal): number => cents((BigInt(2) * amount * r.num + r.den) / (BigInt(2) * r.den))
/** A rate as a percentage cut to four decimals: 0,0055 gives 0.55. */
const percent = (d: Decimal): number => Number((d.num * BigInt(1_000_000)) / d.den) / 10_000

/** The AGIRC-ARRCO contributions of a pay of `grossCents` under the ceiling of the period `ceilingCents`; null when the texts are not held on `asOf` (before 2019). */
export function complementaryPension(asOf: string, grossCents: number, ceilingCents: number, executive: boolean): ComplementaryPension | null {
  const day = date(asOf)
  const scheme = textInForce(Agirc_arrco_32, asOf)
  const rates = Agirc_arrco_circulaire_fiche_4.tauxRepartis({ dateAppreciationIn: day })
  if (!scheme || !rates.applicable) return null
  const gross = grossCents < 0 ? BigInt(0) : money(grossCents, 'grossCents')
  const pass = money(ceilingCents, 'ceilingCents')
  const t = Agirc_arrco_32.tranches({ dateAppreciationIn: day, assietteIn: gross, plafondIn: pass })
  const cetDue = Agirc_arrco_37.contributionTechniqueDue({ dateAppreciationIn: day, remunerationIn: gross, plafondIn: pass }).due
  const apecAnswer = Agirc_arrco_apec.cotisation({ dateAppreciationIn: day, remunerationIn: money(0), plafondIn: money(0) })
  const apec = apecAnswer.applicable && textInForce(Agirc_arrco_apec, asOf) ? apecAnswer : null
  const apecCap = apec ? pass * apec.multiplePlafond : BigInt(0)
  const apecBase = apec ? (gross < apecCap ? gross : apecCap) : BigInt(0)
  const share = (s: 'employeur' | 'salarie', apecRate: Decimal | undefined): ComplementaryPensionShare => ({
    tranche1Cents: times(t.tranche1, rates.tranche1[s]),
    tranche2Cents: times(t.tranche2, rates.tranche2[s]),
    cegTranche1Cents: times(t.tranche1, rates.cegTranche1[s]),
    cegTranche2Cents: times(t.tranche2, rates.cegTranche2[s]),
    cetCents: cetDue ? times(t.tranche1 + t.tranche2, rates.cet[s]) : 0,
    apecCents: executive && apecRate ? times(apecBase, apecRate) : 0,
  })
  const rateShare = (s: 'employeur' | 'salarie', apecRate: Decimal | undefined): ComplementaryPensionRateShare => ({
    tranche1Percent: percent(rates.tranche1[s]),
    tranche2Percent: percent(rates.tranche2[s]),
    cegTranche1Percent: percent(rates.cegTranche1[s]),
    cegTranche2Percent: percent(rates.cegTranche2[s]),
    cetPercent: percent(rates.cet[s]),
    apecPercent: apecRate ? percent(apecRate) : 0,
  })
  const t1 = rates.tranche1.employeur
  const ceg1 = rates.cegTranche1.employeur
  return {
    tranche1BaseCents: cents(t.tranche1),
    tranche2BaseCents: cents(t.tranche2),
    employer: share('employeur', apec?.tauxEmployeur),
    employee: share('salarie', apec?.tauxSalarie),
    rates: { employer: rateShare('employeur', apec?.tauxEmployeur), employee: rateShare('salarie', apec?.tauxSalarie) },
    generalReductionPercent: Number(((t1.num * ceg1.den + ceg1.num * t1.den) * BigInt(1_000_000)) / (t1.den * ceg1.den)) / 10_000,
    version: scheme.version,
    sources: textSources(asOf, [
      [`${ANI_2017}, art. 32`, Agirc_arrco_32],
      [`${ANI_2017}, art. 35`, Agirc_arrco_35],
      [`${ANI_2017}, art. 37`, Agirc_arrco_37],
    ]),
  }
}
