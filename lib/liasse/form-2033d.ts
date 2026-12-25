/**
 * Form 2033-D-SD 2026, "Relevé des provisions, amortissements dérogatoires,
 * déficits reportables, divers" (régime simplifié, CGI art. 302 septies A
 * bis), on plain values (pure):
 * - cadre I: provisions.ts (cadre I B split by asset from the answers);
 * - cadre II: deficits.ts, from the impôt sur les sociétés worksheet;
 * - cadre III, divers: the VAT collected (374) and the VAT deductible on
 *   goods and services other than fixed assets (378) of the year, read in
 *   the books (vat.ts); the other lines (cotisations facultatives of the
 *   exploitant, prélèvements personnels, aides of art. 238 bis and 217
 *   octies) are not in the books;
 * - cadre IV, travailleurs indépendants (690 to 693), on the forms that have
 *   it (millésime 2026, `revenuBrutSocial` of the 2033-D module, which
 *   holds the formula of the revenu brut social of notice 2033-NOT-SD): to
 *   fill by hand. It concerns a company whose managers or partners are
 *   travailleurs indépendants; a président of SAS is not one (assimilé
 *   salarié). Kledg does not know who is concerned, nor the boxes of the
 *   2033-B-SD the formula takes, so it does not call the formula.
 */

import * as F2033D2026 from '@kledg/law/F2033_2026_2033_d'
import * as F2033D from '@kledg/law/F2033_2033_d'
import { millesimeIn } from '@/lib/law/millesime'
import { money } from '@kledg/law/valeurs'
import type { LiasseAnswers } from './answers'
import { cell, eurosAmount, field, lawEuros, lawModule, manual, type LiasseForm } from './cells'
import { deficitsSection, type DeficitsInput } from './deficits'
import { provisions2033D, type ProvisionsInput } from './provisions'
import type { VatTotals } from './vat'

export interface Form2033DInput {
  provisions: ProvisionsInput
  /** Null when there is no impôt sur les sociétés worksheet. */
  deficits: DeficitsInput | null
  /** Why the deficits are not computed, shown on the cells to fill. */
  deficitsWhy: string
  vat: VatTotals
  /** What the user typed for the liasse: cadre I B (grid derogatory2033D). */
  answers?: LiasseAnswers
}

// LAW-IN-KLEDG: the millésimes of the 2033-D-SD held (2025 and 2026) that have cadre IV (`revenuBrutSocial`, 2026 only, which F2033_2033_d does not dispatch)
const CADRE_IV: Readonly<Record<number, object>> = { 2025: {}, 2026: { revenuBrutSocial: F2033D2026.revenuBrutSocial } }

export function buildForm2033D(input: Form2033DInput, millesime: number): LiasseForm {
  const provisions = provisions2033D(input.provisions, millesime, input.answers)
  const deficits = deficitsSection('deficits', 'II. Déficits reportables', 'simplified', input.deficits, input.deficitsWhy, millesime)

  // Cadre III: each amount rounded to the euro (`divers` of the 2033-D module); only 374 and 378 come from the books
  const zero = money(0)
  const r = F2033D.divers({
    millesimeIn: millesimeIn(F2033D, millesime, '2033-D-SD'),
    cotisationsFacultativesIn: zero,
    dont154BisIn: zero,
    dontPlansDEpargneRetraiteIn: zero,
    tvaCollecteeIn: money(input.vat.collectedCents, 'collectedVatCents'),
    tvaDeductibleBiensEtServicesIn: money(input.vat.deductibleCents, 'deductibleVatCents'),
    prelevementsPersonnelsIn: zero,
    aides238BisIn: zero,
    investissement217OctiesIn: zero,
  })
  const miscellaneous = { lines: { '374': lawEuros(r.ligne374), '378': lawEuros(r.ligne378) } }
  const divers = [
    manual('381', 'Primes et cotisations complémentaires facultatives', "Cotisations facultatives de l'exploitant ou du gérant (article 154 bis du CGI) : elles ne se distinguent pas dans les comptes."),
    manual('325', 'Dont montant déductible des cotisations facultatives Madelin (I de l’art. 154 bis du CGI)', 'Voir la case 381.'),
    manual('327', "Dont cotisations facultatives aux nouveaux plans d'épargne retraite", 'Voir la case 381.'),
    cell('374', 'Montant de la TVA collectée', eurosAmount(miscellaneous.lines['374']), 'books', { accounts: input.vat.collectedAccounts, note: input.vat.note }),
    cell('378', 'Montant de la TVA déductible sur biens et services (sauf immobilisations)', eurosAmount(miscellaneous.lines['378']), 'books', { accounts: input.vat.deductibleAccounts, note: input.vat.note }),
    manual('399', "Montant des prélèvements personnels de l'exploitant", "Prélèvements de marchandises ou de services par l'exploitant ou le dirigeant, au coût réel ou au prix normal de facturation (notice 2033-NOT-SD) : Kledg ne les distingue pas."),
    manual('398', "Aides perçues ayant donné droit à la réduction d'impôt prévue au 4 de l'article 238 bis du CGI pour l'entreprise donatrice", 'Mécénat reçu : à indiquer par la société bénéficiaire.'),
    manual('397', "Montant de l'investissement reçu qui a donné lieu à amortissement exceptionnel chez l'entreprise investisseur dans le cadre de l'article 217 octies du CGI", "Information détenue par l'investisseur."),
  ]
  // Cadre IV is on the forms whose module has `revenuBrutSocial` (2026; none in 2025)
  const hasCadreIV = 'revenuBrutSocial' in lawModule(CADRE_IV, millesime, '2033-D-SD')
  const independents = [
    manual(
      '690',
      'Sommes à réintégrer pour la détermination du revenu brut social',
      "Revenu brut social des travailleurs indépendants (notice 2033-NOT-SD, cases 690 à 693) : sans objet quand aucun dirigeant ni associé n'est travailleur indépendant, comme le président d'une SAS (assimilé salarié) ; sinon, Kledg ne le calcule pas.",
    ),
    manual('691', 'Sommes à déduire pour la détermination du revenu brut social', 'Voir la case 690.'),
    manual('692', 'Revenu brut social (si le montant est négatif)', 'Voir la case 690.'),
    manual('693', 'Revenu brut social (si le montant est positif)', 'Voir la case 690.'),
  ]
  return {
    id: '2033-D',
    number: '2033-D-SD',
    title: 'Relevé des provisions, amortissements dérogatoires, déficits reportables, divers',
    sections: [
      ...provisions.sections,
      deficits,
      { id: 'divers', title: 'III. Divers', columns: null, rows: divers.map((c, i) => field(`divers-${i}`, c)) },
      ...(hasCadreIV ? [{ id: 'independents', title: 'IV. Travailleurs indépendants', columns: null, rows: independents.map((c, i) => field(`independents-${i}`, c)) }] : []),
    ],
    checks: provisions.checks,
    warnings: [
      ...provisions.warnings,
      ...(provisions.nonDeductibleCents > 0
        ? [`La case 780 se reporte ligne 322 du 2033-B-SD : la page Impôt sur les sociétés réintègre les dotations des provisions marquées non déductibles ; ajoutez-y à la main les autres montants de la case (charges à payer non déductibles).`]
        : []),
    ],
    required: { value: true, reason: null },
  }
}
