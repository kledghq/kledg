'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, Pencil, Plus, Split, Tags, Trash2, Upload } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState, Field, PageHeader, StatusBadge, useConfirm } from '@/components/shared'
import { AccessNotice, useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { docsUrl } from '@/lib/docs-links'
import type { AnalyticAxisView, AnalyticKeyView, AnalyticTagView } from '@/lib/analytics/manage-analytics.service'
import { AnalyticImportDialog } from './analytic-import-dialog'
import { AnalyticKeyDialog } from './analytic-key-dialog'

const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

type NameDialogState =
  | { kind: 'axis' }
  | { kind: 'rename-axis'; axis: AnalyticAxisView }
  | { kind: 'tag'; axis: AnalyticAxisView }
  | { kind: 'rename-tag'; tag: AnalyticTagView }
  | null

const NETWORK_ERROR = "Le serveur n'a pas répondu. Vérifiez votre connexion puis réessayez."

async function send(url: string, method: string, body?: unknown): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method,
      ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
    if (!response.ok) {
      toast.error(await responseError(response, "L'opération a échoué. Réessayez dans un instant."))
      return false
    }
    return true
  } catch {
    toast.error(NETWORK_ERROR)
    return false
  }
}

/** Rendered with a key per dialog opened, so its fields start from the object renamed. */
function NameDialog({ state, onClose, onDone, companyId }: { state: NonNullable<NameDialogState>; onClose: () => void; onDone: () => void; companyId: string }) {
  const [name, setName] = React.useState(() => (state.kind === 'rename-axis' ? state.axis.name : state.kind === 'rename-tag' ? state.tag.name : ''))
  const [tags, setTags] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const titles = {
    axis: ['Nouvel axe analytique', "Un axe est une façon de découper le résultat : par projet, par activité, par établissement...", "Créer l'axe"],
    'rename-axis': ["Renommer l'axe", 'Le nouveau nom apparaît partout, historique compris.', 'Renommer'],
    tag: [`Nouvelle étiquette, axe ${state.kind === 'tag' ? state.axis.name : ''}`, 'Une étiquette est un projet, une activité ou un établissement de cet axe.', "Ajouter l'étiquette"],
    'rename-tag': ["Renommer l'étiquette", 'Le nouveau nom apparaît partout, historique compris.', 'Renommer'],
  } as const
  const [title, description, action] = titles[state.kind]

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    const ok =
      state.kind === 'axis'
        ? await send('/api/analytics/axes', 'POST', {
            companyId,
            name: name.trim(),
            tags: tags
              .split(/[\n,;]/)
              .map((t) => t.trim())
              .filter(Boolean),
          })
        : state.kind === 'rename-axis'
          ? await send(`/api/analytics/axes/${state.axis.id}`, 'PATCH', { name: name.trim() })
          : state.kind === 'tag'
            ? await send(`/api/analytics/axes/${state.axis.id}/tags`, 'POST', { name: name.trim() })
            : await send(`/api/analytics/tags/${state.tag.id}`, 'PATCH', { name: name.trim() })
    setSaving(false)
    if (ok) {
      onDone()
      onClose()
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Field label="Nom" htmlFor="analytic-name" required>
            <Input
              id="analytic-name"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder={state.kind === 'axis' ? 'ex. Projet' : 'ex. Chantier Lyon'}
              autoFocus
            />
          </Field>
          {state.kind === 'axis' ? (
            <Field label="Premières étiquettes" htmlFor="analytic-tags" optional hint="Une par ligne, ou séparées par des virgules.">
              <Textarea id="analytic-tags" value={tags} onChange={(e) => setTags(e.target.value)} rows={4} placeholder={'ex. Chantier Lyon\nChantier Paris'} />
            </Field>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={saving} disabled={!name.trim()}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Analytic axes, their tags and their allocation keys (#197): create,
 * rename, archive (a used tag keeps its lines and takes no new one) and
 * delete what no line, key or rule uses.
 */
export function AnalyticAxesPage({ companyId }: { companyId: string }) {
  const { can, denied } = useCompanyAccess()
  const canManage = can({ ledger: ['manage'] })
  const canTag = can({ entries: ['update'] })
  const [importOpen, setImportOpen] = React.useState(false)
  const { confirm, dialog } = useConfirm()
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [nameDialog, setNameDialog] = React.useState<NameDialogState>(null)
  const [keyDialog, setKeyDialog] = React.useState<{ axis: AnalyticAxisView; key?: AnalyticKeyView } | null>(null)

  const load = React.useCallback(async () => {
    setError(null)
    try {
      const response = await fetch(`/api/analytics/axes?companyId=${encodeURIComponent(companyId)}`)
      if (!response.ok) throw new Error(await responseError(response, 'Les axes analytiques ne se sont pas chargés.'))
      setAxes((await response.json()) as AnalyticAxisView[])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Les axes analytiques ne se sont pas chargés.')
    }
  }, [companyId])

  React.useEffect(() => {
    void load()
  }, [load])

  const archiveAxis = async (axis: AnalyticAxisView) => {
    if (await send(`/api/analytics/axes/${axis.id}`, 'PATCH', { archived: !axis.archived })) {
      toast.success(axis.archived ? 'Axe rétabli' : 'Axe archivé')
      void load()
    }
  }
  const deleteAxis = async (axis: AnalyticAxisView) => {
    const ok = await confirm({
      title: `Supprimer l'axe « ${axis.name} » ?`,
      description: 'L’axe et ses étiquettes sont supprimés.',
      confirmLabel: 'Supprimer',
    })
    if (ok && (await send(`/api/analytics/axes/${axis.id}`, 'DELETE'))) {
      toast.success('Axe supprimé')
      void load()
    }
  }
  const archiveTag = async (tag: AnalyticTagView) => {
    if (await send(`/api/analytics/tags/${tag.id}`, 'PATCH', { archived: !tag.archived })) {
      toast.success(tag.archived ? 'Étiquette rétablie' : 'Étiquette archivée')
      void load()
    }
  }
  const deleteTag = async (tag: AnalyticTagView) => {
    const ok = await confirm({ title: `Supprimer l'étiquette « ${tag.name} » ?`, description: 'Aucune ligne ne l’utilise : elle disparaît des listes.', confirmLabel: 'Supprimer' })
    if (ok && (await send(`/api/analytics/tags/${tag.id}`, 'DELETE'))) {
      toast.success('Étiquette supprimée')
      void load()
    }
  }

  const archiveKey = async (key: AnalyticKeyView) => {
    if (await send(`/api/analytics/keys/${key.id}`, 'PATCH', { archived: !key.archived })) {
      toast.success(key.archived ? 'Clé rétablie' : 'Clé archivée')
      void load()
    }
  }
  const deleteKey = async (key: AnalyticKeyView) => {
    const ok = await confirm({
      title: `Supprimer la clé « ${key.name} » ?`,
      description: 'Les lignes déjà réparties avec cette clé gardent leurs étiquettes.',
      confirmLabel: 'Supprimer',
    })
    if (ok && (await send(`/api/analytics/keys/${key.id}`, 'DELETE'))) {
      toast.success('Clé supprimée')
      void load()
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Axes analytiques"
        description="Les axes (projets, activités, établissements...) et les étiquettes avec lesquels vous répartissez les charges et les produits des écritures."
        docsHref={docsUrl('analytics')}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/${companyId}/analytique`}>Résultat analytique</Link>
            </Button>
            {/* Tags are given to existing lines: the axes must exist first */}
            {canTag && axes && axes.length > 0 ? (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload aria-hidden />
                Importer un fichier
              </Button>
            ) : null}
            <Button onClick={() => setNameDialog({ kind: 'axis' })} disabled={!canManage}>
              <Plus aria-hidden />
              Nouvel axe
            </Button>
          </>
        }
      />
      {!canManage ? <AccessNotice>{denied('gérer les axes analytiques')}</AccessNotice> : null}

      {error ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3">
            <p className="text-muted-foreground text-sm">{error}</p>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Réessayer
            </Button>
          </CardContent>
        </Card>
      ) : axes === null ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-40 w-full rounded-lg" />
          <Skeleton className="h-40 w-full rounded-lg" />
        </div>
      ) : axes.length === 0 ? (
        <EmptyState
          bordered
          icon={Tags}
          title="Aucun axe analytique"
          description="Créez un axe, par exemple Projet, avec ses étiquettes. Vous donnez ensuite chaque charge ou produit d'une écriture à une étiquette, et suivez le résultat de chacune."
          docsHref={docsUrl('analytics')}
          action={
            <Button size="sm" onClick={() => setNameDialog({ kind: 'axis' })} disabled={!canManage}>
              <Plus aria-hidden />
              Nouvel axe
            </Button>
          }
        />
      ) : (
        axes.map((axis) => (
          <Card key={axis.id}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <CardTitle className="flex items-center gap-2">
                  {axis.name}
                  {axis.archived ? <StatusBadge tone="neutral">Archivé</StatusBadge> : null}
                </CardTitle>
                <CardDescription>
                  {axis.tags.length === 0 ? 'Aucune étiquette' : `${axis.tags.length} étiquette${axis.tags.length > 1 ? 's' : ''}`}
                </CardDescription>
              </div>
              {canManage ? (
                <div className="flex flex-wrap gap-1">
                  {!axis.archived ? (
                    <Button size="sm" variant="outline" onClick={() => setNameDialog({ kind: 'tag', axis })}>
                      <Plus aria-hidden />
                      Étiquette
                    </Button>
                  ) : null}
                  {!axis.archived && axis.tags.some((t) => !t.archived) ? (
                    <Button size="sm" variant="outline" onClick={() => setKeyDialog({ axis })}>
                      <Split aria-hidden />
                      Clé de répartition
                    </Button>
                  ) : null}
                  <Button size="icon-sm" variant="ghost" aria-label={`Renommer l'axe ${axis.name}`} title="Renommer" onClick={() => setNameDialog({ kind: 'rename-axis', axis })}>
                    <Pencil aria-hidden />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={axis.archived ? `Rétablir l'axe ${axis.name}` : `Archiver l'axe ${axis.name}`} title={axis.archived ? 'Rétablir' : 'Archiver'} onClick={() => void archiveAxis(axis)}>
                    {axis.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                  </Button>
                  {/* Like a tag: an axis whose tags already split lines is archived, never deleted (409) */}
                  {axis.tags.every((t) => t.lineCount === 0) ? (
                    <Button size="icon-sm" variant="ghost" className="hover:text-destructive" aria-label={`Supprimer l'axe ${axis.name}`} title="Supprimer" onClick={() => void deleteAxis(axis)}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardHeader>
            {axis.tags.length > 0 ? (
              <CardContent>
                <ul className="divide-y rounded-lg border">
                  {axis.tags.map((tag) => (
                    <li key={tag.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm">{tag.name}</span>
                        {tag.archived ? <StatusBadge tone="neutral">Archivée</StatusBadge> : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="text-muted-foreground text-xs">
                          {tag.lineCount === 0 ? 'Aucune ligne' : `${tag.lineCount} ligne${tag.lineCount > 1 ? 's' : ''}`}
                        </span>
                        {canManage ? (
                          <>
                            <Button size="icon-sm" variant="ghost" aria-label={`Renommer l'étiquette ${tag.name}`} title="Renommer" onClick={() => setNameDialog({ kind: 'rename-tag', tag })}>
                              <Pencil aria-hidden />
                            </Button>
                            <Button size="icon-sm" variant="ghost" aria-label={tag.archived ? `Rétablir l'étiquette ${tag.name}` : `Archiver l'étiquette ${tag.name}`} title={tag.archived ? 'Rétablir' : 'Archiver'} onClick={() => void archiveTag(tag)}>
                              {tag.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                            </Button>
                            {tag.lineCount === 0 ? (
                              <Button size="icon-sm" variant="ghost" className="hover:text-destructive" aria-label={`Supprimer l'étiquette ${tag.name}`} title="Supprimer" onClick={() => void deleteTag(tag)}>
                                <Trash2 aria-hidden />
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
                {axis.keys.length > 0 ? (
                  <div className="mt-4 space-y-2">
                    <h3 className="text-sm font-medium">Clés de répartition</h3>
                    <ul className="divide-y rounded-lg border">
                      {axis.keys.map((key) => (
                        <li key={key.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm">{key.name}</span>
                              {key.archived ? <StatusBadge tone="neutral">Archivée</StatusBadge> : null}
                            </div>
                            <p className="text-muted-foreground text-xs">{key.shares.map((sh) => `${sh.tagName} ${formatPercent(sh.percent)}\u00a0%`).join(', ')}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {key.ruleCount > 0 ? (
                              <span className="text-muted-foreground text-xs">
                                {key.ruleCount} règle{key.ruleCount > 1 ? 's' : ''}
                              </span>
                            ) : null}
                            {canManage ? (
                              <>
                                <Button size="icon-sm" variant="ghost" aria-label={`Modifier la clé ${key.name}`} title="Modifier" onClick={() => setKeyDialog({ axis, key })}>
                                  <Pencil aria-hidden />
                                </Button>
                                <Button size="icon-sm" variant="ghost" aria-label={key.archived ? `Rétablir la clé ${key.name}` : `Archiver la clé ${key.name}`} title={key.archived ? 'Rétablir' : 'Archiver'} onClick={() => void archiveKey(key)}>
                                  {key.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                                </Button>
                                {key.ruleCount === 0 ? (
                                  <Button size="icon-sm" variant="ghost" className="hover:text-destructive" aria-label={`Supprimer la clé ${key.name}`} title="Supprimer" onClick={() => void deleteKey(key)}>
                                    <Trash2 aria-hidden />
                                  </Button>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            ) : null}
          </Card>
        ))
      )}
      {nameDialog ? (
        <NameDialog
          key={nameDialog.kind === 'axis' ? 'axis' : nameDialog.kind === 'tag' ? `tag-${nameDialog.axis.id}` : nameDialog.kind === 'rename-axis' ? `ra-${nameDialog.axis.id}` : `rt-${nameDialog.tag.id}`}
          state={nameDialog}
          onClose={() => setNameDialog(null)}
          onDone={() => void load()}
          companyId={companyId}
        />
      ) : null}
      {keyDialog ? (
        <AnalyticKeyDialog
          key={keyDialog.key?.id ?? `new-${keyDialog.axis.id}`}
          axis={keyDialog.axis}
          current={keyDialog.key}
          onClose={() => setKeyDialog(null)}
          onDone={() => void load()}
        />
      ) : null}
      {importOpen ? <AnalyticImportDialog companyId={companyId} canCreateTags={canManage} onClose={() => setImportOpen(false)} onImported={() => void load()} /> : null}
      {dialog}
    </div>
  )
}
