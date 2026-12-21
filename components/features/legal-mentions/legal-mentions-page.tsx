'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { CircleAlert, Copy, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, Field, PageHeader } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { LegalMentionsView } from '@/lib/legal-mentions/load-legal-mentions.service'

const LOAD_ERROR = 'Les mentions légales ne se sont pas chargées. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

function CopyBlock({ id, title, description, text }: { id: string; title: string; description: string; text: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Texte copié')
    } catch {
      toast.error('La copie a échoué : sélectionnez le texte et copiez-le.')
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle id={id}>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <pre aria-labelledby={id} className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 font-sans text-sm">
          {text}
        </pre>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          <Copy aria-hidden />
          Copier
        </Button>
      </CardContent>
    </Card>
  )
}

function RcsCityForm({ companyId, current, onDone }: { companyId: string; current: string | null; onDone: () => void }) {
  const [city, setCity] = React.useState(current ?? '')
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}`, 'PATCH', { rcsCity: city.trim() || null }, SAVE_ERROR)
      toast.success('Ville du greffe enregistrée')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Field label="Ville du greffe (RCS)" htmlFor="rcs-city" hint="Ville du tribunal de commerce où la société est immatriculée, telle qu’elle figure sur l’extrait Kbis (par exemple Paris, Nanterre, Lyon).">
        <Input id="rcs-city" value={city} maxLength={100} onChange={(e) => setCity(e.target.value)} className="w-64" />
      </Field>
      <Button type="submit" loading={saving}>
        Enregistrer
      </Button>
    </form>
  )
}

function LiquidationForm({ companyId, current, onDone }: { companyId: string; current: string | null; onDone: () => void }) {
  const [startedOn, setStartedOn] = React.useState(current ?? '')
  const [saving, setSaving] = React.useState(false)
  const save = async (value: string | null) => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}`, 'PATCH', { liquidationStartedOn: value }, SAVE_ERROR)
      toast.success(value ? 'Mise en liquidation enregistrée' : 'Mise en liquidation retirée')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save(startedOn || null)
      }}
    >
      <Field label="En liquidation depuis le" htmlFor="liquidation-started-on" optional hint="Date de la décision de dissolution ou du jugement d’ouverture de la liquidation. Laissez vide pour une société en activité.">
        <DateInput id="liquidation-started-on" value={startedOn} onValueChange={setStartedOn} className="w-48" />
      </Field>
      <Button type="submit" loading={saving}>
        Enregistrer
      </Button>
      {current ? (
        <Button type="button" variant="ghost" disabled={saving} onClick={() => void save(null)}>
          Retirer
        </Button>
      ) : null}
    </form>
  )
}

/**
 * Mentions légales (docs/mentions-legales.md): the identity of the company
 * as its documents and its website state it (C. com. R123-237, R123-238),
 * from lib/legal-mentions, with what is missing and the texts to copy.
 */
export function LegalMentionsPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canUpdate = can({ settings: ['update'] })
  const { data: view, error, loading, reload } = useJson<LegalMentionsView>(`/api/companies/${encodeURIComponent(companyId)}/legal-mentions`, LOAD_ERROR)
  const informations = `/${encodeURIComponent(companyId)}/informations`

  return (
    <div className="space-y-6">
      <PageHeader title="Mentions légales" description="Ce que vos factures, devis, bons de commande, tarifs, courriers et votre site internet doivent indiquer sur la société." />

      {error ? (
        <EmptyState bordered title="Les mentions légales ne se sont pas chargées" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <>
          {view.warning ? (
            <Alert>
              <CircleAlert aria-hidden />
              <AlertTitle>Mentions incomplètes</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {view.missing.map((m) => (
                    <li key={m.field}>
                      Renseignez {m.label}
                      {m.usedOn === 'invoices' ? ' (factures)' : ''} ({m.source.label}).
                    </li>
                  ))}
                </ul>
                <p className="mt-2">
                  {view.missing.some((m) => m.field === 'rcsCity') ? 'La ville du greffe se saisit ci-dessous ; ' : ''}
                  {view.missing.some((m) => m.field !== 'rcsCity') ? (
                    <>
                      les autres informations se saisissent dans <Link href={informations} className="underline">Informations</Link>.
                    </>
                  ) : null}
                </p>
              </AlertDescription>
            </Alert>
          ) : null}

          {canUpdate ? (
            <Card>
              <CardHeader>
                <CardTitle>Immatriculation</CardTitle>
                <CardDescription>Le numéro SIREN est suivi de la mention RCS et de la ville du greffe où la société est immatriculée (C. com. art. R123-237, 2°).</CardDescription>
              </CardHeader>
              <CardContent>
                <RcsCityForm companyId={companyId} current={view.registry ? view.registry.replace(/^RCS /, '') : null} onDone={reload} />
              </CardContent>
            </Card>
          ) : null}

          {canUpdate ? (
            <Card>
              <CardHeader>
                <CardTitle>Liquidation</CardTitle>
                <CardDescription>
                  Une société en liquidation l’indique sur ses factures et ses documents («&nbsp;société en liquidation&nbsp;», C. com. art. R123-237, 4°). Kledg l’ajoute aux mentions à partir de la date indiquée.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <LiquidationForm companyId={companyId} current={view.liquidationStartedOn} onDone={reload} />
              </CardContent>
            </Card>
          ) : null}

          <CopyBlock
            id="mentions-documents"
            title="Documents"
            description="À indiquer sur les factures, devis, bons de commande, tarifs, documents publicitaires, courriers et reçus de la société (C. com. art. R123-237 et R123-238)."
            text={view.texts.documents}
          />
          <CopyBlock
            id="mentions-website"
            title="Site internet"
            description="À indiquer sur le site internet de la société : le numéro SIREN suivi de la mention RCS et de la ville du greffe, et l’adresse du siège (C. com. art. R123-237, avant-dernier alinéa)."
            text={view.texts.website}
          />
          {view.texts.publisher ? (
            <CopyBlock
              id="mentions-publisher"
              title="Éditeur du site internet"
              description="À indiquer aussi sur le site, dans un standard ouvert : l’éditeur, son téléphone, son immatriculation et son capital, le directeur de la publication et l’hébergeur (loi n° 2004-575 du 21 juin 2004, art. 1-1). Complétez ce qui est entre crochets : Kledg ne tient pas ces informations."
              text={view.texts.publisher}
            />
          ) : null}
          <CopyBlock id="mentions-invoices" title="En plus sur les factures" description="Le numéro de TVA intracommunautaire de la société (CGI, annexe II, art. 242 nonies A, I, 2°)." text={view.texts.invoices} />

          <Alert role="note">
            <Info aria-hidden />
            <AlertTitle>Où Kledg les reporte</AlertTitle>
            <AlertDescription>
              <p>
                Les factures et avoirs que Kledg produit (Factur-X, CII, UBL) et les comptes annuels en PDF portent ces mentions{view.legalInfo ? ` : « ${view.legalInfo} »` : ''}. Les autres mentions de la facture (numéro, taux, exonérations, conditions de paiement) sont ajoutées par la facture elle-même.
              </p>
              {view.qontoInvoicing ? <p className="mt-2">Vos factures créées dans Qonto reprennent l’identité saisie dans les réglages de facturation de Qonto&nbsp;: vérifiez qu’elle correspond à ce texte.</p> : null}
            </AlertDescription>
          </Alert>
        </>
      )}
    </div>
  )
}
