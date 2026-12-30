/**
 * Legal interest rate (taux de l'intérêt légal, Code monétaire et financier
 * L313-2): the two rates the minister fixes by arrêté each semester, one for
 * the claims of natural persons not acting for professional needs, one for
 * every other case (a creditor acting for its business). Each arrêté from
 * the first semester of 2015 is a module of @kledg/law (`tauxInteretLegal`,
 * its article 1); `Monetaire_et_financier_l313_2.tauxDeLInteretLegal` reads
 * the one of the semester of a day and names its arrêté (`arrete`). The arrêté fixes the rate of the whole
 * semester, the days before its publication included. Pure and client-safe.
 */

import * as Arrete_2014_12_23_964913_1 from '@kledg/law/Arrete_2014_12_23_964913_1'
import * as Arrete_2015_06_24_785042_1 from '@kledg/law/Arrete_2015_06_24_785042_1'
import * as Arrete_2015_12_23_691930_1 from '@kledg/law/Arrete_2015_12_23_691930_1'
import * as Arrete_2016_06_24_770232_1 from '@kledg/law/Arrete_2016_06_24_770232_1'
import * as Arrete_2016_12_29_735433_1 from '@kledg/law/Arrete_2016_12_29_735433_1'
import * as Arrete_2017_06_26_058592_1 from '@kledg/law/Arrete_2017_06_26_058592_1'
import * as Arrete_2017_12_28_336005_1 from '@kledg/law/Arrete_2017_12_28_336005_1'
import * as Arrete_2018_06_27_111972_1 from '@kledg/law/Arrete_2018_06_27_111972_1'
import * as Arrete_2018_12_21_883620_1 from '@kledg/law/Arrete_2018_12_21_883620_1'
import * as Arrete_2019_06_26_689341_1 from '@kledg/law/Arrete_2019_06_26_689341_1'
import * as Arrete_2019_12_23_667408_1 from '@kledg/law/Arrete_2019_12_23_667408_1'
import * as Arrete_2020_06_15_007291_1 from '@kledg/law/Arrete_2020_06_15_007291_1'
import * as Arrete_2020_12_21_738880_1 from '@kledg/law/Arrete_2020_12_21_738880_1'
import * as Arrete_2021_06_16_699419_1 from '@kledg/law/Arrete_2021_06_16_699419_1'
import * as Arrete_2021_12_26_571483_1 from '@kledg/law/Arrete_2021_12_26_571483_1'
import * as Arrete_2022_06_27_003556_1 from '@kledg/law/Arrete_2022_06_27_003556_1'
import * as Arrete_2022_12_26_829005_1 from '@kledg/law/Arrete_2022_12_26_829005_1'
import * as Arrete_2023_06_27_752803_1 from '@kledg/law/Arrete_2023_06_27_752803_1'
import * as Arrete_2023_12_21_659680_1 from '@kledg/law/Arrete_2023_12_21_659680_1'
import * as Arrete_2024_06_26_797659_ from '@kledg/law/Arrete_2024_06_26_797659_'
import * as Arrete_2024_12_17_793726_1 from '@kledg/law/Arrete_2024_12_17_793726_1'
import * as Arrete_2025_06_19_783186_1 from '@kledg/law/Arrete_2025_06_19_783186_1'
import * as Arrete_2025_12_15_165408_1 from '@kledg/law/Arrete_2025_12_15_165408_1'
import * as Arrete_2026_06_26_341315_1 from '@kledg/law/Arrete_2026_06_26_341315_1'
import * as Monetaire_et_financier_l313_2 from '@kledg/law/Monetaire_et_financier_l313_2'
import { date, type Decimal } from '@kledg/law/valeurs'
import type { TextSource } from '@/lib/law/text-source'
import { LATE_PAYMENT_SOURCES } from './law-missing'
import { bpRound } from '@/lib/law/numbers'

type ArreteTag = Exclude<Monetaire_et_financier_l313_2.ArreteDuSemestre['tag'], 'AucunArrete'>

/**
 * The versions of each arrêté module, keyed by the tag of
 * `Monetaire_et_financier_l313_2.tauxDeLInteretLegal(...).arrete`: only to
 * cite the arrêté the law names (its Légifrance URL). Kledg does not choose
 * the arrêté; the law does. A lookup and not the package root namespace, which
 * would pull every module into the client bundle (and the root import is
 * refused, lib/__tests__/architecture.test.ts). Typed on the law's enum, so a
 * new arrêté of the law fails the typecheck until it is added here.
 */
const ARRETE_VERSIONS: Readonly<Record<ArreteTag, Readonly<Record<string, { url: string | null } | undefined>>>> = {
  Arrete2014_12_23_964913_1: Arrete_2014_12_23_964913_1.versions,
  Arrete2015_06_24_785042_1: Arrete_2015_06_24_785042_1.versions,
  Arrete2015_12_23_691930_1: Arrete_2015_12_23_691930_1.versions,
  Arrete2016_06_24_770232_1: Arrete_2016_06_24_770232_1.versions,
  Arrete2016_12_29_735433_1: Arrete_2016_12_29_735433_1.versions,
  Arrete2017_06_26_058592_1: Arrete_2017_06_26_058592_1.versions,
  Arrete2017_12_28_336005_1: Arrete_2017_12_28_336005_1.versions,
  Arrete2018_06_27_111972_1: Arrete_2018_06_27_111972_1.versions,
  Arrete2018_12_21_883620_1: Arrete_2018_12_21_883620_1.versions,
  Arrete2019_06_26_689341_1: Arrete_2019_06_26_689341_1.versions,
  Arrete2019_12_23_667408_1: Arrete_2019_12_23_667408_1.versions,
  Arrete2020_06_15_007291_1: Arrete_2020_06_15_007291_1.versions,
  Arrete2020_12_21_738880_1: Arrete_2020_12_21_738880_1.versions,
  Arrete2021_06_16_699419_1: Arrete_2021_06_16_699419_1.versions,
  Arrete2021_12_26_571483_1: Arrete_2021_12_26_571483_1.versions,
  Arrete2022_06_27_003556_1: Arrete_2022_06_27_003556_1.versions,
  Arrete2022_12_26_829005_1: Arrete_2022_12_26_829005_1.versions,
  Arrete2023_06_27_752803_1: Arrete_2023_06_27_752803_1.versions,
  Arrete2023_12_21_659680_1: Arrete_2023_12_21_659680_1.versions,
  Arrete2024_06_26_797659: Arrete_2024_06_26_797659_.versions,
  Arrete2024_12_17_793726_1: Arrete_2024_12_17_793726_1.versions,
  Arrete2025_06_19_783186_1: Arrete_2025_06_19_783186_1.versions,
  Arrete2025_12_15_165408_1: Arrete_2025_12_15_165408_1.versions,
  Arrete2026_06_26_341315_1: Arrete_2026_06_26_341315_1.versions,
}

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** "Arrêté du 23 décembre 2014 relatif à la fixation du taux de l'intérêt légal", the date read from the tag of the law (`Arrete2014_12_23_964913_1`). */
function arreteLabel(tag: ArreteTag): string {
  const m = /^Arrete(\d{4})_(\d{2})_(\d{2})_/.exec(tag)
  const dated = m ? ` du ${Number(m[3])}${m[3] === '01' ? 'er' : ''} ${MONTHS_FR[Number(m[2]) - 1]} ${m[1]}` : ''
  return `Arrêté${dated} relatif à la fixation du taux de l'intérêt légal`
}

export interface LegalInterestRate {
  /** 1° Claims of natural persons not acting for professional needs. */
  privateIndividualRate: Decimal
  /** 2° Every other case (a creditor acting for professional needs). */
  otherCasesRate: Decimal
  /** The arrêté, then CMF L313-2. */
  sources: TextSource[]
}

/** The legal interest rates of the semester of `day` (`Monetaire_et_financier_l313_2.tauxDeLInteretLegal`); null for a semester whose arrêté @kledg/law does not hold (before 2015, or not yet published). */
export function legalInterestRateOn(day: string): LegalInterestRate | null {
  const r = Monetaire_et_financier_l313_2.tauxDeLInteretLegal({ dateAppreciationIn: date(day) })
  if (!r.enVigueur) return null
  // The arrêté cited: the one the law reads for the semester (AucunArrete only when enVigueur is false)
  const tag = r.arrete.tag === 'AucunArrete' ? null : r.arrete.tag
  const url = tag ? Object.values(ARRETE_VERSIONS[tag])[0]?.url : null
  return {
    privateIndividualRate: r.tauxParticuliers,
    otherCasesRate: r.tauxAutresCas,
    sources: [...(tag && url ? [{ label: arreteLabel(tag), url }] : []), LATE_PAYMENT_SOURCES.CMF_L313_2],
  }
}

/** A rate of @kledg/law (0.1215) in basis points (1215). */
export const bpOfRate = (rate: Decimal): number => bpRound(rate)
