'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Copy, Download, Info, Plus, Trash2 } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatCard, useConfirm } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { CHANGE_KINDS, CHANGE_LABELS, CHANGE_STEP_LABELS, PRESIDENT_SITUATIONS, PRESIDENT_SITUATION_LABELS, REDUCTION_REASONS, REDUCTION_REASON_LABELS, SEAT_PREMISES, SEAT_PREMISES_LABELS, type ChangeKind, type ChangeStep } from '@/lib/company-changes/kinds'
import type { CapitalPayUpView, ChangeView, CompanyChangesView } from '@/lib/company-changes/load-company-changes.service'
import type { SubscriptionState } from '@/lib/company-changes/rules'
import { ARTICLE_809_OBJECTS, ARTICLE_809_OBJECT_LABELS, REGISTRABLE_ACTS, REGISTRABLE_ACT_LABELS } from '@/lib/registration-duties/schemas'

const LOAD_ERROR = 'Les modifications de la société ne se sont pas chargées. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

const STEP_BADGE: Record<ChangeStep, 'muted' | 'info' | 'warning' | 'success'> = { decided: 'muted', applied: 'info', published: 'info', filed: 'success' }
const CAPITAL_KINDS: ReadonlySet<ChangeKind> = new Set(['capital-increase', 'capital-reduction'])

interface Holder {
  id: string
  name: string
}

const digits = (v: string) => v.replace(/\D/g, '')

/** Shares of each associé, for an increase or a reduction when the company has several. */
function AllocationInputs({ holders, value, onChange, label }: { holders: Holder[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void; label: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {holders.map((h) => (
          <Field key={h.id} label={h.name} htmlFor={`alloc-${h.id}`}>
            <Input id={`alloc-${h.id}`} inputMode="numeric" value={value[h.id] ?? ''} onChange={(e) => onChange({ ...value, [h.id]: digits(e.target.value) })} />
          </Field>
        ))}
      </div>
    </fieldset>
  )
}

function ChangeForm({ companyId, view, holders, onDone }: { companyId: string; view: CompanyChangesView; holders: Holder[]; onDone: () => void }) {
  const [kind, setKind] = React.useState<ChangeKind>('president')
  const [decidedOn, setDecidedOn] = React.useState(view.today)
  const [effectiveOn, setEffectiveOn] = React.useState('')
  const [f, setF] = React.useState<Record<string, string>>({})
  const [checks, setChecks] = React.useState<Record<string, boolean>>({})
  const [alloc, setAlloc] = React.useState<Record<string, string>>({})
  const [amounts, setAmounts] = React.useState<Record<string, number | null>>({})
  const [saving, setSaving] = React.useState(false)
  const set = (key: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [key]: e.target.value })
  const text = (key: string) => (f[key] ?? '').trim() || null
  const several = !view.soleAssociate

  const bodyOf = (): Record<string, unknown> => {
    const common = { kind, decidedOn, effectiveOn: effectiveOn || null, rcsCity: view.company.rcsCity ? null : text('rcsCity'), text: text('text'), note: text('note'), actsFiledBefore: Boolean(checks.actsFiledBefore) }
    const allocation = several ? Object.entries(alloc).filter(([, v]) => Number(v) > 0).map(([shareholderId, v]) => ({ shareholderId, shares: Number(v) })) : []
    switch (kind) {
      case 'president':
        return { ...common, firstName: checks.legalPerson ? null : text('firstName'), name: text('name'), legalPerson: Boolean(checks.legalPerson), situation: f.situation ?? 'french-eu', term: text('term'), remuneration: text('remuneration') }
      case 'seat':
        return { ...common, address: { street: f.street ?? '', street2: text('street2') ?? undefined, postalCode: f.postalCode ?? '', city: f.city ?? '' }, decider: checks.byPresident ? 'president' : 'associates', otherGreffe: Boolean(checks.otherGreffe), extractTransmitted: !checks.otherGreffe || checks.extractTransmitted !== false, premises: f.premises ?? 'company', domiciliationExtractNotDue: f.premises === 'domiciliation' && Boolean(checks.extractNotDue) }
      case 'capital-increase':
        return { ...common, newShares: Number(f.newShares || 0), premiumCents: amounts.premium ?? 0, paidPerShareCents: checks.partlyPaid ? (amounts.paidPerShare ?? 0) : null, subscribers: allocation }
      case 'capital-reduction':
        return { ...common, cancelledShares: Number(f.cancelledShares || 0), reason: f.reason ?? 'losses', holders: allocation }
      case 'name':
        return { ...common, newName: text('newName') }
      case 'purpose':
        return { ...common, newPurpose: text('newPurpose'), previousPurpose: text('previousPurpose') }
      case 'statutes': {
        // The act of corporateActRegistration (transformation, increase in kind or by reserves) and a contribution of CGI art. 809
        const act = f.registrableAct && f.registrableAct !== 'none' ? f.registrableAct : null
        const article809 = act === 'capital-increase-in-kind' && f.article809Object && f.article809Object !== 'none' ? { object: f.article809Object, threeYearHolding: Boolean(checks.threeYearHolding), vatBuilding: Boolean(checks.vatBuilding) } : null
        return { ...common, articles: text('articles'), description: text('description'), registrableAct: act, article809 }
      }
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      const result = await sendJson<{ decisionNumber: number; applied: boolean; warnings: string[] }>(`/api/companies/${encodeURIComponent(companyId)}/company-changes`, 'POST', bodyOf(), SAVE_ERROR)
      toast.success(`Décision n° ${result?.decisionNumber ?? ''} inscrite au registre${result?.applied ? ', données de la société mises à jour' : ''}`)
      for (const w of result?.warnings ?? []) toast.warning(w)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Modification" htmlFor="chg-kind">
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v as ChangeKind)
              setF({})
              setChecks({})
              setAlloc({})
              setAmounts({})
            }}
          >
            <SelectTrigger id="chg-kind" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHANGE_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {CHANGE_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Date de la décision" htmlFor="chg-decided">
          <DateInput id="chg-decided" value={decidedOn} onValueChange={setDecidedOn} />
        </Field>
        <Field label="Date d’effet" htmlFor="chg-effective" hint="Vide : le jour de la décision.">
          <DateInput id="chg-effective" value={effectiveOn} onValueChange={setEffectiveOn} />
        </Field>
      </div>

      {kind === 'president' ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex items-center gap-2 sm:col-span-3">
            <Checkbox id="chg-legal" checked={Boolean(checks.legalPerson)} onCheckedChange={(v) => setChecks({ ...checks, legalPerson: v === true })} />
            <Label htmlFor="chg-legal">Le nouveau président est une personne morale</Label>
          </div>
          {!checks.legalPerson ? (
            <Field label="Prénom" htmlFor="chg-first">
              <Input id="chg-first" value={f.firstName ?? ''} onChange={set('firstName')} />
            </Field>
          ) : null}
          {!checks.legalPerson ? (
            <Field label="Situation du nouveau président" htmlFor="chg-situation" hint="Elle fixe les pièces d’identité à déposer.">
              <Select value={f.situation ?? 'french-eu'} onValueChange={(v) => setF({ ...f, situation: v })}>
                <SelectTrigger id="chg-situation" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRESIDENT_SITUATIONS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {PRESIDENT_SITUATION_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          <Field label={checks.legalPerson ? 'Dénomination' : 'Nom'} htmlFor="chg-name">
            <Input id="chg-name" value={f.name ?? ''} onChange={set('name')} />
          </Field>
          <Field label="Durée du mandat" htmlFor="chg-term" hint="Vide : indéterminée.">
            <Input id="chg-term" value={f.term ?? ''} onChange={set('term')} />
          </Field>
          <Field label="Rémunération" htmlFor="chg-remuneration" optional>
            <Input id="chg-remuneration" value={f.remuneration ?? ''} onChange={set('remuneration')} />
          </Field>
          <p className="text-muted-foreground text-sm sm:col-span-3">{view.president ? `Les fonctions de ${view.president} prennent fin la veille de la prise de fonctions.` : 'Le registre des décisions ne connaît pas encore de président.'}</p>
        </div>
      ) : null}

      {kind === 'seat' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Adresse" htmlFor="chg-street">
            <Input id="chg-street" value={f.street ?? ''} onChange={set('street')} />
          </Field>
          <Field label="Complément" htmlFor="chg-street2" optional>
            <Input id="chg-street2" value={f.street2 ?? ''} onChange={set('street2')} />
          </Field>
          <Field label="Code postal" htmlFor="chg-postal">
            <Input id="chg-postal" value={f.postalCode ?? ''} onChange={set('postalCode')} />
          </Field>
          <Field label="Ville" htmlFor="chg-city">
            <Input id="chg-city" value={f.city ?? ''} onChange={set('city')} />
          </Field>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Checkbox id="chg-president" checked={Boolean(checks.byPresident)} onCheckedChange={(v) => setChecks({ ...checks, byPresident: v === true })} />
            <Label htmlFor="chg-president">Décidé par le président (les statuts lui en donnent le pouvoir&nbsp;; ratification seulement si les statuts la prévoient)</Label>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Checkbox id="chg-greffe" checked={Boolean(checks.otherGreffe)} onCheckedChange={(v) => setChecks({ ...checks, otherGreffe: v === true })} />
            <Label htmlFor="chg-greffe">Le nouveau siège dépend d’un autre greffe</Label>
          </div>
          {checks.otherGreffe ? (
            <div className="flex items-center gap-2 sm:col-span-2">
              {/* PRODUCT: checked by default, Kledg's choice: most greffes are run by the greffiers of the tribunaux de commerce */}
              <Checkbox id="chg-extract-transmitted" checked={checks.extractTransmitted !== false} onCheckedChange={(v) => setChecks({ ...checks, extractTransmitted: v === true })} />
              <Label htmlFor="chg-extract-transmitted">L’extrait d’immatriculation est transmis entre les greffes (A123-46)</Label>
            </div>
          ) : null}
          <Field label="Locaux du nouveau siège" htmlFor="chg-premises">
            <Select value={f.premises ?? 'company'} onValueChange={(v) => setF({ ...f, premises: v })}>
              <SelectTrigger id="chg-premises" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SEAT_PREMISES.map((k) => (
                  <SelectItem key={k} value={k}>
                    {SEAT_PREMISES_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {f.premises === 'domiciliation' ? (
            <div className="flex items-center gap-2 sm:col-span-2">
              <Checkbox id="chg-extract" checked={Boolean(checks.extractNotDue)} onCheckedChange={(v) => setChecks({ ...checks, extractNotDue: v === true })} />
              <Label htmlFor="chg-extract">Le domiciliataire est immatriculé au même greffe, ou est une personne morale de droit public (ou une association de telles personnes)</Label>
            </div>
          ) : null}
        </div>
      ) : null}

      {kind === 'capital-increase' ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Actions nouvelles" htmlFor="chg-new-shares" hint={view.nominalCents !== null ? `Valeur nominale : ${(view.nominalCents / 100).toLocaleString('fr-FR')} €` : 'Indiquez la valeur nominale sur la page Informations.'}>
              <Input id="chg-new-shares" inputMode="numeric" value={f.newShares ?? ''} onChange={(e) => setF({ ...f, newShares: digits(e.target.value) })} />
            </Field>
            <Field label="Prime d’émission par action" htmlFor="chg-premium" optional>
              <AmountInput id="chg-premium" value={amounts.premium ?? null} onValueChange={(v) => setAmounts({ ...amounts, premium: v })} />
            </Field>
            {checks.partlyPaid ? (
              <Field label="Libéré par action à la souscription" htmlFor="chg-paid" hint="Au moins le quart de la valeur nominale, et toute la prime.">
                <AmountInput id="chg-paid" value={amounts.paidPerShare ?? null} onValueChange={(v) => setAmounts({ ...amounts, paidPerShare: v })} />
              </Field>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="chg-partly" checked={Boolean(checks.partlyPaid)} onCheckedChange={(v) => setChecks({ ...checks, partlyPaid: v === true })} />
            <Label htmlFor="chg-partly">Les actions ne sont pas entièrement libérées à la souscription</Label>
          </div>
          {several ? <AllocationInputs holders={holders} value={alloc} onChange={setAlloc} label="Actions souscrites par associé" /> : null}
        </div>
      ) : null}

      {kind === 'capital-reduction' ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Actions annulées" htmlFor="chg-cancelled">
              <Input id="chg-cancelled" inputMode="numeric" value={f.cancelledShares ?? ''} onChange={(e) => setF({ ...f, cancelledShares: digits(e.target.value) })} />
            </Field>
            <Field label="Motif" htmlFor="chg-reason">
              <Select value={f.reason ?? 'losses'} onValueChange={(v) => setF({ ...f, reason: v })}>
                <SelectTrigger id="chg-reason" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REDUCTION_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {REDUCTION_REASON_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          {several ? <AllocationInputs holders={holders} value={alloc} onChange={setAlloc} label="Actions annulées par associé" /> : null}
        </div>
      ) : null}

      {kind === 'name' ? (
        <Field label="Nouvelle dénomination" htmlFor="chg-new-name" hint={`Actuelle : ${view.company.name}`}>
          <Input id="chg-new-name" value={f.newName ?? ''} onChange={set('newName')} />
        </Field>
      ) : null}

      {kind === 'purpose' ? (
        <div className="grid gap-3">
          <Field label="Nouvel objet social" htmlFor="chg-purpose">
            <Textarea id="chg-purpose" rows={4} value={f.newPurpose ?? ''} onChange={set('newPurpose')} />
          </Field>
          <Field label="Ancien objet social" htmlFor="chg-prev-purpose" hint="Repris dans l’annonce légale, à côté du nouveau.">
            <Textarea id="chg-prev-purpose" rows={3} value={f.previousPurpose ?? ''} onChange={set('previousPurpose')} />
          </Field>
        </div>
      ) : null}

      {kind === 'statutes' ? (
        <div className="grid gap-3">
          <Field label="Articles modifiés" htmlFor="chg-articles">
            <Input id="chg-articles" value={f.articles ?? ''} onChange={set('articles')} />
          </Field>
          <Field label="Modification" htmlFor="chg-description">
            <Textarea id="chg-description" rows={4} value={f.description ?? ''} onChange={set('description')} />
          </Field>
          <Field label="Acte à enregistrer" htmlFor="chg-act" hint="Pour la formalité et le droit d’enregistrement de l’acte (CGI, art. 635, 810 à 816).">
            <Select value={f.registrableAct ?? 'none'} onValueChange={(v) => setF({ ...f, registrableAct: v })}>
              <SelectTrigger id="chg-act" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Aucun (simple modification des statuts)</SelectItem>
                {REGISTRABLE_ACTS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {REGISTRABLE_ACT_LABELS[a]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {f.registrableAct === 'capital-increase-in-kind' ? (
            <div className="grid items-end gap-3 sm:grid-cols-2">
              <Field label="Apport d’un associé non soumis à l’impôt sur les sociétés (CGI, art. 809)" htmlFor="chg-809">
                <Select value={f.article809Object ?? 'none'} onValueChange={(v) => setF({ ...f, article809Object: v })}>
                  <SelectTrigger id="chg-809" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Aucun</SelectItem>
                    {ARTICLE_809_OBJECTS.map((o) => (
                      <SelectItem key={o} value={o}>
                        {ARTICLE_809_OBJECT_LABELS[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {f.article809Object && f.article809Object !== 'none' ? (
                <div className="space-y-2 pb-2">
                  <div className="flex items-center gap-2">
                    <Checkbox id="chg-809-holding" checked={Boolean(checks.threeYearHolding)} onCheckedChange={(v) => setChecks({ ...checks, threeYearHolding: v === true })} />
                    <Label htmlFor="chg-809-holding" className="text-sm font-normal">
                      L’apporteur s’engage à conserver les titres trois ans
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox id="chg-809-vat" checked={Boolean(checks.vatBuilding)} onCheckedChange={(v) => setChecks({ ...checks, vatBuilding: v === true })} />
                    <Label htmlFor="chg-809-vat" className="text-sm font-normal">
                      Immeuble dans le champ de la TVA
                    </Label>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {!view.company.rcsCity ? (
          <Field label="Ville du greffe (RCS)" htmlFor="chg-rcs" hint="Pour l’annonce légale.">
            <Input id="chg-rcs" value={f.rcsCity ?? ''} onChange={set('rcsCity')} />
          </Field>
        ) : null}
        <Field label="Texte ajouté à la décision" htmlFor="chg-text" optional>
          <Textarea id="chg-text" rows={2} value={f.text ?? ''} onChange={set('text')} />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="chg-acts-before" checked={Boolean(checks.actsFiledBefore)} onCheckedChange={(v) => setChecks({ ...checks, actsFiledBefore: v === true })} />
        <Label htmlFor="chg-acts-before">Les actes sont déposés au greffe avant la déclaration de modification (le récépissé de ce dépôt est joint)</Label>
      </div>
      <Button onClick={() => void save()} loading={saving} disabled={!decidedOn}>
        Inscrire la décision
      </Button>
    </div>
  )
}

function FormalitiesForm({ companyId, change, onDone }: { companyId: string; change: ChangeView; onDone: () => void }) {
  const [published, setPublished] = React.useState(change.noticePublishedOn ?? '')
  const [medium, setMedium] = React.useState(change.noticeMedium ?? '')
  const [filed, setFiled] = React.useState(change.filedOn ?? '')
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/company-changes/${encodeURIComponent(change.id)}`, 'PATCH', { noticePublishedOn: published || null, noticeMedium: medium.trim() || null, filedOn: filed || null }, SAVE_ERROR)
      toast.success('Formalités notées')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid items-end gap-3 sm:grid-cols-4">
      <Field label="Parution de l’annonce" htmlFor={`pub-${change.id}`}>
        <DateInput id={`pub-${change.id}`} value={published} onValueChange={setPublished} />
      </Field>
      <Field label="Support" htmlFor={`medium-${change.id}`}>
        <Input id={`medium-${change.id}`} value={medium} onChange={(e) => setMedium(e.target.value)} />
      </Field>
      <Field label="Dépôt au guichet unique" htmlFor={`filed-${change.id}`}>
        <DateInput id={`filed-${change.id}`} value={filed} onValueChange={setFiled} />
      </Field>
      <Button variant="outline" onClick={() => void save()} loading={saving}>
        Enregistrer
      </Button>
    </div>
  )
}

function ChangeCard({ companyId, change, canWrite, canExport, onChanged }: { companyId: string; change: ChangeView; canWrite: boolean; canExport: boolean; onChanged: () => void }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}`
  const [busy, setBusy] = React.useState(false)
  const { confirm, dialog } = useConfirm()
  const act = async (url: string, method: 'POST' | 'DELETE', body: unknown, success: string) => {
    setBusy(true)
    try {
      const result = await sendJson<{ warnings?: string[]; message?: string }>(url, method, body, SAVE_ERROR)
      toast.success(result?.message ?? success)
      for (const w of result?.warnings ?? []) toast.warning(w)
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const cancel = async () => {
    if (!(await confirm({ title: 'Annuler cette modification ?', description: 'La décision est retirée du registre (seule la dernière décision peut l’être), pour une erreur de saisie.', confirmLabel: 'Annuler la modification', tone: 'destructive' }))) return
    await act(`${base}/company-changes/${encodeURIComponent(change.id)}`, 'DELETE', undefined, 'Modification annulée')
  }
  const copyNotice = async () => {
    await navigator.clipboard.writeText(change.notice.join('\n'))
    toast.success('Annonce copiée')
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{change.title}</CardTitle>
          <div className="flex gap-2">
            {change.overdue ? <Badge variant="warning">Dépôt en retard</Badge> : null}
            <Badge variant={STEP_BADGE[change.step]}>{CHANGE_STEP_LABELS[change.step]}</Badge>
          </div>
        </div>
        <CardDescription>
          Décision {change.decisionNumber !== null ? `n° ${change.decisionNumber} ` : ''}du <DateDisplay value={change.decidedOn} />, effet au <DateDisplay value={change.effectiveOn} />.{change.filingDeadline ? <> Dépôt au plus tard le <DateDisplay value={change.filingDeadline} />.</> : null}
          {change.newRegistrationDeadline ? (
            <>
              {' '}
              Immatriculation au greffe du nouveau siège au plus tard le <DateDisplay value={change.newRegistrationDeadline} />.
            </>
          ) : null}
          {change.registration ? <> {change.registration.message}</> : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!change.appliedOn ? (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>Données de la société</AlertTitle>
            <AlertDescription>
              <p>{change.applyBlocker ?? 'La date d’effet est atteinte : mettez à jour les données de la société.'}</p>
              {canWrite && !change.applyBlocker ? (
                <Button size="sm" className="mt-2" loading={busy} onClick={() => void act(`${base}/company-changes/${encodeURIComponent(change.id)}/apply`, 'POST', undefined, 'Données de la société mises à jour')}>
                  Mettre à jour les données
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <section className="space-y-2" aria-label="Annonce légale">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Annonce légale à publier</h3>
            <Button variant="ghost" size="sm" onClick={() => void copyNotice()}>
              <Copy aria-hidden />
              Copier
            </Button>
          </div>
          <div className="bg-muted/40 space-y-1 rounded-md border p-3 text-sm">
            {change.notice.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </section>

        <section className="space-y-2" aria-label="Pièces à déposer">
          <h3 className="text-sm font-medium">Pièces à déposer sur le guichet unique</h3>
          <ul className="list-disc pl-5 text-sm">
            {change.checklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        {canWrite ? <FormalitiesForm companyId={companyId} change={change} onDone={onChanged} /> : null}

        <div className="flex flex-wrap gap-2">
          {canExport ? (
            <Button variant="outline" size="sm" asChild>
              <a href={`${base}/company-changes/${encodeURIComponent(change.id)}/export`}>
                <Download aria-hidden />
                Dossier (PDF)
              </a>
            </Button>
          ) : null}
          {canWrite && CAPITAL_KINDS.has(change.kind) && change.appliedOn ? (
            <Button variant="outline" size="sm" loading={busy} onClick={() => void act(`${base}/capital-payup/entries`, 'POST', { kind: 'change', changeId: change.id }, 'Écriture préparée')}>
              Préparer l’écriture
            </Button>
          ) : null}
          {canWrite ? (
            <Button variant="ghost" size="sm" onClick={() => void cancel()}>
              <Trash2 aria-hidden />
              Annuler
            </Button>
          ) : null}
        </div>
      </CardContent>
      {dialog}
    </Card>
  )
}

function SubscriptionForm({ companyId, today, onDone }: { companyId: string; today: string; onDone: () => void }) {
  const [startsOn, setStartsOn] = React.useState('')
  const [nominal, setNominal] = React.useState<number | null>(null)
  const [paid, setPaid] = React.useState<number | null>(null)
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/capital-payup`, 'POST', { startsOn, nominalCents: nominal ?? 0, paidAtSubscriptionCents: paid ?? 0 }, SAVE_ERROR)
      toast.success('Capital non libéré enregistré')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid items-end gap-3 sm:grid-cols-4">
      <Field label="Date d’immatriculation" htmlFor="sub-starts">
        <DateInput id="sub-starts" value={startsOn} onValueChange={setStartsOn} max={today} />
      </Field>
      <Field label="Capital souscrit en numéraire" htmlFor="sub-nominal">
        <AmountInput id="sub-nominal" value={nominal} onValueChange={setNominal} />
      </Field>
      <Field label="Libéré à la souscription" htmlFor="sub-paid" hint="La moitié au moins.">
        <AmountInput id="sub-paid" value={paid} onValueChange={setPaid} />
      </Field>
      <Button onClick={() => void save()} loading={saving} disabled={!startsOn || !nominal}>
        Enregistrer
      </Button>
    </div>
  )
}

function CallForm({ companyId, subscription, president, today, onDone }: { companyId: string; subscription: SubscriptionState; president: string | null; today: string; onDone: () => void }) {
  const [decidedOn, setDecidedOn] = React.useState(today)
  const [amount, setAmount] = React.useState<number | null>(subscription.uncalledCents)
  const [payBy, setPayBy] = React.useState('')
  const [name, setName] = React.useState(president ?? '')
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    setSaving(true)
    try {
      const result = await sendJson<{ decisionNumber: number; warnings: string[] }>(
        `/api/companies/${encodeURIComponent(companyId)}/capital-payup/calls`,
        'POST',
        { subscriptionId: subscription.id, decidedOn, amountCents: amount ?? 0, payBy, presidentName: name.trim() || null },
        SAVE_ERROR,
      )
      toast.success(`Appel inscrit au registre (décision n° ${result?.decisionNumber ?? ''})`)
      for (const w of result?.warnings ?? []) toast.warning(w)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid items-end gap-3 sm:grid-cols-5">
      <Field label="Décision du président" htmlFor={`call-date-${subscription.id}`}>
        <DateInput id={`call-date-${subscription.id}`} value={decidedOn} onValueChange={setDecidedOn} />
      </Field>
      <Field label="Montant appelé" htmlFor={`call-amount-${subscription.id}`}>
        <AmountInput id={`call-amount-${subscription.id}`} value={amount} onValueChange={setAmount} />
      </Field>
      <Field label="À verser au plus tard le" htmlFor={`call-pay-${subscription.id}`}>
        <DateInput id={`call-pay-${subscription.id}`} value={payBy} onValueChange={setPayBy} />
      </Field>
      <Field label="Président" htmlFor={`call-president-${subscription.id}`}>
        <Input id={`call-president-${subscription.id}`} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button onClick={() => void save()} loading={saving} disabled={!payBy || !amount}>
        Appeler
      </Button>
    </div>
  )
}

function CapitalSection({ companyId, canWrite, onChanged }: { companyId: string; canWrite: boolean; onChanged: () => void }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}/capital-payup`
  const { data: view, error, reload } = useJson<CapitalPayUpView>(base, LOAD_ERROR)
  const [paidOn, setPaidOn] = React.useState<Record<string, string>>({})
  const { confirm, dialog } = useConfirm()
  const refresh = () => {
    reload()
    onChanged()
  }
  const send = async (url: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown, success: string) => {
    try {
      const result = await sendJson<{ message?: string }>(url, method, body, SAVE_ERROR)
      toast.success(result?.message ?? success)
      refresh()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const remove = async (url: string, title: string) => {
    if (!(await confirm({ title, description: 'Pour une erreur de saisie : la décision d’appel, la dernière du registre, est retirée avec lui.', confirmLabel: 'Annuler', tone: 'destructive' }))) return
    await send(url, 'DELETE', undefined, 'Annulé')
  }

  if (error) return <EmptyState bordered title="Le capital non libéré ne s’est pas chargé" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
  if (!view) return <Skeleton className="h-32 w-full" />
  const hasIncorporation = view.subscriptions.some((s) => s.origin === 'incorporation')

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Capital non appelé (109)" value={<Amount value={euros(view.uncalledCents)} />} hint={view.books ? <>Dans les comptes&nbsp;: <Amount value={euros(view.books.uncalledCents)} /></> : undefined} />
        <StatCard label="Appelé, non versé (4562)" value={<Amount value={euros(view.calledUnpaidCents)} />} hint={view.books ? <>Dans les comptes&nbsp;: <Amount value={euros(view.books.calledUnpaidCents)} /></> : undefined} />
        <StatCard label="Président" value={view.president ?? 'Inconnu'} hint="Il appelle les fonds non libérés." />
      </div>
      {view.warnings.length > 0 ? (
        <Alert>
          <Info aria-hidden />
          <AlertTitle>À vérifier</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">
              {view.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      {view.subscriptions.length === 0 ? <p className="text-muted-foreground text-sm">Aucun capital non libéré suivi&nbsp;: le capital est réputé entièrement libéré.</p> : null}
      {view.subscriptions.map((s) => (
        <Card key={s.id}>
          <CardHeader>
            <CardTitle className="text-base">{s.origin === 'incorporation' ? 'Capital souscrit à la constitution' : 'Augmentation du capital'}</CardTitle>
            <CardDescription>
              <Amount value={euros(s.nominalCents)} /> souscrits le <DateDisplay value={s.startsOn} />, <Amount value={euros(s.paidAtSubscriptionCents)} /> libérés à la souscription. Reste à libérer&nbsp;: <Amount value={euros(s.unpaidCents)} />, au plus tard le <DateDisplay value={s.deadline} />.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {s.calls.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Décision</TableHead>
                    <TableHead className="text-right">Montant</TableHead>
                    <TableHead>À verser le</TableHead>
                    <TableHead>Versé le</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.calls.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        {c.decisionNumber !== null ? `N° ${c.decisionNumber}, ` : ''}
                        <DateDisplay value={c.decidedOn} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Amount value={euros(c.amountCents)} />
                      </TableCell>
                      <TableCell>
                        <DateDisplay value={c.payBy} />
                      </TableCell>
                      <TableCell>
                        {c.paidOn ? (
                          <DateDisplay value={c.paidOn} />
                        ) : canWrite ? (
                          <div className="flex items-center gap-2">
                            <DateInput id={`paid-${c.id}`} aria-label="Date du versement" value={paidOn[c.id] ?? ''} onValueChange={(v) => setPaidOn({ ...paidOn, [c.id]: v })} />
                            <Button size="sm" variant="outline" disabled={!paidOn[c.id]} onClick={() => void send(`${base}/calls/${encodeURIComponent(c.id)}`, 'PATCH', { paidOn: paidOn[c.id] }, 'Versement noté')}>
                              Noter
                            </Button>
                          </div>
                        ) : (
                          'à recevoir'
                        )}
                      </TableCell>
                      <TableCell className="space-x-1 text-right">
                        {canWrite ? (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => void send(`${base}/entries`, 'POST', { kind: 'call', callId: c.id }, 'Écriture préparée')}>
                              Écriture d’appel
                            </Button>
                            {c.paidOn ? (
                              <Button size="sm" variant="ghost" onClick={() => void send(`${base}/entries`, 'POST', { kind: 'payment', callId: c.id }, 'Écriture préparée')}>
                                Écriture de versement
                              </Button>
                            ) : (
                              <Button size="sm" variant="ghost" aria-label="Annuler l’appel" onClick={() => void remove(`${base}/calls/${encodeURIComponent(c.id)}`, 'Annuler cet appel ?')}>
                                <Trash2 aria-hidden />
                              </Button>
                            )}
                          </>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            {canWrite && s.uncalledCents > 0 ? <CallForm companyId={companyId} subscription={s} president={view.president} today={view.today} onDone={refresh} /> : null}
            {canWrite && s.origin === 'incorporation' && s.calls.length === 0 ? (
              <Button variant="ghost" size="sm" onClick={() => void remove(`${base}/subscriptions/${encodeURIComponent(s.id)}`, 'Retirer ce capital non libéré ?')}>
                <Trash2 aria-hidden />
                Retirer
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ))}
      {canWrite && !hasIncorporation ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Capital non entièrement libéré à la constitution</CardTitle>
            <CardDescription>Si les actions de numéraire n’ont été libérées que de la moitié (au moins) à la constitution, indiquez-le pour suivre les appels du solde.</CardDescription>
          </CardHeader>
          <CardContent>
            <SubscriptionForm companyId={companyId} today={view.today} onDone={refresh} />
          </CardContent>
        </Card>
      ) : null}
      {dialog}
    </div>
  )
}

/**
 * Changes of the company (docs/modifications-societe.md): the decision in
 * the register, the company data on the effective day, the legal notice,
 * the documents to file and the one-month deadline; the cash capital not
 * fully paid up and its calls. Kledg prepares; the company publishes and
 * files.
 */
export function CompanyChangesPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ settings: ['update'] })
  const canExport = can({ reports: ['export'] })
  const base = `/api/companies/${encodeURIComponent(companyId)}/company-changes`
  const { data: view, error, loading, reload } = useJson<CompanyChangesView>(base, LOAD_ERROR)
  const { data: registers } = useJson<{ holders: Holder[] }>(`/api/companies/${encodeURIComponent(companyId)}/registers`, LOAD_ERROR)
  const [adding, setAdding] = React.useState(false)
  const ready = Boolean(view)
  React.useEffect(() => {
    if (!ready || !window.location.hash) return
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [ready])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Modifications de la société"
        description="Président, siège, capital, dénomination, objet et statuts : la décision, l’annonce légale, les pièces à déposer et le délai."
        actions={
          canWrite && !adding ? (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Nouvelle modification
            </Button>
          ) : null
        }
      />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous publiez et déposez</AlertTitle>
        <AlertDescription>
          <p>La décision est inscrite au registre des décisions et les données de la société suivent à la date d’effet. L’annonce légale se publie dans un journal habilité du département du siège, puis le dossier se dépose sur le guichet unique dans le mois de la décision.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les modifications ne se sont pas chargées" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          {adding ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Nouvelle modification</CardTitle>
                <CardDescription>{view.soleAssociate ? 'Décision de l’associé unique.' : 'Décision collective des associés.'}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <ChangeForm
                  companyId={companyId}
                  view={view}
                  holders={registers?.holders ?? []}
                  onDone={() => {
                    setAdding(false)
                    reload()
                  }}
                />
                <Button variant="ghost" onClick={() => setAdding(false)}>
                  Fermer
                </Button>
              </CardContent>
            </Card>
          ) : null}

          <section className="space-y-3" aria-labelledby="changes-title">
            <h2 id="changes-title" className="text-lg font-semibold">
              Modifications
            </h2>
            {view.changes.length === 0 ? (
              <EmptyState bordered title="Aucune modification" description="Les changements de président, de siège, de capital, de dénomination, d’objet ou de statuts apparaîtront ici." />
            ) : (
              view.changes.map((c) => <ChangeCard key={c.id} companyId={companyId} change={c} canWrite={canWrite} canExport={canExport} onChanged={reload} />)
            )}
          </section>

          <section id="capital" className="space-y-3" aria-labelledby="capital-title">
            <h2 id="capital-title" className="text-lg font-semibold">
              Capital non libéré
            </h2>
            <CapitalSection companyId={companyId} canWrite={canWrite} onChanged={reload} />
          </section>
        </>
      )}
    </div>
  )
}
