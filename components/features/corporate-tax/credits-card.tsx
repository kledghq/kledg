'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount } from '@/components/shared'
import type { CorporateTaxView } from '@/lib/corporate-tax/load-corporate-tax.service'
import { formHeading } from '@/lib/forms/millesime'

type Category = keyof NonNullable<CorporateTaxView['form2069Rci']>['totals']

const CATEGORY_LABELS: Record<Category, string> = {
  nonReportableNonRefundable: 'Ni reportables ni restituables',
  reportable: 'Reportables',
  reportableNonRefundable: 'Reportables non restituables',
  nonReportableRefundable: 'Non reportables restituables',
}

/**
 * Form 2069-RCI-SD of the reductions and credits the worksheet holds
 * (lib/corporate-tax/form-2069-rci.ts, @kledg/law `form2069RciLines`): each
 * line in whole euros with its cadre and category, the totals, annexe III.
 */
export function CreditsCard({ view }: { view: CorporateTaxView }) {
  const form = view.form2069Rci
  if (!form) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Réductions et crédits d’impôt ({formHeading('2069-RCI-SD', form, 'formulaire')})</h2>
        </CardTitle>
        <CardDescription>
          À joindre à la déclaration de résultat et à déposer en ligne. Les crédits restituables viennent en moins de l’impôt sur le relevé de solde (2572-SD, partie II-C), la réduction mécénat dans la partie II-B.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ligne</TableHead>
              <TableHead>Cadre</TableHead>
              <TableHead>Catégorie</TableHead>
              <TableHead numeric>Montant</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {form.rows.map((row) => (
              <TableRow key={row.line}>
                <TableCell className="whitespace-normal">
                  {row.label}
                  {row.specialReturn ? <span className="text-muted-foreground text-xs"> (déclaration spéciale)</span> : null}
                </TableCell>
                <TableCell>{row.frame}</TableCell>
                <TableCell className="whitespace-normal">{CATEGORY_LABELS[row.category]}</TableCell>
                <TableCell numeric>
                  <Amount value={row.amount} />
                </TableCell>
              </TableRow>
            ))}
            <TableRow className="font-medium">
              <TableCell colSpan={3}>Total</TableCell>
              <TableCell numeric>
                <Amount value={form.total} />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
        {view.overseasCredits.length > 0 ? (
          <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
            {view.overseasCredits.map((c) => (
              <li key={c.label}>
                {c.label}&nbsp;: base de <Amount value={c.baseCents / 100} />, taux de {String(c.ratePercent).replace('.', ',')}&nbsp;% (CGI, art. 244 quater W).
              </li>
            ))}
          </ul>
        ) : null}
        {form.annexRequired ? <p className="text-sm">Les dons dépassent le seuil de l’annexe III&nbsp;: joignez-la (bénéficiaires, montants, dates et contreparties), Kledg ne la remplit pas.</p> : null}
      </CardContent>
    </Card>
  )
}
