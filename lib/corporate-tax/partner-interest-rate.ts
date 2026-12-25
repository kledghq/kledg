/**
 * Limit rate of the interest on the sums the associés leave with the company
 * for an exercice (CGI art. 39, 1, 3°: "la moyenne annuelle des taux
 * effectifs moyens pratiqués [...] pour des prêts à taux variable aux
 * entreprises, d'une durée initiale supérieure à deux ans"). Pure and
 * client-safe: lib/corporate-tax/partner-interest.ts and the copy of
 * components/features/corporate-tax/is-law-figures.ts share it.
 *
 * The quarterly rates are the "Taux moyen pratiqué (TMP)" paragraph of the
 * avis on usury of the Journal officiel, one module of @kledg/law each
 * (`tauxMoyenPratique`), from the first quarter of 2019. The average weighs
 * each month of the exercice by the rate of its quarter (BOI-BIC-CHG-50-50-30
 * § 60 to 110, doctrine): the opening month counts whole, the closing month
 * only when the exercice closes on its last day; a month whose quarter rate
 * is not yet published on the closing day takes the last rate published by
 * then. Null when a month falls before 2019 or the closing precedes the
 * opening.
 */

import * as Avis_2019_03_27_273352_ from '@kledg/law/Avis_2019_03_27_273352_'
import * as Avis_2019_06_27_689989_ from '@kledg/law/Avis_2019_06_27_689989_'
import * as Avis_2019_09_25_127241_ from '@kledg/law/Avis_2019_09_25_127241_'
import * as Avis_2019_12_26_668565_ from '@kledg/law/Avis_2019_12_26_668565_'
import * as Avis_2999_01_01_756253_ from '@kledg/law/Avis_2999_01_01_756253_'
import * as Avis_2020_06_26_041729_ from '@kledg/law/Avis_2020_06_26_041729_'
import * as Avis_2020_09_25_365472_ from '@kledg/law/Avis_2020_09_25_365472_'
import * as Avis_2999_01_01_741224_ from '@kledg/law/Avis_2999_01_01_741224_'
import * as Avis_2021_03_26_291011_ from '@kledg/law/Avis_2021_03_26_291011_'
import * as Avis_2999_01_01_700038_ from '@kledg/law/Avis_2999_01_01_700038_'
import * as Avis_2021_09_27_106601_ from '@kledg/law/Avis_2021_09_27_106601_'
import * as Avis_2021_12_26_574006_ from '@kledg/law/Avis_2021_12_26_574006_'
import * as Avis_2022_03_28_423521_ from '@kledg/law/Avis_2022_03_28_423521_'
import * as Avis_2022_06_27_980902_ from '@kledg/law/Avis_2022_06_27_980902_'
import * as Avis_2999_01_01_338600_ from '@kledg/law/Avis_2999_01_01_338600_'
import * as Avis_2999_01_01_821890_ from '@kledg/law/Avis_2999_01_01_821890_'
import * as Avis_2023_03_24_351691_ from '@kledg/law/Avis_2023_03_24_351691_'
import * as Avis_2023_06_27_750146_ from '@kledg/law/Avis_2023_06_27_750146_'
import * as Avis_2023_09_28_119988_ from '@kledg/law/Avis_2023_09_28_119988_'
import * as Avis_2023_12_26_709275_ from '@kledg/law/Avis_2023_12_26_709275_'
import * as Avis_2024_03_27_332028_ from '@kledg/law/Avis_2024_03_27_332028_'
import * as Avis_2024_06_27_833497_ from '@kledg/law/Avis_2024_06_27_833497_'
import * as Avis_2999_01_01_270060_ from '@kledg/law/Avis_2999_01_01_270060_'
import * as Avis_2024_12_23_842814_ from '@kledg/law/Avis_2024_12_23_842814_'
import * as Avis_2025_03_26_384974_ from '@kledg/law/Avis_2025_03_26_384974_'
import * as Avis_2025_06_25_801483_ from '@kledg/law/Avis_2025_06_25_801483_'
import * as Avis_2025_09_26_304709_ from '@kledg/law/Avis_2025_09_26_304709_'
import * as Avis_2025_12_22_160376_ from '@kledg/law/Avis_2025_12_22_160376_'
import * as Avis_2026_03_26_724000_ from '@kledg/law/Avis_2026_03_26_724000_'
import * as Avis_2026_06_26_323743_ from '@kledg/law/Avis_2026_06_26_323743_'
import * as Avis_2026_09_25_903528_ from '@kledg/law/Avis_2026_09_25_903528_'
import * as Cgi_39 from '@kledg/law/Cgi_39'
import { date, percentOf, type CDate, type Decimal } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

interface TmpModule {
  tauxMoyenPratique(input: { dateAppreciationIn: CDate }): { publie: boolean; debutPeriode: CDate; taux: Decimal }
  readonly versions: Readonly<Record<string, { url: string | null } | undefined>>
}

// LAW-IN-KLEDG: the avis on usury whose TMP the limit rate averages, and the month weighting of the BOFiP (CGI art. 39, 1, 3°; BOI-BIC-CHG-50-50-30 § 60 to 110)
/** The avis, oldest first, with their module name. */
const TMP_AVIS: ReadonlyArray<readonly [string, TmpModule]> = [
  ['Avis_2019_03_27_273352_', Avis_2019_03_27_273352_],
  ['Avis_2019_06_27_689989_', Avis_2019_06_27_689989_],
  ['Avis_2019_09_25_127241_', Avis_2019_09_25_127241_],
  ['Avis_2019_12_26_668565_', Avis_2019_12_26_668565_],
  ['Avis_2999_01_01_756253_', Avis_2999_01_01_756253_],
  ['Avis_2020_06_26_041729_', Avis_2020_06_26_041729_],
  ['Avis_2020_09_25_365472_', Avis_2020_09_25_365472_],
  ['Avis_2999_01_01_741224_', Avis_2999_01_01_741224_],
  ['Avis_2021_03_26_291011_', Avis_2021_03_26_291011_],
  ['Avis_2999_01_01_700038_', Avis_2999_01_01_700038_],
  ['Avis_2021_09_27_106601_', Avis_2021_09_27_106601_],
  ['Avis_2021_12_26_574006_', Avis_2021_12_26_574006_],
  ['Avis_2022_03_28_423521_', Avis_2022_03_28_423521_],
  ['Avis_2022_06_27_980902_', Avis_2022_06_27_980902_],
  ['Avis_2999_01_01_338600_', Avis_2999_01_01_338600_],
  ['Avis_2999_01_01_821890_', Avis_2999_01_01_821890_],
  ['Avis_2023_03_24_351691_', Avis_2023_03_24_351691_],
  ['Avis_2023_06_27_750146_', Avis_2023_06_27_750146_],
  ['Avis_2023_09_28_119988_', Avis_2023_09_28_119988_],
  ['Avis_2023_12_26_709275_', Avis_2023_12_26_709275_],
  ['Avis_2024_03_27_332028_', Avis_2024_03_27_332028_],
  ['Avis_2024_06_27_833497_', Avis_2024_06_27_833497_],
  ['Avis_2999_01_01_270060_', Avis_2999_01_01_270060_],
  ['Avis_2024_12_23_842814_', Avis_2024_12_23_842814_],
  ['Avis_2025_03_26_384974_', Avis_2025_03_26_384974_],
  ['Avis_2025_06_25_801483_', Avis_2025_06_25_801483_],
  ['Avis_2025_09_26_304709_', Avis_2025_09_26_304709_],
  ['Avis_2025_12_22_160376_', Avis_2025_12_22_160376_],
  ['Avis_2026_03_26_724000_', Avis_2026_03_26_724000_],
  ['Avis_2026_06_26_323743_', Avis_2026_06_26_323743_],
  ['Avis_2026_09_25_903528_', Avis_2026_09_25_903528_],
]

// Doctrine, not a text of @kledg/law: the weighting by month the administration applies
const BOFIP_LIMIT_RATE: TextSource = { label: 'BOI-BIC-CHG-50-50-30, § 60 à 110 (doctrine : pondération par mois)', url: 'https://bofip.impots.gouv.fr/bofip/5505-PGP.html' }

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** "Avis du 27 mars 2019 relatif à l'usure (taux moyen pratiqué)", the date read from the module name; none for the avis named Avis_2999_... */
function avisLabel(name: string): string {
  const m = /^Avis_(\d{4})_(\d{2})_(\d{2})_/.exec(name)
  const dated = m && m[1] !== '2999' ? ` du ${Number(m[3])}${m[3] === '01' ? 'er' : ''} ${MONTHS_FR[Number(m[2]) - 1]} ${m[1]}` : ''
  return `Avis${dated} relatif à l'usure (taux moyen pratiqué)`
}

export interface PartnerInterestLimitRate {
  /** The limit rate rounded to the hundredth of a percent as the administration publishes it, in basis points (445 for 4,45 %). */
  rateBp: number
  /** Quarter rates used ("2026-Q1"), with the months each weighs, in basis points. */
  quarters: Array<{ quarter: string; months: number; rateBp: number }>
  sources: TextSource[]
}

const quarterOf = (year: number, month: number): string => `${year}-Q${Math.floor((month - 1) / 3) + 1}`

/** The limit rate of CGI art. 39, 1, 3° for the exercice from `openingDate` to `closingDate`; null when the avis held do not cover it. */
export function partnerInterestLimitRate(openingDate: string, closingDate: string): PartnerInterestLimitRate | null {
  if (closingDate < openingDate) return null
  const closing = date(closingDate)
  const opening = date(openingDate)
  const read = TMP_AVIS.map(([name, module]) => {
    const r = module.tauxMoyenPratique({ dateAppreciationIn: closing })
    return { name, module, r, quarter: quarterOf(r.debutPeriode.year, r.debutPeriode.month) }
  })
  const published = read.filter((x) => x.r.publie)
  if (published.length === 0) return null
  const byQuarter = new Map(published.map((x) => [x.quarter, x]))
  const last = published[published.length - 1]
  const lastDay = new Date(Date.UTC(closing.year, closing.month, 0)).getUTCDate()
  const weights = new Map<string, { x: (typeof published)[number]; months: number }>()
  let months = 0
  let y = opening.year
  let m = opening.month
  while (y < closing.year || (y === closing.year && m <= closing.month)) {
    if (!(y === closing.year && m === closing.month) || closing.day === lastDay) {
      const q = quarterOf(y, m)
      let x = byQuarter.get(q)
      if (x === undefined) {
        if (q < read[0].quarter || q < last.quarter) return null
        x = last
      }
      const w = weights.get(x.quarter) ?? { x, months: 0 }
      w.months += 1
      weights.set(x.quarter, w)
      months += 1
    }
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  if (months === 0) return null
  // Quarterly rates are hundredths of a percent: sum in basis points, exactly
  let sumBp = 0
  const quarters: PartnerInterestLimitRate['quarters'] = []
  for (const [quarter, w] of [...weights.entries()].sort()) {
    const bp = Math.round(percentOf(w.x.r.taux) * 100)
    sumBp += bp * w.months
    quarters.push({ quarter, months: w.months, rateBp: bp })
  }
  const avisSources = [...weights.values()].flatMap((w) => {
    const url = Object.values(w.x.module.versions)[0]?.url
    return url ? [{ label: avisLabel(w.x.name), url }] : []
  })
  const article = textSource('CGI, art. 39, 1, 3°', Cgi_39, closingDate)
  return {
    rateBp: Math.floor((2 * sumBp + months) / (2 * months)),
    quarters,
    sources: [...(article ? [article] : []), ...avisSources, BOFIP_LIMIT_RATE],
  }
}
