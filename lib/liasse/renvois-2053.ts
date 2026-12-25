/**
 * The renvois of the 2053-SD (régime réel normal): their labels, as the
 * form prints them (the law gives the boxes and their accounts, not the
 * labels), and the conditional ones of `comptesDesRenvois` of the 2053
 * modules, every millésime held, whose part the user types (grid
 * conditional2053 of answers.ts). Pure and client-safe.
 */

import * as F2053_2025 from '@kledg/law/F2050_2025_2053'
import * as F2053_2026 from '@kledg/law/F2050_2026_2053'

// LAW-IN-KLEDG: the millésimes of the 2053-SD held (2025 and 2026), each to its module (their renvois and BeneficeOuPerte differ by millésime)
export const F2053 = { 2025: { casesDesRenvois: F2053_2025.casesDesRenvois, comptesDesRenvois: F2053_2025.comptesDesRenvois, renvois: F2053_2025.renvois }, 2026: { casesDesRenvois: F2053_2026.casesDesRenvois, comptesDesRenvois: F2053_2026.comptesDesRenvois, renvois: F2053_2026.renvois } }

/** A renvoi of the 2053-SD with its accounts (`comptesDesRenvois`, `renvoisDuCompte`). */
export interface Form2053RenvoiAccounts {
  /** Its box ('HP', 'A2'). */
  box: string
  /** The accounts of the list of PCG art. 1121-1 whose balance goes to the box (with their subdivisions); none when no account bears its label. */
  accounts: string[]
  /** Only part of the balance goes there, by a fact the number does not tell. */
  conditional: boolean
}

/** A renvoi as the scopes give it, read for Kledg. */
export const renvoiAccountsOf = (r: { caseDuRenvoi: { tag: string }; comptes: readonly bigint[]; sousCondition: boolean }): Form2053RenvoiAccounts => ({
  box: r.caseDuRenvoi.tag.startsWith('Ligne') ? r.caseDuRenvoi.tag.slice(5) : r.caseDuRenvoi.tag,
  accounts: r.comptes.map(String),
  conditional: r.sousCondition,
})

/** The renvois of the 2053-SD of a millésime and their accounts, in the order of the form (`comptesDesRenvois` of the 2053 module). */
export function renvois2053Accounts(millesime: number): Form2053RenvoiAccounts[] {
  const m = F2053[millesime as keyof typeof F2053]
  if (!m) throw new Error(`Kledg ne connaît pas les règles du formulaire 2053-SD (millésime ${millesime}).`)
  return m.comptesDesRenvois({}).renvois.map(renvoiAccountsOf)
}

// LAW-MISSING: labels of the renvois of the 2053-SD (formBoxLabels covers the body boxes of the 2050-SD to 2053-SD, not the renvois), liasse 2050 cerfa n° 15949*08
/** The labels of the renvois of the 2053-SD, millésime 2026 (the form prints them, the law gives the boxes and their accounts). */
const LABELS: Readonly<Record<string, string>> = {
  HO: 'Dont produits nets partiels sur opérations à long terme',
  HY: 'Dont produits de locations immobilières',
  '1G': 'Dont produits d’exploitation afférents à des exercices antérieurs',
  HP: 'Dont crédit-bail mobilier',
  HQ: 'Dont crédit-bail immobilier',
  '1H': 'Dont charges d’exploitation afférentes à des exercices antérieurs',
  '1J': 'Dont produits concernant les entreprises liées',
  '1K': 'Dont intérêts concernant les entreprises liées',
  HX: 'Dont dons faits aux organismes d’intérêt général (art. 238 bis du CGI)',
  RC: 'Dont amortissements des souscriptions dans des PME innovantes (art. 217 octies du CGI)',
  RD: 'Dont amortissements exceptionnels de 25 % des constructions nouvelles (art. 39 quinquies D du CGI)',
  A2: 'Dont cotisations personnelles de l’exploitant',
  A5: 'Dont montant des cotisations sociales obligatoires hors CSG/CRDS',
  A3: 'Dont redevances pour concessions de brevets, de licences (produits)',
  A4: 'Dont redevances pour concessions de brevets, de licences (charges)',
  A8: 'Dont primes et cotisations complémentaires personnelles',
  A10: 'Dont cotisations facultatives Madelin',
  A11: 'Dont cotisations facultatives aux nouveaux plans d’épargne retraite',
  HS: 'Dont montant de l’amortissement du fonds de commerce (art. 39, 1-2°, al. 3 du CGI)',
}
/** The labels that differ on the millésime 2025. */
const LABELS_2025: Readonly<Record<string, string>> = {
  A1: 'Dont transferts de charges',
  A6: 'Dont primes et cotisations complémentaires personnelles : facultatives',
  A9: 'Dont primes et cotisations complémentaires personnelles : obligatoires',
  A7: 'Dont cotisations facultatives Madelin',
  A8: 'Dont cotisations facultatives aux nouveaux plans d’épargne retraite',
}

/** The label of a renvoi on the millésime. */
export function renvoi2053Label(box: string, millesime: number): string {
  return (millesime <= 2025 ? LABELS_2025[box] : undefined) ?? LABELS[box] ?? `Renvoi ${box}`
}

/** The conditional renvois with accounts of every millésime held, the latest first (one per box, its label of the latest millésime). */
export const CONDITIONAL_2053_RENVOIS: ReadonlyArray<Form2053RenvoiAccounts & { label: string }> = (() => {
  const byBox = new Map<string, Form2053RenvoiAccounts & { label: string }>()
  for (const millesime of Object.keys(F2053).map(Number).sort((a, b) => b - a)) {
    for (const r of renvois2053Accounts(millesime)) if (r.conditional && r.accounts.length > 0 && !byBox.has(r.box)) byBox.set(r.box, { ...r, label: renvoi2053Label(r.box, millesime) })
  }
  return [...byBox.values()]
})()
