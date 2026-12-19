/**
 * Constants of the IFER the client also needs (no server import): the kinds
 * of installation of @kledg/law `ifer` (CGI art. 1519 D to 1519 H) and their
 * French labels.
 */

import type { IferInstallation } from '@kledg/law'

export const IFER_KINDS = ['wind', 'thermal', 'photovoltaic', 'hydraulic', 'transformer', 'radio-station'] as const satisfies readonly IferInstallation['kind'][]
export type IferKind = (typeof IFER_KINDS)[number]

export const IFER_KIND_LABELS: Record<IferKind, string> = {
  wind: 'Éoliennes terrestres ou hydroliennes',
  thermal: 'Centrale thermique',
  photovoltaic: 'Centrale photovoltaïque',
  hydraulic: 'Centrale hydraulique',
  transformer: 'Transformateur électrique',
  'radio-station': 'Station radioélectrique',
}
