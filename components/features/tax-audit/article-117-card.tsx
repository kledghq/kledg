'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Check, Download, Plus, Trash2 } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Amount, DateDisplay, Field, StatusBadge, useConfirm, type StatusTone } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { DistributionInquiriesView, InquiryView } from '@/lib/tax-audit/manage-distribution-inquiries.service'

const LOAD_ERROR = 'Les demandes ne se sont pas chargées. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

const STATUS: Record<InquiryView['status'], { label: string; tone: StatusTone }> = {
  open: { label: 'À répondre', tone: 'warning' },
  late: { label: 'En retard', tone: 'danger' },
  answered: { label: 'Répondu', tone: 'success' },
}

/**
 * Requests of CGI art. 117 (docs/controle-fiscal.md): the administration
 * asks the company to name, within thirty days, the beneficiaries of an
 * excess of distribution. The card lists the requests recorded with their
 * due day, the beneficiaries and sums presumed distributed (associés
 * current accounts in debit, CGI 111 a) and the draft answer to download.
 */
export function Article117Card({ companyId, today }: { companyId: string; today: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const { data, error, loading, reload } = useJson<DistributionInquiriesView>(`/api/tax-audit/distribution-inquiries?companyId=${encodeURIComponent(companyId)}`, LOAD_ERROR)
  const [open, setOpen] = React.useState(false)
  // A fresh form each time the dialog opens
  const [formKey, setFormKey] = React.useState(0)
  const [busy, setBusy] = React.useState<string | null>(null)
  const { confirm, dialog } = useConfirm()

  const markAnswered = async (inquiry: InquiryView) => {
    setBusy(inquiry.id)
    try {
      await sendJson(`/api/tax-audit/distribution-inquiries/${inquiry.id}?companyId=${encodeURIComponent(companyId)}`, 'PATCH', { answeredOn: today }, SAVE_ERROR)
      toast.success('Réponse notée.')
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (inquiry: InquiryView) => {
    const ok = await confirm({ title: 'Supprimer la demande ?', description: `La demande reçue le ${inquiry.receivedOn.split('-').reverse().join('/')} sera retirée de Kledg.`, confirmLabel: 'Supprimer', tone: 'destructive' })
    if (!ok) return
    setBusy(inquiry.id)
    try {
      await sendJson(`/api/tax-audit/distribution-inquiries/${inquiry.id}?companyId=${encodeURIComponent(companyId)}`, 'DELETE', undefined, SAVE_ERROR)
      toast.success('Demande supprimée.')
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card id="article-117">
      <CardHeader>
        <CardTitle>Demande de l’article 117</CardTitle>
        <CardDescription>
          Quand l’administration constate des revenus distribués au-delà de ceux que la société a déclarés, elle l’invite à désigner les bénéficiaires de l’excédent dans les trente jours (CGI, art. 117). Les sommes mises à la disposition de l’associé, par
          exemple son compte courant débiteur, sont présumées distribuées (CGI, art. 111, a). Sans réponse, une amende égale à 100&nbsp;% des sommes est due (CGI, art. 1759). Kledg prépare la réponse&nbsp;: vous la vérifiez, la signez et l’envoyez.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {error ? (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        ) : !data || loading ? (
          <Skeleton className="h-20 w-full" />
        ) : data.inquiries.length === 0 ? (
          <p className="text-muted-foreground">Aucune demande enregistrée.</p>
        ) : (
          <ul className="space-y-4">
            {data.inquiries.map((inquiry) => (
              <li key={inquiry.id} className="space-y-2 rounded-md border p-3" data-testid="article-117-inquiry">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Reçue le <DateDisplay value={inquiry.receivedOn} />
                    {inquiry.reference ? ` (${inquiry.reference})` : ''}
                  </span>
                  <span>
                    Réponse au plus tard le <DateDisplay value={inquiry.dueOn} />
                  </span>
                  <StatusBadge tone={STATUS[inquiry.status].tone}>{STATUS[inquiry.status].label}</StatusBadge>
                  {inquiry.answeredOn ? (
                    <span className="text-muted-foreground">
                      Répondu le <DateDisplay value={inquiry.answeredOn} />
                    </span>
                  ) : null}
                </div>
                {inquiry.period || inquiry.amountCents !== null ? (
                  <p className="text-muted-foreground">
                    {inquiry.period ? `Période : ${inquiry.period}. ` : ''}
                    {inquiry.amountCents !== null ? (
                      <>
                        Excédent constaté&nbsp;: <Amount value={euros(inquiry.amountCents)} currency />.
                      </>
                    ) : null}
                  </p>
                ) : null}
                {inquiry.beneficiaries.length === 0 ? (
                  <p className="text-muted-foreground">Aucun compte courant d’associé débiteur sur les exercices concernés.</p>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr className="text-muted-foreground text-left">
                        <th className="py-1 font-medium">Bénéficiaire</th>
                        <th className="py-1 font-medium">Adresse</th>
                        <th className="py-1 text-right font-medium">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inquiry.beneficiaries.map((b) => (
                        <tr key={b.holderId ?? b.name} className="border-t">
                          <td className="py-1">{b.name}</td>
                          <td className="py-1">{b.address ?? <span className="text-muted-foreground">À compléter</span>}</td>
                          <td className="py-1 text-right">
                            <Amount value={euros(b.amountCents)} currency />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {inquiry.status !== 'answered' && inquiry.fineAtStakeCents > 0 ? (
                  <p className="text-muted-foreground">
                    Amende si les bénéficiaires ne sont pas désignés&nbsp;: <Amount value={euros(inquiry.fineAtStakeCents)} currency /> ({inquiry.fineRateBp / 100}&nbsp;% des sommes, CGI, art. 1759).
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {canExport ? (
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/tax-audit/distribution-inquiries/${inquiry.id}/answer?${new URLSearchParams({ companyId })}`} download>
                        <Download aria-hidden />
                        Projet de réponse (PDF)
                      </a>
                    </Button>
                  ) : null}
                  {canWrite && !inquiry.answeredOn ? (
                    <Button size="sm" variant="outline" loading={busy === inquiry.id} onClick={() => void markAnswered(inquiry)}>
                      <Check aria-hidden />
                      Marquer comme répondue
                    </Button>
                  ) : null}
                  {canWrite ? (
                    <Button size="sm" variant="ghost" aria-label="Supprimer la demande" disabled={busy === inquiry.id} onClick={() => void remove(inquiry)}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {canWrite ? (
          <Button
            size="sm"
            onClick={() => {
              setFormKey((k) => k + 1)
              setOpen(true)
            }}
          >
            <Plus aria-hidden />
            Enregistrer une demande
          </Button>
        ) : null}
      </CardContent>
      <InquiryDialog key={formKey} companyId={companyId} open={open} onOpenChange={setOpen} onSaved={reload} />
      {dialog}
    </Card>
  )
}

function InquiryDialog({ companyId, open, onOpenChange, onSaved }: { companyId: string; open: boolean; onOpenChange: (open: boolean) => void; onSaved: () => void }) {
  const [receivedOn, setReceivedOn] = React.useState('')
  const [reference, setReference] = React.useState('')
  const [period, setPeriod] = React.useState('')
  const [amountCents, setAmountCents] = React.useState<number | null>(null)
  const [note, setNote] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!receivedOn) {
      setError('Indiquez la date de réception de la demande.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = await sendJson<InquiryView>('/api/tax-audit/distribution-inquiries', 'POST', { companyId, receivedOn, reference, period, amountCents, note }, SAVE_ERROR)
      toast.success(saved ? `Demande enregistrée : réponse à envoyer au plus tard le ${saved.dueOn.split('-').reverse().join('/')}.` : 'Demande enregistrée.')
      onOpenChange(false)
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Demande de l’article 117</DialogTitle>
          <DialogDescription>Le délai de trente jours court à partir de la réception de la demande.</DialogDescription>
        </DialogHeader>
        <form id="article-117-form" onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reçue le" htmlFor="article-117-received" required>
              <DateInput id="article-117-received" value={receivedOn} onValueChange={setReceivedOn} />
            </Field>
            <Field label="Excédent constaté" htmlFor="article-117-amount" optional>
              <AmountInput id="article-117-amount" value={amountCents} onValueChange={setAmountCents} />
            </Field>
          </div>
          <Field label="Référence" htmlFor="article-117-reference" optional>
            <Input id="article-117-reference" autoComplete="off" maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Field label="Période visée" htmlFor="article-117-period" optional>
            <Input id="article-117-period" autoComplete="off" maxLength={200} placeholder="ex. Exercices 2025 et 2026" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </Field>
          <Field label="Note" htmlFor="article-117-note" optional>
            <Textarea id="article-117-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button type="submit" form="article-117-form" loading={saving}>
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
