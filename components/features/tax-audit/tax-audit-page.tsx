'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { CircleAlert, Download, FileText, ShieldCheck } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { DateDisplay, EmptyState, PageHeader } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { TaxAuditView } from '@/lib/tax-audit/get-tax-audit.service'
import { Article117Card } from './article-117-card'
import { LedgerArchivesCard } from './ledger-archives-card'

const LOAD_ERROR = 'La page ne s’est pas chargée. Réessayez dans un instant.'
const SEAL_ERROR = 'Le scellement a échoué. Réessayez dans un instant.'

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`

/**
 * Contrôle fiscal (docs/controle-fiscal.md): where the invoices are stored
 * (LPF L102 C), the check of their integrity (LPF L102 B bis), the
 * documentation of the processing (LPF L13, IV), the retention schedule
 * and the pack of a fiscal year's documents for the administration (LPF
 * L81, L85), the answer to a request of CGI art. 117 (article-117-card)
 * and the archives of the closed periods (ledger-archives-card).
 */
export function TaxAuditPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canExport = can({ reports: ['export'] })
  const canSeal = can({ entries: ['create'] })
  const { data: view, error, loading, reload } = useJson<TaxAuditView>(`/api/tax-audit?companyId=${encodeURIComponent(companyId)}`, LOAD_ERROR)
  const [fiscalYearId, setFiscalYearId] = React.useState<string>('')
  const [sealing, setSealing] = React.useState(false)
  const selected = fiscalYearId || view?.fiscalYears[0]?.id || ''

  const seal = async () => {
    setSealing(true)
    try {
      const result = await sendJson<{ sealed: number }>('/api/tax-audit/seal-invoices', 'POST', { companyId }, SEAL_ERROR)
      toast.success(`${plural(result?.sealed ?? 0, 'facture scellée', 'factures scellées')}`)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSealing(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Contrôle fiscal" description="Ce que l’administration peut demander à la société, et ce que Kledg conserve et prouve pour elle." />
      {error ? (
        <EmptyState bordered title="La page ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Dossier pour l’administration</CardTitle>
              <CardDescription>
                Sur demande de l’administration fiscale (droit de communication, vérification de comptabilité), remettez les documents d’un exercice&nbsp;: FEC, balance, grand livre, liste et pièces des factures, description des procédures et des traitements,
                avec l’empreinte SHA-256 de chaque fichier. Refuser de les communiquer coûte {(view.communicationFineCents / 100).toLocaleString('fr-FR')}&nbsp;€ par demande (CGI, art. 1734). Kledg ne transmet rien&nbsp;: vous remettez le dossier.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {view.fiscalYears.length === 0 ? (
                <p className="text-muted-foreground text-sm">Aucun exercice dans Kledg.</p>
              ) : canExport ? (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="audit-pack-year">Exercice</Label>
                    <Select value={selected} onValueChange={setFiscalYearId}>
                      <SelectTrigger id="audit-pack-year" className="w-56">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {view.fiscalYears.map((fy) => (
                          <SelectItem key={fy.id} value={fy.id}>
                            {fy.year} ({fy.isClosed ? 'clôturé' : 'en cours'})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button asChild>
                    <a href={`/api/tax-audit/pack?${new URLSearchParams({ companyId, fiscalYearId: selected })}`} download>
                      <Download aria-hidden />
                      Télécharger le dossier (ZIP)
                    </a>
                  </Button>
                  <Button variant="outline" asChild>
                    <a href={`/api/accounting-procedures/export?${new URLSearchParams({ companyId, format: 'pdf' })}`} download>
                      <FileText aria-hidden />
                      Documentation des traitements (PDF)
                    </a>
                  </Button>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">Le téléchargement demande le droit d’exporter les états.</p>
              )}
            </CardContent>
          </Card>

          <Card data-testid="audit-rules">
            <CardHeader>
              <CardTitle>Vérification et examen de comptabilité</CardTitle>
              <CardDescription>Ce que la société remet quand l’administration contrôle ses livres, tenus dans Kledg sur un système informatique.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1 pl-4 text-sm">
                {view.audit.fecAtAuditStart ? (
                  <li>
                    Vérification de comptabilité&nbsp;: le FEC de chaque exercice contrôlé se remet dès le début des opérations de contrôle (LPF, art. L47 A, I). Si les vérificateurs font leurs traitements sur des copies, la société les remet dans les{' '}
                    {view.audit.copiesDays}&nbsp;jours de la demande ou de son choix écrit (LPF, art. L47 A, II).
                  </li>
                ) : null}
                <li>
                  Examen de comptabilité (contrôle à distance)&nbsp;: le FEC s’envoie dans les {view.audit.remote.sendFecDays}&nbsp;jours de la réception de l’avis&nbsp;; l’administration répond au plus tard {view.audit.remote.answerMonths}&nbsp;mois après avoir reçu la copie (LPF, art. L47 AA).
                </li>
                <li>
                  FEC non remis ou non conforme&nbsp;: amende de {(view.audit.fecFine.presentationCents / 100).toLocaleString('fr-FR')}&nbsp;€, ou {view.audit.fecFine.reassessmentRatePercent}&nbsp;% des droits rappelés si c’est plus&nbsp;; FEC non envoyé à temps lors d’un examen&nbsp;:{' '}
                  {(view.audit.fecFine.transmissionCents / 100).toLocaleString('fr-FR')}&nbsp;€ (CGI, art. 1729 D).
                </li>
                {view.audit.processingDocumentationRequired ? (
                  <li>Le contrôle porte aussi sur les données et les traitements informatiques, et sur leur documentation, que la société présente (LPF, art. L13, IV)&nbsp;: c’est la documentation des traitements de Kledg, ci-dessus.</li>
                ) : null}
              </ul>
            </CardContent>
          </Card>

          <Article117Card companyId={companyId} today={view.today} />

          <LedgerArchivesCard companyId={companyId} />

          <Card>
            <CardHeader>
              <CardTitle>Lieu de stockage des factures</CardTitle>
              <CardDescription>Les factures émises et reçues se conservent en France, ou par voie électronique dans un pays qui donne à l’administration un accès en ligne (LPF, art. L102 C).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p data-testid="storage-place">{view.storagePlace.message}</p>
              {view.storagePlace.country ? (
                <p className="text-muted-foreground">
                  Pays&nbsp;: {view.storagePlace.country}, d’après {view.storagePlace.declaredBy === 'KLEDG_DATA_COUNTRY' ? 'la configuration de l’instance' : 'la région du stockage des fichiers'}.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck aria-hidden className="size-5" />
                Intégrité des factures
              </CardTitle>
              <CardDescription>
                {view.integrity.required ? 'Depuis le' : 'À partir du'} <DateDisplay value={view.integrity.requiredFrom} format="long" />, les factures se conservent de façon à garantir l’authenticité de leur origine, l’intégrité de leur contenu et leur lisibilité (LPF, art. L102 B bis). Kledg
                calcule l’empreinte SHA-256 de chaque facture à sa comptabilisation et garde celle de chaque fichier reçu&nbsp;; il les vérifie ici.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {view.integrity.ok ? (
                <p data-testid="integrity-ok">
                  {plural(view.integrity.verified, 'facture comptabilisée vérifiée', 'factures comptabilisées vérifiées')}, {plural(view.integrity.files.verified, 'fichier reçu vérifié', 'fichiers reçus vérifiés')}&nbsp;: aucune altération.
                </p>
              ) : (
                <Alert variant="destructive" data-testid="integrity-altered">
                  <CircleAlert aria-hidden />
                  <AlertTitle>Altération détectée</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc space-y-1 pl-4">
                      {view.integrity.altered.map((a) => (
                        <li key={a.id}>
                          Facture {a.direction === 'SALE' ? 'de vente' : 'd’achat'} {a.number ?? 'sans numéro'} du <DateDisplay value={a.issueDate} />&nbsp;: son contenu ne correspond plus à son empreinte.
                        </li>
                      ))}
                      {view.integrity.files.altered.map((f) => (
                        <li key={f.invoiceId}>Fichier reçu de la facture {f.number ?? 'sans numéro'}&nbsp;: illisible ou modifié.</li>
                      ))}
                    </ul>
                    <p className="mt-2">Ces données ont changé en dehors de Kledg. Prévenez l’administrateur de l’instance.</p>
                  </AlertDescription>
                </Alert>
              )}
              {view.integrity.unsealed > 0 ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-muted-foreground">{plural(view.integrity.unsealed, 'facture comptabilisée avant le scellement n’a pas d’empreinte.', 'factures comptabilisées avant le scellement n’ont pas d’empreinte.')}</p>
                  {canSeal ? (
                    <Button size="sm" variant="outline" loading={sealing} onClick={() => void seal()}>
                      Les sceller maintenant
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {view.integrity.files.skipped > 0 ? <p className="text-muted-foreground">{plural(view.integrity.files.skipped, 'fichier ancien non vérifié', 'fichiers anciens non vérifiés')} (les plus récents le sont).</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Conservation</CardTitle>
              <CardDescription>Jusqu’à quand garder les livres, les pièces et les factures de chaque exercice.</CardDescription>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-left">
                    <th className="py-1 font-medium">Exercice</th>
                    <th className="py-1 font-medium">Livres et pièces</th>
                    <th className="py-1 font-medium">Droit de communication</th>
                  </tr>
                </thead>
                <tbody>
                  {view.retention.years.map((y) => (
                    <tr key={y.fiscalYearId} className="border-t">
                      <td className="py-1">{y.year}</td>
                      <td className="py-1">{y.books ? <DateDisplay value={y.books.keepUntil} /> : 'Non connu'}</td>
                      <td className="py-1">{y.tax ? <DateDisplay value={y.tax.keepUntil} /> : 'Non connu'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-muted-foreground mt-2 text-xs">Sources&nbsp;: {view.retention.sources.map((s) => s.label).join(' ; ')}.</p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
