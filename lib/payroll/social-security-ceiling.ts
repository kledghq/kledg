/**
 * Plafond de la sécurité sociale in force on a day, in cents: the values of
 * CSS art. D242-19 (PlafondDuJour), which picks the décret or arrêté of the
 * year (CSS art. L241-3 and D242-17) and completes it. Kledg adds the label
 * of each text and its Légifrance link.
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
import { cents, date, type Versioned } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'

interface PassText {
  year: number
  module: Versioned<string>
  label: string
  more?: { module: Versioned<string>; label: string }
}

/** The décrets and arrêtés setting the PASS of each year, oldest first. */
const PASS_TEXTS: readonly PassText[] = [
  { year: 2002, module: Decret_2001_1069_1, label: 'Décret n° 2001-1069 du 16 novembre 2001 portant fixation du plafond de la sécurité sociale pour 2002, art. 1' },
  { year: 2003, module: Decret_2002_1374_2, label: 'Décret n° 2002-1374 du 20 novembre 2002 portant fixation du plafond de la sécurité sociale pour 2003, art. 2' },
  { year: 2004, module: Decret_2003_1159_1, label: 'Décret n° 2003-1159 du 3 décembre 2003 portant fixation du plafond de la sécurité sociale pour 2004, art. 1' },
  { year: 2005, module: Decret_2004_1292_1, label: 'Décret n° 2004-1292 du 26 novembre 2004 portant fixation du plafond de la sécurité sociale pour 2005, art. 1' },
  { year: 2006, module: Arrete_2005_12_02_636240_1, label: 'Arrêté du 2 décembre 2005 portant fixation du plafond de la sécurité sociale pour 2006, art. 1' },
  { year: 2007, module: Arrete_2006_11_15_616003_1, label: 'Arrêté du 15 novembre 2006 portant fixation du plafond de la sécurité sociale pour 2007, art. 1' },
  { year: 2008, module: Arrete_2007_10_30_651144_1, label: 'Arrêté du 30 octobre 2007 portant fixation du plafond de la sécurité sociale pour 2008, art. 1' },
  { year: 2009, module: Decret_2008_1394_1, label: 'Décret n° 2008-1394 du 19 décembre 2008 portant fixation du plafond de la sécurité sociale pour 2009, art. 1' },
  { year: 2010, module: Arrete_2009_11_18_334833_1, label: 'Arrêté du 18 novembre 2009 portant fixation du plafond de la sécurité sociale pour 2010, art. 1' },
  { year: 2011, module: Arrete_2010_11_26_140577_1, label: 'Arrêté du 26 novembre 2010 portant fixation du plafond de la sécurité sociale pour 2011, art. 1' },
  { year: 2012, module: Arrete_2011_12_30_060928_1, label: 'Arrêté du 30 décembre 2011 portant fixation du plafond de la sécurité sociale pour 2012, art. 1', more: { module: Arrete_2011_12_30_060928_2, label: 'Arrêté du 30 décembre 2011 portant fixation du plafond de la sécurité sociale pour 2012, art. 2' } },
  { year: 2013, module: Arrete_2012_12_12_805244_1, label: "Arrêté du 12 décembre 2012 portant fixation du plafond de la sécurité sociale pour l'année 2013, art. 1" },
  { year: 2014, module: Arrete_2013_11_07_214098_1, label: 'Arrêté du 7 novembre 2013 portant fixation du plafond de la sécurité sociale pour 2014, art. 1' },
  { year: 2015, module: Arrete_2014_11_26_862934_1, label: 'Arrêté du 26 novembre 2014 portant fixation du plafond de la sécurité sociale pour 2015, art. 1' },
  { year: 2016, module: Arrete_2015_12_17_680291_1, label: 'Arrêté du 17 décembre 2015 portant fixation du plafond de la sécurité sociale pour 2016, art. 1' },
  { year: 2017, module: Arrete_2016_12_05_578230_1, label: 'Arrêté du 5 décembre 2016 portant fixation du plafond de la sécurité sociale pour 2017, art. 1' },
  { year: 2018, module: Arrete_2017_12_05_171732_1, label: 'Arrêté du 5 décembre 2017 portant fixation du plafond de la sécurité sociale pour 2018, art. 1' },
  { year: 2019, module: Arrete_2018_12_11_814803_1, label: 'Arrêté du 11 décembre 2018 portant fixation du plafond de la sécurité sociale pour 2019, art. 1' },
  { year: 2020, module: Arrete_2019_12_02_440180_1, label: 'Arrêté du 2 décembre 2019 portant fixation du plafond de la sécurité sociale pour 2020, art. 1' },
  { year: 2021, module: Arrete_2020_12_22_748904_1, label: 'Arrêté du 22 décembre 2020 portant fixation du plafond de la sécurité sociale pour 2021, art. 1' },
  { year: 2022, module: Arrete_2021_12_15_514684_1, label: 'Arrêté du 15 décembre 2021 portant fixation du plafond de la sécurité sociale pour 2022, art. 1' },
  { year: 2023, module: Arrete_2022_12_09_745084_1, label: 'Arrêté du 9 décembre 2022 portant fixation du plafond de la sécurité sociale pour 2023, art. 1' },
  { year: 2024, module: Arrete_2023_12_19_708693_1, label: 'Arrêté du 19 décembre 2023 portant fixation du plafond de la sécurité sociale pour 2024, art. 1' },
  { year: 2025, module: Arrete_2024_12_19_854392_1, label: 'Arrêté du 19 décembre 2024 portant fixation du plafond de la sécurité sociale pour 2025, art. 1' },
  { year: 2026, module: Arrete_2025_12_22_143451_1, label: 'Arrêté du 22 décembre 2025 portant fixation du plafond de la sécurité sociale pour 2026, art. 1' },
  { year: 2027, module: Arrete_2026_11_18_159295_1, label: "Arrêté du 18 novembre 2026 portant fixation du plafond de la sécurité sociale pour l'année 2027, art. 1" },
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
  const r = Securite_sociale_d242_19.plafondDuJour({ dateAppreciationIn: date(asOf) })
  if (!r.applicable) return null
  const textYear = Number(r.anneeDuTexte)
  const text = PASS_TEXTS.find((t) => t.year === textYear)
  const sources = text ? [sourceOf(text.label, text.module), text.more ? sourceOf(text.more.label, text.more.module) : null] : []
  if (r.selonCetArticle) sources.push(textSource('CSS, art. D242-19', Securite_sociale_d242_19, asOf))
  const year = Number(asOf.slice(0, 4))
  return {
    yearlyCents: cents(r.valeurAnnuelle),
    monthlyCents: cents(r.valeurMensuelle),
    hourlyCents: cents(r.valeurHoraire),
    dailyCents: cents(r.valeurJournaliere),
    provisional: r.provisoire,
    version: r.provisoire ? `PASS ${textYear}, celui de ${year} n'étant pas publié` : `PASS ${year}`,
    sources: sources.filter((s) => s !== null),
  }
}
