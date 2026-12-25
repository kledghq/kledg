'use client'

/**
 * The documents that go with the VAT return worksheet (lib/vat-returns/annexes.ts):
 * the annex 3310-A (or lines 70B and 70C of the CA12) from the vehicle
 * register, the refund request 3519 of a CA3 with a credit, the avis
 * d'acompte 3514 of each instalment a CA12 announces. Figures only: the
 * user files them on impots.gouv.fr.
 */

import Link from 'next/link'
import { FileText } from 'lucide-react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Amount, StatusBadge } from '@/components/shared'
import type { Instalment3514Worksheet, Refund3519Worksheet, TaxesAssimileesAnnex } from '@/lib/vat-returns/annexes'
import type { TextSource } from '@/lib/law/text-source'

function Sources({ sources }: { sources: TextSource[] }) {
  return (
    <ul className="text-muted-foreground space-y-1 text-xs">
      {sources.map((source) => (
        <li key={`${source.label}-${source.url}`}>
          <a href={source.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
            <FileText aria-hidden className="size-3" />
            {source.label}
          </a>
        </li>
      ))}
    </ul>
  )
}

function Row({ label, hint, children }: { label: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <dt className="text-sm">
        {label}
        {hint ? <span className="text-muted-foreground block text-xs">{hint}</span> : null}
      </dt>
      <dd className="num shrink-0 text-sm">{children}</dd>
    </div>
  )
}

export function VehicleTaxAnnexCard({ companyId, annex }: { companyId: string; annex: TaxesAssimileesAnnex }) {
  const ca3 = annex.form === '3310-A'
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            {ca3 ? 'Annexe 3310-A' : 'Taxes assimilées de la CA12'}&nbsp;: {annex.subject}
          </h2>
        </CardTitle>
        <CardDescription>
          {annex.year !== null ? (
            <>
              {ca3
                ? `Les taxes sur les véhicules d’une année civile se déclarent et se paient en janvier de l’année suivante, sur l’annexe 3310-A de la déclaration de décembre ou du 4e trimestre. Le total va ligne ${annex.carriedTo}.`
                : `Au régime simplifié, les taxes sur les véhicules se déclarent sur la CA12 de l’exercice, lignes 70B et 70C, comptées ligne ${annex.carriedTo}.`}{' '}
              <Link href={`/${companyId}/impot-societes/vehicules`} className="text-link underline-offset-4 hover:underline">
                Voir le registre des véhicules
              </Link>{' '}
            </>
          ) : null}
          {annex.printedAdvertisingYear !== null ? (
            <>
              {ca3
                ? `La taxe sur les imprimés publicitaires des dépenses ${annex.printedAdvertisingYear} se déclare sur l’annexe de la déclaration de mars ou du 1er trimestre ${annex.printedAdvertisingYear + 1}, déposée en avril, ligne 47. Le total va ligne ${annex.carriedTo}.`
                : `Au régime simplifié, la taxe sur les imprimés publicitaires des dépenses ${annex.printedAdvertisingYear} se déclare sur la CA12 de l’exercice qui comprend le 31 décembre ${annex.printedAdvertisingYear}, comptée ligne ${annex.carriedTo}.`}{' '}
              <Link href={`/${companyId}/taxes-diverses?year=${annex.printedAdvertisingYear + 1}`} className="text-link underline-offset-4 hover:underline">
                Voir les taxes diverses
              </Link>
            </>
          ) : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="divide-y">
          {annex.lines.map((line) => (
            <Row
              key={line.line}
              label={
                <>
                  <span className="font-mono text-xs">{line.line}</span> {line.label}
                  {line.box ? <span className="text-muted-foreground font-mono text-xs"> (case {line.box})</span> : null}
                </>
              }
              hint={line.hint}
            >
              <Amount value={line.amount} decimals={0} />
            </Row>
          ))}
        </dl>
        {annex.notComputed.length > 0 ? <p className="text-sm">Véhicules sans tarif connu, non comptés&nbsp;: {annex.notComputed.join(', ')}.</p> : null}
        <Sources sources={annex.sources} />
      </CardContent>
    </Card>
  )
}

export function Refund3519Card({ refund }: { refund: Refund3519Worksheet }) {
  const { lines } = refund
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Demande de remboursement de crédit de TVA (3519)</h2>
        </CardTitle>
        <CardDescription>
          {refund.simulated
            ? `Aucun remboursement enregistré avec le dépôt : Kledg simule une demande portant sur tout le crédit de la ligne ${lines.credit}. Le crédit non demandé se reporte ligne ${lines.nextReturn} de la déclaration suivante.`
            : `Le remboursement enregistré avec le dépôt, porté ligne ${lines.request}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="divide-y">
          <Row label={`Crédit de TVA (ligne ${lines.credit})`}>
            <Amount value={refund.creditEuros} decimals={0} />
          </Row>
          <Row label={`Remboursement demandé, case R (ligne ${lines.request})`} hint={`Plafonné au crédit de la ligne ${lines.credit}.`}>
            <Amount value={refund.boxR} decimals={0} />
          </Row>
          <Row label="Minimum d’une demande" hint={refund.filing === 'yearEnd' ? 'Demande de décembre ou du 4e trimestre.' : 'Demande en cours d’année.'}>
            <Amount value={refund.thresholdEuros} decimals={0} />
          </Row>
          <Row label={`Crédit reporté après la demande (ligne ${lines.carried})`}>
            <Amount value={refund.carriedForwardEuros} decimals={0} />
          </Row>
        </dl>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge tone={refund.admissible ? 'success' : 'warning'}>{refund.admissible ? 'Demande recevable' : 'Sous le minimum'}</StatusBadge>
          {refund.admissible ? null : `La demande n’atteint pas ${refund.thresholdEuros} € : le crédit se reporte.`}
          {refund.notarisedMandateRequired ? ' Au-delà de 5 300 €, le mandat d’un représentant doit être un acte authentique.' : ''}
        </p>
        <p className="text-muted-foreground text-sm">{refund.timing}</p>
        <Sources sources={refund.sources} />
      </CardContent>
    </Card>
  )
}

export function Instalment3514List({ notices }: { notices: Instalment3514Worksheet[] }) {
  if (notices.length === 0) return null
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Avis d’acompte 3514</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        {notices.map((notice) => (
          <dl key={notice.month} className="divide-y rounded-md border px-3" aria-label={`Acompte de ${notice.monthName}`}>
            <Row
              label={`Acompte de ${notice.monthName} (${notice.percent}\u00a0%), ligne 01`}
              hint={
                notice.reducedEuros === null
                  ? `${notice.percent}\u00a0% de la ligne 57 de la CA12 (${notice.previousYearVatEuros}\u00a0€).`
                  : `Acompte réduit saisi, au lieu de ${notice.dueEuros}\u00a0€ (${notice.percent}\u00a0% de la ligne 57 de la CA12).`
              }
            >
              <Amount value={notice.line01} decimals={0} />
            </Row>
            <Row label="Crédit à imputer, ligne 02" hint="Crédit de la ligne 52 de la CA12 (imprimé 3516) pour le premier acompte, excédent de l’acompte précédent pour le suivant.">
              <Amount value={notice.line02} decimals={0} />
            </Row>
            <Row label="Montant à payer, ligne 03">
              <Amount value={notice.line03} decimals={0} />
            </Row>
            <Row label="Majoration en cas de retard" hint="Sur le montant à payer (CGI, art. 1731).">
              <Amount value={notice.latePenalty} decimals={0} />
            </Row>
            {notice.reducedEuros !== null ? (
              <Row label="Majoration si la réduction est injustifiée" hint="Sur la part non versée, si la TVA de l’année contredit la réduction (CGI, art. 1731), plus l’intérêt de retard.">
                <Amount value={notice.reductionSurchargeEuros} decimals={0} />
              </Row>
            ) : null}
            {notice.suspension ? (
              <Row
                label={`Suspension, ligne 04 : ${notice.suspension.line04 ? 'case à cocher' : 'case non cochée'}`}
                hint={`TVA estimée de l’année (${notice.suspension.estimatedYearVatEuros} €) moins les acomptes déjà versés (${notice.suspension.instalmentsPaidEuros} €, ${notice.suspension.paidFrom === 'books' ? 'compte 44581' : 'avis précédents'}) : reste à verser.`}
              >
                <Amount value={notice.suspension.remainingVatEuros} decimals={0} />
              </Row>
            ) : null}
          </dl>
        ))}
      </div>
      <Sources sources={notices[0].sources} />
    </div>
  )
}
