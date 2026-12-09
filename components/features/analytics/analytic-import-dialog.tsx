'use client'

import * as React from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FileInput } from '@/components/ui/file-input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Field, formatAmount, StatusBadge } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { responseError } from '@/hooks/use-cursor-list'
import { plural } from '@/lib/utils/plural'
import type { AnalyticImportResult } from '@/lib/analytics/import-analytics.service'

/** Rows shown in the preview table, refused rows first. */
const SHOWN_ROWS = 300
const NETWORK_ERROR = "Le serveur n'a pas répondu. Vérifiez votre connexion puis réessayez."

const shareText = (row: AnalyticImportResult['rows'][number]) =>
  row.percent !== undefined ? `${row.percent.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %` : row.amountCents !== undefined ? formatAmount(row.amountCents / 100) : ''

/**
 * "Importer un fichier" of the axes page (#197): analytic tags of existing
 * entries from a CSV file, in two steps. The preview (nothing written) says,
 * row by row, what the file does or why a row is refused; the import sends
 * the same file again and writes all of it or nothing
 * (POST /api/analytics/import, docs/analytique.md).
 */
export function AnalyticImportDialog({
  companyId,
  canCreateTags,
  onClose,
  onImported,
}: {
  companyId: string
  /** Right to manage the ledger: the file may then create the tags it names. */
  canCreateTags: boolean
  onClose: () => void
  onImported: () => void
}) {
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const [file, setFile] = React.useState<File | null>(null)
  const [createMissingTags, setCreateMissingTags] = React.useState(false)
  const [preview, setPreview] = React.useState<AnalyticImportResult | null>(null)
  const [busy, setBusy] = React.useState<'preview' | 'import' | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const send = async (mode: 'preview' | 'import'): Promise<AnalyticImportResult | null> => {
    if (!file || !fiscalYearId) return null
    const form = new FormData()
    form.set('companyId', companyId)
    form.set('fiscalYearId', fiscalYearId)
    form.set('file', file)
    form.set('mode', mode)
    if (createMissingTags) form.set('createMissingTags', 'true')
    setBusy(mode)
    setError(null)
    try {
      const response = await fetch('/api/analytics/import', { method: 'POST', body: form })
      if (!response.ok) {
        setError(await responseError(response, mode === 'preview' ? "Le fichier n'a pas pu être analysé." : "L'import a échoué, rien n'a été enregistré."))
        return null
      }
      return (await response.json()) as AnalyticImportResult
    } catch {
      setError(NETWORK_ERROR)
      return null
    } finally {
      setBusy(null)
    }
  }

  const analyze = async (event: React.FormEvent) => {
    event.preventDefault()
    const result = await send('preview')
    if (result) setPreview(result)
  }

  const runImport = async () => {
    const result = await send('import')
    if (!result) return
    toast.success(`${plural(result.totals.linesTagged, 'ligne étiquetée', 'lignes étiquetées')}${result.totals.tagsToCreate > 0 ? `, ${plural(result.totals.tagsToCreate, 'étiquette créée', 'étiquettes créées')}` : ''}`)
    onImported()
    onClose()
  }

  const rows = preview ? [...preview.rows.filter((r) => r.status === 'error'), ...preview.rows.filter((r) => r.status === 'ok')] : []
  const nothingToDo = preview !== null && preview.totals.refused === 0 && preview.totals.linesTagged === 0

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-4xl">
        {preview === null ? (
          <form onSubmit={analyze} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Importer des étiquettes</DialogTitle>
              <DialogDescription>
                Un fichier CSV donne des étiquettes aux lignes de charges et de produits d&apos;écritures existantes. Rien n&apos;est enregistré avant la confirmation.
              </DialogDescription>
            </DialogHeader>
            <div className="text-muted-foreground space-y-1 rounded-lg border p-3 text-xs">
              <p>
                Une ligne par part, avec l&apos;en-tête <span className="text-foreground font-mono">Écriture;Compte;Axe;Étiquette;Pourcentage</span> (ou{' '}
                <span className="text-foreground font-mono">Montant</span> en euros).
              </p>
              <p>
                Plusieurs lignes pour la même ligne d&apos;écriture et le même axe la répartissent&nbsp;: 100&nbsp;% au total, ou le montant de la ligne. Si l&apos;écriture a plusieurs lignes sur le compte, ajoutez la colonne{' '}
                <span className="text-foreground font-mono">Libellé</span> ou <span className="text-foreground font-mono">Montant ligne</span>.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="analytic-import-fiscal-year">Exercice des écritures</Label>
              <FiscalYearSelector id="analytic-import-fiscal-year" companyId={companyId} showLabel={false} showPeriod={false} value={fiscalYearId} onValueChange={setFiscalYearId} />
            </div>
            <Field label="Fichier CSV" htmlFor="analytic-import-file" required hint="Séparateur point-virgule, virgule ou tabulation, encodage UTF-8. 5 000 lignes au plus.">
              <FileInput id="analytic-import-file" fileName={file?.name ?? null} accept=".csv,text/csv,text/plain" onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={busy !== null} />
            </Field>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Checkbox id="analytic-import-create-tags" checked={createMissingTags} disabled={!canCreateTags} onCheckedChange={(checked) => setCreateMissingTags(checked === true)} />
                <Label htmlFor="analytic-import-create-tags">Créer les étiquettes manquantes</Label>
              </div>
              <p className="text-muted-foreground text-xs">
                {canCreateTags
                  ? "Les étiquettes que le fichier nomme et que l'axe n'a pas encore sont créées. Les axes, eux, ne sont jamais créés par un import."
                  : 'Votre rôle ne permet pas de créer des étiquettes\u00a0: le fichier ne peut nommer que des étiquettes existantes.'}
              </p>
            </div>
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Annuler
              </Button>
              <Button type="submit" loading={busy === 'preview'} disabled={!file || !fiscalYearId}>
                Analyser le fichier
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>Aperçu de l&apos;import</DialogTitle>
              <DialogDescription>
                {preview.fileName}, exercice {preview.fiscalYear.year}. Rien n&apos;est encore enregistré.
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm">
              {plural(preview.totals.linesTagged, 'ligne à étiqueter', 'lignes à étiqueter')} dans {plural(preview.totals.entries, 'écriture')}
              {preview.totals.tagsToCreate > 0 ? `, ${plural(preview.totals.tagsToCreate, 'étiquette à créer', 'étiquettes à créer')}` : ''}
              {preview.totals.unchanged > 0 ? `, ${plural(preview.totals.unchanged, 'ligne déjà étiquetée', 'lignes déjà étiquetées')}` : ''}
              {', '}
              <span className={preview.totals.refused > 0 ? 'text-destructive font-medium' : undefined}>{plural(preview.totals.refused, 'ligne refusée', 'lignes refusées')}</span>.
            </p>
            {preview.tagsToCreate.length > 0 ? (
              <p className="text-muted-foreground text-xs">
                Étiquettes créées&nbsp;: {preview.tagsToCreate.map((t) => `${t.name} (${t.axis})`).join(', ')}.
              </p>
            ) : null}
            {preview.totals.refused > 0 ? (
              <p role="alert" className="text-destructive text-sm">
                L&apos;import est tout ou rien&nbsp;: corrigez les lignes refusées dans le fichier, puis analysez-le de nouveau.
              </p>
            ) : nothingToDo ? (
              <p className="text-muted-foreground text-sm">Les lignes ont déjà ces étiquettes&nbsp;: il n&apos;y a rien à importer.</p>
            ) : null}
            <Table stickyHeader containerClassName="max-h-80 rounded-lg border">
              <TableHeader>
                <TableRow>
                  <TableHead>Ligne</TableHead>
                  <TableHead>Écriture</TableHead>
                  <TableHead>Compte</TableHead>
                  <TableHead>Axe</TableHead>
                  <TableHead>Étiquette</TableHead>
                  <TableHead numeric>Part</TableHead>
                  <TableHead>Résultat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, SHOWN_ROWS).map((row) => (
                  <TableRow key={row.line}>
                    <TableCell className="num text-xs">{row.line}</TableCell>
                    <TableCell className="font-mono text-xs">{row.entryNumber}</TableCell>
                    <TableCell className="font-mono text-xs">{row.accountCode}</TableCell>
                    <TableCell>{row.axis}</TableCell>
                    <TableCell>{row.tag}</TableCell>
                    <TableCell numeric>{shareText(row)}</TableCell>
                    <TableCell className="max-w-80 whitespace-normal">
                      {row.status === 'error' ? (
                        <span className="text-destructive text-xs">{row.message}</span>
                      ) : row.unchanged ? (
                        <StatusBadge tone="neutral">Déjà étiquetée</StatusBadge>
                      ) : row.createsTag ? (
                        <StatusBadge tone="info">Étiquette créée</StatusBadge>
                      ) : (
                        <StatusBadge tone="success">OK</StatusBadge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length > SHOWN_ROWS ? (
              <p className="text-muted-foreground text-xs">
                {SHOWN_ROWS} lignes affichées sur {rows.length}, les lignes refusées en premier.
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPreview(null)
                  setError(null)
                }}
              >
                Changer de fichier
              </Button>
              <Button type="button" loading={busy === 'import'} disabled={preview.totals.refused > 0 || nothingToDo} onClick={() => void runImport()}>
                Importer les étiquettes
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
