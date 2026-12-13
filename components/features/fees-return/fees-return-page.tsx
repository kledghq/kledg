'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Download, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatusBadge } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { FeesReturnBeneficiary, FeesReturnView } from '@/lib/fees-return/load-fees-return.service'
import { formatEuros } from '@/lib/utils/law-format'

const LOAD_ERROR = 'La déclaration des honoraires ne s’est pas chargée. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

function BeneficiaryForm({ companyId, b, onDone }: { companyId: string; b: FeesReturnBeneficiary; onDone: () => void }) {
  const tiers = b.tiers
  const [profession, setProfession] = React.useState(tiers?.profession ?? '')
  const [excluded, setExcluded] = React.useState(tiers?.excluded ?? false)
  const [note, setNote] = React.useState(tiers?.note ?? '')
  const [saving, setSaving] = React.useState(false)
  if (!tiers) return null
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/fees-return/beneficiaries/${encodeURIComponent(tiers.id)}`, 'PUT', { profession: profession.trim() || null, excluded, note: note.trim() || null }, SAVE_ERROR)
      toast.success('Bénéficiaire enregistré')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Profession ou qualité" htmlFor={`das2-prof-${tiers.id}`}>
        <Input id={`das2-prof-${tiers.id}`} value={profession} onChange={(e) => setProfession(e.target.value)} maxLength={120} />
      </Field>
      <Field label="Note" htmlFor={`das2-note-${tiers.id}`}>
        <Input id={`das2-note-${tiers.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>
      <Button variant="outline" size="sm" onClick={() => void save()} loading={saving}>
        Enregistrer
      </Button>
      <div className="flex items-center gap-2 sm:col-span-3">
        <Checkbox id={`das2-excl-${tiers.id}`} checked={excluded} onCheckedChange={(c) => setExcluded(c === true)} />
        <Label htmlFor={`das2-excl-${tiers.id}`} className="font-normal">
          Ne pas déclarer ce fournisseur (précisez pourquoi dans la note)
        </Label>
      </div>
    </div>
  )
}

function BeneficiaryCard({ companyId, view, b, canWrite, reload }: { companyId: string; view: FeesReturnView; b: FeesReturnBeneficiary; canWrite: boolean; reload: () => void }) {
  return (
    <div className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {b.name} <span className="text-muted-foreground text-sm">({b.auxiliary})</span>
        </span>
        <span className="flex items-center gap-2">
          {b.declared ? <StatusBadge tone="warning">À déclarer</StatusBadge> : b.tiers?.excluded ? <StatusBadge tone="neutral">Exclu</StatusBadge> : <StatusBadge tone="success">Sous le seuil</StatusBadge>}
          <Amount value={euros(b.totalCents)} />
        </span>
      </div>
      <p className="text-muted-foreground text-sm">
        {b.tiers?.siret ? `SIRET ${b.tiers.siret}` : b.tiers?.siren ? `SIREN ${b.tiers.siren}` : 'SIRET non renseigné'} · {b.tiers?.address ?? 'adresse non renseignée'}
        {b.tiers?.profession ? ` · ${b.tiers.profession}` : ''}
      </p>
      <ul className="text-sm">
        {view.natures
          .filter((n) => b.amounts[n.nature] !== 0)
          .map((n) => (
            <li key={n.nature} className="flex justify-between gap-4">
              <span>{n.label}</span>
              <Amount value={euros(b.amounts[n.nature])} />
            </li>
          ))}
      </ul>
      <p className="text-muted-foreground text-xs">
        Payé dans l’année&nbsp;: {formatEuros(b.paidInYearCents)}
        {b.unsettledCents > 0 ? `, dont ${formatEuros(b.unsettledCents)} sans facture enregistrée` : ''}.
      </p>
      {b.declared && b.missing.length > 0 ? <p className="text-sm">À compléter&nbsp;: {b.missing.join(' ; ')}.</p> : null}
      {!b.tiers ? (
        <p className="text-sm">
          Créez la fiche du fournisseur dans{' '}
          <Link className="text-link underline-offset-4 hover:underline" href={`/${companyId}/tiers`}>
            Tiers
          </Link>{' '}
          avec ce compte auxiliaire.
        </p>
      ) : null}
      {canWrite && b.tiers ? <BeneficiaryForm key={`${b.tiers.id}:${b.tiers.profession}:${b.tiers.excluded}:${b.tiers.note}`} companyId={companyId} b={b} onDone={reload} /> : null}
    </div>
  )
}

/**
 * Declaration of fees, DAS2 (docs/das2.md): the fees, commissions and
 * rights paid in a calendar year to each beneficiary, from the supplier
 * accounts, with the threshold and the due day; the PDF worksheet and the
 * CSV of the online form. Kledg prepares; the company files on
 * impots.gouv.fr.
 */
export function FeesReturnPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const [year, setYear] = React.useState<number | null>(null)
  const base = `/api/companies/${encodeURIComponent(companyId)}/fees-return`
  const { data: view, error, loading, reload } = useJson<FeesReturnView>(year ? `${base}?year=${year}` : base, LOAD_ERROR)
  const declared = view?.beneficiaries.filter((b) => b.declared) ?? []
  const others = view?.beneficiaries.filter((b) => !b.declared) ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Honoraires versés (DAS2)"
        description="Honoraires, commissions, droits d’auteur et autres rémunérations versés dans l’année à des tiers, par bénéficiaire, avec le seuil et la date de dépôt."
        actions={
          view && canExport ? (
            <>
              <Button variant="outline" asChild>
                <a href={`${base}/export?year=${view.year}&format=pdf`}>
                  <Download aria-hidden />
                  PDF
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href={`${base}/export?year=${view.year}&format=csv`}>
                  <Download aria-hidden />
                  CSV
                </a>
              </Button>
            </>
          ) : null
        }
      />
      {view ? (
        <Select value={String(view.year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger aria-label="Année des paiements" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.years.map((y) => (
              <SelectItem key={y} value={String(y)}>
                Paiements de {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
        <AlertDescription>
          <p>Vous déposez la déclaration dans votre espace professionnel sur impots.gouv.fr (formulaire en ligne jusqu’à {view?.onlineFormLimit ?? 50} bénéficiaires). Kledg ne l’envoie pas et ne produit pas le fichier TD/bilatéral.</p>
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
                <h2>Paiements de {view.year}</h2>
              </CardTitle>
              <CardDescription>
                {declared.length === 0 ? 'Aucun bénéficiaire au-dessus du seuil d’après les écritures.' : `${declared.length} bénéficiaire${declared.length > 1 ? 's' : ''} à déclarer, ${formatEuros(view.totals.all)} au total.`}
                {view.threshold ? ` Seuil : plus de ${formatEuros(view.threshold.amountCents)} versés dans l’année à un même bénéficiaire.` : ''}{' '}
                {view.due ? (
                  <>
                    À déposer au plus tard le <DateDisplay value={view.due.date} />
                    {view.due.withResultsReturn ? ', avec la déclaration de résultat' : ''} (<DateDisplay value={view.due.extendedDate} /> en ligne).
                  </>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y">
              {declared.map((b) => (
                <BeneficiaryCard key={b.auxiliary} companyId={companyId} view={view} b={b} canWrite={canWrite} reload={reload} />
              ))}
              {declared.length === 0 ? <p className="text-muted-foreground py-3 text-sm">Rien à déclarer pour {view.year}.</p> : null}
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
                  <h2>Non déclarés</h2>
                </CardTitle>
                <CardDescription>Fournisseurs payés en {view.year} sous le seuil, ou exclus.</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                {others.map((b) => (
                  <BeneficiaryCard key={b.auxiliary} companyId={companyId} view={view} b={b} canWrite={canWrite} reload={reload} />
                ))}
              </CardContent>
            </Card>
          ) : null}

          {view.unidentified.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Honoraires payés sans compte fournisseur</h2>
                </CardTitle>
                <CardDescription>Comptabilisez-les sur le compte du fournisseur pour que Kledg sache à qui ils ont été versés.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {view.unidentified.map((u) => (
                    <li key={u.entryId} className="flex justify-between gap-4 py-1.5">
                      <span>
                        <DateDisplay value={u.date} /> {u.description ?? ''}
                      </span>
                      <Amount value={euros(u.totalCents)} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Comptes lus et sources</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm">
                Montants payés dans l’année, TVA comprise, lus sur les comptes {view.accounts.map((a) => a.number).join(', ')} ; frais remboursés ({view.allowanceAccounts.map((a) => a.number).join(', ')}) sur une facture d’honoraires.
              </p>
              <ul className="space-y-1 text-sm">
                {[...view.sources, ...view.fines.sources].map((s) => (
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
