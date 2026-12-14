/** The relevé 2571-SD of one acompte as document rows (page, PDF, CSV). Pure, client-safe. */

import type { AcompteReleveLines } from './acomptes'

/**
 * The relevé of an acompte as the rows of a document: lines A01 to A18 of
 * the IS, then B01, B03 to B05 when the company owes them, then the total
 * to pay. Codes as printed on the 2571-SD.
 */
export function releveRows(releve: AcompteReleveLines): Array<{ code: string; label: string; cents: number }> {
  const rows = [
    { code: 'A01', label: 'Bénéfice au taux normal x taux de la ligne', cents: releve.a01Cents },
    { code: 'A02', label: 'Bénéfice au taux réduit x taux de la ligne', cents: releve.a02Cents },
    { code: 'A04', label: 'Acompte calculé', cents: releve.a04Cents },
    { code: 'A05', label: 'Régularisation du premier acompte', cents: releve.a05Cents },
    { code: 'A06', label: 'Acompte dû', cents: releve.a06Cents },
    { code: 'A17', label: 'Créances imputées', cents: releve.a17Cents },
    { code: 'A18', label: 'Impôt sur les sociétés à payer', cents: releve.a18Cents },
  ]
  if (releve.b01Cents !== 0) rows.push({ code: 'B01', label: 'Contribution sur les revenus locatifs', cents: releve.b01Cents })
  if (releve.b03Cents !== 0 || releve.b04Cents !== 0) {
    rows.push(
      { code: 'B03', label: 'Contribution sociale', cents: releve.b03Cents },
      { code: 'B04', label: 'Régularisation de la contribution sociale', cents: releve.b04Cents },
      { code: 'B05', label: 'Contribution sociale à payer', cents: releve.b05Cents },
    )
  }
  rows.push({ code: 'Total', label: 'Montant total à payer', cents: releve.totalCents })
  return rows
}
