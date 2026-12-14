'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { CheckCircle2, CircleAlert, Download, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, EmptyState, Field, PageHeader, StatCard } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { EInvoicingView } from '@/lib/e-invoicing/load-e-invoicing.service'
import type { EReport } from '@/lib/e-invoicing/e-reporting'
import { CATEGORY_LABELS, type EInvoicingSettings } from '@/lib/e-invoicing/settings'
import { E_INVOICING_CATEGORIES, type EInvoicingCategory } from '@/lib/e-invoicing/law-missing'
import { formatLawDay } from '@/lib/utils/law-format'

const LOAD_ERROR = 'La facturation électronique ne s’est pas chargée. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'
const AUTO = 'auto'

const REGIME_LABELS: Record<EInvoicingView['reporting']['regime'], string> = {
  'normal-monthly': 'Réel normal, déclaration mensuelle',
  'normal-quarterly': 'Réel normal, déclaration trimestrielle',
  simplified: 'Régime simplifié',
  franchise: 'Franchise en base',
}
const STATUS_SET_BY = { platform: 'par la plateforme', buyer: 'par le client', seller: 'par la société' } as const
const FREQUENCY_LABELS = { decade: 'par décade (1er au 10, 11 au 20, 21 à la fin du mois)', month: 'par mois', bimester: 'par période de deux mois' } as const

function SettingsForm({ companyId, view, onDone }: { companyId: string; view: EInvoicingView; onDone: () => void }) {
  const [headcount, setHeadcount] = React.useState(view.settings.headcount === null ? '' : String(view.settings.headcount))
  const [category, setCategory] = React.useState<string>(view.settings.category ?? AUTO)
  const [singleTaxableMember, setSingleTaxableMember] = React.useState(view.settings.singleTaxableMember)
  const [platformName, setPlatformName] = React.useState(view.settings.platformName ?? '')
  const [saving, setSaving] = React.useState(false)

  const save = async () => {
    setSaving(true)
    try {
      const body: EInvoicingSettings = {
        headcount: headcount.trim() === '' ? null : Number(headcount),
        category: category === AUTO ? null : (category as EInvoicingCategory),
        singleTaxableMember,
        platformName: platformName.trim() || null,
      }
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/e-invoicing`, 'PUT', body, SAVE_ERROR)
      toast.success('Paramètres enregistrés')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Effectif moyen de l’exercice de référence" htmlFor="einv-headcount" hint="Nombre de personnes, dirigeant salarié compris. Sans lui, Kledg retient la catégorie la plus exigeante.">
          <Input id="einv-headcount" inputMode="numeric" value={headcount} onChange={(e) => setHeadcount(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label="Catégorie d’entreprise" htmlFor="einv-category" hint="Une filiale d’un groupe compte les chiffres du groupe : choisissez alors sa catégorie.">
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger id="einv-category" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO}>Calculée par Kledg{view.proposedCategory ? ` (${CATEGORY_LABELS[view.proposedCategory]})` : ''}</SelectItem>
              {E_INVOICING_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Plateforme agréée choisie" htmlFor="einv-platform" hint="Pour mémoire : Kledg ne s’y connecte pas.">
          <Input id="einv-platform" value={platformName} maxLength={120} onChange={(e) => setPlatformName(e.target.value)} />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="einv-single" checked={singleTaxableMember} onCheckedChange={(c) => setSingleTaxableMember(c === true)} />
        <Label htmlFor="einv-single" className="font-normal">
          Membre d’un assujetti unique (CGI, art. 256 C)
        </Label>
      </div>
      <Button onClick={() => void save()} loading={saving}>
        Enregistrer
      </Button>
    </div>
  )
}

function EReportingSection({ companyId, canExport }: { companyId: string; canExport: boolean }) {
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = React.useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = React.useState(today)
  const base = `/api/companies/${encodeURIComponent(companyId)}/e-invoicing/e-reporting`
  const query = from && to && from <= to ? `?from=${from}&to=${to}` : null
  const { data, error, loading } = useJson<EReport>(query ? `${base}${query}` : null, 'Les données d’e-reporting ne se sont pas chargées.')
  const transactions = data?.transactionPeriods.reduce((s, p) => s + p.transactions.length, 0) ?? 0
  const international = data?.transactionPeriods.reduce((s, p) => s + p.international.length, 0) ?? 0
  const payments = data?.paymentPeriods.reduce((s, p) => s + p.payments.reduce((t, r) => t + r.amountCents, 0), 0) ?? 0

  return (
    <section className="space-y-4" aria-labelledby="einv-ereporting">
      <h2 id="einv-ereporting" className="text-lg font-semibold">
        Données d’e-reporting
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Du" htmlFor="einv-from">
          <DateInput id="einv-from" value={from} onValueChange={setFrom} />
        </Field>
        <Field label="Au" htmlFor="einv-to">
          <DateInput id="einv-to" value={to} onValueChange={setTo} />
        </Field>
        {canExport && query ? (
          <>
            <Button variant="outline" size="sm" asChild>
              <a href={`${base}/export${query}&format=json`}>
                <Download aria-hidden />
                JSON
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={`${base}/export${query}&format=csv`}>
                <Download aria-hidden />
                CSV
              </a>
            </Button>
          </>
        ) : null}
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : loading || !data ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Ventes aux particuliers" value={`${transactions} ligne${transactions > 1 ? 's' : ''}`} hint="Totaux par jour, catégorie et taux" />
            <StatCard label="Opérations internationales" value={`${international} facture${international > 1 ? 's' : ''}`} hint="Clients établis hors de France" />
            <StatCard label="Encaissements de prestations" value={<Amount value={euros(payments)} />} hint={data.paymentPeriods.length === 0 ? 'Option pour les débits : rien à transmettre' : 'TVA exigible à l’encaissement'} />
          </div>
          <ul className="space-y-1 text-sm">
            {data.transactionPeriods.map((p) => (
              <li key={p.period.start}>
                Période du {formatLawDay(p.period.start)} au {formatLawDay(p.period.end)}&nbsp;:{' '}
                {p.period.opensLater ? `à transmettre entre le ${formatLawDay(p.period.earliest)} et le ${formatLawDay(p.period.dueOn)}` : `à transmettre au plus tard le ${formatLawDay(p.period.dueOn)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/**
 * The e-invoicing reform for the company: its category and dates, the
 * obligations, what to complete in Kledg, the settings, the e-reporting
 * data. Kledg prepares the e-invoices and the data; it transmits nothing.
 */
export function EInvoicingPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canSettings = can({ settings: ['update'] })
  const canExport = can({ reports: ['export'] })
  const { data: view, error, loading, reload } = useJson<EInvoicingView>(`/api/companies/${encodeURIComponent(companyId)}/e-invoicing`, LOAD_ERROR)

  return (
    <div className="space-y-6">
      <PageHeader title="Facturation électronique" description="Réception et émission des factures électroniques, e-reporting des ventes aux particuliers, à l’international et des encaissements." />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, votre plateforme agréée transmet</AlertTitle>
        <AlertDescription>
          <p>
            Kledg n’est pas une plateforme agréée et n’envoie rien à l’administration ni à vos clients. Il produit vos factures au format Factur-X, CII ou UBL, importe celles de vos fournisseurs, calcule les données d’e-reporting et suit les statuts. Vous les déposez sur la
            plateforme agréée de votre choix.
          </p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="La facturation électronique ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3" aria-label="En bref">
            <StatCard
              label="Catégorie retenue"
              value={CATEGORY_LABELS[view.category]}
              hint={view.categorySource === 'user' ? 'Choisie dans les paramètres' : view.categorySource === 'books' && view.referenceYear ? `D’après l’exercice clos le ${formatLawDay(view.referenceYear.end)}` : 'Par défaut : à confirmer'}
            />
            <StatCard label="Réception obligatoire" value={formatLawDay(view.calendar.receptionFrom)} hint="Toutes les entreprises assujetties" />
            <StatCard label="Émission et e-reporting" value={formatLawDay(view.calendar.issuanceFrom)} hint={`Selon la catégorie ${CATEGORY_LABELS[view.category].toLowerCase()}`} />
          </section>

          <section className="space-y-3" aria-labelledby="einv-obligations">
            <h2 id="einv-obligations" className="text-lg font-semibold">
              Obligations
            </h2>
            <ul className="space-y-2">
              {view.obligations.map((o) => (
                <li key={o.id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{o.label}</span>
                    <span className="flex gap-2">
                      {!o.applies ? <Badge variant="muted">Rien à transmettre</Badge> : null}
                      <Badge variant={o.inForce ? 'warning' : 'muted'}>{o.inForce ? `En vigueur depuis le ${formatLawDay(o.from)}` : `À partir du ${formatLawDay(o.from)}`}</Badge>
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{o.why}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-3" aria-labelledby="einv-checks">
            <h2 id="einv-checks" className="text-lg font-semibold">
              Ce qu’il reste à préparer
            </h2>
            <ul className="space-y-2">
              {view.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-sm">
                  {c.ok ? <CheckCircle2 aria-hidden className="mt-0.5 size-4 text-success" /> : <CircleAlert aria-hidden className="mt-0.5 size-4 text-warning" />}
                  <span>
                    <span className="sr-only">{c.ok ? 'Prêt : ' : 'À faire : '}</span>
                    {c.label}
                    {c.action ? <span className="block text-muted-foreground">{c.action}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {canSettings ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Paramètres</h2>
                </CardTitle>
                <CardDescription>Ce que Kledg ne lit pas dans la comptabilité.</CardDescription>
              </CardHeader>
              <CardContent>
                <SettingsForm companyId={companyId} view={view} onDone={reload} />
              </CardContent>
            </Card>
          ) : null}

          <section className="space-y-2" aria-labelledby="einv-mentions">
            <h2 id="einv-mentions" className="text-lg font-semibold">
              Mentions ajoutées par la réforme
            </h2>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {view.mentions.map((m) => (
                <li key={m.id}>
                  {m.label} ({m.paragraph})&nbsp;: {m.when}
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              E-reporting&nbsp;: {REGIME_LABELS[view.reporting.regime]}
              {view.reporting.schedule ? `, transactions transmises ${FREQUENCY_LABELS[view.reporting.schedule.transactions]}, encaissements ${FREQUENCY_LABELS[view.reporting.schedule.payments]}.` : ', périodicité non connue à cette date.'}
            </p>
          </section>

          <section className="space-y-2" aria-labelledby="einv-files">
            <h2 id="einv-files" className="text-lg font-semibold">
              Formats, données et statuts
            </h2>
            {view.formats.length ? (
              <div className="text-sm">
                <p className="font-medium">Formats admis (CGI, annexe IV, art. 41 septies C)</p>
                <ul className="list-disc space-y-1 pl-5">
                  {view.formats.map((f) => (
                    <li key={f.id}>
                      {f.label}
                      {f.writtenByKledg ? ' : produit par Kledg' : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {view.invoiceData ? (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Données de la facture électronique (CGI, annexe IV, art. 41 septies D)&nbsp;: {view.invoiceData.base.length} données
                  {view.invoiceData.baseDataFrom ? ` à partir du ${formatLawDay(view.invoiceData.baseDataFrom)}` : ''}, {view.invoiceData.additional.length} données structurées
                  {view.invoiceData.additionalDataFrom ? ` à partir du ${formatLawDay(view.invoiceData.additionalDataFrom)}` : ''}
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {[...view.invoiceData.base, ...view.invoiceData.additional].map((d) => (
                    <li key={d.id}>{d.label}</li>
                  ))}
                </ul>
              </details>
            ) : null}
            <p className="text-sm">
              Statuts obligatoires (CGI, annexe IV, art. 41 septies G)&nbsp;:{' '}
              {view.statuses
                .filter((st) => st.mandatory)
                .map((st) => `${st.label} (${STATUS_SET_BY[st.setBy]})`)
                .join(', ') || 'aucun à cette date'}
              . Les autres statuts sont facultatifs.
            </p>
          </section>

          <EReportingSection companyId={companyId} canExport={canExport} />

          <section className="space-y-1" aria-labelledby="einv-sources">
            <h2 id="einv-sources" className="text-sm font-semibold">
              Sources
            </h2>
            <ul className="space-y-0.5 text-sm">
              {view.sources.map((s) => (
                <li key={s.url}>
                  <a className="underline" href={s.url} target="_blank" rel="noreferrer">
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  )
}
