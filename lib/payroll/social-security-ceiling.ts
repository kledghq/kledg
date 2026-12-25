/**
 * Plafond de la sécurité sociale in force on a day, in cents.
 *
 * LAW-IN-KLEDG: @kledg/law holds the décret or arrêté of each year (CSS art.
 * L241-3 and D242-17) as its own module and CSS art. D242-19 apart, but no
 * scope that picks the text of the day: Kledg takes the latest text in force
 * and completes it by D242-19. The monthly and daily values come from the
 * text of the year, from 2002. The yearly and hourly values: those the text
 * sets (hourly until 2012, yearly from 2008 to 2012, article 2 for 2012);
 * otherwise from the monthly value by D242-19 (x 12, and x 12 / 1 607 hours
 * rounded to the euro), in force from 2012; from 2002 to 2007 twelve monthly
 * values. The arrêtés from 2018 set no end: a year after the last one held
 * carries its values, marked `provisional`.
 */

import * as Decret_2001_1069_1 from '@kledg/law/Decret_2001_1069_1'
import * as Decret_2002_1374_2 from '@kledg/law/Decret_2002_1374_2'
import * as Decret_2003_1159_1 from '@kledg/law/Decret_2003_1159_1'
import * as Decret_2004_1292_1 from '@kledg/law/Decret_2004_1292_1'
import * as Arrete_2005_12_02_636240_1 from '@kledg/law/Arrete_2005_12_02_636240_1'
import * as Arrete_2006_11_15_616003_1 from '@kledg/law/Arrete_2006_11_15_616003_1'
import * as Arrete_2007_10_30_651144_1 from '@kledg/law/Arrete_2007_10_30_651144_1'
import * as Decret_2008_1394_1 from '@kledg/law/Decret_2008_1394_1'
import * as Arrete_2009_11_18_334833_1 from '@kledg/law/Arrete_2009_11_18_334833_1'
import * as Arrete_2010_11_26_140577_1 from '@kledg/law/Arrete_2010_11_26_140577_1'
import * as Arrete_2011_12_30_060928_1 from '@kledg/law/Arrete_2011_12_30_060928_1'
import * as Arrete_2011_12_30_060928_2 from '@kledg/law/Arrete_2011_12_30_060928_2'
import * as Arrete_2012_12_12_805244_1 from '@kledg/law/Arrete_2012_12_12_805244_1'
import * as Arrete_2013_11_07_214098_1 from '@kledg/law/Arrete_2013_11_07_214098_1'
import * as Arrete_2014_11_26_862934_1 from '@kledg/law/Arrete_2014_11_26_862934_1'
import * as Arrete_2015_12_17_680291_1 from '@kledg/law/Arrete_2015_12_17_680291_1'
import * as Arrete_2016_12_05_578230_1 from '@kledg/law/Arrete_2016_12_05_578230_1'
import * as Arrete_2017_12_05_171732_1 from '@kledg/law/Arrete_2017_12_05_171732_1'
import * as Arrete_2018_12_11_814803_1 from '@kledg/law/Arrete_2018_12_11_814803_1'
import * as Arrete_2019_12_02_440180_1 from '@kledg/law/Arrete_2019_12_02_440180_1'
import * as Arrete_2020_12_22_748904_1 from '@kledg/law/Arrete_2020_12_22_748904_1'
import * as Arrete_2021_12_15_514684_1 from '@kledg/law/Arrete_2021_12_15_514684_1'
import * as Arrete_2022_12_09_745084_1 from '@kledg/law/Arrete_2022_12_09_745084_1'
import * as Arrete_2023_12_19_708693_1 from '@kledg/law/Arrete_2023_12_19_708693_1'
import * as Arrete_2024_12_19_854392_1 from '@kledg/law/Arrete_2024_12_19_854392_1'
import * as Arrete_2025_12_22_143451_1 from '@kledg/law/Arrete_2025_12_22_143451_1'
import * as Arrete_2026_11_18_159295_1 from '@kledg/law/Arrete_2026_11_18_159295_1'
import * as Securite_sociale_d242_19 from '@kledg/law/Securite_sociale_d242_19'
import { cents, date, integer, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

type CDate = ReturnType<typeof date>
type Money = Parameters<typeof cents>[0]

interface PassText {
  year: number
  module: Versioned<string>
  rule: (input: { dateAppreciationIn: CDate }) => { enVigueur: boolean; valeurMensuelle: Money; valeurJournaliere?: Money; valeurHoraire?: Money; valeurAnnuelle?: Money }
  label: string
  more?: { module: Versioned<string>; rule: (input: { dateAppreciationIn: CDate }) => { valeurHoraire?: Money; valeurAnnuelle?: Money }; label: string }
}

/** The décrets and arrêtés setting the PASS of each year, oldest first. */
const PASS_TEXTS: readonly PassText[] = [
  { year: 2002, module: Decret_2001_1069_1, rule: Decret_2001_1069_1.plafondSecuriteSociale, label: 'Décret n° 2001-1069 du 16 novembre 2001 portant fixation du plafond de la sécurité sociale pour 2002, art. 1' },
  { year: 2003, module: Decret_2002_1374_2, rule: Decret_2002_1374_2.plafondSecuriteSociale, label: 'Décret n° 2002-1374 du 20 novembre 2002 portant fixation du plafond de la sécurité sociale pour 2003, art. 2' },
  { year: 2004, module: Decret_2003_1159_1, rule: Decret_2003_1159_1.plafondSecuriteSociale, label: 'Décret n° 2003-1159 du 3 décembre 2003 portant fixation du plafond de la sécurité sociale pour 2004, art. 1' },
  { year: 2005, module: Decret_2004_1292_1, rule: Decret_2004_1292_1.plafondSecuriteSociale, label: 'Décret n° 2004-1292 du 26 novembre 2004 portant fixation du plafond de la sécurité sociale pour 2005, art. 1' },
  { year: 2006, module: Arrete_2005_12_02_636240_1, rule: Arrete_2005_12_02_636240_1.plafondSecuriteSociale, label: 'Arrêté du 2 décembre 2005 portant fixation du plafond de la sécurité sociale pour 2006, art. 1' },
  { year: 2007, module: Arrete_2006_11_15_616003_1, rule: Arrete_2006_11_15_616003_1.plafondSecuriteSociale, label: 'Arrêté du 15 novembre 2006 portant fixation du plafond de la sécurité sociale pour 2007, art. 1' },
  { year: 2008, module: Arrete_2007_10_30_651144_1, rule: Arrete_2007_10_30_651144_1.plafondSecuriteSociale, label: 'Arrêté du 30 octobre 2007 portant fixation du plafond de la sécurité sociale pour 2008, art. 1' },
  { year: 2009, module: Decret_2008_1394_1, rule: Decret_2008_1394_1.plafondSecuriteSociale, label: 'Décret n° 2008-1394 du 19 décembre 2008 portant fixation du plafond de la sécurité sociale pour 2009, art. 1' },
  { year: 2010, module: Arrete_2009_11_18_334833_1, rule: Arrete_2009_11_18_334833_1.plafondSecuriteSociale, label: 'Arrêté du 18 novembre 2009 portant fixation du plafond de la sécurité sociale pour 2010, art. 1' },
  { year: 2011, module: Arrete_2010_11_26_140577_1, rule: Arrete_2010_11_26_140577_1.plafondSecuriteSociale, label: 'Arrêté du 26 novembre 2010 portant fixation du plafond de la sécurité sociale pour 2011, art. 1' },
  { year: 2012, module: Arrete_2011_12_30_060928_1, rule: Arrete_2011_12_30_060928_1.plafondSecuriteSociale, label: 'Arrêté du 30 décembre 2011 portant fixation du plafond de la sécurité sociale pour 2012, art. 1', more: { module: Arrete_2011_12_30_060928_2, rule: Arrete_2011_12_30_060928_2.plafondSecuriteSociale, label: 'Arrêté du 30 décembre 2011 portant fixation du plafond de la sécurité sociale pour 2012, art. 2' } },
  { year: 2013, module: Arrete_2012_12_12_805244_1, rule: Arrete_2012_12_12_805244_1.plafondSecuriteSociale, label: "Arrêté du 12 décembre 2012 portant fixation du plafond de la sécurité sociale pour l'année 2013, art. 1" },
  { year: 2014, module: Arrete_2013_11_07_214098_1, rule: Arrete_2013_11_07_214098_1.plafondSecuriteSociale, label: 'Arrêté du 7 novembre 2013 portant fixation du plafond de la sécurité sociale pour 2014, art. 1' },
  { year: 2015, module: Arrete_2014_11_26_862934_1, rule: Arrete_2014_11_26_862934_1.plafondSecuriteSociale, label: 'Arrêté du 26 novembre 2014 portant fixation du plafond de la sécurité sociale pour 2015, art. 1' },
  { year: 2016, module: Arrete_2015_12_17_680291_1, rule: Arrete_2015_12_17_680291_1.plafondSecuriteSociale, label: 'Arrêté du 17 décembre 2015 portant fixation du plafond de la sécurité sociale pour 2016, art. 1' },
  { year: 2017, module: Arrete_2016_12_05_578230_1, rule: Arrete_2016_12_05_578230_1.plafondSecuriteSociale, label: 'Arrêté du 5 décembre 2016 portant fixation du plafond de la sécurité sociale pour 2017, art. 1' },
  { year: 2018, module: Arrete_2017_12_05_171732_1, rule: Arrete_2017_12_05_171732_1.plafondSecuriteSociale, label: 'Arrêté du 5 décembre 2017 portant fixation du plafond de la sécurité sociale pour 2018, art. 1' },
  { year: 2019, module: Arrete_2018_12_11_814803_1, rule: Arrete_2018_12_11_814803_1.plafondSecuriteSociale, label: 'Arrêté du 11 décembre 2018 portant fixation du plafond de la sécurité sociale pour 2019, art. 1' },
  { year: 2020, module: Arrete_2019_12_02_440180_1, rule: Arrete_2019_12_02_440180_1.plafondSecuriteSociale, label: 'Arrêté du 2 décembre 2019 portant fixation du plafond de la sécurité sociale pour 2020, art. 1' },
  { year: 2021, module: Arrete_2020_12_22_748904_1, rule: Arrete_2020_12_22_748904_1.plafondSecuriteSociale, label: 'Arrêté du 22 décembre 2020 portant fixation du plafond de la sécurité sociale pour 2021, art. 1' },
  { year: 2022, module: Arrete_2021_12_15_514684_1, rule: Arrete_2021_12_15_514684_1.plafondSecuriteSociale, label: 'Arrêté du 15 décembre 2021 portant fixation du plafond de la sécurité sociale pour 2022, art. 1' },
  { year: 2023, module: Arrete_2022_12_09_745084_1, rule: Arrete_2022_12_09_745084_1.plafondSecuriteSociale, label: 'Arrêté du 9 décembre 2022 portant fixation du plafond de la sécurité sociale pour 2023, art. 1' },
  { year: 2024, module: Arrete_2023_12_19_708693_1, rule: Arrete_2023_12_19_708693_1.plafondSecuriteSociale, label: 'Arrêté du 19 décembre 2023 portant fixation du plafond de la sécurité sociale pour 2024, art. 1' },
  { year: 2025, module: Arrete_2024_12_19_854392_1, rule: Arrete_2024_12_19_854392_1.plafondSecuriteSociale, label: 'Arrêté du 19 décembre 2024 portant fixation du plafond de la sécurité sociale pour 2025, art. 1' },
  { year: 2026, module: Arrete_2025_12_22_143451_1, rule: Arrete_2025_12_22_143451_1.plafondSecuriteSociale, label: 'Arrêté du 22 décembre 2025 portant fixation du plafond de la sécurité sociale pour 2026, art. 1' },
  { year: 2027, module: Arrete_2026_11_18_159295_1, rule: Arrete_2026_11_18_159295_1.plafondSecuriteSociale, label: "Arrêté du 18 novembre 2026 portant fixation du plafond de la sécurité sociale pour l'année 2027, art. 1" },
]

/** The page of a text whose module holds one version (each décret or arrêté of the PASS). */
function sourceOf(label: string, module: Versioned<string>): TextSource | null {
  const url = Object.values(module.versions as Readonly<Record<string, { url?: string | null }>>)[0]?.url
  return url ? { label, url } : null
}

export interface SocialSecurityCeiling {
  yearlyCents: number
  monthlyCents: number
  hourlyCents: number
  /** Daily value set by the décret or arrêté. */
  dailyCents: number | null
  /** A year after the last arrêté held: the value is the last one known, not the year's own (set each December by arrêté). */
  provisional: boolean
  /** "PASS 2026", or the year carried. */
  version: string
  sources: TextSource[]
}

/** The PASS in force on `asOf` (the day of payment until 2017, the period of activity from 2018), null when none is held. */
export function socialSecurityCeiling(asOf: string): SocialSecurityCeiling | null {
  const day = date(asOf)
  const year = Number(asOf.slice(0, 4))
  let text: PassText | null = null
  let r: ReturnType<PassText['rule']> | null = null
  for (let i = PASS_TEXTS.length - 1; i >= 0 && !text; i--) {
    const answer = PASS_TEXTS[i].rule({ dateAppreciationIn: day })
    if (answer.enVigueur) [text, r] = [PASS_TEXTS[i], answer]
  }
  if (!text || !r) return null
  const monthly = r.valeurMensuelle
  const sources = [sourceOf(text.label, text.module)]
  const more = text.more ? text.more.rule({ dateAppreciationIn: day }) : null
  if (text.more) sources.push(sourceOf(text.more.label, text.more.module))
  let yearly = more?.valeurAnnuelle ?? r.valeurAnnuelle
  let hourly = more?.valeurHoraire ?? r.valeurHoraire
  if (yearly === undefined || hourly === undefined) {
    const v = Securite_sociale_d242_19.valeursPlafond({ dateAppreciationIn: day, valeurMensuelleIn: monthly, heuresAnnuellesIn: integer(1607) })
    if (v.applicable) {
      yearly ??= v.valeurAnnuelle
      hourly ??= v.valeurHoraire
      sources.push(textSource('CSS, art. D242-19', Securite_sociale_d242_19, asOf))
    }
  }
  if (hourly === undefined) return null
  const provisional = year > text.year
  return {
    yearlyCents: yearly === undefined ? cents(monthly) * 12 : cents(yearly),
    monthlyCents: cents(monthly),
    hourlyCents: cents(hourly),
    dailyCents: r.valeurJournaliere === undefined ? null : cents(r.valeurJournaliere),
    provisional,
    version: provisional ? `PASS ${text.year}, celui de ${year} n'étant pas publié` : `PASS ${year}`,
    sources: sources.filter((s) => s !== null),
  }
}
