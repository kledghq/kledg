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
        {view.familyCredit ? (
          <p className="text-muted-foreground text-sm">
            Crédit d’impôt famille (CGI, art. 244 quater F)&nbsp;: {view.familyCredit.childcareRatePercent}&nbsp;% des dépenses de garde, {view.familyCredit.personalServicesRatePercent}&nbsp;% des aides aux services à la personne et {view.familyCredit.trainingAndLeaveRatePercent}&nbsp;% des dépenses de formation et de congés, subventions déduites (<Amount value={view.familyCredit.grantsCents / 100} />), soit <Amount value={view.familyCredit.creditBeforeCeilingCents / 100} />
            {view.familyCredit.creditCents < view.familyCredit.creditBeforeCeilingCents ? <>, ramené au plafond de <Amount value={view.familyCredit.ceilingCents / 100} /></> : null}. Il se déclare sur le formulaire 2069-FA-SD, que Kledg ne remplit pas.
          </p>
        ) : null}
        {form.annexRequired ? <p className="text-sm">Les dons dépassent le seuil de l’annexe III&nbsp;: joignez-la (bénéficiaires, montants, dates et contreparties), Kledg ne la remplit pas.</p> : null}
      </CardContent>
    </Card>
  )
}

/**
 * Form 2069-A-SD of the research and innovation expenses typed
 * (lib/corporate-tax/form-2069a.ts, @kledg/law `form2069ALines`): the lines
 * Kledg fills from the worksheet and those the form computes, in whole euros.
 */
export function ResearchFormCard({ view }: { view: CorporateTaxView }) {
  const form = view.form2069A
  if (!form) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Crédit d’impôt recherche et innovation ({formHeading('2069-A-SD', form, 'formulaire')})</h2>
        </CardTitle>
        <CardDescription>
          Les lignes que Kledg remplit avec les dépenses saisies et celles que le formulaire calcule. À télédéclarer avec la déclaration de résultat. La première page, le cadre III B au-delà de 100 millions d’euros et les cadres VI à VIII restent à remplir.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ligne</TableHead>
              <TableHead>Libellé</TableHead>
              <TableHead numeric>Montant</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {form.rows.map((row) => (
              <TableRow key={row.line} className={row.computed ? undefined : 'text-muted-foreground'}>
                <TableCell>{row.line}</TableCell>
                <TableCell className="whitespace-normal">
                  {row.label}
                  {row.computed ? null : <span className="text-xs"> (saisi)</span>}
                </TableCell>
                <TableCell numeric>
                  <Amount value={row.amount} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {form.frameIIIB ? <p className="text-sm">Les dépenses dépassent 100 millions d’euros&nbsp;: le cadre III B s’applique, ses lignes restent à remplir.</p> : null}
      </CardContent>
    </Card>
  )
}
