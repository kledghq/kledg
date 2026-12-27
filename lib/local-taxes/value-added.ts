/**
 * The value added of the CVAE (CGI art. 1586 sexies, I, general regime)
 * from the soldes intermédiaires de gestion of the books
 * (lib/reports/financial-indicators/sig.ts), summed by Cgi_1586_sexies.valeurAjouteeGenerale of
 * @kledg/law. Which accounts go in which item is Kledg's: the law takes
 * the items of the article. Pure, amounts in cents.
 *
 * - sales (I, 1): the turnover, accounts 70;
 * - added (I, 4, a): the production stored (713, signed), the capitalised
 *   production (72), the subventions d'exploitation (74), the other
 *   operating products (75 except the quotes-parts of 755) and the
 *   transferts de charges d'exploitation (791);
 * - deducted (I, 4, b): the purchases and external charges of the SIG
 *   (60 with the stock variations of 603, 61, 62) and the other operating
 *   charges (65 except 655).
 * Everything else is a manual adjustment, with a label and a signed amount:
 * rents of goods taken for more than six months or in crédit-bail (not
 * deductible, art. 1586 sexies, I, 4, b), the capitalized production valued
 * beyond its deductible charges, disposals of fixed assets within the
 * ordinary activity, the specific regimes (banks, holdings, real estate).
 * Taxes (63) are not deducted (only some taxes on turnover are), which is
 * the cautious reading: the value added is never understated. The cap of
 * I, 7 is applied later on the whole period (cvae.ts).
 */

import type { AccountTotals } from '@/lib/reports/statements/allocation'
import * as Cgi_1586_sexies from '@kledg/law/Cgi_1586_sexies'
import { cents, date, money, textInForce } from '@kledg/law/valeurs'
import { computeSig, sigTotals } from '@/lib/reports/financial-indicators/sig'

export interface ValueAddedFromBooks {
  /** Comptes 70, credit minus debit. */
  turnoverCents: number
  /** Valeur ajoutée of the SIG. */
  sigValueAddedCents: number
  subsidiesCents: number
  otherProductsCents: number
  chargeTransfersCents: number
  otherChargesCents: number
  /** Value added of art. 1586 sexies, I, 4 before the cap (Cgi_1586_sexies.valeurAjouteeGenerale): SIG value added + 74 + 75 + 791 - 65. */
  valueAddedCents: number
}

/** `year`: the year of CVAE the fiscal year closes in, whose text applies. Throws when @kledg/law holds no text for it. */
export function valueAddedFromBooks(accounts: readonly AccountTotals[], year: number): ValueAddedFromBooks {
  const sig = computeSig(accounts)
  const t = sigTotals(accounts)
  // Purchases with the stock variations of 603: a net credit (stock built up beyond the purchases) is a positive stock change
  const purchases = t.coutMarchandises + t.consommationsTiers
  const asOf = `${year}-01-01`
  if (!textInForce(Cgi_1586_sexies, asOf)) throw new RangeError(`Kledg ne connaît pas la valeur ajoutée de la CVAE pour ${year}.`)
  const law = Cgi_1586_sexies.valeurAjouteeGenerale({
    dateAppreciationIn: date(asOf),
    ventesIn: money(sig.chiffreAffairesCents, 'salesCents'),
    redevancesIn: money(0),
    plusValuesCourantesIn: money(0),
    refacturationsDeFraisIn: money(0),
    autresProduitsDeGestionCouranteIn: money(t.autresProduits, 'otherOperatingIncomeCents'),
    productionImmobiliseeRetenueIn: money(t.productionImmobilisee, 'capitalisedProductionCents'),
    subventionsDExploitationIn: money(t.subventionsExploitation, 'operatingGrantsCents'),
    variationDesStocksIn: money(t.productionStockee + Math.max(0, -purchases), 'stockChangeCents'),
    transfertsDeChargesDeductiblesIn: money(t.transfertsExploitation, 'chargeTransfersCents'),
    rentreesSurCreancesAmortiesIn: money(0),
    achatsNetsIn: money(Math.max(0, purchases), 'purchasesCents'),
    servicesExterieursRetenusIn: money(0),
    taxesSurLeChiffreDAffairesEtAssimileesIn: money(0),
    autresChargesDeGestionCouranteIn: money(t.autresCharges, 'otherOperatingChargesCents'),
    dotationsBiensDonnesEnLocationIn: money(0),
    moinsValuesCourantesIn: money(0),
  })
  const valueAddedCents = cents(law.valeurAjoutee)
  return {
    turnoverCents: sig.chiffreAffairesCents,
    sigValueAddedCents: sig.valeurAjouteeCents,
    subsidiesCents: t.subventionsExploitation,
    otherProductsCents: t.autresProduits,
    chargeTransfersCents: t.transfertsExploitation,
    otherChargesCents: t.autresCharges,
    valueAddedCents,
  }
}

/** Sums the parts of several fiscal years closed in one calendar year. */
export function sumValueAdded(parts: readonly ValueAddedFromBooks[]): ValueAddedFromBooks {
  const zero: ValueAddedFromBooks = { turnoverCents: 0, sigValueAddedCents: 0, subsidiesCents: 0, otherProductsCents: 0, chargeTransfersCents: 0, otherChargesCents: 0, valueAddedCents: 0 }
  return parts.reduce(
    (sum, p) => ({
      turnoverCents: sum.turnoverCents + p.turnoverCents,
      sigValueAddedCents: sum.sigValueAddedCents + p.sigValueAddedCents,
      subsidiesCents: sum.subsidiesCents + p.subsidiesCents,
      otherProductsCents: sum.otherProductsCents + p.otherProductsCents,
      chargeTransfersCents: sum.chargeTransfersCents + p.chargeTransfersCents,
      otherChargesCents: sum.otherChargesCents + p.otherChargesCents,
      valueAddedCents: sum.valueAddedCents + p.valueAddedCents,
    }),
    zero,
  )
}
