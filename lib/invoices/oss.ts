/**
 * Sales taxed in another EU member state through the one-stop shop (OSS,
 * guichet unique, #190, docs/factures-et-tiers.md). Pure facts shared by the
 * Stripe import, the posting of an invoice and the VAT returns.
 *
 * - Which sales: B2C distance sales of goods and B2C services whose place of
 *   taxation is the member state of consumption: above the 10 000 EUR
 *   threshold, or by option (until 2026-12-31: CGI art. 258 A for the goods,
 *   art. 259 D, II, 1 for the threshold of a seller established in France
 *   and II, 2 for its option; from 2027-01-01: CIBS art. L232-16 and
 *   L232-18), declared and paid in France through the OSS return (CGI art.
 *   298 sexdecies G, Directive 2006/112/CE art. 369a to 369k). Kledg takes
 *   the member state and the rate the seller's tool (Stripe Tax) applied,
 *   and checks them against the threshold on what it booked
 *   (oss-threshold.service.ts): an invoice taxed abroad while the sales
 *   taxed abroad are below the threshold carries a warning.
 * - Account: their VAT is owed to the other member state, paid through the
 *   OSS return, never on the CA3. The PCG names no account for it; Kledg
 *   opens 44579 "TVA collectée due dans un autre État membre (guichet
 *   unique)", a subdivision of 4457 "Taxes sur le chiffre d'affaires
 *   collectées par l'entreprise" (PCG art. 1121-1 list, art. 1131-1 lets the
 *   company open subdivisions), outside 44571 so the CA3 never declares it.
 * - CA3 and CA12 (notices 3310-CA3-SD and 3517-S-SD 2026): the base of the
 *   distance sales of goods on line E3 (CA3) or 3A (CA12), "Ventes à
 *   distance taxables dans un autre État membre au profit des personnes non
 *   assujetties", code 0047; the services declared through the one-stop
 *   shop among the other non-taxable operations, CA3 line E2 (the notice
 *   lists "les ventes de services [...] délivrés par voie électronique à des
 *   personnes non-assujetties [...] déclarées dans l'État membre de
 *   consommation via le mini-guichet unique") and CA12 line 03.
 */

import * as Accord_retrait_127 from '@kledg/law/Accord_retrait_127'
import * as Eu_pays_types from '@kledg/law/Eu_pays_types'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Tue_52 from '@kledg/law/Tue_52'
import { UNIT, date } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import { openedSubdivision } from './law-accounts'

type PaysCode = Exclude<Eu_pays_types.Pays['tag'], 'AutrePays'>
const PAYS = Eu_pays_types.Pays as unknown as Record<PaysCode, (unit: typeof UNIT) => Eu_pays_types.Pays>
/** The countries `Eu_pays_types.Pays` names: the member states of TUE art. 52 and the EFTA states of the EEA, by ISO 3166-1 alpha-2 code. */
const PAYS_CODES = Object.keys(Eu_pays_types.Pays).filter((code): code is PaysCode => code !== 'AutrePays')

/** The `Eu_pays_types.Pays` of an ISO 3166-1 alpha-2 code (EL, the prefix of a Greek VAT number, is GR); `AutrePays` for a country it does not name. */
export function paysOf(code: string): Eu_pays_types.Pays {
  const iso = code.trim().toUpperCase()
  const key = iso === 'EL' ? 'GR' : iso
  return (PAYS_CODES as readonly string[]).includes(key) ? PAYS[key as PaysCode](UNIT) : Eu_pays_types.Pays.AutrePays(UNIT)
}

/**
 * Whether a reference to the member states in the law of VAT (Directive
 * 2006/112/CE, Regulation 282/2011 and the French texts that transpose
 * them) includes `country` on `asOf`: a member state of the Union (TUE art.
 * 52, `Tue_52.etatMembre`), and the United Kingdom during the transition
 * period, until 2020-12-31 (Withdrawal Agreement art. 127, 6,
 * `Accord_retrait_127.referenceAuxEtatsMembres`). Northern Ireland (XI) is
 * not held: an XI VAT number reads as a country outside the Union
 * (compliance/GAPS.md). Throws LawNotHeldError before 2016-09-01, the first
 * version of the treaty held.
 */
export function isVatMemberState(country: string | null | undefined, asOf: string): boolean {
  if (!country) return false
  return heldScope(Tue_52, 'la liste des États membres de l’Union européenne (TUE, art. 52)', asOf, () =>
    Accord_retrait_127.referenceAuxEtatsMembres({ dateAppreciationIn: date(asOf), paysIn: paysOf(country) }).inclus,
  )
}

/** The member states of the law of VAT on `asOf` (isVatMemberState), France included, by ISO code. Throws LawNotHeldError before 2016-09-01. */
export function vatMemberStatesOn(asOf: string): string[] {
  return PAYS_CODES.filter((code) => isVatMemberState(code, asOf)).sort()
}

/** A member state a French seller declares through the one-stop shop on `asOf`: any other than France (isVatMemberState). */
export const isOssCountry = (country: string | null | undefined, asOf: string): boolean => !!country && country !== 'FR' && isVatMemberState(country, asOf)

export const OSS_VAT_ACCOUNT_LABEL = 'TVA collectée due dans un autre État membre (guichet unique)'
/**
 * 44579, the account of the VAT due in another member state (see above): the
 * subdivision 9 Kledg opens under 4457 (`Pcg_1214_44.compteDeTaxe` of
 * @kledg/law), checked by openedSubdivision (a subdivision the
 * list does not name, art. 1131-1).
 */
export const OSS_VAT_ACCOUNT = (() => {
  const collected = String(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe.Collectee(UNIT) }).compte)
  return openedSubdivision(`${collected}9`, collected, OSS_VAT_ACCOUNT_LABEL).root
})()

export const isOssVatCode = (code: string) => code.startsWith(OSS_VAT_ACCOUNT)

/** Highest standard rate in the Union (Hungary, 27 %): a rate above it is a typing error, never a VAT rate. */
export const MAX_EU_VAT_RATE_BP = 2700
