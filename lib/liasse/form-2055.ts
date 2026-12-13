/**
 * Tableau n° 2055-SD, cadres B and C (the cadre A, amortissements
 * techniques, is on the fixed asset movements page).
 *
 * Cadre B, mouvements affectant la provision pour amortissements
 * dérogatoires: the form splits dotations (columns 1 to 3) and reprises
 * (columns 4 to 6) by nature of asset and by cause (différentiel de durée,
 * mode dégressif, amortissement fiscal exceptionnel). Account 145 does not
 * say which asset or which cause a movement belongs to, so the lines stay
 * to fill by hand; the three totals that do not depend on the split come
 * from the books: NW (total of the dotations, "NP + NQ + NR"), NY (total of
 * the reprises, "NS + NT + NU") and NZ ("NW - NY"). They are the credits
 * and debits of account 145, the amounts of boxes TM and TN of the 2056-SD:
 * "La case NZ correspond à l'agrégation des cases TM et TN" (notice
 * n° 2032-NOT-SD, tableau 2055-SD, cadre B).
 *
 * Cadre C, charges réparties sur plusieurs exercices: frais d'émission
 * d'emprunt à étaler (account 4816) and primes de remboursement des
 * obligations (account 169), "col. 1 + col. 2 - col. 3 = col. 4". Only the
 * dotation of the year (Z9, SP) and the net amount at the end (Z8, SR)
 * carry a box code. Both accounts are amortised directly: the debits of the
 * year are the increases, the credits the dotations (PCG art. 1121-1,
 * accounts 4816, 169, 6812, 6861).
 *
 * Whole euros: each column is rounded, the amount at the end comes from the
 * rounded columns (form2055DerogatoryDepreciation and
 * form2055DeferredCharges of @kledg/law; whole-euros.test.ts compares).
 * Source: form n° 2055-SD 2026 (liasse 2050) and notice n° 2032-NOT-SD.
 */

import type { AccountYear } from '@/lib/annexe/build-annexe'
import { cell, eurosAmount, manual, wholeEuros, type LiasseForm, type LiasseRow } from './cells'
import type { AccountMovement } from './provisions'

export interface Form2055Input {
  /** Movements of the provision accounts (provisionMovements), account 145 among them. */
  movements: readonly AccountMovement[]
  /** Accounts of the year with their opening balance. */
  accounts: readonly AccountYear[]
}

const DEROGATORY = '145'
const NO_SPLIT = "Le compte 145 ne dit ni l'immobilisation ni la cause du mouvement (différentiel de durée, mode dégressif, amortissement fiscal exceptionnel) : ventilez les totaux ci-dessus dans les lignes du cadre B."

function deferredRow(id: string, label: string, prefix: string, dotationBox: string, closingBox: string, accounts: readonly AccountYear[]): { row: LiasseRow; used: boolean } {
  const list = accounts.filter((a) => a.code.startsWith(prefix))
  const codes = list.map((a) => a.code)
  const opening = wholeEuros(list.reduce((s, a) => s + a.openingCents, 0))
  const increase = wholeEuros(list.reduce((s, a) => s + a.debitCents, 0))
  const dotation = wholeEuros(list.reduce((s, a) => s + a.creditCents, 0))
  const extra = codes.length ? { accounts: codes } : {}
  return {
    used: list.some((a) => a.openingCents !== 0 || a.debitCents !== 0 || a.creditCents !== 0),
    row: {
      id,
      label,
      cells: [
        cell(null, "Montant net au début de l'exercice", eurosAmount(opening), 'books', extra),
        cell(null, 'Augmentations', eurosAmount(increase), 'books', extra),
        cell(dotationBox, "Dotations de l'exercice aux amortissements", eurosAmount(dotation), 'books', extra),
        cell(closingBox, "Montant net à la fin de l'exercice", eurosAmount(opening + increase - dotation), 'books', extra),
      ],
    },
  }
}

export function buildForm2055(input: Form2055Input): LiasseForm {
  const derogatory = input.movements.filter((m) => m.code.startsWith(DEROGATORY))
  const codes = derogatory.map((m) => m.code)
  const extra = codes.length ? { accounts: codes } : {}
  const nw = wholeEuros(derogatory.reduce((s, m) => s + m.increaseCents, 0))
  const ny = wholeEuros(derogatory.reduce((s, m) => s + m.decreaseCents, 0))
  const moved = nw !== 0 || ny !== 0

  const totals: LiasseRow = {
    id: 'derogatory-total',
    label: 'Total général non ventilé',
    total: true,
    cells: [
      cell('NW', 'Dotations (NP + NQ + NR)', eurosAmount(nw), 'books', { ...extra, note: 'Case TM du tableau n° 2056-SD.' }),
      cell('NY', 'Reprises (NS + NT + NU)', eurosAmount(ny), 'books', { ...extra, note: 'Case TN du tableau n° 2056-SD.' }),
      cell('NZ', "Mouvement net des amortissements à la fin de l'exercice (NW − NY)", eurosAmount(nw - ny), 'books', extra),
    ],
  }
  const split: LiasseRow = {
    id: 'derogatory-lines',
    label: "Ventilation par nature d'immobilisation et par cause",
    cells: moved
      ? [manual(null, 'Dotations, colonnes 1 à 3', NO_SPLIT), manual(null, 'Reprises, colonnes 4 à 6', NO_SPLIT), manual(null, 'Mouvement net, colonne 7', NO_SPLIT)]
      : ['Dotations, colonnes 1 à 3', 'Reprises, colonnes 4 à 6', 'Mouvement net, colonne 7'].map((label) =>
          cell(null, label, eurosAmount(0), 'books', { note: 'Aucun amortissement dérogatoire dans les écritures (compte 145).' }),
        ),
  }

  const issue = deferredRow('issue-costs', "Frais d'émission d'emprunt à étaler", '4816', 'Z9', 'Z8', input.accounts)
  const premiums = deferredRow('redemption-premiums', 'Primes de remboursement des obligations', '169', 'SP', 'SR', input.accounts)
  const used = moved || issue.used || premiums.used

  return {
    id: '2055-BC',
    number: '2055-SD',
    title: 'Amortissements : cadres B et C',
    sections: [
      { id: 'derogatory', title: 'Cadre B. Mouvements affectant la provision pour amortissements dérogatoires', columns: ['Ligne', 'Dotations', 'Reprises', 'Mouvement net'], rows: [split, totals] },
      {
        id: 'deferred',
        title: 'Cadre C. Mouvements affectant les charges réparties sur plusieurs exercices',
        columns: ['Ligne', "Montant net au début de l'exercice", 'Augmentations', "Dotations de l'exercice aux amortissements", "Montant net à la fin de l'exercice"],
        rows: [issue.row, premiums.row],
      },
    ],
    checks: [],
    warnings: [],
    required: { value: true, reason: used ? null : "Aucun amortissement dérogatoire (compte 145) ni charge répartie (comptes 4816 et 169) dans les écritures : cadres B et C à zéro." },
  }
}
