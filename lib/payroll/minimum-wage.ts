/**
 * Salaire minimum de croissance (SMIC) in force on a day: the hourly amount
 * and the monthly amount for the legal working time.
 *
 * LAW-IN-KLEDG: @kledg/law holds each décret "portant relèvement du salaire
 * minimum de croissance" and each arrêté of a revaluation during the year
 * (C. trav. art. L3231-5 to L3231-11) as its own module, from 1 January 2014,
 * but no scope that picks the text of the day: Kledg takes the latest text
 * whose date of effect is on or before the day (every text stays in force
 * once published, LEGI repeals none). The monthly amount is that of C. trav.
 * art. L3242-1 (Travail_l3242_1.mensualisation), held from 10 August 2016,
 * when the article on the legal working time (L3121-27) starts.
 */

import * as Decret_2013_1190_1 from '@kledg/law/Decret_2013_1190_1'
import * as Decret_2014_1569_1 from '@kledg/law/Decret_2014_1569_1'
import * as Decret_2015_1688_1 from '@kledg/law/Decret_2015_1688_1'
import * as Decret_2016_1818_1 from '@kledg/law/Decret_2016_1818_1'
import * as Decret_2017_1719_1 from '@kledg/law/Decret_2017_1719_1'
import * as Decret_2018_1173_1 from '@kledg/law/Decret_2018_1173_1'
import * as Decret_2019_1387_1 from '@kledg/law/Decret_2019_1387_1'
import * as Decret_2020_1598_1 from '@kledg/law/Decret_2020_1598_1'
import * as Arrete_2021_09_27_126026_2 from '@kledg/law/Arrete_2021_09_27_126026_2'
import * as Decret_2021_1741_1 from '@kledg/law/Decret_2021_1741_1'
import * as Arrete_2022_04_19_602317_2 from '@kledg/law/Arrete_2022_04_19_602317_2'
import * as Arrete_2022_07_29_113517_2 from '@kledg/law/Arrete_2022_07_29_113517_2'
import * as Decret_2022_1608_1 from '@kledg/law/Decret_2022_1608_1'
import * as Arrete_2023_04_26_495817_2 from '@kledg/law/Arrete_2023_04_26_495817_2'
import * as Decret_2023_1216_1 from '@kledg/law/Decret_2023_1216_1'
import * as Decret_2024_951_1 from '@kledg/law/Decret_2024_951_1'
import * as Decret_2025_1228_1 from '@kledg/law/Decret_2025_1228_1'
import * as Arrete_2026_05_22_126589_1 from '@kledg/law/Arrete_2026_05_22_126589_1'
import * as Decret_2026_1082_1 from '@kledg/law/Decret_2026_1082_1'
import * as Travail_l3242_1 from '@kledg/law/Travail_l3242_1'
import { CatalaError, cents, date, isoDate, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

type CDate = ReturnType<typeof date>
type Money = Parameters<typeof cents>[0]

interface SmicText {
  label: string
  module: Versioned<string>
  rule: (input: { dateAppreciationIn: CDate; mayotteIn: boolean }) => { enVigueur: boolean; montantFixe: boolean; montantHoraire: Money; dateEffet: CDate }
}

/** The décrets and arrêtés setting the SMIC, oldest first. */
const SMIC_TEXTS: readonly SmicText[] = [
  { label: 'Décret n° 2013-1190 du 19 décembre 2013, art. 1', module: Decret_2013_1190_1, rule: Decret_2013_1190_1.salaireMinimum },
  { label: 'Décret n° 2014-1569 du 22 décembre 2014, art. 1', module: Decret_2014_1569_1, rule: Decret_2014_1569_1.salaireMinimum },
  { label: 'Décret n° 2015-1688 du 17 décembre 2015, art. 1', module: Decret_2015_1688_1, rule: Decret_2015_1688_1.salaireMinimum },
  { label: 'Décret n° 2016-1818 du 22 décembre 2016, art. 1', module: Decret_2016_1818_1, rule: Decret_2016_1818_1.salaireMinimum },
  { label: 'Décret n° 2017-1719 du 20 décembre 2017, art. 1', module: Decret_2017_1719_1, rule: Decret_2017_1719_1.salaireMinimum },
  { label: 'Décret n° 2018-1173 du 19 décembre 2018, art. 1', module: Decret_2018_1173_1, rule: Decret_2018_1173_1.salaireMinimum },
  { label: 'Décret n° 2019-1387 du 18 décembre 2019, art. 1', module: Decret_2019_1387_1, rule: Decret_2019_1387_1.salaireMinimum },
  { label: 'Décret n° 2020-1598 du 16 décembre 2020, art. 1', module: Decret_2020_1598_1, rule: Decret_2020_1598_1.salaireMinimum },
  { label: 'Arrêté du 27 septembre 2021, art. 2', module: Arrete_2021_09_27_126026_2, rule: Arrete_2021_09_27_126026_2.salaireMinimum },
  { label: 'Décret n° 2021-1741 du 22 décembre 2021, art. 1', module: Decret_2021_1741_1, rule: Decret_2021_1741_1.salaireMinimum },
  { label: 'Arrêté du 19 avril 2022, art. 2', module: Arrete_2022_04_19_602317_2, rule: Arrete_2022_04_19_602317_2.salaireMinimum },
  { label: 'Arrêté du 29 juillet 2022, art. 2', module: Arrete_2022_07_29_113517_2, rule: Arrete_2022_07_29_113517_2.salaireMinimum },
  { label: 'Décret n° 2022-1608 du 22 décembre 2022, art. 1', module: Decret_2022_1608_1, rule: Decret_2022_1608_1.salaireMinimum },
  { label: 'Arrêté du 26 avril 2023, art. 2', module: Arrete_2023_04_26_495817_2, rule: Arrete_2023_04_26_495817_2.salaireMinimum },
  { label: 'Décret n° 2023-1216 du 20 décembre 2023, art. 1', module: Decret_2023_1216_1, rule: Decret_2023_1216_1.salaireMinimum },
  { label: 'Décret n° 2024-951 du 23 octobre 2024, art. 1', module: Decret_2024_951_1, rule: Decret_2024_951_1.salaireMinimum },
  { label: 'Décret n° 2025-1228 du 17 décembre 2025, art. 1', module: Decret_2025_1228_1, rule: Decret_2025_1228_1.salaireMinimum },
  { label: 'Arrêté du 22 mai 2026, art. 1', module: Arrete_2026_05_22_126589_1, rule: Arrete_2026_05_22_126589_1.salaireMinimum },
  { label: 'Décret n° 2026-1082 du 25 novembre 2026, art. 1', module: Decret_2026_1082_1, rule: Decret_2026_1082_1.salaireMinimum },
]

/** The page of a text whose module holds one version (each décret or arrêté of the SMIC). */
function sourceOf(label: string, module: Versioned<string>): TextSource | null {
  const url = Object.values(module.versions as Readonly<Record<string, { url?: string | null }>>)[0]?.url
  return url ? { label, url } : null
}

export interface MinimumWage {
  /** Hourly SMIC, cents. */
  hourlyCents: number
  /** Monthly SMIC for the legal working time of 35 hours a week (C. trav. art. L3242-1), null before 10 August 2016. */
  monthlyCents: number | null
  monthlyHours: number | null
  /** Day the amount took effect ("à compter du"). */
  effectiveFrom: string
  /** The text that set the amount. */
  text: string
  /** The module of that text, as the version Kledg shows. */
  version: string
  sources: TextSource[]
}

/**
 * The SMIC in force on `asOf`, or null before 1 January 2014 or on a day no text held fixes. `mayotte`: the amount of
 * Mayotte, set by the same texts from 2018; every other territory has the metropolitan amount.
 */
export function minimumWage(asOf: string, mayotte = false): MinimumWage | null {
  const day = date(asOf)
  for (let i = SMIC_TEXTS.length - 1; i >= 0; i--) {
    const t = SMIC_TEXTS[i]
    const r = t.rule({ dateAppreciationIn: day, mayotteIn: mayotte })
    if (!r.enVigueur) continue
    if (!r.montantFixe) return null
    const sources = [sourceOf(t.label, t.module)]
    let monthly: ReturnType<typeof Travail_l3242_1.mensualisation> | null = null
    try {
      monthly = Travail_l3242_1.mensualisation({ dateAppreciationIn: day, remunerationHoraireIn: r.montantHoraire })
    } catch (e) {
      // The legal working time is held from 10 August 2016 (art. L3121-27).
      if (!(e instanceof CatalaError && e.kind === 'NoValue')) throw e
    }
    if (monthly) sources.push(textSource('Code du travail, art. L3242-1', Travail_l3242_1, asOf))
    return {
      hourlyCents: cents(r.montantHoraire),
      monthlyCents: monthly ? cents(monthly.remunerationMensuelle) : null,
      monthlyHours: monthly ? Number(monthly.heuresMensuelles.num) / Number(monthly.heuresMensuelles.den) : null,
      effectiveFrom: isoDate(r.dateEffet),
      text: t.label,
      version: Object.keys(t.module.versions)[0] ?? t.label,
      sources: sources.filter((s) => s !== null),
    }
  }
  return null
}
