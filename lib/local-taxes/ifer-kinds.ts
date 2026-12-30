/**
 * Constants of the IFER the client also needs (no server import): the kinds
 * of installation of the IFER (CGI art. 1519 D to 1519 H, one module of
 * @kledg/law each) and their French labels.
 */

/** An installation operated on 1 January, as ifer.ts carries it to the article of its kind. */
export type IferInstallation =
  /** Onshore wind turbines and tidal turbines (CGI art. 1519 D): installed power on 1 January, in kW. */
  | { kind: 'wind'; powerKw: number }
  /** Thermal power plant (CGI art. 1519 E): electrical power on 1 January, in MW; selfConsumption, electricity used by the producer itself. */
  | { kind: 'thermal'; powerMw: number; selfConsumption?: boolean }
  /** Photovoltaic or hydraulic power plant (CGI art. 1519 F). */
  | { kind: 'photovoltaic' | 'hydraulic'; powerKw: number; commissionedOn: string; selfConsumption?: boolean; concessionTerminatedLastYear?: boolean }
  /** Electrical transformer (CGI art. 1519 G): upstream voltage on 1 January, in kV. */
  | { kind: 'transformer'; publicNetwork: boolean; upstreamVoltageKv: number }
  /** Radio station (CGI art. 1519 H). */
  | {
      kind: 'radio-station'
      category: 'station' | 'emitter-without-agreement' | 'audiovisual'
      /** Station first subject after 1 January 2010 (75 % reduction the first three years). */
      newStation?: boolean
      /** Rank of the year of imposition since the station became subject (1 the first year). */
      taxYearRank?: number
      whiteZone?: boolean
      noHighSpeedZone?: boolean
      /** Mountain station subject from 2017 to 2020 (1519 H, version of 2017). */
      mountain2017To2020?: boolean
      /** Station deployed under the digital planning programme (from the version of 1 January 2019). */
      digitalPlanning?: boolean
      localRadio?: boolean
      /** Number of operators sharing the station (the amount is divided among them). */
      users?: number
    }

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
