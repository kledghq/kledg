'use client'

import * as React from 'react'
import { Download, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay, EmptyState, PageHeader } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, useJson } from '@/components/features/year-end/shared'
import type { Form2494View } from '@/lib/invoices/form-2494.service'

const LOAD_ERROR = 'La déclaration 2494-SD ne s’est pas chargée. Réessayez dans un instant.'
const quarterLabel = (key: string) => `${key.slice(6)}${key.endsWith('1') ? 'er' : 'e'} trimestre ${key.slice(0, 4)}`

/**
 * The 2494-SD of a quarter (lib/invoices/form-2494.service.ts, Ras2494_2026_declaration.declaration of
 * @kledg/law): page 1, the lines of pages 3 and 4 by beneficiary, what to
 * check, the PDF and CSV. Payroll rights: it names the employees domiciled
 * abroad and their pay.
 */
export function Form2494Page({ companyId, initialQuarter }: { companyId: string; initialQuarter?: string }) {
  const { can } = useCompanyAccess()
  const canRead = can({ entries: ['create'] })
  const canExport = canRead && can({ reports: ['export'] })
  const [quarter, setQuarter] = React.useState<string | null>(initialQuarter ?? null)
  const base = `/api/companies/${encodeURIComponent(companyId)}/non-resident-withholding`
  const { data: view, error, loading, reload } = useJson<Form2494View>(canRead ? (quarter ? `${base}?quarter=${quarter}` : base) : null, LOAD_ERROR)
  const f = view?.form ?? null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Retenues à la source des non-résidents (2494-SD)"
        description="Retenues opérées dans le trimestre sur les salaires des personnes domiciliées hors de France et sur les honoraires, redevances, prestations et cachets payés à des bénéficiaires sans établissement en France."
        actions={
          view && canExport ? (
            <>
              <Button variant="outline" asChild>
                <a href={`${base}/export?quarter=${view.key}&format=pdf`}>
                  <Download aria-hidden />
                  PDF
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href={`${base}/export?quarter=${view.key}&format=csv`}>
                  <Download aria-hidden />
                  CSV
                </a>
              </Button>
            </>
          ) : null
        }
      />
      {!canRead ? (
        <EmptyState bordered title="Accès réservé" description="La déclaration nomme les salariés et leur paie : elle est réservée aux administrateurs de la société et aux comptables." />
      ) : (
        <>
          {view ? (
            <Select value={view.key} onValueChange={setQuarter}>
              <SelectTrigger aria-label="Trimestre des paiements" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {view.quarters.map((q) => (
                  <SelectItem key={q} value={q}>
                    {quarterLabel(q)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Alert role="note">
            <Info aria-hidden />
            <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
            <AlertDescription>
              <p>Vous déposez la 2494-SD et versez les retenues au service des impôts des entreprises étrangères. Kledg ne l’envoie pas et ne paie rien. Une convention fiscale peut écarter ou réduire la retenue&nbsp;: indiquez-le sur la fiche du fournisseur.</p>
            </AlertDescription>
          </Alert>
          {error ? (
            <EmptyState bordered title="La déclaration ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
          ) : !view || loading ? (
            <div aria-busy className="space-y-4">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>{quarterLabel(view.key)}</h2>
                  </CardTitle>
                  <CardDescription>
                    {f ? (
                      <>
                        Total à verser&nbsp;: <Amount value={euros(f.totalCents)} />, au plus tard le <DateDisplay value={f.dueDate} />.
                      </>
                    ) : view.notHeld ? (
                      `Kledg ne connaît pas le formulaire ${view.notHeld.millesime}\u00a0: reportez les lignes à la main.`
                    ) : (
                      'Aucune retenue opérée dans le trimestre d’après les écritures et les bulletins de paie.'
                    )}
                  </CardDescription>
                </CardHeader>
                {f ? (
                  <CardContent>
                    <Table>
                      <TableBody>
                        <TableRow>
                          <TableCell>Salaires, pensions et rentes viagères (page 3, colonne 11)</TableCell>
                          <TableCell className="text-right">
                            <Amount value={euros(f.salariesCents)} />
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell>Prestations artistiques ou sportives (page 4, colonne 6)</TableCell>
                          <TableCell className="text-right">
                            <Amount value={euros(f.artisticOrSportsCents)} />
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell>Autres revenus (page 4, colonne 7)</TableCell>
                          <TableCell className="text-right">
                            <Amount value={euros(f.otherIncomeCents)} />
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="font-medium">Total à payer</TableCell>
                          <TableCell className="text-right font-medium">
                            <Amount value={euros(f.totalCents)} />
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                ) : null}
              </Card>
              {view.rows.length > 0 ? (
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h2>Lignes de la déclaration</h2>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Page</TableHead>
                          <TableHead>Bénéficiaire</TableHead>
                          <TableHead>Pièce</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead className="text-right">Montant</TableHead>
                          <TableHead className="text-right">Base</TableHead>
                          <TableHead className="text-right">Taux</TableHead>
                          <TableHead className="text-right">Retenue</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {view.rows.map((r, i) => (
                          <TableRow key={`${r.reference}-${i}`}>
                            <TableCell>{r.page}</TableCell>
                            <TableCell>{r.beneficiary}</TableCell>
                            <TableCell>{r.reference}</TableCell>
                            <TableCell>
                              <DateDisplay value={r.day} />
                            </TableCell>
                            <TableCell className="text-right">
                              <Amount value={euros(r.amountCents)} />
                            </TableCell>
                            <TableCell className="text-right">
                              <Amount value={euros(r.basisCents)} />
                            </TableCell>
                            <TableCell className="text-right">{r.ratePercent === null ? 'Barème' : `${r.ratePercent.toLocaleString('fr-FR')}\u00a0%`}</TableCell>
                            <TableCell className="text-right">
                              <Amount value={euros(r.withholdingCents)} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              ) : null}
              {view.warnings.length > 0 ? (
                <Alert>
                  <AlertTitle>À vérifier</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc space-y-1 pl-5">
                      {view.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : null}
              {view.sources.length > 0 ? <p className="text-muted-foreground text-xs">Sources&nbsp;: {view.sources.map((s) => s.label).join(', ')}.</p> : null}
            </>
          )}
        </>
      )}
    </div>
  )
}
