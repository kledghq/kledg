'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Info } from 'lucide-react'
import * as Travail_d8222_5 from '@kledg/law/Travail_d8222_5'
import { date, textInForce } from '@kledg/law/valeurs'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { FileInput } from '@/components/ui/file-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, ConfirmDeleteDialog, DateDisplay, EmptyState, Field, PageHeader, StatusBadge } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { responseError } from '@/hooks/use-cursor-list'
import type { VigilanceDocumentRow, VigilanceSupplier, VigilanceView } from '@/lib/vigilance/load-vigilance.service'
import type { VigilanceDocumentKind } from '@/lib/vigilance/law-missing'
import type { DocumentState, SupplierState } from '@/lib/vigilance/rules'
import { formatEuros } from '@/lib/utils/law-format'

const LOAD_ERROR = 'La vigilance des fournisseurs ne s’est pas chargée. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

const SUPPLIER_STATE: Record<SupplierState, { tone: 'warning' | 'danger' | 'neutral' | 'success'; label: string }> = {
  missing: { tone: 'danger', label: 'Attestation manquante' },
  expired: { tone: 'danger', label: 'Attestation expirée' },
  expiring: { tone: 'warning', label: 'À renouveler bientôt' },
  ok: { tone: 'success', label: 'À jour' },
  ended: { tone: 'neutral', label: 'Plus de facture depuis six mois' },
  'not-concerned': { tone: 'neutral', label: 'Non concerné' },
  'under-threshold': { tone: 'neutral', label: 'Sous le seuil' },
}

/** The proofs of registration D8222-5, 2° accepts on `today` (Travail_d8222_5.documentsARemettre of @kledg/law). */
function acceptedRegistrationProofs(today: string): string[] {
  if (!textInForce(Travail_d8222_5, today)) return []
  const a = Travail_d8222_5.documentsARemettre({ dateAppreciationIn: date(today), particulierD8222_4In: false, immatriculationObligatoireOuProfessionReglementeeIn: true })
  if (!a.justificatifImmatriculation) return []
  return [
    a.extraitRcsAdmis ? 'un extrait K ou K bis' : null,
    a.extraitMetiersAdmis ? 'un extrait du registre des métiers ou du registre national des entreprises' : null,
    a.devisOuCorrespondanceAdmis ? 'un devis, document publicitaire ou courrier professionnel portant le nom, l’adresse et le numéro d’immatriculation' : null,
    a.recepisseCfeAdmis ? 'le récépissé de dépôt de déclaration auprès d’un centre de formalités des entreprises' : null,
    a.accuseReceptionR123_6Admis ? 'l’accusé de réception de la demande d’immatriculation délivré par le greffe' : null,
  ].filter((x): x is string => x !== null)
}

const DOCUMENT_STATE: Record<DocumentState, string> = { missing: 'manquant', expired: 'expiré', expiring: 'expire bientôt', valid: 'valable' }

function DocumentForm({ companyId, view, tiersId, onDone }: { companyId: string; view: VigilanceView; tiersId: string; onDone: () => void }) {
  const [kind, setKind] = React.useState<VigilanceDocumentKind>('urssaf')
  const [issuedOn, setIssuedOn] = React.useState('')
  const [file, setFile] = React.useState<File | null>(null)
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    if (!file) {
      toast.error('Joignez le document (PDF, JPEG ou PNG).')
      return
    }
    setSaving(true)
    try {
      const form = new FormData()
      form.set('file', file)
      form.set('tiersId', tiersId)
      form.set('kind', kind)
      form.set('issuedOn', issuedOn)
      const response = await fetch(`/api/companies/${encodeURIComponent(companyId)}/vigilance/documents`, { method: 'POST', body: form })
      if (!response.ok) throw new Error(await responseError(response, SAVE_ERROR))
      toast.success('Document ajouté')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
      <Field label="Document" htmlFor={`vig-kind-${tiersId}`}>
        <Select value={kind} onValueChange={(v) => setKind(v as VigilanceDocumentKind)}>
          <SelectTrigger id={`vig-kind-${tiersId}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.kinds.map((k) => (
              <SelectItem key={k.kind} value={k.kind}>
                {k.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Date du document" htmlFor={`vig-date-${tiersId}`}>
        <DateInput id={`vig-date-${tiersId}`} value={issuedOn} onValueChange={setIssuedOn} />
      </Field>
      <Field label="Fichier" htmlFor={`vig-file-${tiersId}`}>
        <FileInput id={`vig-file-${tiersId}`} accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <Button size="sm" onClick={() => void save()} loading={saving}>
        Ajouter
      </Button>
    </div>
  )
}

function DocumentLine({ companyId, doc, canWrite, reload }: { companyId: string; doc: VigilanceDocumentRow; canWrite: boolean; reload: () => void }) {
  const [confirming, setConfirming] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const base = `/api/companies/${encodeURIComponent(companyId)}/vigilance/documents/${encodeURIComponent(doc.id)}`
  const remove = async () => {
    setDeleting(true)
    try {
      await sendJson(base, 'DELETE', undefined, SAVE_ERROR)
      toast.success('Document supprimé')
      setConfirming(false)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeleting(false)
    }
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
      <span>
        {doc.kind === 'urssaf' ? 'Attestation URSSAF' : 'Kbis ou immatriculation'} du <DateDisplay value={doc.issuedOn} />
        {doc.hasFile ? (
          <>
            {' · '}
            <a className="text-link underline-offset-4 hover:underline" href={`${base}/file`} target="_blank" rel="noreferrer">
              {doc.fileName ?? 'Voir le fichier'}
            </a>
          </>
        ) : null}
      </span>
      {canWrite ? (
        <>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
            Supprimer
          </Button>
          <ConfirmDeleteDialog open={confirming} onOpenChange={setConfirming} title="Supprimer ce document ?" description="Le document et son fichier sont retirés de la vigilance de ce fournisseur." loading={deleting} onConfirm={() => void remove()} />
        </>
      ) : null}
    </li>
  )
}

function SupplierCard({ companyId, view, s, canWrite, reload }: { companyId: string; view: VigilanceView; s: VigilanceSupplier; canWrite: boolean; reload: () => void }) {
  const state = SUPPLIER_STATE[s.state]
  const [saving, setSaving] = React.useState(false)
  const toggle = async (patch: { notConcerned?: boolean; registrationNotRequired?: boolean }) => {
    if (!s.tiersId) return
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/vigilance/suppliers/${encodeURIComponent(s.tiersId)}`, 'PUT', patch, SAVE_ERROR)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {s.name} <span className="text-muted-foreground text-sm">({s.auxiliary})</span>
        </span>
        <span className="flex items-center gap-2">
          <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
          <Amount value={euros(s.billedCents)} />
        </span>
      </div>
      <p className="text-muted-foreground text-sm">
        {s.documents.map((d) => `${d.kind === 'urssaf' ? 'Attestation URSSAF' : 'Kbis'} ${DOCUMENT_STATE[d.state]}`).join(' · ')}
        {s.dueOn ? (
          <>
            {' · '}prochaine échéance le <DateDisplay value={s.dueOn} />
          </>
        ) : null}
      </p>
      {s.history.length > 0 ? (
        <ul className="divide-y">
          {s.history.map((d) => (
            <DocumentLine key={d.id} companyId={companyId} doc={d} canWrite={canWrite} reload={reload} />
          ))}
        </ul>
      ) : null}
      {!s.tiersId ? (
        <p className="text-sm">
          Créez la fiche du fournisseur dans{' '}
          <Link className="text-link underline-offset-4 hover:underline" href={`/${companyId}/tiers`}>
            Tiers
          </Link>{' '}
          avec ce compte auxiliaire pour y joindre ses attestations.
        </p>
      ) : canWrite ? (
        <>
          <DocumentForm companyId={companyId} view={view} tiersId={s.tiersId} onDone={reload} />
          <div className="flex flex-wrap gap-4">
            <div className="flex items-center gap-2">
              <Checkbox id={`vig-nc-${s.tiersId}`} checked={s.notConcerned} disabled={saving} onCheckedChange={(c) => void toggle({ notConcerned: c === true })} />
              <Label htmlFor={`vig-nc-${s.tiersId}`} className="font-normal">
                Non concerné (fournitures sans prestation, particulier...)
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id={`vig-rnr-${s.tiersId}`} checked={s.registrationNotRequired} disabled={saving} onCheckedChange={(c) => void toggle({ registrationNotRequired: c === true })} />
              <Label htmlFor={`vig-rnr-${s.tiersId}`} className="font-normal">
                Pas d’immatriculation obligatoire
              </Label>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

function ProofsNote({ view }: { view: VigilanceView }) {
  const proofs = acceptedRegistrationProofs(view.today)
  return (
    <p>
      L’attestation URSSAF doit dater de moins de {view.certificateMaxAgeMonths} mois quand elle est remise, et les documents se renouvellent tous les {view.validityMonths} mois. Kledg prend la date du document pour celle de la remise.
      {proofs.length > 0 ? ` Preuve d’immatriculation acceptée : ${proofs.join(' ; ')}.` : ''}
    </p>
  )
}

/**
 * Obligation of vigilance (docs/vigilance.md): the suppliers billed at
 * least the threshold over twelve months, their URSSAF attestation and
 * proof of registration, kept as justificatifs, with the state of each and
 * the day the next one is due.
 */
export function VigilancePage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const { data: view, error, loading, reload } = useJson<VigilanceView>(`/api/companies/${encodeURIComponent(companyId)}/vigilance`, LOAD_ERROR)
  const flagged = view?.suppliers.filter((s) => ['missing', 'expired', 'expiring', 'ok'].includes(s.state)) ?? []
  const others = view?.suppliers.filter((s) => !['missing', 'expired', 'expiring', 'ok'].includes(s.state)) ?? []

  return (
    <div className="space-y-6">
      <PageHeader title="Vigilance fournisseurs" description="Les attestations de vigilance URSSAF et les preuves d’immatriculation à demander aux sous-traitants et prestataires, à la signature puis tous les six mois." />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Ce que Kledg repère</AlertTitle>
        <AlertDescription>
          <p>Kledg additionne, hors TVA, ce que chaque fournisseur a facturé sur douze mois. La loi vise chaque contrat de travaux ou de services&nbsp;: un fournisseur de marchandises seules n’est pas concerné. Vérifiez l’authenticité de l’attestation sur le site de l’URSSAF.</p>
          {view ? <ProofsNote view={view} /> : null}
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="La vigilance ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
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
                <h2>Fournisseurs à suivre</h2>
              </CardTitle>
              <CardDescription>
                Facturé au moins {formatEuros(view.thresholdCents)} hors taxes du <DateDisplay value={view.window.from} /> au <DateDisplay value={view.window.to} />. {view.toActCount > 0 ? `${view.toActCount} fournisseur${view.toActCount > 1 ? 's' : ''} sans attestation valable.` : 'Toutes les attestations sont à jour.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y">
              {flagged.map((s) => (
                <SupplierCard key={s.auxiliary} companyId={companyId} view={view} s={s} canWrite={canWrite} reload={reload} />
              ))}
              {flagged.length === 0 ? <p className="text-muted-foreground py-3 text-sm">Aucun fournisseur au-dessus du seuil.</p> : null}
            </CardContent>
          </Card>

          {view.warnings.length > 0 ? (
            <Alert>
              <Info aria-hidden />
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

          {others.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Autres fournisseurs suivis</h2>
                </CardTitle>
                <CardDescription>Non concernés, sous le seuil ou sans facture depuis six mois, avec leurs documents.</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                {others.map((s) => (
                  <SupplierCard key={s.auxiliary} companyId={companyId} view={view} s={s} canWrite={canWrite} reload={reload} />
                ))}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Sources</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {view.sources.map((s) => (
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
        </>
      )}
    </div>
  )
}
