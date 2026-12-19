'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, CalendarCheck, CircleCheck, Download, FileWarning, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { DateDisplay, EmptyState, Field, PageHeader, StatusBadge, formatAmount, formatDisplayDate } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { sendJson } from '@/components/features/year-end/shared'
import { docsUrl } from '@/lib/docs-links'
import { CorrectiveReturnsSection } from './corrective-returns-section'
import type { LateAction, LateObligation, LawStatus, RiskAt, RiskLine } from '@/lib/late-obligations/assess'
import type { Letter } from '@/lib/late-obligations/letters'
import type { LateObligationsView } from '@/lib/late-obligations/load-late-obligations.service'

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: LateObligationsView }

const FALLBACK_ERROR = 'Les obligations en retard ne se sont pas chargées. Réessayez dans un instant.'
const SAVE_ERROR = 'La mise en demeure n’a pas été enregistrée. Réessayez dans un instant.'

const euros = (cents: number) => formatAmount(cents / 100)

/** Why a line has no amount, in the words of the page. */
function lawNotice(law: LawStatus): string {
  if (law.reason === 'no-rule') return `Kledg ne calcule pas ce cas (${law.text})\u00a0: aucun montant n’est affiché.`
  if (law.reason === 'unmapped') return `Sanction non chiffrée par Kledg${law.text ? ` (${law.text})` : ''}.`
  return ''
}

function Sources({ law }: { law: LawStatus | null }) {
  if (!law?.available || law.sources.length === 0) return null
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

function RiskLineItem({ line }: { line: RiskLine }) {
  const amount = line.amountCents !== null ? (line.ceiling ? `jusqu’à ${euros(line.amountCents)}` : line.minimum ? `au moins ${euros(line.amountCents)}` : euros(line.amountCents)) : null
  return (
    <li className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm">
          {line.label}
          {line.stage ? <span className="text-muted-foreground">{` (${line.stage})`}</span> : null}
        </p>
        {line.detail ? <p className="text-muted-foreground text-xs">{line.detail}</p> : null}
        {line.nextIncrease ? (
          <p className="text-muted-foreground text-xs">
            Passe à <span className="num">{euros(line.nextIncrease.amountCents)}</span> le <DateDisplay value={line.nextIncrease.date} /> si rien n’est fait.
          </p>
        ) : null}
        {amount === null && !line.noAmount ? (
          <p className="text-muted-foreground text-xs">{line.needsAmount && line.law.available ? 'Indiquez le montant dû dans le suivi des échéances pour chiffrer cette ligne.' : lawNotice(line.law)}</p>
        ) : (
          <Sources law={line.law} />
        )}
      </div>
      <span className="num shrink-0 text-sm font-medium">{amount ?? (line.noAmount ? 'Sans montant' : 'Non chiffré')}</span>
    </li>
  )
}

const totalLabel = (risk: RiskAt) => (risk.complete ? euros(risk.knownCents) : risk.knownCents > 0 ? `au moins ${euros(risk.knownCents)}` : 'Non chiffré')

function downloadLetter(letter: Letter) {
  const url = URL.createObjectURL(new Blob([letter.body], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = letter.fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

function ActionItem({ action, item, onRecordNotice }: { action: LateAction; item: LateObligation; onRecordNotice: (() => void) | null }) {
  const letter = action.letter ? item.letters.find((l) => l.kind === action.letter) : undefined
  if (action.code === 'record-notice' && !onRecordNotice) return null
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{action.title}</p>
        {action.deadline ? (
          <span className="text-muted-foreground text-xs">
            Avant le <DateDisplay value={action.deadline} />
          </span>
        ) : null}
      </div>
      <p className="text-muted-foreground text-sm">{action.detail}</p>
      {action.law && !action.law.available ? <p className="text-muted-foreground text-xs">{lawNotice(action.law)}</p> : <Sources law={action.law} />}
      <div className="flex flex-wrap gap-2 pt-1">
        {action.counter ? (
          <Button asChild size="sm" variant="outline">
            <a href={action.counter.url} target="_blank" rel="noreferrer">
              {action.counter.label}
              <ArrowUpRight aria-hidden />
            </a>
          </Button>
        ) : null}
        {letter ? (
          <Button size="sm" variant="outline" onClick={() => downloadLetter(letter)} aria-label={`Télécharger le brouillon : ${letter.title}`}>
            <Download aria-hidden />
            Télécharger le brouillon
          </Button>
        ) : null}
        {action.code === 'record-notice' && onRecordNotice ? (
          <Button size="sm" variant="outline" onClick={onRecordNotice}>
            {item.formalNoticeReceivedOn ? 'Modifier la date' : 'Indiquer la date'}
          </Button>
        ) : null}
      </div>
    </li>
  )
}

function LateObligationCard({ item, today, onRecordNotice }: { item: LateObligation; today: string; onRecordNotice: ((item: LateObligation) => void) | null }) {
  const headingId = `late-${item.deadlineId.replace(/[^a-z0-9]+/gi, '-')}`
  return (
    <Card className="gap-3 py-4" aria-labelledby={headingId}>
      <CardContent className="space-y-4 px-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <h2 id={headingId} className="text-base font-semibold">
              {item.label}
            </h2>
            <p className="text-muted-foreground text-sm">
              {item.form ? `${item.form}, ` : ''}due le <DateDisplay value={item.dueDate} />
              {item.open ? `, en retard de ${item.daysLate} jour${item.daysLate > 1 ? 's' : ''}` : `, ${item.daysLate} jour${item.daysLate > 1 ? 's' : ''} de retard`}
              {item.formalNoticeReceivedOn ? (
                <>
                  , mise en demeure reçue le <DateDisplay value={item.formalNoticeReceivedOn} />
                </>
              ) : null}
            </p>
          </div>
          <StatusBadge tone={item.open ? 'danger' : 'warning'}>{item.stateLabel}</StatusBadge>
        </div>

        <section aria-label={`Risque de ${item.label}`} className="space-y-1">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="text-sm font-semibold">Risque au {formatDisplayDate(today, 'long')}</h3>
            <span className="num text-sm font-semibold">{totalLabel(item.risk)}</span>
          </div>
          <ul className="divide-y">
            {item.risk.lines.map((line, i) => (
              <RiskLineItem key={`${line.kind}-${i}`} line={line} />
            ))}
          </ul>
        </section>

        {item.projection.length > 0 ? (
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">Si rien n’est fait</h3>
            <table className="w-full text-sm">
              <caption className="sr-only">Évolution du risque de {item.label}</caption>
              <thead>
                <tr className="text-muted-foreground text-left text-xs">
                  <th scope="col" className="py-1 font-medium">
                    Au
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    Risque
                  </th>
                </tr>
              </thead>
              <tbody>
                {item.projection.map((p) => (
                  <tr key={p.date} className="border-t">
                    <td className="py-1">
                      <DateDisplay value={p.date} />
                    </td>
                    <td className="num py-1 text-right">{totalLabel(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        {item.steps.length > 0 ? (
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">Procédure de l’administration</h3>
            <ol className="space-y-2">
              {item.steps.map((step) => (
                <li key={step.code} className="text-sm">
                  <p className="flex items-center gap-1.5 font-medium">
                    {step.done ? <CircleCheck aria-hidden className="text-success size-4" /> : null}
                    {step.title}
                    {step.code === item.nextStep?.code ? <StatusBadge tone="warning">Prochaine étape</StatusBadge> : null}
                    {step.done ? <span className="sr-only">(fait)</span> : null}
                  </p>
                  <p className="text-muted-foreground">
                    {step.detail}
                    {step.date ? (
                      <>
                        {' '}
                        Date&nbsp;: <DateDisplay value={step.date} />.
                      </>
                    ) : null}
                  </p>
                  {step.law && !step.law.available ? <p className="text-muted-foreground text-xs">{lawNotice(step.law)}</p> : <Sources law={step.law} />}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {item.exposure.length > 0 ? (
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">Votre responsabilité personnelle</h3>
            <ul className="space-y-2">
              {item.exposure.map((e) => (
                <li key={e.code} className="text-sm">
                  <p className="font-medium">{e.title}</p>
                  <p className="text-muted-foreground">{e.detail}</p>
                  {e.law.available ? <Sources law={e.law} /> : <p className="text-muted-foreground text-xs">{lawNotice(e.law)}</p>}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="space-y-1">
          <h3 className="text-sm font-semibold">Que faire</h3>
          <ul className="divide-y">
            {item.actions.map((action) => (
              <ActionItem key={action.code} action={action} item={item} onRecordNotice={onRecordNotice && item.canRecordNotice ? () => onRecordNotice(item) : null} />
            ))}
          </ul>
        </section>
      </CardContent>
    </Card>
  )
}

/** Records the day a mise en demeure to file was received (PUT .../declarations/status). */
function FormalNoticeDialog({ companyId, item, onClose, onSaved }: { companyId: string; item: LateObligation; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = React.useState(item.formalNoticeReceivedOn ?? '')
  const [saving, setSaving] = React.useState(false)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/declarations/status`, 'PUT', { deadlineId: item.deadlineId, formalNoticeReceivedOn: date || null }, SAVE_ERROR)
      toast.success(date ? 'Mise en demeure enregistrée' : 'Mise en demeure retirée')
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
            <DialogTitle>Mise en demeure reçue</DialogTitle>
            <DialogDescription>{item.label}. La date de réception fait courir le délai pour déposer avant que la majoration n’augmente.</DialogDescription>
          </DialogHeader>
          <Field label="Reçue le" htmlFor="formal-notice-date" hint="Laissez vide pour retirer la mise en demeure enregistrée.">
            <DateInput id="formal-notice-date" value={date} onValueChange={setDate} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={saving}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Page Obligations en retard (docs/obligations-en-retard.md): each deadline
 * missed or met late with its risk today and later, the next step of the
 * administration and what the président can do; the letters are drafts to
 * download. Each line gives its stage and the day it grows; the procedure,
 * the reassessment limit and what the président risks personally follow. Kledg
 * never files, pays or sends.
 */
export function LateObligationsPage({ companyId }: { companyId: string }) {
  const [state, setState] = React.useState<LoadState>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [noticeFor, setNoticeFor] = React.useState<LateObligation | null>(null)
  const { can } = useCompanyAccess()
  const canMark = can({ entries: ['create'] })

  React.useEffect(() => {
    let cancelled = false
    fetch(`/api/companies/${encodeURIComponent(companyId)}/late-obligations`)
      .then(async (r) => {
        const body = (await r.json().catch(() => null)) as (LateObligationsView & { error?: string }) | null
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

  const data = state.status === 'ready' ? state.data : null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Obligations en retard"
        description="Les déclarations et paiements manqués ou faits en retard : ce qu’ils coûtent déjà, comment le risque augmente, ce que fera l’administration et ce que vous pouvez faire."
        docsHref={docsUrl('calendar')}
        actions={
          <Button asChild variant="outline">
            <Link href={`/${companyId}/echeances`}>
              <CalendarCheck aria-hidden />
              Échéances
            </Link>
          </Button>
        }
      />

      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg n’envoie rien</AlertTitle>
        <AlertDescription>
          <p>
            Kledg ne dépose, ne paie et n’envoie aucun courrier&nbsp;: déposez et payez sur votre espace professionnel, et envoyez vous-même les brouillons de courriers après les avoir complétés. Ces montants sont
            indicatifs&nbsp;; l’avis de l’administration fait foi.
          </p>
        </AlertDescription>
      </Alert>

      <div aria-busy={state.status === 'loading' || undefined}>
        {state.status === 'loading' ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : state.status === 'error' ? (
          <Card className="py-4">
            <CardContent className="flex flex-col items-start gap-2 px-4" role="alert">
              <p className="text-muted-foreground text-sm">{state.message}</p>
              <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
                Réessayer
              </Button>
            </CardContent>
          </Card>
        ) : !data || data.items.length === 0 ? (
          <EmptyState bordered icon={CircleCheck} title="Aucune obligation en retard" description="Toutes les échéances passées sont déposées et payées à temps, d’après le suivi des échéances." />
        ) : (
          <div className="space-y-4">
            <Card className="py-4">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4">
                <p className="flex items-center gap-2 text-sm">
                  <FileWarning aria-hidden className="size-4" />
                  {data.summary.open} à régulariser, {data.summary.count} en retard au total
                </p>
                <p className="text-sm">
                  Risque chiffré aujourd’hui&nbsp;: <span className="num font-semibold">{data.summary.complete ? euros(data.summary.knownCents) : `au moins ${euros(data.summary.knownCents)}`}</span>
                </p>
              </CardContent>
            </Card>
            {data.summary.notComputed.length > 0 ? (
              <Alert role="note">
                <Info aria-hidden />
                <AlertTitle>Cas que Kledg ne calcule pas</AlertTitle>
                <AlertDescription>
                  <p>Pour ces cas, les textes ne sont pas encore traduits dans Kledg, ou ne s’appliquent pas comme le calcul les lit&nbsp;; les lignes qui en dépendent ne sont pas chiffrées&nbsp;:</p>
                  <ul className="list-disc pl-5">
                    {data.summary.notComputed.map((r) => (
                      <li key={`${r.rule}-${r.text}`}>{r.text}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : null}
            {data.items.map((item) => (
              <LateObligationCard key={item.deadlineId} item={item} today={data.today} onRecordNotice={canMark ? setNoticeFor : null} />
            ))}
          </div>
        )}
      </div>

      <CorrectiveReturnsSection companyId={companyId} canWrite={canMark} />

      {noticeFor ? <FormalNoticeDialog companyId={companyId} item={noticeFor} onClose={() => setNoticeFor(null)} onSaved={() => setAttempt((n) => n + 1)} /> : null}
    </div>
  )
}
