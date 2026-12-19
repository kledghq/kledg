'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowUpRight, Download, Info, Plus } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, ConfirmDeleteDialog, DateDisplay, EmptyState, Field, PageHeader, StatusBadge } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { DecloyerPremises, PremisesRow, PremisesView } from '@/lib/premises/load-premises.service'
import type { Occupancy } from '@/lib/premises/law-missing'
import type { RealEstate } from '@/lib/premises/schemas'
import { RealEstateFields } from './real-estate-fields'
import { RealEstateCard } from './real-estate-card'
import { formatEuros } from '@/lib/utils/law-format'

const LOAD_ERROR = 'Les locaux ne se sont pas chargés. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

interface Draft {
  label: string
  street: string
  postalCode: string
  city: string
  occupancy: Occupancy
  lessorName: string
  localId: string
  surfaceM2: string
  /** Area by use, m² as typed (1447 cadre C, lines 8 to 15). */
  areas: Record<AreaKey, string>
  startOn: string
  endOn: string
  annualRentCents: number | null
  rentAccountCode: string
  realEstate: RealEstate
}

type AreaKey = 'professional' | 'industrial' | 'commercial' | 'dwelling' | 'shop' | 'warehouse' | 'offices' | 'other'

/** Lines 8 to 15 of cadre C of the 1447-C-SD and 1447-M-SD. */
const AREAS: Array<{ key: AreaKey; label: string }> = [
  { key: 'professional', label: 'Surface professionnelle (ligne 8)' },
  { key: 'industrial', label: 'Surface industrielle (ligne 9)' },
  { key: 'commercial', label: 'Surface commerciale (ligne 10)' },
  { key: 'dwelling', label: 'Surface d’habitation (ligne 11)' },
  { key: 'shop', label: 'Dont magasin (ligne 12)' },
  { key: 'warehouse', label: 'Dont entrepôt (ligne 13)' },
  { key: 'offices', label: 'Dont bureaux (ligne 14)' },
  { key: 'other', label: 'Dont autre usage (ligne 15)' },
]

const areasOf = (p: PremisesRow | null) => Object.fromEntries(AREAS.map(({ key }) => [key, p?.areaByUse?.[key] !== undefined ? String(p.areaByUse[key]) : ''])) as Record<AreaKey, string>

const areaBodyOf = (areas: Record<AreaKey, string>) => {
  const typed = AREAS.filter(({ key }) => areas[key] !== '')
  return typed.length === 0 ? null : Object.fromEntries(typed.map(({ key }) => [key, Number(areas[key])]))
}

const draftOf = (p: PremisesRow | null): Draft => ({
  label: p?.label ?? '',
  street: p?.street ?? '',
  postalCode: p?.postalCode ?? '',
  city: p?.city ?? '',
  occupancy: p?.occupancy ?? 'lease',
  lessorName: p?.lessorName ?? '',
  localId: p?.localId ?? '',
  surfaceM2: p?.surfaceM2 ? String(p.surfaceM2) : '',
  areas: areasOf(p),
  startOn: p?.startOn ?? '',
  endOn: p?.endOn ?? '',
  annualRentCents: p?.annualRentCents ?? null,
  rentAccountCode: p?.rentAccountCode ?? '',
  realEstate: p?.realEstate ?? {},
})

const bodyOf = (d: Draft) => ({
  label: d.label.trim(),
  street: d.street.trim(),
  postalCode: d.postalCode.trim(),
  city: d.city.trim(),
  occupancy: d.occupancy,
  lessorName: d.lessorName.trim() || null,
  localId: d.localId.trim() || null,
  surfaceM2: d.surfaceM2 ? Number(d.surfaceM2) : null,
  areaByUse: areaBodyOf(d.areas),
  startOn: d.startOn,
  endOn: d.endOn || null,
  annualRentCents: d.annualRentCents,
  rentAccountCode: d.rentAccountCode.trim() || null,
  realEstate: d.realEstate,
})

function PremisesForm({ companyId, view, premises, onDone }: { companyId: string; view: PremisesView; premises: PremisesRow | null; onDone: () => void }) {
  const [d, setD] = React.useState<Draft>(draftOf(premises))
  const [saving, setSaving] = React.useState(false)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((prev) => ({ ...prev, [key]: value }))
  const base = `/api/companies/${encodeURIComponent(companyId)}/premises`
  const id = premises?.id ?? 'new'
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(premises ? `${base}/${encodeURIComponent(premises.id)}` : base, premises ? 'PUT' : 'POST', bodyOf(d), SAVE_ERROR)
      toast.success(premises ? 'Local modifié' : 'Local enregistré')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nom du local" htmlFor={`premises-label-${id}`}>
        <Input id={`premises-label-${id}`} value={d.label} onChange={(e) => set('label', e.target.value)} maxLength={120} />
      </Field>
      <Field label="Occupation" htmlFor={`premises-occupancy-${id}`}>
        <Select value={d.occupancy} onValueChange={(v) => set('occupancy', v as Occupancy)}>
          <SelectTrigger id={`premises-occupancy-${id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.occupancies.map((o) => (
              <SelectItem key={o.occupancy} value={o.occupancy}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Adresse" htmlFor={`premises-street-${id}`} className="sm:col-span-2">
        <Input id={`premises-street-${id}`} value={d.street} onChange={(e) => set('street', e.target.value)} maxLength={300} />
      </Field>
      <Field label="Code postal" htmlFor={`premises-postal-${id}`}>
        <Input id={`premises-postal-${id}`} value={d.postalCode} onChange={(e) => set('postalCode', e.target.value)} maxLength={5} inputMode="numeric" />
      </Field>
      <Field label="Commune" htmlFor={`premises-city-${id}`}>
        <Input id={`premises-city-${id}`} value={d.city} onChange={(e) => set('city', e.target.value)} maxLength={120} />
      </Field>
      <Field label="Bailleur" htmlFor={`premises-lessor-${id}`}>
        <Input id={`premises-lessor-${id}`} value={d.lessorName} onChange={(e) => set('lessorName', e.target.value)} maxLength={200} />
      </Field>
      <Field label="Identifiant du local (avis de CFE)" htmlFor={`premises-local-${id}`}>
        <Input id={`premises-local-${id}`} value={d.localId} onChange={(e) => set('localId', e.target.value)} maxLength={10} />
      </Field>
      <Field label="Surface (m²)" htmlFor={`premises-surface-${id}`}>
        <Input id={`premises-surface-${id}`} value={d.surfaceM2} onChange={(e) => set('surfaceM2', e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={7} />
      </Field>
      <fieldset className="grid gap-3 sm:col-span-2 sm:grid-cols-4">
        <legend className="mb-1 text-sm font-medium">Surfaces par usage, en m² (déclaration de CFE 1447, cadre C)</legend>
        {AREAS.map(({ key, label }) => (
          <Field key={key} label={label} htmlFor={`premises-area-${key}-${id}`} optional>
            <Input
              id={`premises-area-${key}-${id}`}
              value={d.areas[key]}
              onChange={(e) => set('areas', { ...d.areas, [key]: e.target.value.replace(/\D/g, '') })}
              inputMode="numeric"
              maxLength={7}
            />
          </Field>
        ))}
      </fieldset>
      <Field label="Loyer annuel hors charges et hors taxes" htmlFor={`premises-rent-${id}`}>
        <AmountInput id={`premises-rent-${id}`} value={d.annualRentCents} onValueChange={(v) => set('annualRentCents', v)} />
      </Field>
      <Field label="Entrée dans les lieux" htmlFor={`premises-start-${id}`}>
        <DateInput id={`premises-start-${id}`} value={d.startOn} onValueChange={(v) => set('startOn', v)} />
      </Field>
      <Field label="Sortie des lieux" htmlFor={`premises-end-${id}`}>
        <DateInput id={`premises-end-${id}`} value={d.endOn} onValueChange={(v) => set('endOn', v)} />
      </Field>
      <Field label={`Compte de loyer (${view.booksRent.account} par défaut)`} htmlFor={`premises-account-${id}`}>
        <Input id={`premises-account-${id}`} value={d.rentAccountCode} onChange={(e) => set('rentAccountCode', e.target.value)} maxLength={10} inputMode="numeric" />
      </Field>
      <RealEstateFields id={id} occupancy={d.occupancy} value={d.realEstate} onChange={(v) => set('realEstate', v)} />
      <div className="sm:col-span-2">
        <Button size="sm" onClick={() => void save()} loading={saving}>
          {premises ? 'Enregistrer' : 'Ajouter le local'}
        </Button>
      </div>
    </div>
  )
}

const ORIGIN: Record<DecloyerPremises['rent']['origin'], string> = { entered: 'saisi', books: 'comptabilisé l’an dernier, à confirmer', missing: 'à renseigner' }

function PremisesCard({ companyId, view, premises, declared, canWrite, reload }: { companyId: string; view: PremisesView; premises: PremisesRow; declared: DecloyerPremises | null; canWrite: boolean; reload: () => void }) {
  const [editing, setEditing] = React.useState(false)
  const [confirming, setConfirming] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const remove = async () => {
    setDeleting(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/premises/${encodeURIComponent(premises.id)}`, 'DELETE', undefined, SAVE_ERROR)
      toast.success('Local supprimé')
      setConfirming(false)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeleting(false)
    }
  }
  return (
    <div className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {premises.label} <span className="text-muted-foreground text-sm">({premises.occupancyLabel})</span>
        </span>
        {declared ? <StatusBadge tone="warning">À déclarer</StatusBadge> : null}
      </div>
      <p className="text-muted-foreground text-sm">
        {premises.street}, {premises.postalCode} {premises.city}
        {premises.surfaceM2 ? ` · ${premises.surfaceM2} m²` : ''} · depuis le <DateDisplay value={premises.startOn} />
        {premises.endOn ? (
          <>
            {' '}
            jusqu’au <DateDisplay value={premises.endOn} />
          </>
        ) : null}
        {premises.lessorName ? ` · bailleur ${premises.lessorName}` : ''}
      </p>
      {declared ? (
        <p className="text-sm">
          Loyer déclaré&nbsp;: {declared.rent.cents === null ? 'à renseigner' : <Amount value={euros(declared.rent.cents)} />} ({ORIGIN[declared.rent.origin]})
          {declared.missing.length > 0 ? `. À compléter : ${declared.missing.join(' ; ')}.` : '.'}
        </p>
      ) : null}
      {canWrite ? (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Fermer' : 'Modifier'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            Supprimer
          </Button>
          <ConfirmDeleteDialog open={confirming} onOpenChange={setConfirming} title="Supprimer ce local ?" description={`${premises.label} sort de la liste des locaux. Les écritures ne changent pas.`} loading={deleting} onConfirm={() => void remove()} />
        </div>
      ) : null}
      {editing ? (
        <PremisesForm
          companyId={companyId}
          view={view}
          premises={premises}
          onDone={() => {
            setEditing(false)
            reload()
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * Premises and declaration of rents, DECLOYER (docs/locaux-decloyer.md):
 * the premises the company occupies, those rented on 1 January of a year
 * of filing with their rent (entered or read on the rent account), the due
 * day and a reminder when nothing changed; the PDF worksheet. Kledg
 * prepares; the company files online.
 */
export function PremisesPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const [year, setYear] = React.useState<number | null>(null)
  const [adding, setAdding] = React.useState(false)
  const base = `/api/companies/${encodeURIComponent(companyId)}/premises`
  const { data: view, error, loading, reload } = useJson<PremisesView>(year ? `${base}?year=${year}` : base, LOAD_ERROR)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Locaux (DECLOYER)"
        description="Les locaux occupés par la société, la déclaration annuelle des loyers des locaux professionnels loués au 1er janvier et les impôts des locaux dont elle est propriétaire."
        actions={
          view && canExport ? (
            <Button variant="outline" asChild>
              <a href={`${base}/export?year=${view.year}`}>
                <Download aria-hidden />
                PDF
              </a>
            </Button>
          ) : null
        }
      />
      {view ? (
        <Select value={String(view.year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger aria-label="Année de dépôt" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.years.map((y) => (
              <SelectItem key={y} value={String(y)}>
                Locaux au 1er janvier {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
        <AlertDescription>
          <p>La déclaration DECLOYER se dépose en ligne uniquement, dans votre espace professionnel sur impots.gouv.fr, chaque année même si rien n’a changé. Kledg ne l’envoie pas.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les locaux ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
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
                <h2>Déclaration de {view.year}</h2>
              </CardTitle>
              <CardDescription>
                {view.status === 'required' ? `${view.declared.length} local${view.declared.length > 1 ? 'aux' : ''} loué${view.declared.length > 1 ? 's' : ''} au 1er janvier ${view.year} à déclarer.` : view.status === 'to-check' ? 'À vérifier : voyez les remarques plus bas.' : `Aucun local loué au 1er janvier ${view.year} d’après les locaux enregistrés.`}{' '}
                {view.due ? (
                  <>
                    À déposer au plus tard le <DateDisplay value={view.due.date} /> (<DateDisplay value={view.due.extendedDate} /> en ligne), avec la déclaration de résultat de l’exercice clos le <DateDisplay value={view.due.exerciceEnd} />.
                  </>
                ) : null}{' '}
                Loyers comptabilisés en {view.booksRent.year} sur le compte {view.booksRent.account}&nbsp;: {formatEuros(view.booksRent.amountCents)}.
              </CardDescription>
            </CardHeader>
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

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>
                <h2>Locaux</h2>
              </CardTitle>
              {canWrite ? (
                <Button variant="outline" size="sm" onClick={() => setAdding((v) => !v)}>
                  <Plus aria-hidden />
                  {adding ? 'Fermer' : 'Ajouter un local'}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="divide-y">
              {adding ? (
                <div className="py-3">
                  <PremisesForm
                    companyId={companyId}
                    view={view}
                    premises={null}
                    onDone={() => {
                      setAdding(false)
                      reload()
                    }}
                  />
                </div>
              ) : null}
              {view.premises.map((p) => (
                <PremisesCard key={p.id} companyId={companyId} view={view} premises={p} declared={view.declared.find((d) => d.id === p.id) ?? null} canWrite={canWrite} reload={reload} />
              ))}
              {view.premises.length === 0 && !adding ? <p className="text-muted-foreground py-3 text-sm">Aucun local enregistré.</p> : null}
            </CardContent>
          </Card>

          <RealEstateCard view={view.realEstate} />

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Sources</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {[...view.sources, ...view.realEstate.sources].filter((s, i, all) => all.findIndex((o) => o.url === s.url && o.label === s.label) === i).map((s) => (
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
