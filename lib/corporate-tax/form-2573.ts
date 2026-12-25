/**
 * The claims a simple company asks back (docs/impot-societes.md): pure,
 * server side.
 *
 * - the excess of the acomptes over the IS of the exercice, shown on the
 *   relevé de solde 2572-SD (box 12): "l'excédent ... est restitué dans
 *   les trente jours de la date de dépôt du relevé de solde" (CGI art.
 *   1668, 2, `corporateTaxSettlement`). Its refund is asked on the relevé
 *   de solde itself, box 14 "Remboursement d'excédent de versement
 *   demandé"; the 2573-SD takes the tax credits and the carry-back claim
 *   only (form 2572-SD 2026: "Les demandes de remboursement de crédits
 *   d'impôt doivent figurer obligatoirement sur le formulaire 2573"), so
 *   `demande` has no nature for it and is not called for it;
 * - the claim born of the carry-back of a deficit (CGI art. 220 quinquies,
 *   I): it pays the IS of the five following years (relevés 2571-SD line
 *   A08 and 2572-SD), and what is left is refunded after the 31 December of
 *   the fifth year after the closing (`carryBackClaimRefund`), asked on the
 *   2573-SD. The early refund of a company under a collective procedure
 *   (sixth paragraph, `carryBackEarlyRefundInterest`) is not prepared: no
 *   simple company is in one (Kledg holds no collective procedure).
 * The line of the carry-back claim on the 2573-SD of the millésime of the
 * request (the case of refund, the refund asked, in whole euros) is
 * `demande` of the Remb2573 module; Kledg holds no reason of an immediate refund
 * (SME, new or young innovative company) nor any collective procedure, so
 * they are left out.
 * Not covered: the refundable tax credits (research, family, apprenticeship:
 * kledghq/kledg#266), the claims of earlier exercices.
 *
 * Sources: CGI art. 1668, 2 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033836779;
 * art. 220 quinquies https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738;
 * form 2573-SD https://www.impots.gouv.fr/formulaire/2573-sd/demande-de-remboursement-de-creances-sur-letat-et-dimputation-de-ces-creances-sur.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Cgi1668 from '@kledg/law/Cgi_1668'
import * as Cgi220quinquies from '@kledg/law/Cgi_220_quinquies'
import * as Remb2573_2026 from '@kledg/law/Remb2573_2026_demande'
import { UNIT, cents, date, decimal, integer, isoDate, money } from '@kledg/law/valeurs'
import { formatLawDay } from '@/lib/utils/law-format'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { inForce } from './rules'

/** The case of a claim on the 2573-SD (`CasDeRemboursement`). */
type Form2573Case = 'notRefundable' | 'nonReportableRefundable' | 'periodExpired' | 'immediateRefund' | 'immediateRefundInDifficulty'

const CASES: Record<Remb2573_2026.CasDeRemboursement['tag'], Form2573Case> = {
  NonRemboursable: 'notRefundable',
  NonReportableRestituable: 'nonReportableRefundable',
  ReportablePeriodeEchue: 'periodExpired',
  RestitutionImmediateEntreprise: 'immediateRefund',
  RestitutionImmediateEntrepriseEnDifficulte: 'immediateRefundInDifficulty',
}

// LAW-IN-KLEDG: the millésimes of the 2573-SD held (2026), each to its module, with the form
const DEMANDE_2573: Record<number, { demande: typeof Remb2573_2026.demande; NatureDeLaCreance: typeof Remb2573_2026.NatureDeLaCreance; Motif: typeof Remb2573_2026.Motif; Procedure: typeof Remb2573_2026.Procedure; sources: TextSource[] }> = {
  2026: {
    demande: Remb2573_2026.demande,
    NatureDeLaCreance: Remb2573_2026.NatureDeLaCreance,
    Motif: Remb2573_2026.Motif,
    Procedure: Remb2573_2026.Procedure,
    sources: [{ label: 'Formulaire 2573-SD (cerfa n° 12486*18) et ses précisions, page 3', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2573-sd/2026/2573-sd_5287.pdf' }],
  },
}

export interface RefundClaim {
  id: 'overpaid-tax' | 'carry-back'
  /** Nature of the claim, as the 2573-SD asks it. */
  label: string
  /** Closing day of the exercice the claim was born in. */
  closing: string
  claimCents: number
  /** What may be asked back on `asOf`: the whole excess, or the carry-back claim left once its five years ran. */
  refundableCents: number
  /** Day by which the State refunds the excess (thirty days after filing); null for the carry-back claim. */
  refundBy: string | null
  /** Day after which what is left of the carry-back claim is refunded; null for the excess. */
  refundableAfter: string | null
  note: string
  /**
   * The line of the claim on the 2573-SD of the millésime of the request
   * (`requestedMillesime`), else of the nearest one held
   * (`demande` of the Remb2573 module, whole euros; lib/forms/millesime.ts); null for the
   * excess, or when no millésime is held.
   */
  form: { millesime: number; requestedMillesime: number; case: Form2573Case; refundable: boolean; refund: number; legalInterest: number; sources: TextSource[] } | null
}

export interface RefundClaimsInput {
  closing: string
  /** IS of the exercice after the credits set off on the relevé de solde (2572-SD line II-C25). */
  taxDueCents: number
  /** Acomptes paid for the exercice. */
  instalmentsPaidCents: number
  /** Day the relevé de solde and the return were filed, or are due (the later of the two). */
  filedOn: string
  /** The claim born of the carry-back of this exercice's deficit; 0 or absent: none. */
  carryBackClaimCents?: number
  /** Day the claims are looked at. */
  asOf: string
}

export function refundClaims(input: RefundClaimsInput): RefundClaim[] {
  const claims: RefundClaim[] = []
  inForce(Cgi1668, 'la liquidation de l’impôt sur les sociétés (CGI, art. 1668, 2)', input.closing)
  const liquidation = Cgi1668.liquidation({
    dateAppreciationIn: date(input.closing),
    impotDuIn: money(Math.max(input.taxDueCents, 0)),
    acomptesVersesIn: money(Math.max(input.instalmentsPaidCents, 0)),
    autresImpotsDirectsDusIn: money(0),
    dateDepotIn: date(input.filedOn),
  })
  const settlement = { refundCents: cents(liquidation.excedentRestitue), refundBy: isoDate(liquidation.dateLimiteRestitution) }
  if (settlement.refundCents > 0) {
    claims.push({
      id: 'overpaid-tax',
      label: 'Excédent de versement d’impôt sur les sociétés (relevé de solde 2572-SD)',
      closing: input.closing,
      claimCents: settlement.refundCents,
      refundableCents: settlement.refundCents,
      refundBy: settlement.refundBy,
      refundableAfter: null,
      form: null,
      note: `Les acomptes versés dépassent l’impôt de l’exercice : l’excédent est restitué dans les trente jours du dépôt du relevé de solde, soit au plus tard le ${formatLawDay(settlement.refundBy)} (CGI, art. 1668, 2). Demandez-le sur le relevé de solde 2572-SD lui-même, case 14 (remboursement d’excédent de versement demandé), dans votre espace professionnel.`,
    })
  }
  const carryBack = input.carryBackClaimCents ?? 0
  if (carryBack > 0) {
    inForce(Cgi220quinquies, 'le remboursement de la créance de report en arrière (CGI, art. 220 quinquies)', input.closing)
    const refundRule = Cgi220quinquies.remboursementDeLaCreance({ dateAppreciationIn: date(input.closing), creanceIn: money(carryBack), creanceUtiliseeIn: money(0), dateDemandeIn: date(input.asOf), procedureOuverteIn: false, procedureDeConciliationIn: false })
    const refund = { term: isoDate(refundRule.dateTerme), refundableCents: cents(refundRule.montantRemboursable) }
    const requestYear = Number(input.asOf.slice(0, 4))
    // The form of the year of the request, else the nearest one held: the 2573-SD of a year comes out during it
    const heldMillesime = nearestHeldMillesime(requestYear, (millesime) => millesime in DEMANDE_2573)
    const form = heldMillesime ? DEMANDE_2573[heldMillesime.millesime] : null
    const d = form?.demande({
      creancesIn: [
        {
          nature: form.NatureDeLaCreance.ReportEnArriereDesDeficits(UNIT),
          anneeDOrigine: integer(Number(input.closing.slice(0, 4))),
          periodeDImputationEchue: input.asOf > refund.term,
          motif: form.Motif.AucunMotif(UNIT),
          procedure: form.Procedure.AucuneProcedure(UNIT),
          dateDOuvertureDeLaProcedure: date(input.asOf),
          montant: money(input.asOf > refund.term ? refund.refundableCents : carryBack, 'carryBack'),
          dateDeLaDemande: date(input.asOf),
          clotureDeLExerciceDeLOption: date(input.closing),
          tauxDeLInteretLegal: decimal(0),
        },
      ],
      imputationsIn: [],
    })
    const line = d?.lignes[0] ?? null
    const useRule = Cgi220quinquies.utilisationDeLaCreance({ dateAppreciationIn: date(input.closing), creanceDisponibleIn: money(carryBack), dateClotureExerciceIn: date(input.closing), impotDuIn: money(0) })
    const use = { firstClosing: isoDate(useRule.premiereCloture), lastClosing: isoDate(useRule.derniereCloture) }
    claims.push({
      id: 'carry-back',
      label: 'Créance née du report en arrière d’un déficit (CGI, art. 220 quinquies)',
      closing: input.closing,
      claimCents: carryBack,
      refundableCents: refund.refundableCents,
      refundBy: null,
      refundableAfter: refund.term,
      form: heldMillesime && form && line ? { ...heldMillesime, case: CASES[line.cas.tag], refundable: line.remboursable, refund: cents(line.remboursementDemande) / 100, legalInterest: cents(line.interetLegal) / 100, sources: form.sources } : null,
      note: `La créance paie l’impôt sur les sociétés des exercices clos du ${formatLawDay(use.firstClosing)} au ${formatLawDay(use.lastClosing)} (relevés 2571-SD ligne A08 et 2572-SD). Ce qui n’a pas été utilisé est remboursé après le ${formatLawDay(refund.term)}, sur demande au formulaire 2573-SD (CGI, art. 220 quinquies, I).`,
    })
  }
  return claims
}
