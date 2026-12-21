/**
 * The real-estate taxes of the year on the Locaux page (lib/premises/rules.ts
 * realEstateYear): TASCOM, tax on commercial wastelands and taxe
 * d'aménagement, each shown only when the law makes it due; nothing for a
 * company with none. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'

import { RealEstateCard } from '../real-estate-card'
import type { RealEstateYear } from '@/lib/premises/rules'

const empty: RealEstateYear = {
  year: 2027,
  propertyTax: [],
  housingTax: [],
  vacancyTax: [],
  occupancy: null,
  changes: [],
  idfOfficeTax: [],
  tax3Percent: null,
  tascom: [],
  wastelandTax: [],
  developmentTax: [],
  deadlines: [],
  penalties: [],
  notices: [],
  sources: [],
} as unknown as RealEstateYear

describe('RealEstateCard', () => {
  it('shows nothing without a tax due', () => {
    const { container } = render(<RealEstateCard view={empty} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the TASCOM, the tax on commercial wastelands and the taxe d’aménagement with their deadlines', () => {
    render(
      <RealEstateCard
        view={{
          ...empty,
          tascom: [{ premisesId: 's', label: 'Magasin', salesAreaM2: 1000, turnoverCents: 300_000_000, turnoverFromBooks: true, ratePerM2: 5.74, taxCents: 574_000, additionalCents: 0, instalmentCents: 0, deadline: '2027-06-14' }],
          wastelandTax: [{ premisesId: 'o', label: 'Boutique fermée', yearsWithoutActivity: 2, taxYearRank: 1, ratePercent: 10, taxCents: 100_000, payment: null }],
          developmentTax: [{ premisesId: 'o', premisesLabel: 'Entrepôt', index: 0, label: 'Extension', areaM2: 200, valuePerM2Cents: 93_000, reducedValuePerM2Cents: 46_500, baseCents: 9_300_000, ratesWithinBounds: false, communalRateBp: 500, communalRateByDefault: false, communalMinRateBp: 100, communalMaxRateBp: 500, departmentalMaxRateBp: 250, regionalMaxRateBp: 100, communalTaxCents: 465_000, departmentalTaxCents: 232_500, regionTaxCents: 0, taxCents: 697_500, archaeologyTaxCents: 37_200, exigibleOn: '2026-11-15', declarationDeadline: '2027-02-13', instalmentDeclarationDeadline: null, declaredOn: null }],
        } as unknown as RealEstateYear}
      />,
    )
    expect(screen.getByText(/Taxe sur les surfaces commerciales \(TASCOM\), Magasin/)).toBeInTheDocument()
    expect(screen.getByText(/ventes de marchandises comptabilisées l’année précédente, à confirmer/)).toBeInTheDocument()
    expect(screen.getByText(/Taxe sur les friches commerciales, Boutique fermée/)).toBeInTheDocument()
    expect(screen.getByText(/Taxe d’aménagement, Extension \(Entrepôt\)/)).toBeInTheDocument()
    expect(screen.getByText(/soit une taxe de 6.975.€ \(part communale 4.650.€ au taux de 5.%, départementale 2.325.€\)/)).toBeInTheDocument()
    expect(screen.getByText(/Limites légales des taux.: communal de 1.% à 5.%, départemental au plus 2,5.%/)).toBeInTheDocument()
    expect(screen.getByText('Taux hors des limites légales')).toBeInTheDocument()
    expect(screen.getByText(/taxe d’archéologie préventive/)).toBeInTheDocument()
  })
})
