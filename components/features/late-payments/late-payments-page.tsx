'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowUpRight, Info } from 'lucide-react'
import { latePaymentPenaltyRate } from '@kledg/law'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatusBadge } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { LatePaymentsView } from '@/lib/late-payments/load-late-payments.service'
import { ecbRefinancingRate } from '@/lib/late-payments/law-missing'
import { formatRateBp } from '@/lib/late-payments/rules'
import type { CompanyPaymentSettings } from '@/lib/companies/payment-terms.service'

const LOAD_ERROR = 'Les retards de paiement ne se sont pas chargés. Réessayez dans un instant.'
const SAVE_ERROR = 'Le taux n’a pas été enregistré. Réessayez dans un instant.'

/** "10,5" as 1050 basis points; null when empty, NaN when not a rate. */
function parseRate(text: string): number | null {
  const trimmed = text.trim().replace('%', '').trim()
  if (!trimmed) return null
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(trimmed)) return Number.NaN
  return Math.round(Number(trimmed.replace(',', '.')) * 100)
}

/**
 * What the typed rate gives on `asOf` (latePaymentPenaltyRate of
 * @kledg/law, C. com. L441-10, II): valid from three times the legal
 * interest rate, else the default rate applies. Null when the law holds no
 * rate for the day.
 */
function typedRateCheck(asOf: string, rateBp: number): { valid: boolean; floorBp: number; defaultBp: number | null } | null {
  const ecb = ecbRefinancingRate(asOf)
  const law = latePaymentPenaltyRate({ asOf, agreedRate: rateBp / 10_000, ecbRate: ecb ?? 0 })
  if (!law.applicable || law.agreedRateValid === null) return null
  const fallback = latePaymentPenaltyRate({ asOf, agreedRate: null, ecbRate: ecb ?? 0 })
  return {
    valid: law.agreedRateValid,
    floorBp: Math.round(law.floorRate * 10_000),
    defaultBp: ecb === null || !fallback.applicable ? null : Math.round(fallback.rate * 10_000),
  }
}

function AgreedRateCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: LatePaymentsView; canWrite: boolean; onSaved: () => void }) {
  const [rate, setRate] = React.useState(view.agreedRateBp === null ? '' : (view.agreedRateBp / 100).toLocaleString('fr-FR'))
  const [saving, setSaving] = React.useState(false)
  const typed = parseRate(rate)
  const check = typed === null || Number.isNaN(typed) ? null : typedRateCheck(view.asOf, typed)
  const today = view.rateToday
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (typed !== null && (Number.isNaN(typed) || typed > 10_000)) {
      toast.error('Indiquez le taux annuel en pourcentage, par exemple 12,5, ou laissez vide pour le taux légal.')
      return
    }
    setSaving(true)
    try {
      const base = `/api/companies/${encodeURIComponent(companyId)}/payment-terms`
      const terms = await fetch(base).then((r) => (r.ok ? (r.json() as Promise<CompanyPaymentSettings>) : Promise.reject(new Error(SAVE_ERROR))))
      await sendJson(base, 'PUT', { days: terms.days, endOfMonth: terms.endOfMonth, latePenaltyRateBp: typed }, SAVE_ERROR)
      toast.success('Taux enregistré')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Taux des pénalités</h2>
        </CardTitle>
        <CardDescription>
          Sauf taux prévu par vos conditions de vente, les pénalités courent au taux de la Banque centrale européenne majoré de 10 points. Un taux convenu inférieur à trois fois le taux de l’intérêt légal n’est pas valable&nbsp;: c’est alors ce taux par défaut qui s’applique (Code de commerce, art.&nbsp;L441-10, II).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm">
          Aujourd’hui&nbsp;: {today.rateBp === null ? 'taux non connu pour ce semestre' : `${formatRateBp(today.rateBp)} l’an`}
          {today.rateBp === null ? '' : today.basis === 'agreed' ? ', taux de vos conditions de vente' : ', taux par défaut'}
          {today.floorBp !== null ? `. Taux minimal d’un taux convenu : ${formatRateBp(today.floorBp)}` : ''}
          {today.legalInterestRateBp !== null ? ` (intérêt légal du semestre : ${formatRateBp(today.legalInterestRateBp)})` : ''}.
        </p>
        {today.agreedRateValid === false ? <StatusBadge tone="warning">Taux convenu inférieur au minimum légal&nbsp;: le taux par défaut s’applique</StatusBadge> : null}
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field
            label="Taux de vos conditions de vente (% l’an)"
            htmlFor="late-agreed-rate"
            hint={
              check === null
                ? 'Vide : le taux par défaut (BCE + 10 points).'
                : check.valid
                  ? `Valable : au moins ${formatRateBp(check.floorBp)} ce semestre.`
                  : `Inférieur à ${formatRateBp(check.floorBp)} : non valable, le taux par défaut${check.defaultBp === null ? '' : ` (${formatRateBp(check.defaultBp)})`} s’appliquerait.`
            }
          >
            <Input id="late-agreed-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} disabled={!canWrite} placeholder="12,5" />
          </Field>
          {canWrite ? (
            <Button type="submit" loading={saving}>
              Enregistrer
            </Button>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}

/**
 * Late payments (docs/retards-de-paiement.md): the rate of the penalties,
 * the customer invoices paid late or due and unpaid with their penalties,
 * the 40 € indemnity and the reminder to download, and the supplier
 * invoices paid late or beyond the cap.
 */
export function LatePaymentsPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ settings: ['update'] })
  const canExport = can({ reports: ['export'] })
  const { data: view, error, loading, reload } = useJson<LatePaymentsView>(`/api/companies/${encodeURIComponent(companyId)}/late-payments`, LOAD_ERROR)
  const reminder = (invoiceId: string, format: 'pdf' | 'md') => `/api/companies/${encodeURIComponent(companyId)}/late-payments/${encodeURIComponent(invoiceId)}/reminder?format=${format}`

  return (
    <div className="space-y-6">
      <PageHeader title="Retards de paiement" description="Pénalités de retard et indemnité forfaitaire dues par vos clients professionnels, relances à envoyer, et factures fournisseurs réglées en retard." />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Ce que Kledg calcule</AlertTitle>
        <AlertDescription>
          <p>Les pénalités sont dues sans rappel dès le lendemain de l’échéance, sur le reste dû chaque jour. Kledg rédige la relance, vous l’envoyez. Les pénalités encaissées se saisissent comme un produit financier.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les retards ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <AgreedRateCard key={String(view.agreedRateBp)} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Factures clients en retard</h2>
              </CardTitle>
              <CardDescription>
                {view.customers.length === 0 ? 'Aucune facture d’un client professionnel en retard.' : (
                  <>
                    Pénalités&nbsp;: <Amount value={euros(view.customerTotals.penaltyCents)} />, indemnités&nbsp;: <Amount value={euros(view.customerTotals.indemnityCents)} />, reste dû&nbsp;: <Amount value={euros(view.customerTotals.outstandingCents)} />.
                  </>
                )}
              </CardDescription>
            </CardHeader>
            {view.customers.length > 0 ? (
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Client</TableHead>
                      <TableHead>Facture</TableHead>
                      <TableHead>Échéance</TableHead>
                      <TableHead numeric>Jours</TableHead>
                      <TableHead numeric>Reste dû</TableHead>
                      <TableHead numeric>Pénalités</TableHead>
                      <TableHead numeric>Indemnité</TableHead>
                      {canExport ? <TableHead>Relance</TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.customers.map((c) => (
                      <TableRow key={c.invoiceId}>
                        <TableCell>{c.tiers.name}</TableCell>
                        <TableCell>{c.number ?? <DateDisplay value={c.issueDate} />}</TableCell>
                        <TableCell>
                          <DateDisplay value={c.dueDate} />
                        </TableCell>
                        <TableCell numeric>{c.late.daysLate}</TableCell>
                        <TableCell numeric>
                          <Amount value={euros(c.late.outstandingCents)} />
                        </TableCell>
                        <TableCell numeric>
                          <Amount value={euros(c.late.penaltyCents)} />
                          {c.late.complete ? '' : ' (minimum)'}
                        </TableCell>
                        <TableCell numeric>
                          <Amount value={euros(c.late.indemnityCents)} />
                        </TableCell>
                        {canExport ? (
                          <TableCell>
                            <a className="text-link underline-offset-4 hover:underline" href={reminder(c.invoiceId, 'pdf')}>
                              PDF
                            </a>
                            {' · '}
                            <a className="text-link underline-offset-4 hover:underline" href={reminder(c.invoiceId, 'md')}>
                              Texte
                            </a>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Factures fournisseurs</h2>
              </CardTitle>
              <CardDescription>
                {view.suppliers.length === 0
                  ? 'Aucune facture fournisseur réglée en retard ni au-delà du délai maximal.'
                  : `${view.supplierTotals.lateCount} en retard, ${view.supplierTotals.beyondCapCount} avec une échéance au-delà du délai maximal (amende jusqu’à ${(view.maxFineCents / 100).toLocaleString('fr-FR')} €, art. L441-16).`}
              </CardDescription>
            </CardHeader>
            {view.suppliers.length > 0 ? (
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fournisseur</TableHead>
                      <TableHead>Facture</TableHead>
                      <TableHead>Échéance</TableHead>
                      <TableHead numeric>Jours de retard</TableHead>
                      <TableHead numeric>Reste dû</TableHead>
                      <TableHead>Délai maximal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.suppliers.map((s) => (
                      <TableRow key={s.invoiceId}>
                        <TableCell>{s.tiers.name}</TableCell>
                        <TableCell>{s.number ?? <DateDisplay value={s.issueDate} />}</TableCell>
                        <TableCell>
                          <DateDisplay value={s.dueDate} />
                        </TableCell>
                        <TableCell numeric>{s.late.daysLate}</TableCell>
                        <TableCell numeric>
                          <Amount value={euros(s.late.outstandingCents)} />
                        </TableCell>
                        <TableCell>{s.beyondCap ? <DateDisplay value={s.beyondCap} /> : 'Respecté'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            ) : null}
          </Card>

          {view.report?.required ? (
            <Alert>
              <Info aria-hidden />
              <AlertTitle>Rapport de gestion</AlertTitle>
              <AlertDescription>
                <p>Vos comptes sont certifiés&nbsp;: le rapport de gestion présente les délais de paiement de vos fournisseurs et clients ({view.report.presentation}).</p>
              </AlertDescription>
            </Alert>
          ) : null}

          {view.rateToday.sources.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Sources</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1 text-sm">
                  {view.rateToday.sources.map((s) => (
                    <li key={s.url + s.label}>
                      <a href={s.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
                        {s.label}
                        <ArrowUpRight aria-hidden className="size-3.5" />
                      </a>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  )
}
