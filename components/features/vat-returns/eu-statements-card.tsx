'use client'

import * as React from 'react'
import { ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, formatDisplayDate } from '@/components/shared'
import { euros, useJson } from '@/components/features/year-end/shared'
import { plural } from '@/lib/utils/plural'
import { formatCentsFr } from '@/lib/utils/money'
import type { EuStatementsView } from '@/lib/vat-returns/eu-statements.service'

const TITLES = {
  goods: 'État récapitulatif des livraisons intracommunautaires de biens',
  services: 'Déclaration européenne de services',
} as const

/** "2026-03" shifted by `by` months. */
function shiftMonth(month: string, by: number): string {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}

const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * The états récapitulatifs of a month (CGI art. 289 B), per customer and VAT
 * number, from the sales invoices (lib/vat-returns/eu-statements.ts): shown
 * only to a company that sells at 0 % to customers of other member states.
 * Kledg lists them; the user files them on the customs online service.
 */
export function EuStatementsCard({ companyId }: { companyId: string }) {
  const [month, setMonth] = React.useState<string | null>(null)
  const base = `/api/companies/${encodeURIComponent(companyId)}/vat-returns/eu-statements`
  const { data, error } = useJson<EuStatementsView>(month ? `${base}?month=${month}` : base, 'Les états récapitulatifs ne se sont pas chargés.')
  if (error || !data?.hasEuSales) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>États récapitulatifs européens, {monthLabel(data.month)}</h2>
        </CardTitle>
        <CardDescription>
          Livraisons de biens exonérées et services dont le client acquitte la TVA dans un autre État membre, déclarés client par client avec leur numéro de TVA, sur le service en ligne de la douane. Kledg les liste depuis les factures de vente validées&nbsp;; le dépôt vous revient.
          {data.fines
            ? ` Un état déposé en retard coûte ${formatCentsFr(data.fines.lateCents)}, chaque omission ou inexactitude ${formatCentsFr(data.fines.perOmissionCents)}, au plus ${formatCentsFr(data.fines.omissionsCapCents)} (${data.fines.sources.map((s) => s.label).join(', ')}).`
            : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setMonth(shiftMonth(data.month, -1))}>
            <ChevronLeft aria-hidden />
            Mois précédent
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMonth(shiftMonth(data.month, 1))}>
            Mois suivant
            <ChevronRight aria-hidden />
          </Button>
        </div>
        {data.statements.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune opération à déclarer pour ce mois.</p>
        ) : (
          data.statements.map((statement) => (
            <div key={statement.statement} className="space-y-2">
              <h3 className="text-sm font-medium">{TITLES[statement.statement]}</h3>
              <p className="text-muted-foreground text-sm">
                {statement.dueDate ? `À déposer au plus tard le ${formatDisplayDate(statement.dueDate)}.` : 'Date de dépôt non connue de Kledg pour ce mois.'}
                {statement.paperAllowed ? ' Dépôt sur papier admis.' : ''}
                {statement.keepDocumentsUntil ? ` Documents à conserver jusqu’au ${formatDisplayDate(statement.keepDocumentsUntil)}.` : ''}
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numéro de TVA</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead>Factures</TableHead>
                    <TableHead className="text-right">Montant</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {statement.customers.map((customer) => (
                    <TableRow key={customer.vatNumber}>
                      <TableCell className="font-mono">{customer.vatNumber}</TableCell>
                      <TableCell>{customer.name}</TableCell>
                      <TableCell>{customer.invoices.join(', ')}</TableCell>
                      <TableCell className="text-right">
                        <Amount value={euros(customer.amountCents)} />
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell colSpan={3} className="font-medium">
                      Total
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      <Amount value={euros(statement.totalCents)} />
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          ))
        )}
        {data.issues.length > 0 ? (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>{plural(data.issues.length, 'facture', 'factures')} à vérifier</AlertTitle>
            <AlertDescription>
              {data.issues
                .map((i) => `${i.number ?? 'sans numéro'} (${i.customer}, ${i.reason === 'goods-without-vat-number' ? 'biens sans TVA vendus à un client sans numéro de TVA : pas de livraison intracommunautaire exonérée sans ce numéro' : 'règle non connue de Kledg à cette date'})`)
                .join(', ')}
              .
            </AlertDescription>
          </Alert>
        ) : null}
        {data.waiting.length > 0 ? (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>{plural(data.waiting.length, 'facture', 'factures')} pas encore comptée{data.waiting.length > 1 ? 's' : ''}</AlertTitle>
            <AlertDescription>
              {data.waiting.map((w) => `${w.number ?? 'sans numéro'} (${w.reason === 'draft' ? 'écriture en brouillon' : 'non comptabilisée'})`).join(', ')}. Validez leur écriture pour les déclarer.
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
