/**
 * Salaire minimum de croissance (SMIC) in force on a day: the hourly amount
 * and the monthly amount for the legal working time, from
 * Travail_l3242_1.SalaireMinimumDuJour (the décret or arrêté of the day,
 * C. trav. art. L3231-5 to L3231-11, and the monthly amount of art. L3242-1,
 * from 10 August 2016). Kledg adds the label of each text and its link.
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
import { cents, date, isoDate, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

interface SmicText {
  /** The case of Travail_l3242_1.TexteDuSmic. */
  tag: string
  label: string
  module: Versioned<string>
}

/** The décrets and arrêtés setting the SMIC, oldest first. */
const SMIC_TEXTS: readonly SmicText[] = [
  { tag: 'Decret2013_1190', label: 'Décret n° 2013-1190 du 19 décembre 2013, art. 1', module: Decret_2013_1190_1 },
  { tag: 'Decret2014_1569', label: 'Décret n° 2014-1569 du 22 décembre 2014, art. 1', module: Decret_2014_1569_1 },
  { tag: 'Decret2015_1688', label: 'Décret n° 2015-1688 du 17 décembre 2015, art. 1', module: Decret_2015_1688_1 },
  { tag: 'Decret2016_1818', label: 'Décret n° 2016-1818 du 22 décembre 2016, art. 1', module: Decret_2016_1818_1 },
  { tag: 'Decret2017_1719', label: 'Décret n° 2017-1719 du 20 décembre 2017, art. 1', module: Decret_2017_1719_1 },
  { tag: 'Decret2018_1173', label: 'Décret n° 2018-1173 du 19 décembre 2018, art. 1', module: Decret_2018_1173_1 },
  { tag: 'Decret2019_1387', label: 'Décret n° 2019-1387 du 18 décembre 2019, art. 1', module: Decret_2019_1387_1 },
  { tag: 'Decret2020_1598', label: 'Décret n° 2020-1598 du 16 décembre 2020, art. 1', module: Decret_2020_1598_1 },
  { tag: 'Arrete2021_09_27', label: 'Arrêté du 27 septembre 2021, art. 2', module: Arrete_2021_09_27_126026_2 },
  { tag: 'Decret2021_1741', label: 'Décret n° 2021-1741 du 22 décembre 2021, art. 1', module: Decret_2021_1741_1 },
  { tag: 'Arrete2022_04_19', label: 'Arrêté du 19 avril 2022, art. 2', module: Arrete_2022_04_19_602317_2 },
  { tag: 'Arrete2022_07_29', label: 'Arrêté du 29 juillet 2022, art. 2', module: Arrete_2022_07_29_113517_2 },
  { tag: 'Decret2022_1608', label: 'Décret n° 2022-1608 du 22 décembre 2022, art. 1', module: Decret_2022_1608_1 },
  { tag: 'Arrete2023_04_26', label: 'Arrêté du 26 avril 2023, art. 2', module: Arrete_2023_04_26_495817_2 },
  { tag: 'Decret2023_1216', label: 'Décret n° 2023-1216 du 20 décembre 2023, art. 1', module: Decret_2023_1216_1 },
  { tag: 'Decret2024_951', label: 'Décret n° 2024-951 du 23 octobre 2024, art. 1', module: Decret_2024_951_1 },
  { tag: 'Decret2025_1228', label: 'Décret n° 2025-1228 du 17 décembre 2025, art. 1', module: Decret_2025_1228_1 },
  { tag: 'Arrete2026_05_22', label: 'Arrêté du 22 mai 2026, art. 1', module: Arrete_2026_05_22_126589_1 },
  { tag: 'Decret2026_1082', label: 'Décret n° 2026-1082 du 25 novembre 2026, art. 1', module: Decret_2026_1082_1 },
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
  const r = Travail_l3242_1.salaireMinimumDuJour({ dateAppreciationIn: date(asOf), mayotteIn: mayotte })
  if (!r.applicable) return null
  const t = SMIC_TEXTS.find((x) => x.tag === r.texteDuSmic.tag)
  if (!t) throw new Error(`Texte du SMIC inconnu de Kledg : ${r.texteDuSmic.tag}`)
  const sources = [sourceOf(t.label, t.module)]
  if (r.mensuelConnu) sources.push(textSource('Code du travail, art. L3242-1', Travail_l3242_1, asOf))
  return {
    hourlyCents: cents(r.montantHoraire),
    monthlyCents: r.mensuelConnu ? cents(r.montantMensuel) : null,
    monthlyHours: r.mensuelConnu ? Number(r.heuresMensuelles.num) / Number(r.heuresMensuelles.den) : null,
    effectiveFrom: isoDate(r.dateEffet),
    text: t.label,
    version: Object.keys(t.module.versions)[0] ?? t.label,
    sources: sources.filter((s) => s !== null),
  }
}
