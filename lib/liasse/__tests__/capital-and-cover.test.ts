/**
 * Forms 2033-F-SD, 2033-G-SD (lib/liasse/capital.ts) and 2065-SD
 * (lib/liasse/form-2065.ts), and the liasse assembled (build-liasse.ts,
 * liasse-document.ts). Sources: forms n° 2033-F-SD and 2033-G-SD 2026 and
 * notice 2033-NOT-SD (shareholders and subsidiaries from 10 % of the capital,
 * annexe III au CGI art. 38; not served by an entreprise individuelle);
 * form n° 2065-SD 2026 and its notice (result split by rate, CGI art. 219, I).
 */

import { describe, expect, it } from 'vitest'
import { assembleLiasse } from '../build-liasse'
import { buildCapitalForm, buildSubsidiariesForm, CAPITAL_CODES_2033F, type CompanyIdentity, type HolderIdentity } from '../capital'
import { cellByBox, cellsOf } from '../cells'
import { buildCoverForm } from '../form-2065'
import { liasseCsv, liasseDocument } from '../liasse-document'

const COMPANY: CompanyIdentity = {
  name: 'Atelier Lumen',
  siren: '111111111',
  siret: '11111111100011',
  legalType: 'SARL',
  address: { street: '3 rue des Lilas', postalCode: '69001', city: 'Lyon', country: 'FR' },
  endDate: '2026-12-31',
}

const holder = (h: Partial<HolderIdentity> & Pick<HolderIdentity, 'id' | 'kind' | 'name'>): HolderIdentity => ({
  shares: null,
  percentHundredths: 0,
  siren: null,
  legalForm: null,
  address: null,
  lastName: null,
  firstNames: null,
  usualName: null,
  birthRecorded: false,
  addressRecorded: false,
  ...h,
})

const HOLDERS = [
  holder({ id: 'p1', kind: 'PHYSICAL', name: 'Camille Martin', lastName: 'Martin', firstNames: 'Camille', shares: 600, percentHundredths: 6_000, birthRecorded: true, addressRecorded: true }),
  holder({ id: 'p2', kind: 'PHYSICAL', name: 'Léa Petit', lastName: 'Petit', firstNames: 'Léa', shares: 50, percentHundredths: 500 }),
  holder({ id: 'l1', kind: 'LEGAL', name: 'Holding Lumen', siren: '222222222', legalForm: 'SAS', shares: 350, percentHundredths: 3_500, address: { street: '1 place Bellecour', postalCode: '69002', city: 'Lyon', country: 'FR' } }),
]

const capital = (holders = HOLDERS, company = COMPANY, compositionChecks: string[] = []) =>
  buildCapitalForm({ form: { id: '2033-F', number: '2033-F-SD', title: 'Composition du capital social' }, codes: CAPITAL_CODES_2033F, identifier: 'siren', company, holders, compositionChecks }, 2026)

describe('form 2033-F-SD, composition du capital', () => {
  it('counts the shareholders and their shares in boxes 901 to 906', () => {
    const form = capital()
    const n = (box: string) => cellByBox(form, box)?.value
    expect([n('901'), n('902'), n('903'), n('904'), n('905'), n('906')]).toEqual([
      { kind: 'count', value: 1 },
      { kind: 'count', value: 350 },
      { kind: 'count', value: 2 },
      { kind: 'count', value: 650 },
      { kind: 'count', value: 3 },
      { kind: 'count', value: 1_000 },
    ])
  })

  it('lists only the shareholders holding 10 % or more, never copying the birth data or address of a person', () => {
    const form = capital()
    const natural = form.sections.find((s) => s.id === 'natural')!
    expect(natural.rows.map((r) => r.label)).toEqual(['Camille Martin'])
    const birth = natural.rows[0].cells.find((c) => c.label.startsWith('Naissance'))!
    expect(birth).toMatchObject({ source: 'manual', value: null })
    expect(birth.note).toContain('Enregistrée sur la fiche')
    expect(form.sections.find((s) => s.id === 'legal')!.rows[0].cells.map((c) => c.value)).toEqual([
      { kind: 'text', value: 'SAS' },
      { kind: 'text', value: 'Holding Lumen' },
      { kind: 'text', value: '222222222' },
      { kind: 'percent', hundredths: 3_500 },
      { kind: 'count', value: 350 },
      { kind: 'text', value: '1 place Bellecour, 69002 Lyon' },
    ])
  })

  it('carries the checks of the capital composition and flags an incomplete identity', () => {
    const form = capital([...HOLDERS.slice(1), holder({ id: 'p3', kind: 'PHYSICAL', name: 'Noé Roux', shares: 600, percentHundredths: 6_000 })], COMPANY, ['Le total des pourcentages est de 101 % au lieu de 100 %.'])
    expect(form.checks.filter((c) => !c.ok).map((c) => c.message)).toEqual([
      'Le total des pourcentages est de 101 % au lieu de 100 %.',
      "La date et le lieu de naissance ou l'adresse de Noé Roux manquent sur sa fiche\u00a0: complétez-la dans Société, Informations.",
    ])
  })

  it('asks for the share counts when one is missing, and is not served by an entreprise individuelle', () => {
    expect(cellByBox(capital([holder({ id: 'p1', kind: 'PHYSICAL', name: 'A', percentHundredths: 10_000 })]), '904')).toMatchObject({ source: 'manual' })
    expect(capital(HOLDERS, { ...COMPANY, legalType: 'EI' }).required.value).toBe(false)
  })
})

describe('form 2033-G-SD, filiales et participations', () => {
  const subsidiaries = (overrides: Partial<Parameters<typeof buildSubsidiariesForm>[0]> = {}) =>
    buildSubsidiariesForm({
      form: { id: '2033-G', number: '2033-G-SD', title: 'Filiales et participations' },
      countBox: '905',
      identifier: 'siren',
      company: COMPANY,
      subsidiaries: [
        { name: 'Lumen Lyon', siren: '333333333', ownershipHundredths: 10_000, legalForm: 'SASU', address: null, from: 'group' },
        { name: 'Coop Achats', siren: null, ownershipHundredths: 500, legalForm: null, address: null, from: 'annexe' },
      ],
      unreachable: 0,
      titresCents: 500_000,
      unattributed: [],
      ...overrides,
    }, 2026)

  it('lists the companies held for 10 % or more and counts them in box 905', () => {
    const form = subsidiaries()
    expect(cellByBox(form, '905')).toMatchObject({ source: 'record', value: { kind: 'count', value: 1 } })
    expect(form.sections.find((s) => s.id === 'subsidiaries')!.rows.map((r) => r.label)).toEqual(['Lumen Lyon'])
    // The share in the copy is form2033GListingThreshold of @kledg/law
    expect(form.sections.find((s) => s.id === 'subsidiaries')!.title).toBe('Filiales et participations (10\u202f% du capital ou plus)')
    expect(subsidiaries({ form: { id: '2059-G', number: '2059-G-SD', title: 'Filiales et participations' }, subsidiaries: [] }).sections.find((s) => s.id === 'subsidiaries')!.note).toBe("Aucune société dont l'entreprise détient directement 10\u202f% ou plus du capital.")
    expect(form.checks.every((c) => c.ok)).toBe(true)
  })

  it('makes the count a figure to check when a subsidiary cannot be read', () => {
    expect(cellByBox(subsidiaries({ unreachable: 1 }), '905')).toMatchObject({ source: 'manual', hint: { kind: 'count', value: 1 } })
  })

  it('flags titres de participation (261) with no subsidiary recorded', () => {
    const form = subsidiaries({ subsidiaries: [] })
    expect(form.checks.find((c) => c.id === 'titres')).toMatchObject({ ok: false })
    expect(form.checks.find((c) => c.id === 'titres')?.message).toContain('5 000,00')
  })
})

describe('form 2065-SD', () => {
  const COVER = {
    regime: 'simplified' as const,
    company: { ...COMPANY, email: 'contact@lumen.test', activityCode: '7410Z' },
    why: "Aucun calcul de l'impôt sur les sociétés pour cet exercice.",
    salariesCents: 9_000_000,
  }
  const NO_FIGURES = { turnoverCents: null, previousTurnoverCents: null, corporateTaxCents: null, previousCorporateTaxCents: null }
  const cover = (corporateTax: Parameters<typeof buildCoverForm>[0]['corporateTax'], exceptionalContribution: Parameters<typeof buildCoverForm>[0]['exceptionalContribution'] = NO_FIGURES) =>
    buildCoverForm({
      exceptionalContribution,
      regime: 'simplified',
      company: { ...COMPANY, email: 'contact@lumen.test', activityCode: '7410Z' },
      fiscalYear: { startDate: '2026-01-01', endDate: '2026-12-31' },
      corporateTax,
      why: "Aucun calcul de l'impôt sur les sociétés pour cet exercice.",
      salariesCents: 9_000_000,
    })

  it('splits the tax result by rate with form2065Boxes, and fills what Kledg knows of the company', () => {
    const form = cover({ taxResultCents: 5_250_000, turnoverCents: 50_000_000, capitalPaidUp: true, naturalPersons75: true, reliable: true })
    const byLabel = (label: string) => cellsOf(form).find((x) => x.cell.label === label)?.cell
    // The rates in the labels are those of @kledg/law at the closing (corporateTaxRates, longTermGainRate, dividendAbatementRate)
    expect(byLabel('Bénéfice imposable à 15\u202f%')).toMatchObject({ source: 'worksheet', value: { kind: 'amount', euros: 42_500 } })
    expect(byLabel('Bénéfice imposable au taux normal')).toMatchObject({ value: { kind: 'amount', euros: 10_000 } })
    expect(byLabel("Régime simplifié d'imposition")?.value).toEqual({ kind: 'flag', value: true })
    expect(byLabel('SIRET')?.value).toEqual({ kind: 'text', value: '11111111100011' })
    expect(byLabel('Indication du logiciel utilisé')?.value).toEqual({ kind: 'text', value: 'Kledg' })
    expect(byLabel('Montant brut des salaires (a)')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 90_000 } })
    expect(byLabel('PV à long terme imposables à 15\u202f%')).toMatchObject({ source: 'manual' })
    expect(byLabel('PV à long terme imposables à 0\u202f%')).toMatchObject({ source: 'manual' })
    expect(byLabel('Autres PV imposables à 19\u202f%')).toMatchObject({ source: 'manual' })
    expect(cellsOf(form).some((x) => x.cell.label === 'Résultat net de cession, de concession ou de sous-concession des brevets et droits de propriété industrielle assimilés imposable à 10\u202f%')).toBe(true)
    expect(cellsOf(form).some((x) => x.cell.label === "Revenus distribués éligibles et non éligibles à l'abattement de 40\u202f%")).toBe(true)
    expect(form.checks).toEqual([{ id: 'corporate-tax', label: "Calcul de l'impôt sur les sociétés", ok: true, message: null }])
  })

  it('rounds the parts of the profit the law gives with cents (a five-month exercice: 42 500 € × 5 / 12 = 17 708,33 €)', () => {
    const form = buildCoverForm({
      ...COVER,
      fiscalYear: { startDate: '2026-08-01', endDate: '2026-12-31' },
      corporateTax: { taxResultCents: 5_000_000, turnoverCents: 10_000_000, capitalPaidUp: true, naturalPersons75: true, reliable: true },
      exceptionalContribution: NO_FIGURES,
    })
    const byLabel = (label: string) => cellsOf(form).find((x) => x.cell.label === label)?.cell
    expect(byLabel('Bénéfice imposable à 15\u202f%')).toMatchObject({ value: { kind: 'amount', euros: 17_708 } })
    expect(byLabel('Bénéfice imposable au taux normal')).toMatchObject({ value: { kind: 'amount', euros: 32_292 } })
  })

  it('keeps the profit at the normal rate while a capital condition is unanswered or above the CA threshold, gives the loss, above 2^31 cents', () => {
    const c1 = (corporateTax: Parameters<typeof cover>[0]) => {
      const cells = cellsOf(cover(corporateTax))
      const euros = (label: string) => (cells.find((x) => x.cell.label === label)?.cell.value as { euros: number } | null)?.euros
      return [euros('Bénéfice imposable au taux normal'), euros('Bénéfice imposable à 15\u202f%'), euros('Déficit')]
    }
    const large = { taxResultCents: 3_000_000_000, turnoverCents: 50_000_000, capitalPaidUp: true, naturalPersons75: true, reliable: true }
    expect(c1(large)).toEqual([29_957_500, 42_500, 0])
    expect(c1({ ...large, naturalPersons75: null })).toEqual([30_000_000, 0, 0])
    expect(c1({ ...large, turnoverCents: 1_100_000_000 })).toEqual([30_000_000, 0, 0])
    expect(c1({ ...large, taxResultCents: -2_500_000_000 })).toEqual([0, 0, 25_000_000])
    expect(cellsOf(cover({ ...large, naturalPersons75: null })).find((x) => x.cell.label === 'Bénéfice imposable au taux normal')?.cell.note).toMatch(/taux réduit n'est pas appliqué/)
  })

  it('fills cadre F from the chiffre d’affaires and the IS of the two years (notice 2065-SD)', () => {
    // An exercice closed on 30 June 2026: millésime 2026, whose cadre F @kledg/law holds
    const ces = (figures: Parameters<typeof buildCoverForm>[0]['exceptionalContribution']) =>
      cellsOf(buildCoverForm({ ...COVER, fiscalYear: { startDate: '2025-07-01', endDate: '2026-06-30' }, corporateTax: null, exceptionalContribution: figures })).find((x) => x.cell.label.startsWith('Contribution exceptionnelle sur les bénéfices'))?.cell
    // 2 Md€ of chiffre d'affaires, IS of 30 M€ and 20 M€: 20,6 % of their average 25 M€ = 5 150 000 €
    expect(ces({ turnoverCents: 200_000_000_000, previousTurnoverCents: 150_000_000_000, corporateTaxCents: 3_000_000_000, previousCorporateTaxCents: 2_000_000_000 })).toMatchObject({ source: 'worksheet', value: { kind: 'amount', euros: 5_150_000 } })
    expect(ces({ turnoverCents: 5_000_000_000, previousTurnoverCents: 4_000_000_000, corporateTaxCents: 30_000_000, previousCorporateTaxCents: 20_000_000 })).toMatchObject({ source: 'worksheet', value: { kind: 'text', value: 'Non due' } })
    expect(ces(NO_FIGURES)).toMatchObject({ source: 'manual' })
    // Exercice closed on 31 December 2026: millésime 2027, not held
    expect(cellsOf(cover(null, { turnoverCents: 200_000_000_000, previousTurnoverCents: 150_000_000_000, corporateTaxCents: 3_000_000_000, previousCorporateTaxCents: 2_000_000_000 })).find((x) => x.cell.label.startsWith('Contribution exceptionnelle sur les bénéfices'))?.cell).toMatchObject({ source: 'manual' })
  })

  it('asks for the result when there is no worksheet', () => {
    const form = cover(null)
    expect(cellsOf(form).find((x) => x.cell.label === 'Déficit')?.cell).toMatchObject({ source: 'manual' })
    expect(form.checks[0]).toMatchObject({ ok: false })
  })
})

describe('the liasse assembled', () => {
  const forms = [capital()]
  const view = assembleLiasse({
    status: 'ready',
    regime: 'simplified',
    company: { name: 'Atelier Lumen', siren: '111111111' },
    fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: true },
    forms,
    warnings: [],
  })

  it('lists every table of the regime with where it is prepared', () => {
    expect(view.tables.map((t) => t.number)).toEqual(['2065-SD', '2033-A-SD', '2033-A-SD', '2033-B-SD', '2033-B-SD', '2033-C-SD', '2033-D-SD', '2033-E-SD', '2033-F-SD', '2033-G-SD', '2067-SD', 'DAS2', '2062', 'DECLOYER', 'CGI art. 54 bis'])
    // The relevé des frais généraux and the DAS2, filed with the 2065 when due, link to their pages
    expect(view.tables.find((t) => t.id === '2067')).toMatchObject({ status: 'page', href: '/frais-generaux' })
    expect(view.tables.find((t) => t.id === 'DAS2')).toMatchObject({ status: 'page', href: '/honoraires-das2' })
    expect(view.tables.find((t) => t.id === '2062')).toMatchObject({ status: 'page', href: '/emprunts' })
    expect(view.tables.find((t) => t.id === 'DECLOYER')).toMatchObject({ status: 'page', href: '/locaux' })
    expect(view.tables.find((t) => t.id === '54-bis')).toMatchObject({ status: 'page', href: '/impot-societes/vehicules', note: expect.stringContaining('CGI art. 54 bis') })
    expect(view.tables.find((t) => t.id === '2033-C')).toMatchObject({ status: 'page', href: '/reports/fixed-asset-movements' })
    expect(view.tables.find((t) => t.id === '2033-F')?.coverage).toMatchObject({ checksToReview: 0, required: true })
    expect(view.filing).toContain('partenaire EDI')
    const normal = assembleLiasse({ ...view, status: 'ready', regime: 'normal', forms: [], warnings: [] })
    expect(normal.tables.find((t) => t.id === '2059-A')).toMatchObject({ status: 'page' })
    expect(normal.tables.at(-1)).toMatchObject({ id: '54-bis', href: '/impot-societes/vehicules' })
  })

  it('has no tables for a company not subject to the impôt sur les sociétés', () => {
    expect(assembleLiasse({ ...view, status: 'not-subject', regime: null, forms, warnings: [] })).toMatchObject({ tables: [], forms: [], sources: [] })
  })

  it('exports one CSV row per box, with the box code, the value and its origin', () => {
    const csv = liasseCsv(view)
    expect(csv).toContain('2033-F-SD;Associés et actionnaires;Nombre total de parts ou d\'actions correspondantes (personnes morales);;902;350;Fiche Kledg;;')
    expect(csv).toContain('À remplir à la main')
    expect(liasseDocument(view).fileName).toBe('Liasse_fiscale_2026')
  })
})

describe('2065 bis-SD of a simple SASU: what the books and records give', () => {
  const base = {
    regime: 'simplified' as const,
    company: { ...COMPANY, legalType: 'SASU', email: 'contact@lumen.test', activityCode: '6201Z' },
    fiscalYear: { startDate: '2026-01-01', endDate: '2026-12-31' },
    corporateTax: { taxResultCents: 3_000_000, turnoverCents: 12_000_000, capitalPaidUp: true, naturalPersons75: true, reliable: true },
    why: '',
    salariesCents: 0,
    exceptionalContribution: { turnoverCents: 12_000_000, previousTurnoverCents: 10_000_000, corporateTaxCents: 450_000, previousCorporateTaxCents: 300_000 },
  }
  const byLabel = (form: ReturnType<typeof buildCoverForm>, label: string) => cellsOf(form).find((x) => x.cell.label === label)?.cell

  it('fills cadre G with the dividends paid (form2065BisBoxes lines a, i, j), the sums lent to the associé (455, line d) and the total', () => {
    const form = buildCoverForm({ ...base, distributions: { grossCents: 2_000_000, eligibleCents: 2_000_000 }, partnerLoansCents: 150_000, rentalIncomeCents: null })
    expect(byLabel(form, 'Montant global brut des distributions')).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 20_000 } })
    expect(byLabel(form, "Revenus distribués éligibles à l'abattement de 40 %")).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 20_000 } })
    expect(byLabel(form, "Revenus distribués non éligibles à l'abattement de 40\u202f%")).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 0 } })
    expect(byLabel(form, 'Prêts, avances ou acomptes consentis aux associés')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 1_500 } })
    // Total (a à h): the dividends (a) and the sums lent (d)
    expect(byLabel(form, 'Montant des revenus répartis, total (a à h)')).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 21_500 } })
    expect(byLabel(form, 'Recettes nettes soumises à la contribution de 2,5 %') ?? byLabel(form, 'Recettes nettes soumises à la contribution de 2,5 %')).toMatchObject({ source: 'manual' })
  })

  it('fills cadre G with a dividend whose cents are lost in floating point (10000.03 * 100 is not whole)', () => {
    const form = buildCoverForm({ ...base, distributions: { grossCents: 1_000_003, eligibleCents: 1_000_003 }, partnerLoansCents: 0, rentalIncomeCents: null })
    expect(byLabel(form, 'Montant global brut des distributions')).toMatchObject({ value: { kind: 'amount', euros: 10_000 } })
  })

  it('leaves the gross distributions to fill when no payment is recorded, and a credit balance of 455 lends nothing', () => {
    const form = buildCoverForm({ ...base, distributions: null, partnerLoansCents: -500_000, rentalIncomeCents: 1_000_000 })
    expect(byLabel(form, 'Montant global brut des distributions')).toMatchObject({ source: 'manual', value: null })
    expect(byLabel(form, 'Montant des revenus répartis, total (a à h)')).toMatchObject({ source: 'manual', value: null })
    expect(byLabel(form, 'Prêts, avances ou acomptes consentis aux associés')).toMatchObject({ value: { kind: 'amount', euros: 0 } })
    expect(cellsOf(form).find((x) => x.cell.label.startsWith('Recettes nettes'))?.cell).toMatchObject({ source: 'worksheet', value: { kind: 'amount', euros: 10_000 } })
  })
})
