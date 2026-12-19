/**
 * The IFER of a year (lib/local-taxes/ifer.ts) on the results of @kledg/law
 * `ifer` (CGI art. 1519 D to 1519 H, 1635-0 quinquies): a wind farm of
 * 30 000 MW whose IFER goes beyond 2^31 cents, plants under and above
 * 100 kW, a thermal plant, a transformer and a radio station; the total
 * rounded to the euro (CGI art. 1724), the 1447-M day, the IFER part of the
 * CFE avis, the deadlines, and nothing when none is held.
 */

import { describe, expect, it } from 'vitest'
import { ifer, taxRoundedToEuro } from '@kledg/law'
import { IferBodySchema, iferDeadlines, iferInstallationsOf, iferYear, type IferInstallationRecord } from '../ifer'

const FARM: IferInstallationRecord[] = [
  { id: 'wind', label: 'Parc éolien du Causse', kind: 'wind', powerKw: 30_000_000 },
  { id: 'pv-small', kind: 'photovoltaic', powerKw: 50, commissionedOn: '2022-03-01' },
  { id: 'pv', label: 'Centrale de la Plaine', kind: 'photovoltaic', powerKw: 500, commissionedOn: '2022-03-01' },
  { id: 'thermal', kind: 'thermal', powerMw: 60 },
  { id: 'transformer', kind: 'transformer', publicNetwork: true, upstreamVoltageKv: 200 },
  { id: 'station', kind: 'radio-station', category: 'station' },
]

describe('iferYear', () => {
  it('2026: tariff and amount of each installation, total beyond 2^31 cents, 1447-M on 5 May', () => {
    const v = iferYear({ year: 2026, installations: FARM, cfeAvisCents: null })
    expect(v.computed).not.toBeNull()
    const c = v.computed!
    expect(c.lines.map((l) => [l.id, l.subject, l.tariffCents, l.amountCents])).toEqual([
      ['wind', true, 862, 25_860_000_000],
      ['pv-small', false, 359, 0],
      ['pv', true, 359, 179_400],
      ['thermal', true, 358_800, 21_528_000],
      ['transformer', true, 5_789_000, 5_789_000],
      ['station', true, 188_400, 188_400],
    ])
    expect(c.lines[0]).toMatchObject({ label: 'Parc éolien du Causse', tariffUnit: 'kW', tariffYear: 2026 })
    expect(c.lines[1]).toMatchObject({ label: 'Centrale photovoltaïque', reducedTariff: true })
    expect(c.lines[3].tariffUnit).toBe('MW')
    expect(c.totalCents).toBe(25_887_684_800)
    expect(c.totalCents).toBeGreaterThan(2 ** 31)
    expect(c.dueCents).toBe(25_887_684_800)
    expect(c.declarationDueOn).toBe('2026-05-05')
    expect(c.subject).toBe(true)
    expect(v.sources.length).toBeGreaterThan(0)
  })

  it('rounds the total to the euro (CGI art. 1724)', () => {
    const installations: IferInstallationRecord[] = [{ id: 'w', kind: 'wind', powerKw: 150.5 }]
    const law = ifer({ year: 2026, installations: [{ kind: 'wind', powerKw: 150.5 }] })
    if (!law.applicable) throw new Error('not held')
    const rounded = taxRoundedToEuro({ asOf: '2026-12-31', amountCents: law.totalCents })
    if (!rounded.applicable) throw new Error('not held')
    const v = iferYear({ year: 2026, installations, cfeAvisCents: null })
    expect(v.computed?.totalCents).toBe(law.totalCents)
    expect(v.computed?.dueCents).toBe(rounded.amountCents)
    expect(rounded.amountCents % 100).toBe(0)
  })

  it('shows the IFER part of the CFE avis', () => {
    const v = iferYear({ year: 2026, installations: [{ id: 'w', kind: 'wind', powerKw: 3_000 }], cfeAvisCents: 5_000_000 })
    expect(v.computed?.dueCents).toBe(2_586_000)
    expect(v.cfeAvis).toEqual({ totalCents: 5_000_000, iferCents: 2_586_000, otherCents: 2_414_000 })
  })

  it('warns when the IFER exceeds the avis entered', () => {
    const v = iferYear({ year: 2026, installations: [{ id: 'w', kind: 'wind', powerKw: 3_000 }], cfeAvisCents: 100_000 })
    expect(v.notices.some((n) => n.includes('dépasse le total de l’avis'))).toBe(true)
  })

  it('2027: the tariff of 2026 while the year has none, said so', () => {
    const v = iferYear({ year: 2027, installations: [{ id: 'w', kind: 'wind', powerKw: 3_000 }], cfeAvisCents: null })
    expect(v.computed?.lines[0].tariffYear).toBe(2026)
    expect(v.computed?.declarationDueOn).toBe('2027-05-04')
    expect(v.notices.some((n) => n.includes('celui de 2026'))).toBe(true)
  })

  it('2015: no rule held, a notice and nothing computed', () => {
    const v = iferYear({ year: 2015, installations: [{ id: 'w', kind: 'wind', powerKw: 3_000 }], cfeAvisCents: null })
    expect(v.computed).toBeNull()
    expect(v.notices[0]).toMatch(/n’est pas calculée/)
  })

  it('nothing when the company holds none', () => {
    const v = iferYear({ year: 2026, installations: [], cfeAvisCents: 100_000 })
    expect(v).toMatchObject({ computed: null, cfeAvis: null, notices: [], sources: [] })
  })
})

describe('iferDeadlines', () => {
  it('a 1447-M for each year with a subject installation, none for plants under the threshold', () => {
    const d = iferDeadlines([
      { year: 2026, installations: FARM },
      { year: 2025, installations: [{ id: 'pv', kind: 'photovoltaic', powerKw: 50, commissionedOn: '2022-03-01' }] },
    ])
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ key: 'ifer-2026', ruleId: 'ifer-1447m', legalDate: '2026-05-05', form: '1447-M-SD' })
    expect(d[0].note).toContain('258 876 848,00')
  })
})

describe('schemas', () => {
  it('reads the stored installations, drops an invalid list', () => {
    expect(iferInstallationsOf(FARM)).toHaveLength(6)
    expect(iferInstallationsOf([{ id: 'x', kind: 'gas' }])).toEqual([])
    expect(iferInstallationsOf(null)).toEqual([])
  })

  it('refuses a negative power and a bad day', () => {
    expect(IferBodySchema.safeParse({ year: 2026, installations: [{ id: 'w', kind: 'wind', powerKw: -1 }] }).success).toBe(false)
    expect(IferBodySchema.safeParse({ year: 2026, installations: [{ id: 'p', kind: 'photovoltaic', powerKw: 200, commissionedOn: '2022-02-31' }] }).success).toBe(false)
  })
})
