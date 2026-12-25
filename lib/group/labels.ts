/**
 * French labels of the group view, shared by the page, the exports and the
 * MCP tools. Pure, usable in client components (the thresholds of the
 * participation kinds are @kledg/law's, through periods.ts).
 */

import type { FlowCategory, KeyFigures } from './combine'
import { participationThresholds, type ParticipationKind } from './periods'
import { formatBp } from '@/lib/utils/law-format'

export const FLOW_CATEGORY_LABELS: Record<FlowCategory, string> = {
  management_fee: 'Frais de gestion',
  invoice: 'Facture entre sociétés du groupe',
  dividend: 'Dividendes (761)',
  current_account: 'Compte courant (451, 455)',
  trade: 'Créance ou dette commerciale (40, 41)',
  loan: 'Prêt ou avance (267, 168)',
}

/**
 * The label of a participation kind with the bounds of Code de commerce art.
 * L233-1 and L233-2 in force on `asOf` (@kledg/law Ccom_l233_1.filiale, Ccom_l233_2.participation):
 * "Filiale (plus de 50 %)", "Participation (10 à 50 %)", "Moins de 10 %".
 */
export function participationKindLabel(kind: ParticipationKind, asOf: string): string {
  const t = participationThresholds(asOf)
  if (!t) return { filiale: 'Filiale', participation: 'Participation', autre: 'Ni filiale ni participation' }[kind]
  if (kind === 'filiale') return `Filiale (plus de ${formatBp(t.subsidiaryAboveBp)})`
  if (kind === 'participation') return `Participation (${formatBp(t.participationFromBp).replace(/\s%$/, '')} à ${formatBp(t.subsidiaryAboveBp)})`
  return `Moins de ${formatBp(t.participationFromBp)}`
}

export const FIGURE_ROWS: Array<{ key: keyof KeyFigures; label: string; hint: string }> = [
  { key: 'chiffreAffairesCents', label: "Chiffre d'affaires", hint: 'Comptes 70' },
  { key: 'ebeCents', label: "Excédent brut d'exploitation", hint: 'Soldes intermédiaires de gestion' },
  { key: 'resultatCents', label: "Résultat de l'exercice", hint: 'Produits moins charges' },
  { key: 'tresorerieCents', label: 'Trésorerie', hint: 'Solde des comptes 512 et 517 en fin de période' },
  { key: 'capitauxPropresCents', label: 'Capitaux propres', hint: 'Résultat compris' },
  { key: 'endettementCents', label: 'Endettement financier', hint: 'Emprunts et dettes financières, hors découverts' },
  { key: 'totalBilanCents', label: 'Total du bilan', hint: 'Actif net, égal au passif' },
]

export const INDICATIVE_NOTICE =
  'Vue combinée indicative : addition des comptes des sociétés lisibles et élimination des flux intragroupe trouvés. Ce ne sont pas des comptes consolidés (règlement ANC 2020-01, Code de commerce art. L233-16 et L233-17) : pas de part des minoritaires, titres de participation non éliminés.'
