/**
 * Where the instance stores the invoices it keeps (LPF art. L102 C): the
 * database holds the invoices entered, posted and imported, the object
 * storage the files received (lib/storage). Kledg's storage is always
 * electronic with immediate online access, so the rule of L102 C turns on
 * the country of the servers.
 *
 * The instance administrator declares that country in KLEDG_DATA_COUNTRY
 * (ISO 3166-1 alpha-2, docs/configuration.md), for the database and the
 * files together. Without it, Kledg reads what the configuration tells:
 * the region of an AWS S3 bucket or of Scaleway, nothing else (a Vercel or
 * Neon region is not readable from the application). Unknown stays unknown:
 * the page asks the administrator to set the variable.
 *
 * The rule is LPF L102 C (`Lpf_l102_c.lieuDeStockage` of @kledg/law), read on `asOf`. Outside
 * the EU, whether a convention of mutual assistance binds the country to
 * France is for the company to check: the place is allowed with one.
 *
 * Pure: the environment and the day are parameters.
 */

import * as Lpf_l102_c from '@kledg/law/Lpf_l102_c'
import { UNIT, date, textInForce } from '@kledg/law/valeurs'
import { isVatMemberState } from '@/lib/invoices/oss'
import type { TextSource } from '@/lib/law/text-source'

type Env = Record<string, string | undefined>

/** S3 regions whose country is certain (AWS and Scaleway names). */
const S3_REGION_COUNTRIES: Record<string, string> = {
  'eu-west-3': 'FR',
  'eu-south-2': 'ES',
  'eu-west-1': 'IE',
  'eu-central-1': 'DE',
  'eu-central-2': 'CH',
  'eu-north-1': 'SE',
  'eu-south-1': 'IT',
  'eu-west-2': 'GB',
  'fr-par': 'FR',
  'nl-ams': 'NL',
  'pl-waw': 'PL',
}

export type StoragePlaceStatus = 'france' | 'eu' | 'check' | 'unknown'

export interface InvoiceStoragePlace {
  /** ISO country of the servers, null when Kledg cannot tell. */
  country: string | null
  /** Where the country comes from. */
  declaredBy: 'KLEDG_DATA_COUNTRY' | 'KLEDG_S3_REGION' | null
  status: StoragePlaceStatus
  /** Outside France: the place is declared with the return of results, and each change of it. */
  declarationRequired: boolean | null
  /** In French, what it means for the company. */
  message: string
  sources: TextSource[]
}

const value = (env: Env, name: string) => env[name]?.trim() || null

/** LPF L102 C on `asOf` for an electronic storage with online access (Kledg's); throws when @kledg/law holds no version that day. */
function rule(asOf: string, place: 'france' | 'eu' | 'mutual-assistance-country') {
  const url = textInForce(Lpf_l102_c, asOf)?.text?.url
  if (!url) throw new Error(`Kledg ne connaît pas l’article L102 C du LPF en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`)
  const lieu = place === 'france' ? Lpf_l102_c.Lieu.France(UNIT) : place === 'eu' ? Lpf_l102_c.Lieu.UnionEuropeenne(UNIT) : Lpf_l102_c.Lieu.PaysConventionne(UNIT)
  const r = Lpf_l102_c.lieuDeStockage({ dateAppreciationIn: date(asOf), lieuIn: lieu, electroniqueAvecAccesEnLigneIn: true })
  return { allowed: r.stockagePermis, declarePlace: r.declarationDuLieuRequise, sources: [{ label: 'LPF, art. L102 C', url }] }
}

export function invoiceStoragePlace(asOf: string, env: Env = process.env): InvoiceStoragePlace {
  const declared = value(env, 'KLEDG_DATA_COUNTRY')?.toUpperCase() ?? null
  const fromRegion = (() => {
    const region = value(env, 'KLEDG_S3_REGION')?.toLowerCase()
    // A custom endpoint (R2, MinIO) with region "auto" tells nothing
    return region ? (S3_REGION_COUNTRIES[region] ?? null) : null
  })()
  const country = declared && /^[A-Z]{2}$/.test(declared) ? declared : fromRegion
  const declaredBy = declared && country === declared ? 'KLEDG_DATA_COUNTRY' : country ? 'KLEDG_S3_REGION' : null
  if (!country) {
    const france = rule(asOf, 'france')
    return {
      country: null,
      declaredBy: null,
      status: 'unknown',
      declarationRequired: null,
      message:
        "Kledg ne sait pas dans quel pays sont les serveurs de cette instance. L’administrateur de l’instance l’indique avec la variable KLEDG_DATA_COUNTRY (FR pour la France). Hors de France, le lieu de stockage des factures se déclare avec la déclaration de résultats.",
      sources: france.sources,
    }
  }
  if (country === 'FR') {
    const france = rule(asOf, 'france')
    return { country, declaredBy, status: 'france', declarationRequired: france.declarePlace, message: 'Les factures sont stockées en France, par voie électronique avec un accès en ligne : rien à déclarer.', sources: france.sources }
  }
  // The storage of invoices in another member state is the one of Directive 2006/112/CE art. 245, which L102 C transposes: a reference to the member states of the law of VAT (isVatMemberState, the United Kingdom included until 2020-12-31)
  // Not a rule on goods: read as services, so Northern Ireland (XI) is not a member state for the storage (Protocol on Ireland and Northern Ireland art. 8 and 13)
  const eu = isVatMemberState(country, asOf, 'SERVICES') ? rule(asOf, 'eu') : null
  if (eu?.allowed) {
    return {
      country,
      declaredBy,
      status: 'eu',
      declarationRequired: eu.declarePlace,
      message: `Les factures sont stockées par voie électronique dans un autre État de l’Union européenne (${country}), ce qui est permis avec un accès en ligne pour l’administration. Déclarez ce lieu de stockage avec la déclaration de résultats (2065), et chaque changement de lieu.`,
      sources: eu.sources,
    }
  }
  const abroad = rule(asOf, 'mutual-assistance-country')
  return {
    country,
    declaredBy,
    status: 'check',
    declarationRequired: abroad.declarePlace,
    message: `Les factures sont stockées hors de l’Union européenne (${country}) : c’est permis seulement si ce pays est lié à la France par une convention d’assistance mutuelle qui donne à l’administration un accès en ligne aux données. Vérifiez-le, et déclarez le lieu de stockage avec la déclaration de résultats (2065).`,
    sources: abroad.sources,
  }
}
