'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowUpRight, FilePen } from 'lucide-react'
import type { TaxConduct } from '@/lib/late-obligations/law'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { DateDisplay, Field, StatusBadge, formatAmount } from '@/components/shared'
import { sendJson } from '@/components/features/year-end/shared'
import { CONDUCTS, CONDUCT_LABELS, CORRECTABLE_RULES } from '@/lib/late-obligations/corrective-return-kinds'
import type { CorrectionLine } from '@/lib/late-obligations/corrective-return'
import type { LawStatus } from '@/lib/late-obligations/assess'
import type { CorrectiveReturnItem, CorrectiveReturnsView } from '@/lib/late-obligations/corrective-returns.service'

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: CorrectiveReturnsView }

const FALLBACK_ERROR = 'Les déclarations rectificatives ne se sont pas chargées. Réessayez dans un instant.'
const SAVE_ERROR = 'Le brouillon n’a pas été enregistré. Réessayez dans un instant.'

const euros = (cents: number) => formatAmount(cents / 100)

function lawNotice(law: LawStatus): string {
  if (law.reason === 'no-rule') return `Kledg ne calcule pas ce cas (${law.text})\u00a0: aucun montant n’est affiché.`
  if (law.reason === 'unmapped') return `Sanction non chiffrée par Kledg${law.text ? ` (${law.text})` : ''}.`
  return ''
}

function Sources({ law }: { law: LawStatus | null }) {
  if (!law) return null
  if (!law.available) return <p className="text-muted-foreground text-xs">{lawNotice(law)}</p>
  return (
    <span className="text-muted-foreground text-xs">
      {law.sources.map((s, i) => (
        <React.Fragment key={s.url}>
          {i > 0 ? ', ' : ''}
          <a href={s.url} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
            {s.label}
          </a>
        </React.Fragment>
      ))}
    </span>
  )
}

function LineItem({ line }: { line: CorrectionLine }) {
  return (
    <li className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm">{line.label}</p>
        {line.detail ? <p className="text-muted-foreground text-xs">{line.detail}</p> : null}
        <Sources law={line.law} />
      </div>
      <span className="num shrink-0 text-sm font-medium">{line.amountCents !== null ? euros(line.amountCents) : 'Non chiffré'}</span>
    </li>
  )
}

const STATE_LABELS: Record<CorrectiveReturnItem['state'], string> = { draft: 'Brouillon', proposed: 'Proposée par Kledg', dismissed: 'Écartée' }

function CorrectionCard({ item, onEdit, onDismiss, onRemove }: { item: CorrectiveReturnItem; onEdit: (() => void) | null; onDismiss: (() => void) | null; onRemove: (() => void) | null }) {
  const a = item.assessment
  const headingId = `correction-${item.deadlineId.replace(/[^a-z0-9]+/gi, '-')}`
  return (
    <Card className="gap-3 py-4" aria-labelledby={headingId}>
      <CardContent className="space-y-3 px-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h3 id={headingId} className="text-base font-semibold">
              {item.label}
            </h3>
            <p className="text-muted-foreground text-sm">
              Déposée le <DateDisplay value={item.filedOn} />
              {item.filedCents !== null ? `, ${euros(item.filedCents)} déclarés` : ''}
              {item.computedCents !== null && item.computedCents !== item.filedCents ? `, ${euros(item.computedCents)} d’après la comptabilité aujourd’hui` : ''}
            </p>
            {item.state === 'proposed' ? (
              <p className="text-muted-foreground text-sm">
                {item.changedEntries} écriture{item.changedEntries > 1 ? 's' : ''} de la période validée{item.changedEntries > 1 ? 's' : ''} après le dépôt
                {item.computedCents === null ? '\u00a0; Kledg ne peut pas encore recalculer la déclaration (brouillons ou contrôles en attente).' : '.'}
              </p>
            ) : null}
            <p className="text-sm">{a.forms}</p>
          </div>
          <StatusBadge tone={item.state === 'proposed' ? 'warning' : 'neutral'}>{STATE_LABELS[item.state]}</StatusBadge>
        </div>

        {a.lines.length > 0 ? (
          <section aria-label={`Coût de la rectification de ${item.label}`} className="space-y-1">
            <div className="flex items-baseline justify-between gap-4">
              <h4 className="text-sm font-semibold">À payer avec la rectificative</h4>
              <span className="num text-sm font-semibold">{a.complete ? euros(a.totalCents) : a.totalCents > 0 ? `au moins ${euros(a.totalCents)}` : 'Non chiffré'}</span>
            </div>
            <ul className="divide-y">
              {a.lines.map((line, i) => (
                <LineItem key={`${line.code}-${i}`} line={line} />
              ))}
            </ul>
          </section>
        ) : null}
        {a.audit ? (
          <p className="text-muted-foreground text-sm">
            Régularisée pendant un contrôle, l’intérêt de retard serait de <span className="num">{euros(a.audit.interestCents)}</span> (réduit de {a.audit.reductionPercent}&nbsp;%)&nbsp;: corriger spontanément coûte moins. <Sources law={a.audit.law} />
          </p>
        ) : null}
        <div className="text-sm">
          <p>{a.rightToError.detail}</p>
          <Sources law={a.rightToError.law} />
        </div>
        {a.correctBy ? (
          <div className="text-sm">
            {a.correctBy.date ? (
              <p>
                Délai de reprise de l’administration jusqu’au <DateDisplay value={a.correctBy.date} />.
              </p>
            ) : null}
            <Sources law={a.correctBy.law} />
          </div>
        ) : null}
        {a.claimBy ? (
          <div className="text-sm">
            <p>
              {a.claimBy.detail}
              {a.claimBy.date ? (
                <>
                  {' '}
                  Réclamation au plus tard le <DateDisplay value={a.claimBy.date} />.
                </>
              ) : null}
            </p>
            <Sources law={a.claimBy.law} />
          </div>
        ) : null}
        <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
          {a.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {item.correction.correctionFiledOn ? (
          <p className="text-sm">
            Rectificative déposée le <DateDisplay value={item.correction.correctionFiledOn} />.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <a href={a.counter.url} target="_blank" rel="noreferrer">
              {a.counter.label}
              <ArrowUpRight aria-hidden />
            </a>
          </Button>
          {onEdit ? (
            <Button size="sm" onClick={onEdit}>
              {item.state === 'draft' ? 'Modifier le brouillon' : 'Préparer la rectificative'}
            </Button>
          ) : null}
          {onDismiss ? (
            <Button size="sm" variant="outline" onClick={onDismiss}>
              Écarter
            </Button>
          ) : null}
          {onRemove ? (
            <Button size="sm" variant="outline" onClick={onRemove}>
              Supprimer le brouillon
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

interface DraftForm {
  deadlineId: string
  label: string
  duties: boolean
  /** DAS2: the sums left out of the return as filed, held in correctedCents (CGI art. 1736, I, 1). */
  omittedSums: boolean
  correctedCents: number | null
  conduct: TaxConduct
  firstOffence: boolean
  omissions: number
  reason: string
  correctionFiledOn: string
}

function CorrectionDialog({ companyId, form: initial, onClose, onSaved }: { companyId: string; form: DraftForm; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = React.useState(initial)
  const [saving, setSaving] = React.useState(false)
  const set = (patch: Partial<DraftForm>) => setForm((f) => ({ ...f, ...patch }))
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await sendJson(
        `/api/companies/${encodeURIComponent(companyId)}/corrective-returns`,
        'PUT',
        {
          deadlineId: form.deadlineId,
          ...(form.duties || form.omittedSums ? { correctedCents: form.correctedCents } : { omissions: form.omissions }),
          conduct: form.conduct,
          firstOffence: form.firstOffence,
          reason: form.reason || null,
          correctionFiledOn: form.correctionFiledOn || null,
          status: 'draft',
        },
        SAVE_ERROR,
      )
      toast.success('Brouillon de rectificative enregistré')
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Déclaration rectificative</DialogTitle>
            <DialogDescription>{form.label}. Kledg prépare le brouillon et chiffre la régularisation&nbsp;; vous déposez vous-même.</DialogDescription>
          </DialogHeader>
          {form.duties ? (
            <Field label="Droits après correction" htmlFor="correction-amount" hint="Négatif pour un crédit de TVA.">
              <AmountInput id="correction-amount" allowNegative value={form.correctedCents} onValueChange={(v) => set({ correctedCents: v })} />
            </Field>
          ) : form.omittedSums ? (
            <Field label="Sommes omises sur la déclaration déposée" htmlFor="correction-amount" hint="Total des sommes ajoutées par la rectificative.">
              <AmountInput id="correction-amount" value={form.correctedCents} onValueChange={(v) => set({ correctedCents: v })} />
            </Field>
          ) : (
            <Field label="Omissions ou erreurs corrigées" htmlFor="correction-omissions">
              <Input id="correction-omissions" type="number" min={0} value={form.omissions} onChange={(e) => set({ omissions: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
          )}
          <Field label="Nature de l’erreur" htmlFor="correction-conduct" hint={'À vous de la qualifier\u00a0: Kledg ne la devine pas.'}>
            <Select value={form.conduct} onValueChange={(v) => set({ conduct: v as TaxConduct })}>
              <SelectTrigger id="correction-conduct" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONDUCTS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CONDUCT_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={form.firstOffence} onCheckedChange={(v) => set({ firstOffence: v === true })} />
            Première erreur sur cette règle (droit à l’erreur)
          </label>
          <Field label="Motif" htmlFor="correction-reason">
            <Textarea id="correction-reason" value={form.reason} maxLength={1000} onChange={(e) => set({ reason: e.target.value })} />
          </Field>
          <Field label="Rectificative déposée le" htmlFor="correction-filed" hint="Laissez vide tant qu’elle n’est pas déposée.">
            <DateInput id="correction-filed" value={form.correctionFiledOn} onValueChange={(v) => set({ correctionFiledOn: v })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={saving}>
              Enregistrer le brouillon
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const formOf = (item: CorrectiveReturnItem): DraftForm => ({
  deadlineId: item.deadlineId,
  label: item.label,
  duties: CORRECTABLE_RULES[item.ruleId]?.duties ?? false,
  omittedSums: CORRECTABLE_RULES[item.ruleId]?.kind === 'das2',
  correctedCents: item.correction.correctedCents,
  conduct: item.correction.conduct,
  firstOffence: item.correction.firstOffence,
  omissions: item.correction.omissions,
  reason: item.correction.reason ?? '',
  correctionFiledOn: item.correction.correctionFiledOn ?? '',
})

/**
 * Déclarations rectificatives (page Obligations en retard): the corrections
 * Kledg proposes when the books changed after a filing, the drafts, and the
 * filed returns the user can mark wrong. Each draft shows the cost of
 * correcting now, from @kledg/law. Kledg never files.
 */
export function CorrectiveReturnsSection({ companyId, canWrite }: { companyId: string; canWrite: boolean }) {
  const [state, setState] = React.useState<LoadState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [editing, setEditing] = React.useState<DraftForm | null>(null)
  const [marking, setMarking] = React.useState('')
  const reload = () => setAttempt((n) => n + 1)

  React.useEffect(() => {
    let cancelled = false
    fetch(`/api/companies/${encodeURIComponent(companyId)}/corrective-returns`)
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as (CorrectiveReturnsView & { error?: string }) | null
        if (!r.ok || !body) throw new Error(body?.error ?? FALLBACK_ERROR)
        return body
      })
      .then((data) => !cancelled && setState({ status: 'ready', data }))
      .catch((error: unknown) => {
        const message = error instanceof Error && error.message !== 'Failed to fetch' ? error.message : FALLBACK_ERROR
        if (!cancelled) setState({ status: 'error', message })
      })
    return () => {
      cancelled = true
    }
  }, [companyId, attempt])

  const act = async (method: 'PUT' | 'DELETE', item: CorrectiveReturnItem) => {
    try {
      const url = `/api/companies/${encodeURIComponent(companyId)}/corrective-returns`
      if (method === 'DELETE') await sendJson(`${url}?deadlineId=${encodeURIComponent(item.deadlineId)}`, 'DELETE', undefined, SAVE_ERROR)
      else await sendJson(url, 'PUT', { deadlineId: item.deadlineId, status: 'dismissed' }, SAVE_ERROR)
      toast.success(method === 'DELETE' ? 'Brouillon supprimé' : 'Proposition écartée')
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const data = state.status === 'ready' ? state.data : null
  const markable = data?.filed ?? []

  return (
    <section aria-labelledby="corrective-returns-title" className="space-y-3">
      <div className="space-y-1">
        <h2 id="corrective-returns-title" className="flex items-center gap-2 text-lg font-semibold">
          <FilePen aria-hidden className="size-5" />
          Déclarations rectificatives
        </h2>
        <p className="text-muted-foreground text-sm">
          Une déclaration déposée s’avère fausse&nbsp;: Kledg prépare la rectificative, chiffre l’intérêt de retard réduit et la majoration, et donne le délai pour agir. Kledg propose aussi une rectification quand la comptabilité
          d’une période change après son dépôt.
        </p>
      </div>
      {state.status === 'loading' ? (
        <Skeleton className="h-24 w-full" />
      ) : state.status === 'error' ? (
        <Alert role="alert">
          <AlertTitle>Chargement impossible</AlertTitle>
          <AlertDescription>
            <p>{state.message}</p>
            <Button size="sm" variant="outline" onClick={reload}>
              Réessayer
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {data && data.items.length === 0 ? <p className="text-muted-foreground text-sm">Aucune rectification en cours ni proposée.</p> : null}
          {data?.items.map((item) => (
            <CorrectionCard
              key={item.deadlineId}
              item={item}
              onEdit={canWrite ? () => setEditing(formOf(item)) : null}
              onDismiss={canWrite && item.state === 'proposed' ? () => act('PUT', item) : null}
              onRemove={canWrite && item.state === 'draft' ? () => act('DELETE', item) : null}
            />
          ))}
          {canWrite && markable.length > 0 ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Signaler une erreur dans une déclaration déposée" htmlFor="corrective-mark">
                <Select value={marking} onValueChange={setMarking}>
                  <SelectTrigger id="corrective-mark" className="w-80 max-w-full">
                    <SelectValue placeholder="Choisissez la déclaration" />
                  </SelectTrigger>
                  <SelectContent>
                    {markable.map((f) => (
                      <SelectItem key={f.deadlineId} value={f.deadlineId}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button
                variant="outline"
                disabled={!marking}
                onClick={() => {
                  const f = markable.find((m) => m.deadlineId === marking)
                  if (!f) return
                  const ruleId = f.deadlineId.slice(0, f.deadlineId.indexOf(':'))
                  setEditing({ deadlineId: f.deadlineId, label: f.label, duties: CORRECTABLE_RULES[ruleId]?.duties ?? false, omittedSums: CORRECTABLE_RULES[ruleId]?.kind === 'das2', correctedCents: f.filedCents, conduct: 'good-faith', firstOffence: true, omissions: 1, reason: '', correctionFiledOn: '' })
                }}
              >
                Préparer la rectificative
              </Button>
            </div>
          ) : null}
        </>
      )}
      {editing ? <CorrectionDialog companyId={companyId} form={editing} onClose={() => setEditing(null)} onSaved={reload} /> : null}
    </section>
  )
}
