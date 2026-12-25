/**
 * Lines of frame C of the bilan pédagogique et financier, "Bilan financier
 * hors taxes : origine des produits de l'organisme" (cerfa 10443*17, notice
 * 50199#17). Labels as printed on the form. Pure data, usable on both
 * sides.
 *
 * Lines a to h are the products from the organisations managing the funds
 * of vocational training (OPCO, CPIR, Caisse des dépôts, FAF); line 2 is
 * their total. The total of frame C adds lines 1 to 11 (line 2 standing for
 * a to h). "none" is revenue outside vocational training: it stays out of
 * frame C and counts only in the global turnover.
 */

// LAW-IN-KLEDG: the lines of frame C and their labels as printed on the form (cerfa 10443*17, cadre C)
export const TRAINING_REPORT_C_LINES = [
  { line: '1', label: 'des entreprises pour la formation de leurs salariés' },
  { line: 'a', label: 'des contrats d’apprentissage' },
  { line: 'b', label: 'des contrats de professionnalisation' },
  { line: 'c', label: 'de la promotion ou de la reconversion par alternance' },
  { line: 'd', label: 'des projets de transition professionnelle' },
  { line: 'e', label: 'du compte personnel de formation' },
  { line: 'f', label: 'des dispositifs spécifiques pour les personnes en recherche d’emploi' },
  { line: 'g', label: 'des dispositifs spécifiques pour les travailleurs non-salariés' },
  { line: 'h', label: 'du plan de développement des compétences ou d’autres dispositifs' },
  { line: '3', label: 'des pouvoirs publics pour la formation de leurs agents (Etat, collectivités territoriales, établissements publics à caractère administratif)' },
  { line: '4', label: 'Instances européennes' },
  { line: '5', label: 'État' },
  { line: '6', label: 'Conseils régionaux' },
  { line: '7', label: 'France travail (ex Pôle emploi)' },
  { line: '8', label: 'Autres ressources publiques' },
  { line: '9', label: 'de contrats conclus avec des personnes à titre individuel et à leurs frais' },
  { line: '10', label: 'de contrats conclus avec d’autres organismes de formation (y compris CFA)' },
  { line: '11', label: 'Autres produits au titre de la formation professionnelle' },
] as const

/** A line of frame C: 1, a to h (line 2 is their total), 3 to 11. */
export type TrainingReportCLine = (typeof TRAINING_REPORT_C_LINES)[number]['line']

/** Kledg's code of each line of frame C (stored on customers and accounts), by line of the form. */
const CODE_OF_LINE = {
  '1': 'c1',
  a: 'c2a',
  b: 'c2b',
  c: 'c2c',
  d: 'c2d',
  e: 'c2e',
  f: 'c2f',
  g: 'c2g',
  h: 'c2h',
  '3': 'c3',
  '4': 'c4',
  '5': 'c5',
  '6': 'c6',
  '7': 'c7',
  '8': 'c8',
  '9': 'c9',
  '10': 'c10',
  '11': 'c11',
} as const satisfies Record<TrainingReportCLine, string>

export type TrainingOrigin = (typeof CODE_OF_LINE)[TrainingReportCLine] | 'none'

/** The label of a line in a list: the text printed on it, after the heading it is printed under. */
function labelOf(line: TrainingReportCLine, printed: string): string {
  if (/^[a-h]$/.test(line)) return `Organismes gestionnaires des fonds de la formation, dans le cadre ${printed}`
  if (/^[4-8]$/.test(line)) return `Pouvoirs publics pour la formation de publics spécifiques\u00a0: ${printed}`
  if (line === '11') return printed
  return `Produits provenant ${printed}`
}

/** The lines of frame C as the form prints them (`TRAINING_REPORT_C_LINES`), then revenue outside vocational training. */
export const TRAINING_ORIGINS: ReadonlyArray<{ code: TrainingOrigin; line: TrainingReportCLine | ''; label: string }> = [
  ...TRAINING_REPORT_C_LINES.map((l) => ({ code: CODE_OF_LINE[l.line], line: l.line, label: labelOf(l.line, l.label) })),
  { code: 'none', line: '', label: 'Hors formation professionnelle (pas dans le cadre C)' },
]

export const TRAINING_ORIGIN_CODES = TRAINING_ORIGINS.map((o) => o.code) as [TrainingOrigin, ...TrainingOrigin[]]

export function isTrainingOrigin(value: string | null | undefined): value is TrainingOrigin {
  return value !== null && value !== undefined && (TRAINING_ORIGIN_CODES as readonly string[]).includes(value)
}

