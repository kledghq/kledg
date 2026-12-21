'use client'

import * as React from 'react'
import { ChevronRight, FileDown } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay } from '@/components/shared'
import { euros } from '@/components/features/year-end/shared'
import type { PayslipView } from '@/lib/payroll/pay-period.service'
import { payslipLayout } from '@/lib/payroll/payslip-layout'
import { formatRate, hours } from './payroll-format'
import { AgreementLink } from './payroll-agreement'

/**
 * A payslip as its page shows it: the elements of the gross pay, the contributions grouped as the model of the payslip
 * (each row opens to its computed lines and their sources), the net amounts and the year to date.
 */
export function PayslipDetail({ base, payslip }: { base: string; payslip: PayslipView }) {
  const ytd = payslip.yearToDate
  // Rows of the model opened to their computed lines and the sources of their rules.
  const [open, setOpen] = React.useState<Set<string>>(() => new Set())
  const toggle = (key: string) =>
    setOpen((o) => {
      const next = new Set(o)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Bulletin</h2>
        </CardTitle>
        <CardDescription>{payslip.source === 'dsn' ? 'Montants repris de la DSN importée : le détail est dans l’ancien logiciel de paie.' : (
            <>
              Payé le <DateDisplay value={payslip.paymentDate} />. Cotisations regroupées selon le modèle du bulletin (C. trav., art. R3243-2)&nbsp;: ouvrez une ligne pour son détail et les sources de @kledg/law.
            </>
          )}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {payslip.source === 'kledg' ? (
          <Button variant="outline" size="sm" asChild>
            <a href={`${base}/payslips?payslipId=${encodeURIComponent(payslip.id)}`} download>
              <FileDown aria-hidden />
              Bulletin PDF
            </a>
          </Button>
        ) : null}
        {payslip.agreement ? (
          <div className="space-y-1 text-sm">
            <p>
              Convention collective&nbsp;: <AgreementLink idcc={payslip.agreement.idcc} classification={payslip.agreement.classification} />
            </p>
            {payslip.agreement.minimum ? (
              <p className={payslip.agreement.minimum.shortfallCents > 0 ? 'text-warning' : 'text-muted-foreground'}>
                Salaire minimum conventionnel&nbsp;: <Amount value={euros(payslip.agreement.minimum.minimumCents)} /> {payslip.agreement.minimum.period === 'hour' ? 'par heure' : 'par mois'}, comparé à <Amount value={euros(payslip.agreement.minimum.payCents)} />
                {payslip.agreement.minimum.shortfallCents > 0 ? (
                  <>
                    &nbsp;: il manque <Amount value={euros(payslip.agreement.minimum.shortfallCents)} />
                  </>
                ) : ' : atteint'}
                .
              </p>
            ) : null}
            {payslip.agreement.workingTimeFloor ? (
              <p className={payslip.agreement.workingTimeFloor.shortfallCents > 0 ? 'text-warning' : 'text-muted-foreground'}>
                Plancher annuel du {payslip.agreement.workingTimeFloor.arrangement === 'missions' ? 'forfait en réalisation de missions' : 'forfait annuel en jours'}&nbsp;: <Amount value={euros(payslip.agreement.workingTimeFloor.floorCents)} />, comparé à <Amount value={euros(payslip.agreement.workingTimeFloor.annualPayCents)} />
                {payslip.agreement.workingTimeFloor.shortfallCents > 0 ? (
                  <>
                    &nbsp;: il manque <Amount value={euros(payslip.agreement.workingTimeFloor.shortfallCents)} />
                  </>
                ) : ' : atteint'}
                .
              </p>
            ) : null}
          </div>
        ) : null}
        {payslip.items.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Élément de salaire</TableHead>
                <TableHead className="text-right">Nombre</TableHead>
                <TableHead className="text-right">Taux</TableHead>
                <TableHead className="text-right">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payslip.items.map((i) => (
                <TableRow key={i.key}>
                  <TableCell>{i.label}</TableCell>
                  <TableCell className="text-right">{i.quantity === null ? '' : `${hours(i.quantity)} ${i.unit ?? ''}`}</TableCell>
                  <TableCell className="text-right">{i.rateCents === null ? null : <Amount value={euros(i.rateCents)} />}</TableCell>
                  <TableCell className="text-right">
                    <Amount value={euros(i.amountCents)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Salaire brut</TableCell>
                <TableCell className="text-right">
                  <Amount value={euros(payslip.grossCents)} />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        ) : null}
        {payslip.lines.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cotisations et contributions sociales</TableHead>
                <TableHead className="text-right">Base</TableHead>
                <TableHead className="text-right">Taux salarial</TableHead>
                <TableHead className="text-right">Part salariale</TableHead>
                <TableHead className="text-right">Taux patronal</TableHead>
                <TableHead className="text-right">Part patronale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payslipLayout(payslip.lines).map((r) => (
                <React.Fragment key={r.key}>
                  <TableRow>
                    <TableCell className={r.level === 'heading' ? 'font-medium' : 'pl-6'}>
                      {r.details.length ? (
                        <button
                          type="button"
                          aria-expanded={open.has(r.key)}
                          onClick={() => toggle(r.key)}
                          className="inline-flex items-center gap-1 text-left underline-offset-4 hover:underline"
                        >
                          <ChevronRight aria-hidden className={`size-3.5 shrink-0 transition-transform ${open.has(r.key) ? 'rotate-90' : ''}`} />
                          {r.label}
                        </button>
                      ) : (
                        r.label
                      )}
                    </TableCell>
                    <TableCell className="text-right">{r.baseCents === null ? null : <Amount value={euros(r.baseCents)} />}</TableCell>
                    <TableCell className="text-right">{formatRate(r.employeeRateBp)}</TableCell>
                    <TableCell className="text-right">{r.employeeCents ? <Amount value={euros(r.employeeCents)} /> : null}</TableCell>
                    <TableCell className="text-right">{formatRate(r.employerRateBp)}</TableCell>
                    <TableCell className="text-right">{r.employerCents ? <Amount value={euros(r.employerCents)} /> : null}</TableCell>
                  </TableRow>
                  {open.has(r.key)
                    ? r.details.map((l) => (
                        <TableRow key={`${r.key}-${l.key}`} className="text-muted-foreground text-xs">
                          <TableCell className="pl-10">
                            {l.label}
                            {l.sources.length ? (
                              <span className="block">
                                {l.sources.map((src, i) => (
                                  <React.Fragment key={src.url}>
                                    {i ? ', ' : null}
                                    <a href={src.url} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                                      {src.label}
                                    </a>
                                  </React.Fragment>
                                ))}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right">{l.baseCents === null ? null : <Amount value={euros(l.baseCents)} />}</TableCell>
                          <TableCell className="text-right">{formatRate(l.employeeRateBp)}</TableCell>
                          <TableCell className="text-right">{l.employeeCents ? <Amount value={euros(l.employeeCents)} /> : null}</TableCell>
                          <TableCell className="text-right">{formatRate(l.employerRateBp)}</TableCell>
                          <TableCell className="text-right">{l.employerCents ? <Amount value={euros(l.employerCents)} /> : null}</TableCell>
                        </TableRow>
                      ))
                    : null}
                </React.Fragment>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Total des cotisations et contributions</TableCell>
                <TableCell className="text-right">
                  <Amount value={euros(payslip.employeeContributionsCents)} />
                </TableCell>
                <TableCell />
                <TableCell className="text-right">
                  <Amount value={euros(payslip.employerContributionsCents)} />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        ) : null}
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {(
            [
              ['Salaire brut', payslip.grossCents],
              ['Net imposable', payslip.taxableCents],
              ['Net à payer avant impôt', payslip.netBeforeTaxCents],
              [
                payslip.withholdingKind === 'non-resident'
                  ? `Retenue à la source des non-résidents (CGI, art. 182 A\u00a0; ${formatRate(payslip.withholdingRateBp) || '0'} du net imposable)`
                  : `Prélèvement à la source (${formatRate(payslip.withholdingRateBp) || 'taux non communiqué'} sur le net imposable)`,
                payslip.withholdingCents,
              ],
              ['Avantages en nature', payslip.benefitsInKindCents],
              ['Acompte', payslip.advanceCents],
              ...(payslip.exemptItems ?? []).map((i) => [i.label, i.amountCents] as const),
              ['Net payé', payslip.netPayCents],
              ...(payslip.socialNetCents === null ? [] : ([['Montant net social', payslip.socialNetCents]] as const)),
              ['Coût employeur', payslip.employerCostCents],
              ['Brut cumulé de l’année', ytd.grossCents],
              ['Net imposable cumulé', ytd.taxableCents],
            ] as const
          )
            .filter(([label, cents]) => cents !== 0 || !['Avantages en nature', 'Acompte'].includes(label))
            .map(([label, cents]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt>{label}</dt>
                <dd className="num font-medium">
                  <Amount value={euros(cents)} />
                </dd>
              </div>
            ))}
        </dl>
        {payslip.notes.map((n) => (
          <p key={n} className="text-muted-foreground text-xs">
            {n}
          </p>
        ))}
      </CardContent>
    </Card>
  )
}
