'use client'

import { Info, TriangleAlert } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateDisplay, StatusBadge } from '@/components/shared'
import type { RealEstateYear, RollPayment } from '@/lib/premises/rules'
import { formatEuros } from '@/lib/utils/law-format'

/** A rate in basis points (450) as French percent (4,5 %). */
const ratePercent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR')}\u00a0%`

const IDF_LABELS = { offices: 'bureaux', shops: 'locaux commerciaux', storage: 'locaux de stockage', parking: 'surfaces de stationnement' } as const
const EXEMPTIONS: Record<string, string> = {
  none: 'aucune exonération',
  minorRealEstateAssets: 'exonérée : ses immeubles hors ceux de sa propre activité font moins de la moitié de ses actifs en France',
  smallShare: 'exonérée : sa part des immeubles est faible',
  annualReturn: 'exonérée par la déclaration annuelle 2746',
  commitment: 'exonérée par l’engagement de communiquer ses associés',
  prorata: 'exonérée à proportion des associés déclarés',
  sovereign: 'exonérée (État ou organisation internationale)',
  listed: 'exonérée (société cotée)',
  pensionOrPublicInterest: 'exonérée (retraite ou intérêt général)',
  realEstateFund: 'exonérée (placement immobilier)',
}

function Payment({ payment }: { payment: RollPayment | null }) {
  if (!payment) return null
  return (
    <>
      {' '}
      {payment.amountCents !== null ? `Avis de ${formatEuros(payment.amountCents)}, à` : 'À'} payer au plus tard le <DateDisplay value={payment.lastDayWithoutSurcharge} />
      {payment.estimated ? ' (date estimée en attendant l’avis)' : ''}
      {payment.paidOn ? (
        <>
          , payé le <DateDisplay value={payment.paidOn} />
        </>
      ) : null}
      {payment.surchargeCents > 0 ? `. Majoration de ${payment.ratePercent} % : ${formatEuros(payment.surchargeCents)}` : ''}.
    </>
  )
}

/**
 * The real-estate taxes of the year (lib/premises/rules.ts realEstateYear):
 * taxe foncière, taxe d'habitation of a secondary residence, tax on vacant
 * dwellings, occupation of the dwellings, works, tax on offices in
 * Île-de-France, taxe de 3 %, TASCOM, tax on commercial wastelands,
 * taxe d'aménagement; the fines that apply and what Kledg cannot
 * compute for the year. Nothing shows when the company owns nothing and
 * has no furnished dwelling.
 */
export function RealEstateCard({ view }: { view: RealEstateYear }) {
  const empty = view.propertyTax.length + view.housingTax.length + view.vacancyTax.length + view.changes.length + view.idfOfficeTax.length + view.tascom.length + view.wastelandTax.length + view.developmentTax.length === 0 && !view.occupancy && !view.tax3Percent && view.notices.length === 0
  if (empty) return null
  const t3 = view.tax3Percent
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Impôts immobiliers {view.year}</h2>
        </CardTitle>
        <CardDescription>D’après les locaux enregistrés et les avis saisis. Kledg prépare&nbsp;; il ne déclare ni ne paie.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {view.penalties.length > 0 ? (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden />
            <AlertTitle>Amendes et majorations</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-5">
                {view.penalties.map((p) => (
                  <li key={p.title}>{p.message}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}
        {view.notices.length > 0 ? (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>Ce que Kledg ne calcule pas</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-5">
                {view.notices.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}
        <ul className="space-y-2">
          {view.propertyTax.map((l) => (
            <li key={`tf-${l.premisesId}`}>
              <span className="font-medium">Taxe foncière, {l.label}</span>&nbsp;: due par la société{l.forItsShare ? ' pour sa part' : ''}, au compte {l.chargeAccount.number} par le crédit du {l.creditAccount.number}.
              <Payment payment={l.payment} />
            </li>
          ))}
          {view.housingTax.map((l) => (
            <li key={`th-${l.premisesId}`}>
              <span className="font-medium">Taxe d’habitation (résidence secondaire), {l.label}</span>&nbsp;: dans le champ au 1er janvier.
              <Payment payment={l.payment} />
            </li>
          ))}
          {view.vacancyTax.map((l) => (
            <li key={`tlv-${l.premisesId}`}>
              <span className="font-medium">Taxe sur les logements vacants, {l.label}</span>&nbsp;: {l.ratePercent} % de la valeur locative{l.taxCents !== null ? `, soit ${formatEuros(l.taxCents)}` : ''}.
              <Payment payment={l.payment} />
            </li>
          ))}
          {view.occupancy ? (
            <li>
              <span className="font-medium">Déclaration d’occupation des logements</span>&nbsp;: à faire au plus tard le <DateDisplay value={view.occupancy.dueDate} /> dans Gérer mes biens immobiliers, pour {view.occupancy.premises.map((p) => (p.declaredOn ? `${p.label} (déclaré)` : p.label)).join(', ')}.
              {view.occupancy.fineCents > 0 ? <StatusBadge tone="danger">Amende {formatEuros(view.occupancy.fineCents)}</StatusBadge> : null}
            </li>
          ) : null}
          {view.changes.map((c) => (
            <li key={`ch-${c.premisesId}-${c.index}`}>
              <span className="font-medium">
                {c.change.label} ({c.premisesLabel})
              </span>
              &nbsp;: achevés le <DateDisplay value={c.change.completedOn} />, à déclarer au plus tard le <DateDisplay value={c.dueDate} />
              {c.change.filedOn ? (
                <>
                  , déclarés le <DateDisplay value={c.change.filedOn} />
                </>
              ) : null}
              .{c.fineCents > 0 ? <StatusBadge tone="danger">Amende {formatEuros(c.fineCents)}</StatusBadge> : null}
            </li>
          ))}
          {view.idfOfficeTax.map((l) => (
            <li key={`idf-${l.premisesId}-${l.category}`}>
              <span className="font-medium">
                Taxe sur les bureaux en Île-de-France, {l.label}, {IDF_LABELS[l.category]} {l.surfaceSquareMeters} m²
              </span>
              &nbsp;:{' '}
              {l.exempt
                ? `exonérés (moins de ${l.exemptBelowSquareMeters} m²).`
                : l.taxCents !== null && l.rateCents !== null
                  ? `${formatEuros(l.rateCents)} par m² (circonscription ${l.tariffDistrict}), soit ${formatEuros(l.taxCents)}, non déductible ; déclaration 6705-B et paiement au plus tard le `
                  : 'imposables, tarifs de l’année non fixés par le texte ; déclaration 6705-B et paiement au plus tard le '}
              {l.exempt ? null : <DateDisplay value={l.returnDueDate} />}
            </li>
          ))}
          {view.tascom.map((l) => (
            <li key={`tascom-${l.premisesId}`}>
              <span className="font-medium">Taxe sur les surfaces commerciales (TASCOM), {l.label}</span>&nbsp;: {l.salesAreaM2} m² de surface de vente, chiffre d’affaires de {formatEuros(l.turnoverCents)}
              {l.turnoverFromBooks ? ' (ventes de marchandises comptabilisées l’année précédente, à confirmer)' : ''}, {l.ratePerM2.toLocaleString('fr-FR')}&nbsp;€ par m², soit {formatEuros(l.taxCents)}
              {l.additionalCents > 0 ? ` dont ${formatEuros(l.additionalCents)} de majoration` : ''}
              {l.instalmentCents > 0 ? ` et un acompte de ${formatEuros(l.instalmentCents)} sur l’année suivante` : ''} ; déclaration 3350-SD et paiement au plus tard le <DateDisplay value={l.deadline} />.
            </li>
          ))}
          {view.wastelandTax.map((l) => (
            <li key={`friches-${l.premisesId}`}>
              <span className="font-medium">Taxe sur les friches commerciales, {l.label}</span>&nbsp;: sans activité depuis {l.yearsWithoutActivity} ans, {l.taxYearRank}
              {l.taxYearRank === 1 ? 're' : 'e'} année d’imposition, {l.ratePercent} % de la valeur locative{l.taxCents !== null ? `, soit ${formatEuros(l.taxCents)}` : ''}.
              <Payment payment={l.payment} />
            </li>
          ))}
          {view.developmentTax.map((l) => (
            <li key={`ta-${l.premisesId}-${l.index}`}>
              <span className="font-medium">
                Taxe d’aménagement, {l.label} ({l.premisesLabel})
              </span>
              &nbsp;: {l.areaM2} m² à {formatEuros(l.valuePerM2Cents)} par m²{l.reducedValuePerM2Cents !== l.valuePerM2Cents ? ` (${formatEuros(l.reducedValuePerM2Cents)} pour les surfaces à valeur réduite)` : ''}, base de {formatEuros(l.baseCents)}, soit une taxe de {formatEuros(l.taxCents)} (part communale {formatEuros(l.communalTaxCents)} au taux de {ratePercent(l.communalRateBp)}{l.communalRateByDefault ? ', faute de délibération' : ''}, départementale {formatEuros(l.departmentalTaxCents)}{l.regionTaxCents > 0 ? `, régionale ${formatEuros(l.regionTaxCents)}` : ''})
              {l.archaeologyTaxCents > 0 ? ` ; taxe d’archéologie préventive ${formatEuros(l.archaeologyTaxCents)}` : ''}. Exigible le <DateDisplay value={l.exigibleOn} />, éléments à déclarer au plus tard le <DateDisplay value={l.declarationDeadline} />
              {l.declaredOn ? (
                <>
                  , déclarés le <DateDisplay value={l.declaredOn} />
                </>
              ) : null}
              .{l.ratesWithinBounds ? '' : <StatusBadge tone="warning">Taux hors des limites légales</StatusBadge>}
              <span className="block text-muted-foreground">
                Limites légales des taux&nbsp;: communal de {ratePercent(l.communalMinRateBp)} à {ratePercent(l.communalMaxRateBp)}, départemental au plus {ratePercent(l.departmentalMaxRateBp)}
                {l.regionTaxCents > 0 ? `, régional au plus ${ratePercent(l.regionalMaxRateBp)}` : ''}.
              </span>
            </li>
          ))}
          {t3 ? (
            <li>
              <span className="font-medium">Taxe de 3 % (déclaration 2746)</span>&nbsp;: valeur vénale des immeubles {formatEuros(t3.marketValueCents)}, dont {formatEuros(t3.realEstateAssetsCents)} hors de la propre activité
              {t3.totalAssetsCents !== null ? ` ; actif du dernier bilan ${formatEuros(t3.totalAssetsCents)}` : ''}. {EXEMPTIONS[t3.exemption] ?? t3.exemption}.
              {t3.liable ? ` Sans déclaration 2746, taxe de ${formatEuros(t3.taxCents)}, non déductible${t3.exemptWithAnnualReturn ? ' ; la déposer chaque année avec les associés de plus de 1 % l’exonère' : ''}.` : ''}
              {t3.liable || t3.returnDue ? (
                <>
                  {' '}
                  Au plus tard le <DateDisplay value={t3.returnDueDate} />.
                </>
              ) : null}
            </li>
          ) : null}
        </ul>
      </CardContent>
    </Card>
  )
}
