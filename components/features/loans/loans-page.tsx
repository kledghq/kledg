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
import type { LoanRow, LoansView } from '@/lib/loans/load-loans.service'
import type { LenderLink, LoanKind, Repayment } from '@/lib/loans/law-missing'
import { formatEuros } from '@/lib/utils/law-format'

const LOAD_ERROR = 'Le registre des prêts ne s’est pas chargé. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

const DECLARATION: Record<NonNullable<LoanRow['declaration']>, { tone: 'warning' | 'neutral' | 'success'; label: string }> = {
  'to-declare': { tone: 'warning', label: 'À déclarer' },
  'under-threshold': { tone: 'success', label: 'Sous le seuil' },
  exempt: { tone: 'neutral', label: 'Dispensé' },
  intermediary: { tone: 'neutral', label: 'Déclaré par l’intermédiaire' },
}

interface Draft {
  kind: LoanKind
  lenderName: string
  lenderAddress: string
  accountCode: string
  concludedOn: string
  principalCents: number | null
  ratePercent: string
  durationMonths: string
  repayment: Repayment
  firstRepaymentOn: string
  conditions: string
  /** CGI art. 212, I: who the lender is to the company; 'unset': not answered. */
  lenderLink: LenderLink | 'unset'
  marketRatePercent: string
}

const emptyDraft = (): Draft => ({ kind: 'associate-current-account', lenderName: '', lenderAddress: '', accountCode: '', concludedOn: '', principalCents: null, ratePercent: '', durationMonths: '', repayment: 'on-demand', firstRepaymentOn: '', conditions: '', lenderLink: 'unset', marketRatePercent: '' })

const draftOf = (l: LoanRow): Draft => ({
  kind: l.kind,
  lenderName: l.lenderName,
  lenderAddress: l.lenderAddress ?? '',
  accountCode: l.accountCode ?? '',
  concludedOn: l.concludedOn,
  principalCents: l.principalCents,
  ratePercent: l.rateBp === null ? '' : String(l.rateBp / 100).replace('.', ','),
  durationMonths: l.durationMonths === null ? '' : String(l.durationMonths),
  repayment: l.repayment,
  firstRepaymentOn: l.firstRepaymentOn ?? '',
  conditions: l.conditions ?? '',
  lenderLink: l.lenderLink ?? 'unset',
  marketRatePercent: l.marketRateBp === null ? '' : String(l.marketRateBp / 100).replace('.', ','),
})

const percentToBp = (text: string): number | null => {
  const bp = text.trim() === '' ? null : Math.round(Number(text.replace(',', '.')) * 100)
  return bp === null || Number.isNaN(bp) ? null : bp
}

/** The lender's link only matters for an enterprise (CGI art. 212, I): a bank is never one. */
const enterpriseLink = (d: Draft) => d.kind !== 'bank' && (d.lenderLink === 'related' || d.lenderLink === 'associate')

function bodyOf(d: Draft) {
  const rate = d.ratePercent.trim() === '' ? null : Math.round(Number(d.ratePercent.replace(',', '.')) * 100)
  return {
    kind: d.kind,
    lenderName: d.lenderName.trim(),
    lenderAddress: d.lenderAddress.trim() || null,
    accountCode: d.accountCode.trim() || null,
    concludedOn: d.concludedOn,
    principalCents: d.principalCents,
    rateBp: rate === null || Number.isNaN(rate) ? null : rate,
    durationMonths: d.durationMonths.trim() === '' ? null : Number(d.durationMonths),
    repayment: d.repayment,
    firstRepaymentOn: d.firstRepaymentOn || null,
    conditions: d.conditions.trim() || null,
    lenderLink: d.kind === 'bank' ? 'other' : d.lenderLink === 'unset' ? null : d.lenderLink,
    marketRateBp: enterpriseLink(d) ? percentToBp(d.marketRatePercent) : null,
  }
}

function LoanForm({ companyId, view, loan, onDone }: { companyId: string; view: LoansView; loan: LoanRow | null; onDone: () => void }) {
  const [d, setD] = React.useState<Draft>(loan ? draftOf(loan) : emptyDraft())
  const [saving, setSaving] = React.useState(false)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((prev) => ({ ...prev, [key]: value }))
  const base = `/api/companies/${encodeURIComponent(companyId)}/loans`
  const id = loan?.id ?? 'new'
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(loan ? `${base}/${encodeURIComponent(loan.id)}` : base, loan ? 'PUT' : 'POST', bodyOf(d), SAVE_ERROR)
      toast.success(loan ? 'Prêt modifié' : 'Prêt enregistré')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Prêteur" htmlFor={`loan-kind-${id}`}>
        <Select value={d.kind} onValueChange={(v) => set('kind', v as LoanKind)}>
          <SelectTrigger id={`loan-kind-${id}`}>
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
      <Field label="Nom du prêteur" htmlFor={`loan-name-${id}`}>
        <Input id={`loan-name-${id}`} value={d.lenderName} onChange={(e) => set('lenderName', e.target.value)} maxLength={200} />
      </Field>
      <Field label="Adresse du prêteur" htmlFor={`loan-address-${id}`}>
        <Input id={`loan-address-${id}`} value={d.lenderAddress} onChange={(e) => set('lenderAddress', e.target.value)} maxLength={500} />
      </Field>
      <Field label="Compte (164, 168, 455...)" htmlFor={`loan-account-${id}`}>
        <Input id={`loan-account-${id}`} value={d.accountCode} onChange={(e) => set('accountCode', e.target.value)} maxLength={10} inputMode="numeric" />
      </Field>
      <Field label="Date du contrat" htmlFor={`loan-date-${id}`}>
        <DateInput id={`loan-date-${id}`} value={d.concludedOn} onValueChange={(v) => set('concludedOn', v)} />
      </Field>
      <Field label="Montant prêté" htmlFor={`loan-amount-${id}`}>
        <AmountInput id={`loan-amount-${id}`} value={d.principalCents} onValueChange={(v) => set('principalCents', v)} />
      </Field>
      <Field label="Taux annuel (%)" htmlFor={`loan-rate-${id}`}>
        <Input id={`loan-rate-${id}`} value={d.ratePercent} onChange={(e) => set('ratePercent', e.target.value)} inputMode="decimal" maxLength={6} />
      </Field>
      <Field label="Durée (mois)" htmlFor={`loan-duration-${id}`}>
        <Input id={`loan-duration-${id}`} value={d.durationMonths} onChange={(e) => set('durationMonths', e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={3} />
      </Field>
      <Field label="Remboursement" htmlFor={`loan-repayment-${id}`}>
        <Select value={d.repayment} onValueChange={(v) => set('repayment', v as Repayment)}>
          <SelectTrigger id={`loan-repayment-${id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.repayments.map((r) => (
              <SelectItem key={r.repayment} value={r.repayment}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Première échéance" htmlFor={`loan-first-${id}`}>
        <DateInput id={`loan-first-${id}`} value={d.firstRepaymentOn} onValueChange={(v) => set('firstRepaymentOn', v)} />
      </Field>
      {d.kind !== 'bank' ? (
        <Field label="Lien du prêteur avec la société" htmlFor={`loan-link-${id}`} hint="Les intérêts versés à une entreprise liée ou associée ne sont déductibles qu’au taux de l’article 39, 1, 3° du CGI ou au taux du marché que la société justifie (CGI, art. 212, I).">
          <Select value={d.lenderLink} onValueChange={(v) => set('lenderLink', v as Draft['lenderLink'])}>
            <SelectTrigger id={`loan-link-${id}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unset">Non renseigné</SelectItem>
              {view.lenderLinks.map((l) => (
                <SelectItem key={l.link} value={l.link}>
                  {l.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
      {enterpriseLink(d) ? (
        <Field label="Taux du marché justifié (%)" htmlFor={`loan-market-${id}`} hint="Le taux qu’aurait obtenu la société d’une banque indépendante dans des conditions analogues, si elle peut le justifier. Vide : aucun.">
          <Input id={`loan-market-${id}`} value={d.marketRatePercent} onChange={(e) => set('marketRatePercent', e.target.value)} inputMode="decimal" maxLength={6} />
        </Field>
      ) : null}
      <Field label="Autres conditions" htmlFor={`loan-conditions-${id}`} className="sm:col-span-2">
        <Input id={`loan-conditions-${id}`} value={d.conditions} onChange={(e) => set('conditions', e.target.value)} maxLength={1000} />
      </Field>
      <div className="sm:col-span-2">
        <Button size="sm" onClick={() => void save()} loading={saving}>
          {loan ? 'Enregistrer' : 'Ajouter le prêt'}
        </Button>
      </div>
    </div>
  )
}

function LoanCard({ companyId, view, loan, canWrite, reload }: { companyId: string; view: LoansView; loan: LoanRow; canWrite: boolean; reload: () => void }) {
  const [editing, setEditing] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [confirming, setConfirming] = React.useState(false)
  const remove = async () => {
    setDeleting(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/loans/${encodeURIComponent(loan.id)}`, 'DELETE', undefined, SAVE_ERROR)
      toast.success('Prêt supprimé')
      setConfirming(false)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeleting(false)
    }
  }
  const state = loan.declaration ? DECLARATION[loan.declaration] : null
  return (
    <div className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {loan.lenderName} <span className="text-muted-foreground text-sm">({loan.kindLabel})</span>
        </span>
        <span className="flex items-center gap-2">
          {state ? <StatusBadge tone={state.tone}>{state.label}</StatusBadge> : null}
          <Amount value={euros(loan.principalCents)} />
        </span>
      </div>
      <p className="text-muted-foreground text-sm">
        Contrat du <DateDisplay value={loan.concludedOn} /> · {loan.repaymentLabel}
        {loan.rateBp !== null ? ` · ${(loan.rateBp / 100).toLocaleString('fr-FR')} %` : ''}
        {loan.durationMonths !== null ? ` · ${loan.durationMonths} mois` : ''}
        {loan.accountCode ? ` · compte ${loan.accountCode}` : ''}
      </p>
      {loan.lenderLink === 'related' || loan.lenderLink === 'associate' ? (
        <p className="text-sm">
          {loan.lenderLinkLabel}
          {loan.marketRateBp !== null ? ` · taux du marché justifié ${(loan.marketRateBp / 100).toLocaleString('fr-FR')} %` : ''} : intérêts limités par l’article 212, I du CGI sur la page Impôt sur les sociétés.
        </p>
      ) : null}
      {loan.exemptReason ? <p className="text-sm">{loan.exemptReason}</p> : null}
      {loan.declaration === 'to-declare' && loan.missing.length > 0 ? <p className="text-sm">À compléter&nbsp;: {loan.missing.join(' ; ')}.</p> : null}
      {loan.schedule.length > 0 ? (
        <table className="w-full text-sm" aria-label={`Échéancier du prêt de ${loan.lenderName}`}>
          <thead>
            <tr className="text-muted-foreground text-left">
              <th className="font-normal">Année</th>
              <th className="text-right font-normal">Capital remboursé</th>
              <th className="text-right font-normal">Intérêts</th>
            </tr>
          </thead>
          <tbody>
            {loan.schedule.map((s) => (
              <tr key={s.year}>
                <td>{s.year}</td>
                <td className="text-right">
                  <Amount value={euros(s.principalCents)} />
                </td>
                <td className="text-right">
                  <Amount value={euros(s.interestCents)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {canWrite ? (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Fermer' : 'Modifier'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            Supprimer
          </Button>
          <ConfirmDeleteDialog open={confirming} onOpenChange={setConfirming} title="Supprimer ce prêt ?" description={`Le prêt de ${loan.lenderName} sort du registre. Les écritures ne changent pas.`} loading={deleting} onConfirm={() => void remove()} />
        </div>
      ) : null}
      {editing ? (
        <LoanForm
          companyId={companyId}
          view={view}
          loan={loan}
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
 * Loans register and declaration of loan contracts, 2062
 * (docs/emprunts-2062.md): the loans the company received with their terms
 * and schedule, those of a calendar year it declares, the movements of the
 * loan accounts the register does not cover, the due day; the PDF
 * worksheet. Kledg prepares; the company files.
 */
export function LoansPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const [year, setYear] = React.useState<number | null>(null)
  const [adding, setAdding] = React.useState(false)
  const base = `/api/companies/${encodeURIComponent(companyId)}/loans`
  const { data: view, error, loading, reload } = useJson<LoansView>(year ? `${base}?year=${year}` : base, LOAD_ERROR)
  const ofYear = view?.loans.filter((l) => l.declaration !== null) ?? []
  const others = view?.loans.filter((l) => l.declaration === null) ?? []
  const uncovered = view?.movements.filter((m) => m.coveredByLoanId === null && m.creditCents > 0) ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Emprunts (2062)"
        description="Les prêts reçus par la société, leurs conditions et leur échéancier, et la déclaration des contrats de prêts conclus dans l’année."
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
          <SelectTrigger aria-label="Année des contrats" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.years.map((y) => (
              <SelectItem key={y} value={String(y)}>
                Contrats de {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
        <AlertDescription>
          <p>La déclaration 2062 se dépose auprès du service des impôts des entreprises avec la déclaration de résultat. Kledg ne l’envoie pas.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Le registre ne s’est pas chargé" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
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
                <h2>Contrats conclus en {view.year}</h2>
              </CardTitle>
              <CardDescription>
                {view.status === 'required' ? 'Déclaration 2062 à déposer.' : view.status === 'to-check' ? 'À vérifier : les écritures montrent un prêt que le registre ne dit pas.' : 'Rien à déclarer d’après le registre et les écritures.'}{' '}
                {view.thresholdCents !== null ? <>Seuil&nbsp;: contrats de plus de {formatEuros(view.thresholdCents)} au total dans l’année, hors prêts bancaires.{' '}</> : null}
                {view.due ? (
                  <>
                    À déposer au plus tard le <DateDisplay value={view.due.date} />, avec la déclaration de résultat de l’exercice clos le <DateDisplay value={view.due.exerciceEnd} />.
                  </>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y">
              {ofYear.map((l) => (
                <LoanCard key={l.id} companyId={companyId} view={view} loan={l} canWrite={canWrite} reload={reload} />
              ))}
              {ofYear.length === 0 ? <p className="text-muted-foreground py-3 text-sm">Aucun prêt enregistré conclu en {view.year}.</p> : null}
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

          {uncovered.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Prêts dans les écritures, absents du registre</h2>
                </CardTitle>
                <CardDescription>Sommes reçues en {view.year} sur les comptes d’emprunts et de comptes courants. Enregistrez le prêt correspondant.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {uncovered.map((m) => (
                    <li key={`${m.accountCode}:${m.auxiliary ?? ''}`} className="flex justify-between gap-4 py-1.5">
                      <span>
                        {m.accountCode} {m.accountLabel}
                        {m.auxiliary ? ` (${m.auxiliary})` : ''}
                      </span>
                      <Amount value={euros(m.creditCents)} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>
                <h2>Registre des prêts</h2>
              </CardTitle>
              {canWrite ? (
                <Button variant="outline" size="sm" onClick={() => setAdding((v) => !v)}>
                  <Plus aria-hidden />
                  {adding ? 'Fermer' : 'Ajouter un prêt'}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="divide-y">
              {adding ? (
                <div className="py-3">
                  <LoanForm
                    companyId={companyId}
                    view={view}
                    loan={null}
                    onDone={() => {
                      setAdding(false)
                      reload()
                    }}
                  />
                </div>
              ) : null}
              {others.map((l) => (
                <LoanCard key={l.id} companyId={companyId} view={view} loan={l} canWrite={canWrite} reload={reload} />
              ))}
              {others.length === 0 && !adding ? <p className="text-muted-foreground py-3 text-sm">Aucun autre prêt enregistré.</p> : null}
            </CardContent>
          </Card>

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
