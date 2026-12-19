/**
 * Constants of the TGAP the client also needs (no server import): the
 * components of @kledg/law `tgapLiability`, the operations of `tgap`, the
 * component each operation belongs to (`tgapOperationComponents`), and their
 * French labels.
 */

import { tgapOperationComponents, type TgapComponent, type TgapOperation } from '@kledg/law'

export const TGAP_COMPONENTS = ['waste-reception', 'waste-transfer', 'radioactive-metallic-waste', 'emissions', 'lubricants', 'washing-products', 'extraction-materials'] as const satisfies readonly TgapComponent[]

export const TGAP_OPERATIONS = [
  'storage-iso14001',
  'storage-biogas',
  'storage-bioreactor',
  'storage-biogas-bioreactor',
  'storage-other',
  'incineration-iso50001',
  'incineration-nox',
  'incineration-efficiency',
  'incineration-iso50001-nox',
  'incineration-iso50001-efficiency',
  'incineration-nox-efficiency',
  'incineration-iso50001-nox-efficiency',
  'incineration-sorting-residues',
  'incineration-other',
  'hazardous-thermal',
  'hazardous-storage',
  'sulphur-oxides',
  'hydrochloric-acid',
  'nitrous-oxide',
  'nitrogen-oxides',
  'volatile-organic-compounds',
  'dust',
  'arsenic',
  'selenium',
  'mercury',
  'benzene',
  'polycyclic-aromatic-hydrocarbons',
  'lead',
  'zinc',
  'chromium',
  'copper',
  'nickel',
  'cadmium',
  'vanadium',
  'lubricants',
  'washing-phosphate-under-5',
  'washing-phosphate-5-to-30',
  'washing-phosphate-over-30',
  'extraction-materials',
] as const satisfies readonly TgapOperation[]

export const TGAP_COMPONENT_LABELS: Record<TgapComponent, string> = {
  'waste-reception': 'Réception de déchets (stockage, traitement thermique)',
  'waste-transfer': 'Transfert de déchets hors de France',
  'radioactive-metallic-waste': 'Déchets métalliques radioactifs',
  emissions: 'Émissions polluantes d’une installation',
  lubricants: 'Lubrifiants',
  'washing-products': 'Lessives et produits de lavage',
  'extraction-materials': 'Matériaux d’extraction',
}

/**
 * The operations the company records under a component in `year`: those the
 * tariff table puts in it on 1 January or on 31 December
 * (`tgapOperationComponents`; C. douanes art. 266 sexies, then CGI art.
 * 299). None for a year the law holds no table for (before 2018).
 */
export function tgapOperationsOf(component: TgapComponent, year: number): TgapOperation[] {
  return TGAP_OPERATIONS.filter((operation) =>
    [`${year}-01-01`, `${year}-12-31`].some((asOf) => {
      const of = tgapOperationComponents({ asOf, operation })
      return of.applicable && of.components.includes(component)
    }),
  )
}

export const TGAP_OPERATION_LABELS: Record<TgapOperation, string> = {
  'storage-iso14001': 'Stockage, installation certifiée ISO 14001',
  'storage-biogas': 'Stockage avec valorisation du biogaz',
  'storage-bioreactor': 'Stockage en bioréacteur',
  'storage-biogas-bioreactor': 'Stockage en bioréacteur avec valorisation du biogaz',
  'storage-other': 'Stockage, autre installation',
  'incineration-iso50001': 'Incinération, installation certifiée ISO 50001',
  'incineration-nox': 'Incinération, émissions de NOx réduites',
  'incineration-efficiency': 'Incinération à haute performance énergétique',
  'incineration-iso50001-nox': 'Incinération, ISO 50001 et NOx réduites',
  'incineration-iso50001-efficiency': 'Incinération, ISO 50001 et haute performance',
  'incineration-nox-efficiency': 'Incinération, NOx réduites et haute performance',
  'incineration-iso50001-nox-efficiency': 'Incinération, ISO 50001, NOx réduites et haute performance',
  'incineration-sorting-residues': 'Incinération de résidus de tri',
  'incineration-other': 'Incinération, autre installation',
  'hazardous-thermal': 'Déchets dangereux, traitement thermique',
  'hazardous-storage': 'Déchets dangereux, stockage',
  'sulphur-oxides': 'Oxydes de soufre',
  'hydrochloric-acid': 'Acide chlorhydrique',
  'nitrous-oxide': 'Protoxyde d’azote',
  'nitrogen-oxides': 'Oxydes d’azote',
  'volatile-organic-compounds': 'Composés organiques volatils',
  dust: 'Poussières totales en suspension',
  arsenic: 'Arsenic',
  selenium: 'Sélénium',
  mercury: 'Mercure',
  benzene: 'Benzène',
  'polycyclic-aromatic-hydrocarbons': 'Hydrocarbures aromatiques polycycliques',
  lead: 'Plomb',
  zinc: 'Zinc',
  chromium: 'Chrome',
  copper: 'Cuivre',
  nickel: 'Nickel',
  cadmium: 'Cadmium',
  vanadium: 'Vanadium',
  lubricants: 'Lubrifiants',
  'washing-phosphate-under-5': 'Lessives, moins de 5 % de phosphates',
  'washing-phosphate-5-to-30': 'Lessives, de 5 % à 30 % de phosphates',
  'washing-phosphate-over-30': 'Lessives, plus de 30 % de phosphates',
  'extraction-materials': 'Matériaux d’extraction',
}
