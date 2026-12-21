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
 * 218): `worksSalesHeading` of @kledg/law gives the heading and its boxes.
 * The default layout is created that way; the user can still move the
 * accounts in the layout editor.
 */

import { worksSalesHeading } from '@kledg/law'
import type { DefaultIncomeStatementConfigEntry } from './default-pcg-config-complete-2026'

const WORKS_ACCOUNTS = ['704', '7094'] as const

/** The default layouts are those of the forms of the millésime 2026. */
const LAYOUT_MILLESIME = 2026

/** Sectors whose works supply the materials (construction, building trades): Kledg's reading of the declared activity. */
const WORKS_AS_GOODS_SECTORS = new Set(['construction'])

/** The heading of the works sold (`worksSalesHeading` of @kledg/law): the boxes of the 2052-SD and the line of the 2033-B-SD. */
function worksHeading(suppliesLabourAndMaterials: boolean): { heading: 'goods' | 'services'; codes: ReadonlySet<string> } {
  const law = worksSalesHeading({ millesime: LAYOUT_MILLESIME, suppliesLabourAndMaterials })
  if (!law.available) throw new Error(`Kledg ne connaît pas le classement des travaux au compte de résultat (millésime ${LAYOUT_MILLESIME}).`)
  return { heading: law.heading, codes: new Set([...law.codes2052, law.line2033B]) }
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
