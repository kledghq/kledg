/**
 * Where the sales of works (704 travaux and its rebates 7094) go on the
 * income statement. The notices define the production vendue de biens as
 * "les ventes de biens produits ou transformés par l'entreprise, la fourniture
 * de logements, les travaux effectués par les entreprises qui fournissent à
 * la fois la main-d'œuvre, les matériaux ou matières premières entrant à
 * titre principal dans les ouvrages exécutés" (2032-NOT-SD 2026, FF; 2033-B
 * line 214), and the production vendue de services as "le montant des
 * travaux, études et prestations de services exécutés" (FI; line 218).
 *
 * Kledg decides from the activity the company declares (Informations,
 * secteur d'activité): a construction company supplies its materials, its
 * works are goods (FD, 214); any other company's works are services (FG,
 * 218): `classementDesTravaux` of the modules F2050_2052 and F2033_2033_b
 * (millésime 2026) gives the heading, the boxes of the 2052-SD and the line
 * of the 2033-B-SD.
 * The default layout is created that way; the user can still move the
 * accounts in the layout editor.
 */

import { classementDesTravaux, millesimesDeClassementDesTravaux } from '@kledg/law/F2050_2052'
import { classementDesTravaux as classementDesTravaux2033B, millesimesDisponibles as millesimes2033B } from '@kledg/law/F2033_2033_b'
import { millesimeIn } from '@/lib/law/millesime'
import type { DefaultIncomeStatementConfigEntry } from './default-pcg-config-complete-2026'

const WORKS_ACCOUNTS = ['704', '7094'] as const

/** The millésime of the forms of the default layouts. */
const LAYOUT_MILLESIME = 2026

/** Sectors whose works supply the materials (construction, building trades): Kledg's reading of the declared activity. */
const WORKS_AS_GOODS_SECTORS = new Set(['construction'])

/**
 * The heading of the works sold (`classementDesTravaux` of the 2052-SD and of
 * the 2033-B-SD, millésime 2026): the boxes of the 2052-SD and the line of
 * the 2033-B-SD (production vendue de biens 214, de services 218). The
 * box « dont export » of the line (215, 217) holds no account of the
 * default layouts.
 */
function worksHeading(suppliesLabourAndMaterials: boolean): { heading: 'goods' | 'services'; codes: ReadonlySet<string> } {
  const r = classementDesTravaux({ millesimeIn: millesimeIn({ millesimesDisponibles: millesimesDeClassementDesTravaux }, LAYOUT_MILLESIME, '2052-SD'), fournitMainDOeuvreEtMateriauxIn: suppliesLabourAndMaterials })
  const r2033B = classementDesTravaux2033B({ millesimeIn: millesimeIn({ millesimesDisponibles: millesimes2033B }, LAYOUT_MILLESIME, '2033-B-SD'), fournitMainDOeuvreEtMateriauxIn: suppliesLabourAndMaterials })
  const heading = r.rubrique.tag === 'ProductionVendueDeBiens' ? 'goods' : 'services'
  if (r2033B.rubrique.tag !== r.rubrique.tag) throw new Error('Les formulaires 2052-SD et 2033-B-SD ne classent pas les travaux vendus sous la même rubrique.')
  return { heading, codes: new Set([...r.cases.map((c) => c.tag.replace(/^Case/, '')), r2033B.ligne.tag.replace(/^Case/, '')]) }
}

/** The works of a company of the sector go with the goods sold (the company supplies labour and materials). */
export function worksSoldAsGoods(sector: string | null | undefined): boolean {
  return worksHeading(!!sector && WORKS_AS_GOODS_SECTORS.has(sector)).heading === 'goods'
}

/** A copy of the default layout with the works on the goods line. */
export function withWorksAsGoods<T extends DefaultIncomeStatementConfigEntry>(entries: T[]): T[] {
  const goods = worksHeading(true).codes
  const services = worksHeading(false).codes
  const move = (entry: T): T => {
    const codes = entry.accountCodes ?? []
    let accountCodes = codes
    if (entry.formCode && services.has(entry.formCode)) accountCodes = codes.filter((c) => !(WORKS_ACCOUNTS as readonly string[]).includes(c))
    if (entry.formCode && goods.has(entry.formCode)) accountCodes = [...codes, ...WORKS_ACCOUNTS]
    return { ...entry, accountCodes, children: entry.children?.map((c) => move(c as T)) }
  }
  return entries.map(move)
}
