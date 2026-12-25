'use client'

import * as React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, formatDisplayDate } from '@/components/shared'
import { euros, useJson } from '@/components/features/year-end/shared'
import { formatCentsFr } from '@/lib/utils/money'
import type { EuVatRefundView } from '@/lib/vat-returns/eu-vat-refund.service'

/**
 * The refund claim of the VAT paid in other member states for a calendar
 * year (CGI art. 289 D), one claim per state of refund, from the purchases
 * flagged with that state's VAT (lib/invoices/foreign-vat.ts) and the rules
 * of Cgi_289_d.demande, Cgian2_242_0_r.demande, Cgian2_242_0_t.periode of @kledg/law. Shown once a purchase is flagged.
 * Kledg lists; the user files on the portal of impots.gouv.fr.
 */
export function EuVatRefundCard({ companyId }: { companyId: string }) {
  const [year, setYear] = React.useState<number | null>(null)
  const base = `/api/companies/${encodeURIComponent(companyId)}/vat-returns/eu-vat-refund`
  const { data, error } = useJson<EuVatRefundView>(year ? `${base}?year=${year}` : base, 'La demande de remboursement de TVA étrangère ne s’est pas chargée.')
  if (error || !data?.hasForeignVat) return null
  const claim = data.claim
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Remboursement de la TVA payée dans d’autres États membres, {data.year}</h2>
        </CardTitle>
        <CardDescription>
          La TVA d’un autre État membre ne se déduit pas sur la déclaration française&nbsp;: Kledg la comptabilise au compte {data.account.number} « {data.account.label} » et la liste ici par État de remboursement. La demande se dépose sur le portail de l’espace professionnel d’impots.gouv.fr&nbsp;; le dépôt vous revient.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setYear(data.year - 1)}>
            <ChevronLeft aria-hidden />
            Année précédente
          </Button>
          <Button size="sm" variant="outline" onClick={() => setYear(data.year + 1)}>
            Année suivante
            <ChevronRight aria-hidden />
          </Button>
        </div>
        {claim === null ? (
          <p className="text-muted-foreground text-sm">Kledg ne connaît pas les règles de la demande de remboursement pour {data.year}.</p>
        ) : !claim.canClaim ? (
          <p className="text-muted-foreground text-sm">Une société qui n’est pas établie en France ne dépose pas sa demande sur le portail français ({claim.sources.map((s) => s.label).join(', ')}).</p>
        ) : claim.countries.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune facture d’achat comptabilisée ne porte la TVA d’un autre État membre en {data.year}.</p>
        ) : (
          <>
            <p className="text-sm">
              À déposer au plus tard le {formatDisplayDate(claim.lastDay)}, une demande par État ({claim.sources.map((s) => s.label).join(', ')}).
            </p>
            {claim.countries.map((country) => (
              <div key={country.country} className="space-y-2">
                <h3 className="text-sm font-medium">
                  {country.country} : {formatCentsFr(country.vatCents)} de TVA
                </h3>
                {!country.minimumReached ? (
                  <p className="text-muted-foreground text-sm" role="status">
                    Sous le minimum d’une demande annuelle ({formatCentsFr(country.minimumCents)})&nbsp;: pas de demande pour cet État.
                  </p>
                ) : null}
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Facture</TableHead>
                      <TableHead>Fournisseur</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Base</TableHead>
                      <TableHead className="text-right">TVA</TableHead>
                      <TableHead>Copie à joindre</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {country.invoices.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell>
                          {invoice.number}
                          {invoice.creditNote ? ' (avoir)' : ''}
                        </TableCell>
                        <TableCell>{invoice.supplier}</TableCell>
                        <TableCell>{formatDisplayDate(invoice.day)}</TableCell>
                        <TableCell className="text-right">
                          <Amount value={euros(invoice.baseCents)} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Amount value={euros(invoice.creditNote ? -invoice.vatCents : invoice.vatCents)} />
                        </TableCell>
                        <TableCell>{invoice.copyRequired === null ? '' : invoice.copyRequired ? 'Oui' : 'Non'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </>
        )}
      </CardContent>
    </Card>
  )
}
