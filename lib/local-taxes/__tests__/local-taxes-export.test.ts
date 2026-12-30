/**
 * Export of the local taxes (export-local-taxes.service.tsx, local-taxes-pdf.tsx)
 * for a year with instalments of CVAE, which the books of the database test
 * do not have: the rows of the relevés 1329-AC in the CSV and in the PDF
 * (instalment, taxe additionnelle, total, dispense of 2026, single instalment
 * of the contribution complémentaire of 2025), read back from the files.
 * loadLocalTaxes and the database are mocked; the figures come from the engine.
 */

import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ view: null as unknown }))
vi.mock('@/lib/prisma', () => ({ prisma: { company: { findUnique: async () => ({ name: 'Atelier Test' }) } } }))
// The deadlines load the vehicle register, which writes the audit log: its session module calls prisma.$extends at import
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('../load-local-taxes.service', async (original) => ({ ...(await original<typeof import('../load-local-taxes.service')>()), loadLocalTaxes: async () => state.view }))

import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import { computeCvae, cvaeAcomptes } from '../cvae'
import { exportLocalTaxes } from '../export-local-taxes.service'
import type { CvaeBoxes, LocalTaxesView } from '../load-local-taxes.service'

const e = (euros: number) => Math.round(euros * 100)
const NO_BOXES: CvaeBoxes = { additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: null, reductionCents: null, acompteExemptionsCents: null, acompteReductionCents: null }

/** A year with 60 000 000 € of turnover and 10 000 000 € of value added, the same the year before. */
function viewOf(year: number, turnover: number, valueAdded: number, boxes: Partial<CvaeBoxes> = {}, cfeMinimumCents: number | null = null, plafonnement: LocalTaxesView['plafonnement'] = null): LocalTaxesView {
  const figures = { turnoverCents: e(turnover), turnoverAnnualCents: e(turnover), valueAddedCents: e(valueAdded) }
  const all = { ...NO_BOXES, ...boxes }
  return {
    today: `${year}-10-05`,
    year,
    years: [year],
    foundationYear: 2015,
    settings: { cfeAcompte: false, cfeChanges: false, cvae: true, cvaeDue: true, cvaeAcomptes: true },
    cfe: {
      situation: 'normal',
      avis: null,
      previous: null,
      schedule: { acompteCents: 0, acompteFrom: 'unknown', balanceCents: null },
      expected: { year, cents: null, source: 'none', account: { code: '63511', label: 'Contribution économique territoriale' }, months: [] },
      minimum: { referenceYear: year - 2, turnoverCents: null, turnoverTwelveMonthsCents: null, exempt: null, band: null, baseFloorCents: null, baseCeilingCents: null, cotisationCents: cfeMinimumCents },
      drafts: { acompte: { reference: `CFE-${year}-AC`, status: 'none', entryId: null, entryNumber: null }, solde: { reference: `CFE-${year}-SOLDE`, status: 'none', entryId: null, entryNumber: null } },
      establishments: [],
      premisesRecorded: false,
      check: { basis: 'unknown', baseRange: null, previousRatePercent: null, amountRange: null, ratePercent: null, checks: [] },
      declarations: [],
      payment: null,
    },
    cvae: {
      year,
      status: 'in-force',
      maxRate: '0,28 %',
      period: { fiscalYears: [{ id: 'fy', year, startDate: `${year}-01-01`, endDate: `${year}-12-31`, isClosed: false, inProgress: true }], months: 12, days: 365, estimate: true },
      books: { turnoverCents: figures.turnoverCents, sigValueAddedCents: figures.valueAddedCents, subsidiesCents: 0, otherProductsCents: 0, chargeTransfersCents: 0, otherChargesCents: 0, valueAddedCents: figures.valueAddedCents },
      adjustments: [],
      adjustmentsCents: 0,
      boxes: all,
      turnoverAnnualCents: figures.turnoverAnnualCents,
      annualizedByDays: false,
      computation: computeCvae({ year, ...figures, additionalTaxExempt: all.additionalTaxExempt, noValueAddedCap: all.noValueAddedCap, exemptionsCents: all.exemptionsCents ?? 0, reductionCents: all.reductionCents ?? 0 }),
      previous: { year: year - 1, cvaeCents: e(20_000) },
      acomptes: cvaeAcomptes(year, e(20_000), figures, { additionalTaxExempt: all.additionalTaxExempt, noValueAddedCap: all.noValueAddedCap, exemptionsCents: all.acompteExemptionsCents ?? 0, reductionCents: all.acompteReductionCents ?? 0 }),
      instalmentReferences: { june: year - 1, september: year - 1, currentDeclarationDueOn: `${year}-05-05` },
      instalmentsPaid: null,
      hints: [],
      obligation: { declaration: 'required', cvaeDue: true, text: 'Déclaration 1330-CVAE due.' },
    },
    plafonnement,
    deadlines: [],
    sources: [],
  } as unknown as LocalTaxesView
}

async function files(view: LocalTaxesView): Promise<{ csv: string; pdf: string }> {
  state.view = view
  const csv = await exportLocalTaxes('c1', { year: view.year, format: 'csv' })
  const pdf = await exportLocalTaxes('c1', { year: view.year, format: 'pdf' })
  const lines = await pdfTextLines(new Uint8Array(pdf.content as Buffer))
  return { csv: String(csv.content), pdf: (lines ?? []).join(' ').replace(/\s+/g, ' ') }
}

describe('export of the local taxes: rows of the relevés 1329-AC', () => {
  it('prints each instalment of 2026 with its taxe additionnelle and the total of the relevé', async () => {
    // 28 000 € of CVAE: 14 000 € each, plus 9,23 % = 1 292 €, 15 292 € per relevé
    const { csv, pdf } = await files(viewOf(2026, 60_000_000, 10_000_000))
    expect(csv).toMatch(/Premier acompte 1329-AC \(case L\);14000,00;Valeur ajoutée des exercices clos en 2025/)
    expect(csv).toMatch(/Taxe additionnelle du premier acompte \(case M\);1292,00/)
    expect(csv).toMatch(/Total du relevé de juin \(case P\);15292,00;\r?\n/)
    expect(csv).toMatch(/9,23\s% de la CVAE;2584,00;Sauf exonération/)
    expect(csv).toMatch(/Total avec la taxe additionnelle;30584,00/)
    expect(csv).not.toMatch(/contribution complémentaire, 15 septembre/)
    expect(pdf).toMatch(/Premier acompte 1329-AC \(case L\) 14 000,00/)
    expect(pdf).toMatch(/Taxe additionnelle du premier acompte \(case M\) 1 292,00/)
    expect(pdf).toMatch(/Total du relevé de juin \(case P\) 15 292,00/)
    expect(pdf).toMatch(/sauf exonération 2 584,00/)
    expect(pdf).toMatch(/Total avec la taxe additionnelle 30 584,00/)
    // September repeats June (no newer declaration between the two): box I, L, M and P, no J nor K
    expect(csv).toMatch(/Second acompte 1329-AC, acompte dû \(case I\);14000,00/)
    expect(csv).toMatch(/Total du relevé de septembre \(case P\);15292,00/)
    expect(csv).not.toMatch(/case J\)/)
    expect(pdf).toMatch(/Total du relevé de septembre \(case P\) 15 292,00/)
    // The liquidation: no instalment found, the whole 1329-DEF to pay (line 27)
    expect(csv).toMatch(/Liquidation 1329-DEF, acomptes versés \(case M\);0,00;Aucun acompte trouvé/)
    expect(csv).toMatch(/Liquidation 1329-DEF, à payer avec la déclaration \(ligne 27\);30584,00/)
    // @kledg/law 0.36.0 holds the 1329-DEF of 2024 and 2025 only: 2026 is composed by Kledg and said so
    expect(csv).toMatch(/Liquidation 1329-DEF, solde de CVAE \(case I3\);28000,00;Liquidation de la loi \(CGI, art\. 1586 ter à 1586 septies et 1679 septies\)/)
    expect(csv).toMatch(/Déclaration 1329-DEF de 2026;;Kledg ne tient pas encore le formulaire 1329-DEF de 2026/)
  })

  it('says the dispense of 750 € in 2026, and that it is not checked for another year', async () => {
    // 1 800 000 € and 1 440 000 € kept at 0,05 %: 266 € each, 291 € with the taxe additionnelle
    const y2026 = await files(viewOf(2026, 1_800_000, 1_500_000))
    expect(y2026.csv).toMatch(/Total du relevé de juin \(case P\);291,00;Dispense de paiement\s: 750 € ou moins/)
    expect(y2026.pdf).toMatch(/Total du relevé de juin \(case P\) \(dispense de paiement\s: 750 € ou moins\) 291,00/)
    const y2027 = await files(viewOf(2027, 1_800_000, 1_500_000))
    expect(y2027.csv).toMatch(/Total du relevé de juin \(case P\);291,00;Dispense de 750 € des relevés 2025 et 2026\s: à vérifier sur le relevé de l’année/)
    expect(y2027.pdf).not.toMatch(/dispense de paiement/)
    expect(y2027.pdf).toMatch(/dispense de 750 € des relevés 2025 et 2026\s: à vérifier sur le relevé de l’année\) 291,00/)
  })

  it('prints the single instalment of the contribution complémentaire of 2025, and a company exempt from the taxe additionnelle', async () => {
    // 19 000 € of CVAE in 2025: 9 500 € each, contribution complémentaire 19 000 x 47,4 % = 9 006 €
    const { csv, pdf } = await files(viewOf(2025, 60_000_000, 10_000_000, { additionalTaxExempt: true }))
    expect(csv).toMatch(/Premier acompte 1329-AC \(case L\);9500,00/)
    expect(csv).toMatch(/Taxe additionnelle du premier acompte \(case M\);0,00/)
    expect(csv).toMatch(/Acompte unique de contribution complémentaire, 15 septembre 2025;9006,00/)
    expect(csv).toMatch(/Contribution complémentaire;9006,00/)
    expect(csv).toMatch(/13,84\s% de la CVAE;0,00;Exonérée \(case J0\)/)
    expect(pdf).toMatch(/Acompte unique de contribution complémentaire, 15 septembre 2025 9 006,00/)
    expect(pdf).toMatch(/Contribution complémentaire \(2025\) 9 006,00/)
    expect(pdf).toMatch(/exonérée \(case J0\) 0,00/)
  })

  it('prints the boxes G, H and D0, the cotisation minimum of the CVAE until 2023 and the floor of the plafonnement', async () => {
    // 2026, D0: 60 000 000 € of value added on 60 000 000 € of turnover, not capped: 168 000 € gross, less 10 000 € (G) and 2 000 € (H)
    const boxes = await files(viewOf(2026, 60_000_000, 60_000_000, { noValueAddedCap: true, exemptionsCents: e(10_000), reductionCents: e(2_000) }, e(3_900), { rate: 1531, ceilingCents: e(918_600), excessCents: 0, minimumCfeCents: e(3_900) }))
    expect(boxes.csv).toMatch(/Valeur ajoutée retenue;60000000,00;Sans plafonnement \(case D0\)/)
    expect(boxes.csv).toMatch(/CVAE brute;168000,00/)
    expect(boxes.csv).toMatch(/Exonérations \(case G\);10000,00/)
    expect(boxes.csv).toMatch(/Réduction supplémentaire \(case H\);2000,00/)
    expect(boxes.csv).toMatch(/\nCVAE;156000,00;/)
    expect(boxes.csv).toMatch(/Cotisation minimum de la commune;3900,00/)
    expect(boxes.csv).toMatch(/Plafonnement en fonction de la valeur ajoutée, estimation;0,00;Sans ramener la contribution sous la cotisation minimum de la commune/)
    expect(boxes.pdf).toMatch(/Exonérations \(case G\) 10 000,00/)
    expect(boxes.pdf).toMatch(/Réduction supplémentaire \(case H\) 2 000,00/)
    expect(boxes.pdf).toMatch(/Cotisation minimum de la commune 3 900,00/)
    expect(boxes.pdf).toMatch(/Plafonnement en fonction de la valeur ajoutée \(estimation\) 0,00/)
    // 2022, 1 300 000 € of turnover and 20 000 € of value added: raised to the cotisation minimum of 125 €; no floor of the plafonnement entered
    const minimum = await files(viewOf(2022, 1_300_000, 20_000, {}, null, { rate: 2000, ceilingCents: e(400), excessCents: 0, minimumCfeCents: null }))
    expect(minimum.csv).toMatch(/\nCVAE;125,00;Cotisation minimum \(CGI, art. 1586 septies\)/)
    expect(minimum.csv).not.toMatch(/Cotisation minimum de la commune/)
    expect(minimum.csv).toMatch(/estimation;0,00;Sans le plancher de la cotisation minimum/)
    expect(minimum.pdf).toMatch(/CVAE, portée à la cotisation minimum \(CGI, art. 1586 septies\) 125,00/)
    expect(minimum.pdf).toMatch(/estimation, sans le plancher de la cotisation minimum\) 0,00/)
  })
})
