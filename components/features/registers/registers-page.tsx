'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowUpRight, Download, Info, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'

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
import { useSmeStatements } from '@/components/features/registers/sme-statement-dialog'
import type { Block } from '@/lib/approval/documents/model'
import { CONTROL_CRITERIA, CONTROL_LABELS, type ControlCriterion } from '@/lib/registers/beneficial-owners'
import type { DeclarationState, MovementView, RegistersView } from '@/lib/registers/load-registers.service'
import { MOVEMENT_KINDS, MOVEMENT_LABELS, ORDER_KINDS, accountsOf, type MovementKind } from '@/lib/registers/share-ledger'
import { CHANGE_FLOW_KINDS, DECISION_KINDS, DECISION_LABELS, type DecisionKind } from '@/lib/registers/decision-kinds'
import { formatBp } from '@/lib/utils/law-format'
import { SHARE_TRANSFER_CASES, SHARE_TRANSFER_CASE_LABELS, type ShareTransferCaseFact } from '@/lib/registration-duties/schemas'

const LOAD_ERROR = 'Les registres ne se sont pas chargés. Réessayez dans un instant.'
const SAVE_ERROR = 'L’inscription a échoué. Réessayez dans un instant.'

const STATE_BADGE: Record<DeclarationState, { label: string; variant: 'success' | 'warning' | 'muted' }> = {
  initial: { label: 'Déclaration initiale', variant: 'muted' },
  declared: { label: 'Déposée', variant: 'success' },
  due: { label: 'À déposer', variant: 'muted' },
  late: { label: 'En retard', variant: 'warning' },
}

const NONE = '__none__'

/** One block of a frozen decision text, as plain HTML. */
function BlockText({ block }: { block: Block }) {
  switch (block.kind) {
    case 'heading':
      return <h4 className="mt-2 font-medium">{block.text}</h4>
    case 'paragraph':
      return <p>{block.text}</p>
    case 'note':
      return <p className="text-muted-foreground text-xs">{block.text}</p>
    case 'list':
    case 'checklist':
      return (
        <ul className="list-disc pl-5">
          {block.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )
    case 'table':
      return (
        <Table>
          <TableHeader>
            <TableRow>
              {block.columns.map((c, i) => (
                <TableHead key={i}>{c}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {block.rows.map((r, ri) => (
              <TableRow key={ri}>
                {r.map((c, i) => (
                  <TableCell key={i} className={block.numeric?.includes(i) ? 'text-right tabular-nums' : undefined}>
                    {c}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )
    case 'signatures':
      return <p className="text-muted-foreground">Signé par {block.signers.map((s) => `${s.name} (${s.role})`).join(', ')}</p>
  }
}

function HolderSelect({ id, value, onChange, view, label }: { id: string; value: string; onChange: (v: string) => void; view: RegistersView; label: string }) {
  return (
    <Field label={label} htmlFor={id}>
      <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? '' : v)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Choisir un associé</SelectItem>
          {view.holders.map((h) => (
            <SelectItem key={h.id} value={h.id}>
              {h.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

function MovementForm({ companyId, view, onDone }: { companyId: string; view: RegistersView; onDone: () => void }) {
  const [kind, setKind] = React.useState<MovementKind>(view.opened ? 'transfer' : 'subscription')
  const [date, setDate] = React.useState(view.today)
  const [fromId, setFromId] = React.useState('')
  const [toId, setToId] = React.useState('')
  const [shares, setShares] = React.useState('')
  const [first, setFirst] = React.useState('')
  const [amountCents, setAmountCents] = React.useState<number | null>(null)
  const [orderDate, setOrderDate] = React.useState('')
  const [pledgee, setPledgee] = React.useState('')
  const [releasesId, setReleasesId] = React.useState('')
  const [decisionId, setDecisionId] = React.useState('')
  const [note, setNote] = React.useState('')
  const [transferCase, setTransferCase] = React.useState<ShareTransferCaseFact>('taxable')
  const [realEstateCompany, setRealEstateCompany] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const accounts = accountsOf(kind)
  const capitalDecisions = view.decisions.filter((d) => d.kind === 'capital-increase' || d.kind === 'capital-reduction')

  const save = async () => {
    setSaving(true)
    try {
      const n = Number(shares)
      const firstNumber = first.trim() ? Number(first) : null
      const body = {
        kind,
        date,
        fromShareholderId: accounts.from ? fromId || null : null,
        toShareholderId: accounts.to ? toId || null : null,
        shares: n,
        firstShareNumber: firstNumber,
        lastShareNumber: firstNumber !== null ? firstNumber + n - 1 : null,
        amountCents,
        orderDate: ORDER_KINDS.has(kind) && orderDate ? orderDate : null,
        pledgee: kind === 'pledge' ? pledgee : null,
        releasesId: kind === 'pledge-release' ? releasesId || null : null,
        decisionId: decisionId || null,
        // The case of CGI art. 726, II and a real-estate company (shareTransferDuty): sent only when said
        registration: kind === 'transfer' && (transferCase !== 'taxable' || realEstateCompany) ? { case: transferCase, realEstateCompany } : null,
        note: note.trim() || null,
      }
      const result = await sendJson<{ number: number; warnings: string[] }>(`/api/companies/${encodeURIComponent(companyId)}/registers/movements`, 'POST', body, SAVE_ERROR)
      toast.success(`Mouvement n° ${result?.number ?? ''} inscrit`)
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
        <Field label="Nature" htmlFor="mv-kind">
          <Select value={kind} onValueChange={(v) => setKind(v as MovementKind)}>
            <SelectTrigger id="mv-kind" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MOVEMENT_KINDS.filter((k) => k !== 'opening').map((k) => (
                <SelectItem key={k} value={k}>
                  {MOVEMENT_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Date d’inscription" htmlFor="mv-date" hint="Le transfert de propriété a lieu à l’inscription au compte de l’acheteur.">
          <DateInput id="mv-date" value={date} onValueChange={setDate} />
        </Field>
        <Field label="Nombre d’actions" htmlFor="mv-shares">
          <Input id="mv-shares" inputMode="numeric" value={shares} onChange={(e) => setShares(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {accounts.from ? <HolderSelect id="mv-from" label={kind === 'pledge' || kind === 'pledge-release' ? 'Titulaire des actions' : 'Titulaire cédant'} value={fromId} onChange={setFromId} view={view} /> : null}
        {accounts.to ? <HolderSelect id="mv-to" label={kind === 'subscription' ? 'Souscripteur' : 'Bénéficiaire'} value={toId} onChange={setToId} view={view} /> : null}
        {kind === 'pledge' ? (
          <Field label="Créancier nanti" htmlFor="mv-pledgee">
            <Input id="mv-pledgee" value={pledgee} onChange={(e) => setPledgee(e.target.value)} />
          </Field>
        ) : null}
        {kind === 'pledge-release' ? (
          <Field label="Nantissement levé" htmlFor="mv-release">
            <Select value={releasesId || NONE} onValueChange={(v) => setReleasesId(v === NONE ? '' : v)}>
              <SelectTrigger id="mv-release" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Choisir un nantissement</SelectItem>
                {view.openPledges.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    N° {p.number}, {p.holderName}, {p.shares} action(s){p.pledgee ? `, ${p.pledgee}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Premier numéro d’action" htmlFor="mv-first" hint="Facultatif : les actions sont alors numérotées jusqu’au dernier.">
          <Input id="mv-first" inputMode="numeric" value={first} onChange={(e) => setFirst(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label={kind === 'subscription' ? 'Montant souscrit' : 'Prix ou valeur'} htmlFor="mv-amount">
          <AmountInput id="mv-amount" value={amountCents} onValueChange={setAmountCents} />
        </Field>
        {ORDER_KINDS.has(kind) ? (
          <Field label="Date de l’ordre de mouvement" htmlFor="mv-order">
            <DateInput id="mv-order" value={orderDate} onValueChange={setOrderDate} />
          </Field>
        ) : null}
      </div>
      {kind === 'transfer' ? (
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <Field label="Droit d’enregistrement" htmlFor="mv-case" hint="Les cas où le droit de l’article 726 du CGI n’est pas perçu (art. 726, II).">
            <Select value={transferCase} onValueChange={(v) => setTransferCase(v as ShareTransferCaseFact)}>
              <SelectTrigger id="mv-case" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHARE_TRANSFER_CASES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {SHARE_TRANSFER_CASE_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex items-center gap-2 pb-2">
            <Checkbox id="mv-real-estate" checked={realEstateCompany} onCheckedChange={(c) => setRealEstateCompany(c === true)} />
            <Label htmlFor="mv-real-estate" className="text-sm font-normal">
              Société à prépondérance immobilière (droit de 5 %, CGI, art. 726, I, 2°)
            </Label>
          </div>
        </div>
      ) : null}
      {capitalDecisions.length > 0 && (kind === 'subscription' || kind === 'cancellation') ? (
        <Field label="Décision de modification du capital" htmlFor="mv-decision">
          <Select value={decisionId || NONE} onValueChange={(v) => setDecisionId(v === NONE ? '' : v)}>
            <SelectTrigger id="mv-decision" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Aucune (constitution)</SelectItem>
              {capitalDecisions.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  N° {d.number} du {d.decidedOn.split('-').reverse().join('/')}, {d.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
      <Field label="Mention" htmlFor="mv-note">
        <Input id="mv-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button onClick={() => void save()} loading={saving} disabled={!shares || !date}>
        Inscrire au registre
      </Button>
    </div>
  )
}

type DecisionDraft = Record<string, string>

const DECISION_FIELDS: Partial<Record<DecisionKind, Array<{ key: string; label: string; type?: 'date' | 'amount' | 'number' | 'textarea' | 'check' }>>> = {
  'capital-increase': [
    { key: 'newShares', label: 'Actions nouvelles', type: 'number' },
    { key: 'nominalCents', label: 'Valeur nominale', type: 'amount' },
    { key: 'premiumCents', label: 'Prime d’émission par action', type: 'amount' },
  ],
  'capital-reduction': [
    { key: 'cancelledShares', label: 'Actions annulées', type: 'number' },
    { key: 'nominalCents', label: 'Valeur nominale', type: 'amount' },
  ],
  'president-appointment': [
    { key: 'name', label: 'Président nommé' },
    { key: 'legalPerson', label: 'Personne morale', type: 'check' },
    { key: 'startsOn', label: 'Prise de fonctions', type: 'date' },
    { key: 'term', label: 'Durée du mandat (vide : indéterminée)' },
    { key: 'remuneration', label: 'Rémunération' },
  ],
  'president-revocation': [
    { key: 'name', label: 'Président' },
    { key: 'endsOn', label: 'Fin des fonctions', type: 'date' },
  ],
  'regulated-agreement': [
    { key: 'counterparty', label: 'Cocontractant' },
    { key: 'description', label: 'Objet de la convention', type: 'textarea' },
    { key: 'agreementDate', label: 'Date de la convention', type: 'date' },
    { key: 'amountCents', label: 'Montant', type: 'amount' },
  ],
  'seat-transfer': [
    { key: 'newAddress', label: 'Nouvelle adresse du siège' },
    { key: 'effectiveOn', label: 'Date du transfert', type: 'date' },
  ],
  'share-transfer-approval': [
    { key: 'transferor', label: 'Cédant' },
    { key: 'transferee', label: 'Cessionnaire' },
    { key: 'shares', label: 'Actions cédées', type: 'number' },
  ],
  other: [
    { key: 'title', label: 'Objet' },
    { key: 'text', label: 'Texte de la décision', type: 'textarea' },
  ],
}

function DecisionForm({ companyId, onDone }: { companyId: string; onDone: () => void }) {
  const [kind, setKind] = React.useState<DecisionKind>('president-appointment')
  const [decidedOn, setDecidedOn] = React.useState('')
  const [draft, setDraft] = React.useState<DecisionDraft>({})
  const [text, setText] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const fields = DECISION_FIELDS[kind] ?? []

  const save = async () => {
    setSaving(true)
    try {
      const body: Record<string, unknown> = { kind, decidedOn }
      for (const f of fields) {
        const v = draft[f.key] ?? ''
        if (f.type === 'number' || f.type === 'amount') body[f.key] = v === '' ? null : Number(v)
        else if (f.type === 'check') body[f.key] = v === 'true'
        else body[f.key] = v.trim() === '' ? null : v
      }
      if (kind !== 'other') body.text = text.trim() || null
      const result = await sendJson<{ number: number; warnings: string[] }>(`/api/companies/${encodeURIComponent(companyId)}/registers/decisions`, 'POST', body, SAVE_ERROR)
      toast.success(`Décision n° ${result?.number ?? ''} inscrite`)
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
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nature de la décision" htmlFor="dec-kind">
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v as DecisionKind)
              setDraft({})
            }}
          >
            <SelectTrigger id="dec-kind" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DECISION_KINDS.filter((k) => k !== 'accounts-approval' && k !== 'dividend-distribution' && !CHANGE_FLOW_KINDS.has(k)).map((k) => (
                <SelectItem key={k} value={k}>
                  {DECISION_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Date de la décision" htmlFor="dec-date">
          <DateInput id="dec-date" value={decidedOn} onValueChange={setDecidedOn} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `dec-${f.key}`
          const value = draft[f.key] ?? ''
          const set = (v: string) => setDraft({ ...draft, [f.key]: v })
          if (f.type === 'check')
            return (
              <div key={f.key} className="flex items-center gap-2">
                <Checkbox id={id} checked={value === 'true'} onCheckedChange={(c) => set(c === true ? 'true' : '')} />
                <Label htmlFor={id} className="font-normal">
                  {f.label}
                </Label>
              </div>
            )
          return (
            <Field key={f.key} label={f.label} htmlFor={id}>
              {f.type === 'date' ? (
                <DateInput id={id} value={value} onValueChange={set} />
              ) : f.type === 'amount' ? (
                <AmountInput id={id} value={value === '' ? null : Number(value)} onValueChange={(v) => set(v === null ? '' : String(v))} />
              ) : f.type === 'textarea' ? (
                <Textarea id={id} value={value} onChange={(e) => set(e.target.value)} rows={4} />
              ) : (
                <Input id={id} inputMode={f.type === 'number' ? 'numeric' : undefined} value={value} onChange={(e) => set(f.type === 'number' ? e.target.value.replace(/\D/g, '') : e.target.value)} />
              )}
            </Field>
          )
        })}
      </div>
      {kind !== 'other' ? (
        <Field label="Texte complémentaire" htmlFor="dec-text" hint="Ajouté à la suite du texte rédigé par Kledg.">
          <Textarea id="dec-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} />
        </Field>
      ) : null}
      <Button onClick={() => void save()} loading={saving} disabled={!decidedOn}>
        Inscrire au registre des décisions
      </Button>
    </div>
  )
}

type ControlDraft = { personId: string | null; name: string; criterion: ControlCriterion; percent: string; description: string; nationality: string; startedOn: string; endedOn: string }

function ControlsEditor({ companyId, view, onDone }: { companyId: string; view: RegistersView; onDone: () => void }) {
  const [rows, setRows] = React.useState<ControlDraft[]>(
    view.beneficialOwners.controls.map((c) => ({
      personId: c.personId,
      name: c.person.name,
      criterion: c.criterion,
      percent: c.percentBp === null ? '' : String(c.percentBp / 100),
      description: c.description ?? '',
      nationality: c.nationality ?? '',
      startedOn: c.startedOn,
      endedOn: c.endedOn ?? '',
    })),
  )
  const [saving, setSaving] = React.useState(false)
  const update = (i: number, patch: Partial<ControlDraft>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const save = async () => {
    setSaving(true)
    try {
      const controls = rows.map((r) => ({
        personId: r.personId,
        name: r.name,
        criterion: r.criterion,
        percentBp: r.percent.trim() ? Math.round(Number(r.percent.replace(',', '.')) * 100) : null,
        description: r.description.trim() || null,
        nationality: r.nationality.trim() || null,
        startedOn: r.startedOn,
        endedOn: r.endedOn || null,
      }))
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/registers/beneficial-owners/controls`, 'PUT', { controls }, SAVE_ERROR)
      toast.success('Éléments enregistrés')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <fieldset key={i} className="grid gap-3 rounded-md border p-3 sm:grid-cols-4">
          <legend className="px-1 text-sm font-medium">{r.name || `Élément ${i + 1}`}</legend>
          <Field label="Personne" htmlFor={`ctl-person-${i}`}>
            <Select
              value={r.personId ?? NONE}
              onValueChange={(v) => {
                const person = view.persons.find((p) => p.id === v)
                update(i, { personId: person ? person.id : null, name: person ? person.name : r.name })
              }}
            >
              <SelectTrigger id={`ctl-person-${i}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Autre personne (nom ci-contre)</SelectItem>
                {view.persons.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Nom" htmlFor={`ctl-name-${i}`}>
            <Input id={`ctl-name-${i}`} value={r.name} onChange={(e) => update(i, { name: e.target.value })} disabled={r.personId !== null} />
          </Field>
          <Field label="Critère" htmlFor={`ctl-criterion-${i}`}>
            <Select value={r.criterion} onValueChange={(v) => update(i, { criterion: v as ControlCriterion })}>
              <SelectTrigger id={`ctl-criterion-${i}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONTROL_CRITERIA.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CONTROL_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {r.criterion === 'votes' || r.criterion === 'indirect-capital' ? (
            <Field label="Pourcentage détenu" htmlFor={`ctl-pct-${i}`}>
              <Input id={`ctl-pct-${i}`} inputMode="decimal" value={r.percent} onChange={(e) => update(i, { percent: e.target.value })} />
            </Field>
          ) : r.criterion === 'identity' ? (
            <Field label="Nationalité" htmlFor={`ctl-nat-${i}`}>
              <Input id={`ctl-nat-${i}`} value={r.nationality} onChange={(e) => update(i, { nationality: e.target.value })} />
            </Field>
          ) : (
            <Field label="Précision" htmlFor={`ctl-desc-${i}`}>
              <Input id={`ctl-desc-${i}`} value={r.description} onChange={(e) => update(i, { description: e.target.value })} />
            </Field>
          )}
          <Field label="Depuis le" htmlFor={`ctl-start-${i}`}>
            <DateInput id={`ctl-start-${i}`} value={r.startedOn} onValueChange={(v) => update(i, { startedOn: v })} />
          </Field>
          <Field label="Jusqu’au (vide : en cours)" htmlFor={`ctl-end-${i}`}>
            <DateInput id={`ctl-end-${i}`} value={r.endedOn} onValueChange={(v) => update(i, { endedOn: v })} />
          </Field>
          <div className="flex items-end">
            <Button variant="ghost" size="icon" aria-label={`Retirer ${r.name || 'l’élément'}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setRows([...rows, { personId: null, name: '', criterion: 'de-facto-control', percent: '', description: '', nationality: '', startedOn: view.today, endedOn: '' }])}>
          <Plus aria-hidden />
          Ajouter un élément
        </Button>
        <Button size="sm" onClick={() => void save()} loading={saving}>
          Enregistrer
        </Button>
      </div>
    </div>
  )
}

/** Corrects the registration facts of an inscribed transfer (CGI art. 726): the inscription itself stays. */
function TransferRegistrationForm({ companyId, movement, onDone, onCancel }: { companyId: string; movement: MovementView; onDone: () => void; onCancel: () => void }) {
  const [transferCase, setTransferCase] = React.useState<ShareTransferCaseFact>(movement.registration?.case ?? 'taxable')
  const [realEstateCompany, setRealEstateCompany] = React.useState(movement.registration?.realEstateCompany ?? false)
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    setSaving(true)
    try {
      const registration = transferCase !== 'taxable' || realEstateCompany ? { case: transferCase, realEstateCompany } : null
      const result = await sendJson<{ warnings: string[] }>(`/api/companies/${encodeURIComponent(companyId)}/registers/movements/${encodeURIComponent(movement.id)}`, 'PATCH', { registration }, SAVE_ERROR)
      toast.success(`Droit d’enregistrement du mouvement n° ${movement.number} corrigé`)
      for (const w of result?.warnings ?? []) toast.warning(w)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="space-y-3 rounded-md border p-4">
      <p className="text-sm font-medium">Droit d’enregistrement de la cession n° {movement.number}</p>
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <Field label="Cas de la cession" htmlFor="tr-case" hint="Les cas où le droit de l’article 726 du CGI n’est pas perçu (art. 726, II). L’inscription au registre ne change pas.">
          <Select value={transferCase} onValueChange={(v) => setTransferCase(v as ShareTransferCaseFact)}>
            <SelectTrigger id="tr-case" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SHARE_TRANSFER_CASES.map((c) => (
                <SelectItem key={c} value={c}>
                  {SHARE_TRANSFER_CASE_LABELS[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="flex items-center gap-2 pb-2">
          <Checkbox id="tr-real-estate" checked={realEstateCompany} onCheckedChange={(c) => setRealEstateCompany(c === true)} />
          <Label htmlFor="tr-real-estate" className="text-sm font-normal">
            Société à prépondérance immobilière (droit de 5 %, CGI, art. 726, I, 2°)
          </Label>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>
          Annuler
        </Button>
        <Button onClick={() => void save()} loading={saving}>
          Enregistrer
        </Button>
      </div>
    </div>
  )
}

function DeclarationRow({ companyId, effectiveOn, declaredOn, canWrite, onDone }: { companyId: string; effectiveOn: string; declaredOn: string | null; canWrite: boolean; onDone: () => void }) {
  const [value, setValue] = React.useState(declaredOn ?? '')
  const [saving, setSaving] = React.useState(false)
  const save = async (day: string | null) => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/registers/beneficial-owners/declarations`, 'PUT', { effectiveOn, declaredOn: day }, SAVE_ERROR)
      toast.success(day ? 'Dépôt noté' : 'Dépôt retiré')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  if (!canWrite) return declaredOn ? <DateDisplay value={declaredOn} /> : null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateInput id={`decl-${effectiveOn}`} aria-label="Date de dépôt" value={value} onValueChange={setValue} className="w-36" />
      <Button size="sm" variant="outline" onClick={() => void save(value)} loading={saving} disabled={!value}>
        Noter le dépôt
      </Button>
      {declaredOn ? (
        <Button size="sm" variant="ghost" onClick={() => void save(null)} disabled={saving}>
          Retirer
        </Button>
      ) : null}
    </div>
  )
}

function ExportButton({ href, label }: { href: string; label: string }) {
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={href}>
        <Download aria-hidden />
        {label}
      </a>
    </Button>
  )
}

/**
 * Legal registers (docs/registres.md): the register of the movements of
 * registered shares and the account of each holder, the beneficial owners
 * derived from them with the deadline of each change, the register of
 * decisions of the associés. Kledg keeps and prepares; the company signs
 * and files.
 */
export function RegistersPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ settings: ['update'] })
  const canExport = can({ reports: ['export'] })
  const base = `/api/companies/${encodeURIComponent(companyId)}/registers`
  const { data: view, error, loading, reload } = useJson<RegistersView>(base, LOAD_ERROR)
  // A link to a section (#beneficiaires) lands once the registers are loaded
  const ready = Boolean(view)
  React.useEffect(() => {
    if (!ready || !window.location.hash) return
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [ready])
  const [adding, setAdding] = React.useState<'movement' | 'decision' | 'controls' | null>(null)
  const [openDate, setOpenDate] = React.useState('')
  const [busy, setBusy] = React.useState<string | null>(null)
  const [editingTransfer, setEditingTransfer] = React.useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const sme = useSmeStatements(base, canExport, view ? view.movements.map((m) => m.id).join(',') : '')

  const post = async (key: string, url: string, body: unknown, success: string) => {
    setBusy(key)
    try {
      const result = await sendJson<{ warnings?: string[] }>(url, 'POST', body, SAVE_ERROR)
      toast.success(success)
      for (const w of result?.warnings ?? []) toast.warning(w)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const cancelLast = async (url: string, title: string) => {
    if (!(await confirm({ title, description: 'Seule la dernière inscription peut être annulée, pour une erreur de saisie. Le registre reste numéroté sans trou.', confirmLabel: 'Annuler l’inscription', tone: 'destructive' }))) return
    try {
      await sendJson(url, 'DELETE', undefined, SAVE_ERROR)
      toast.success('Inscription annulée')
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const done = () => {
    setAdding(null)
    reload()
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Registres légaux" description="Registre des mouvements de titres, comptes d’associés, bénéficiaires effectifs et registre des décisions." />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg tient les registres, vous signez et déclarez</AlertTitle>
        <AlertDescription>
          <p>Chaque inscription est numérotée et figée. Les décisions et les ordres de mouvement se signent par leurs auteurs&nbsp;; la déclaration des bénéficiaires effectifs se dépose sur le guichet unique des formalités des entreprises.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les registres ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3" aria-label="En bref">
            <StatCard label="Actions inscrites" value={view.opened ? String(view.accounts.reduce((s, a) => s + a.shares, 0)) : 'Registre non ouvert'} hint={view.company.shareCapitalCents !== null ? `Capital social : ${(view.company.shareCapitalCents / 100).toLocaleString('fr-FR')} €` : undefined} />
            <StatCard label="Bénéficiaires effectifs" value={view.beneficialOwners.current ? String(view.beneficialOwners.current.owners.length) : 'Aucun'} hint={`Seuil : plus de ${formatBp(view.beneficialOwners.thresholdBp)} du capital ou des droits de vote`} />
            <StatCard label="Décisions inscrites" value={String(view.decisions.length)} hint={view.soleAssociate ? 'Décisions de l’associé unique' : 'Décisions collectives des associés'} />
          </section>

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

          <section id="mouvements" aria-labelledby="mouvements-title" className="scroll-mt-20 space-y-4">
            <h2 id="mouvements-title" className="text-base font-semibold">Mouvements de titres</h2>
              {!view.shareRegisterRequired ? (
                <Alert role="note">
                  <Info aria-hidden />
                  <AlertDescription>
                    <p>La forme de la société n’émet pas d’actions&nbsp;: le registre des mouvements de titres concerne les sociétés par actions.</p>
                  </AlertDescription>
                </Alert>
              ) : null}
              {!view.opened && canWrite ? (
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h2>Ouvrir le registre</h2>
                    </CardTitle>
                    <CardDescription>Reprenez la répartition du capital de la fiche de la société (un mouvement d’ouverture par associé), ou inscrivez directement les souscriptions de la constitution.</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-end gap-3">
                    <Field label="Date d’ouverture" htmlFor="open-date">
                      <DateInput id="open-date" value={openDate} onValueChange={setOpenDate} />
                    </Field>
                    <Button onClick={() => void post('open', `${base}/open`, { date: openDate }, 'Registre ouvert')} loading={busy === 'open'} disabled={!openDate}>
                      Reprendre le tableau du capital
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Registre des mouvements de titres</h2>
                <div className="flex flex-wrap gap-2">
                  {canExport ? <ExportButton href={`${base}/export?document=movements`} label="Registre (PDF)" /> : null}
                  {canWrite && adding !== 'movement' ? (
                    <Button size="sm" onClick={() => setAdding('movement')}>
                      <Plus aria-hidden />
                      Inscrire un mouvement
                    </Button>
                  ) : null}
                </div>
              </div>
              {adding === 'movement' ? (
                <Card>
                  <CardContent className="pt-6">
                    <MovementForm companyId={companyId} view={view} onDone={done} />
                  </CardContent>
                </Card>
              ) : null}
              {view.movements.length === 0 ? (
                <EmptyState bordered title="Aucun mouvement inscrit" description="Le registre retrace chaque souscription, cession, donation, succession et nantissement d’actions, dans l’ordre de leur inscription." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>N°</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Nature</TableHead>
                      <TableHead>Cédant</TableHead>
                      <TableHead>Bénéficiaire</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.movements.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell className="tabular-nums">{m.number}</TableCell>
                        <TableCell>
                          <DateDisplay value={m.date} />
                        </TableCell>
                        <TableCell>
                          {m.label}
                          {m.kind === 'pledge' && m.released ? <Badge variant="muted" className="ml-2">Levé</Badge> : null}
                        </TableCell>
                        <TableCell>{m.fromName ?? ''}</TableCell>
                        <TableCell>{m.toName ?? m.pledgee ?? ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.shares}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {canExport ? sme.button(m.id) : null}
                            {canExport && ORDER_KINDS.has(m.kind) ? (
                              <a href={`${base}/export?document=transfer-order&movementId=${encodeURIComponent(m.id)}`} className="text-link text-sm underline-offset-4 hover:underline">
                                Ordre de mouvement
                              </a>
                            ) : null}
                            {canWrite && m.kind === 'transfer' ? (
                              <Button variant="ghost" size="icon" aria-label={`Corriger le droit d’enregistrement du mouvement n° ${m.number}`} onClick={() => setEditingTransfer(m.id)}>
                                <Pencil aria-hidden />
                              </Button>
                            ) : null}
                            {canWrite && m.last ? (
                              <Button variant="ghost" size="icon" aria-label={`Annuler le mouvement n° ${m.number}`} onClick={() => void cancelLast(`${base}/movements/${encodeURIComponent(m.id)}`, `Annuler le mouvement n° ${m.number} ?`)}>
                                <Undo2 aria-hidden />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {(() => {
                const transfer = editingTransfer ? view.movements.find((m) => m.id === editingTransfer) : undefined
                return transfer ? (
                  <TransferRegistrationForm
                    key={transfer.id}
                    companyId={companyId}
                    movement={transfer}
                    onCancel={() => setEditingTransfer(null)}
                    onDone={() => {
                      setEditingTransfer(null)
                      reload()
                    }}
                  />
                ) : null
              })()}
          </section>

          <section id="comptes" aria-labelledby="comptes-title" className="scroll-mt-20 space-y-4">
            <h2 id="comptes-title" className="text-base font-semibold">Comptes d’associés</h2>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Comptes individuels d’associés</h2>
                {canExport ? <ExportButton href={`${base}/export?document=accounts`} label="Comptes (PDF)" /> : null}
              </div>
              {view.accounts.length === 0 ? <EmptyState bordered title="Aucun compte" description="Les comptes s’ouvrent avec la première inscription au registre." /> : null}
              {view.accounts.map((a) => (
                <Card key={a.shareholderId}>
                  <CardHeader>
                    <CardTitle>
                      <h3>{a.name}</h3>
                    </CardTitle>
                    <CardDescription>
                      {a.shares} action(s), {formatBp(a.percentHundredths)} du capital{a.pledged > 0 ? `, dont ${a.pledged} nantie(s)` : ''}
                      {a.identity.length > 0 ? ` · ${a.identity.join(' · ')}` : ''}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>N°</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Opération</TableHead>
                          <TableHead>Contrepartie</TableHead>
                          <TableHead className="text-right">Mouvement</TableHead>
                          <TableHead className="text-right">Solde</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {a.lines.map((l) => (
                          <TableRow key={l.movementId}>
                            <TableCell className="tabular-nums">{l.number}</TableCell>
                            <TableCell>
                              <DateDisplay value={l.date} />
                            </TableCell>
                            <TableCell>{l.label}</TableCell>
                            <TableCell>{l.counterparty ?? ''}</TableCell>
                            <TableCell className="text-right tabular-nums">{l.delta === 0 ? '' : l.delta > 0 ? `+${l.delta}` : l.delta}</TableCell>
                            <TableCell className="text-right tabular-nums">{l.balance}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              ))}
          </section>

          <section id="beneficiaires" aria-labelledby="beneficiaires-title" className="scroll-mt-20 space-y-4">
            <h2 id="beneficiaires-title" className="text-base font-semibold">Bénéficiaires effectifs</h2>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Bénéficiaires effectifs</h2>
                {canExport ? <ExportButton href={`${base}/export?document=beneficial-owners`} label="Document pour la déclaration (PDF)" /> : null}
              </div>
              {view.beneficialOwners.current ? (
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h3>Depuis le {view.beneficialOwners.current.effectiveOn.split('-').reverse().join('/')}</h3>
                    </CardTitle>
                    <CardDescription>
                      {view.beneficialOwners.current.fallback
                        ? 'Personne ne détient plus du seuil ni ne contrôle la société par d’autres moyens : le représentant légal est le bénéficiaire effectif.'
                        : 'Déduits du registre des mouvements de titres et des éléments indiqués ci-dessous.'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <ul className="space-y-1 text-sm">
                      {view.beneficialOwners.current.owners.map((o) => (
                        <li key={o.key}>
                          <span className="font-medium">{o.name}</span>
                          <span className="text-muted-foreground"> · {o.criteria.map((c) => c.text).join(' ; ')}</span>
                        </li>
                      ))}
                    </ul>
                    {view.beneficialOwners.current.gaps.length > 0 ? (
                      <Alert>
                        <Info aria-hidden />
                        <AlertDescription>
                          <ul className="list-disc pl-5">
                            {view.beneficialOwners.current.gaps.map((g) => (
                              <li key={g}>{g}</li>
                            ))}
                          </ul>
                        </AlertDescription>
                      </Alert>
                    ) : null}
                  </CardContent>
                </Card>
              ) : (
                <EmptyState bordered title="Aucun bénéficiaire effectif identifié" description="Ouvrez le registre des mouvements de titres ou inscrivez la nomination du président au registre des décisions." />
              )}

              {view.beneficialOwners.history.length > 0 ? (
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h3>Historique et déclarations</h3>
                    </CardTitle>
                    <CardDescription>Chaque changement se déclare dans les {view.beneficialOwners.delayDays} jours sur le guichet unique. Notez la date de dépôt une fois la déclaration faite.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Changement</TableHead>
                          <TableHead>Bénéficiaires</TableHead>
                          <TableHead>Échéance</TableHead>
                          <TableHead>Statut</TableHead>
                          <TableHead>Dépôt</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {view.beneficialOwners.history.map((p) => (
                          <TableRow key={p.effectiveOn}>
                            <TableCell>
                              <DateDisplay value={p.effectiveOn} />
                            </TableCell>
                            <TableCell>{p.owners.map((o) => o.name).join(', ')}</TableCell>
                            <TableCell>{p.dueDate ? <DateDisplay value={p.dueDate} /> : ''}</TableCell>
                            <TableCell>
                              <Badge variant={STATE_BADGE[p.state].variant}>{STATE_BADGE[p.state].label}</Badge>
                            </TableCell>
                            <TableCell>{p.initial ? '' : <DeclarationRow key={p.declaredOn ?? ''} companyId={companyId} effectiveOn={p.effectiveOn} declaredOn={p.declaredOn} canWrite={canWrite} onDone={reload} />}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle>
                    <h3>Éléments que le registre ne dit pas</h3>
                  </CardTitle>
                  <CardDescription>Droits de vote différents du capital, détention au travers d’une autre société, contrôle par d’autres moyens, représentant légal d’un président personne morale, nationalité.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {adding === 'controls' ? (
                    <ControlsEditor companyId={companyId} view={view} onDone={done} />
                  ) : (
                    <>
                      {view.beneficialOwners.controls.length === 0 ? <p className="text-muted-foreground text-sm">Aucun élément indiqué.</p> : null}
                      <ul className="space-y-1 text-sm">
                        {view.beneficialOwners.controls.map((c) => (
                          <li key={c.id}>
                            <span className="font-medium">{c.person.name}</span> · {CONTROL_LABELS[c.criterion]}
                            {c.percentBp !== null ? ` (${formatBp(c.percentBp)})` : ''}
                            {c.description ? ` : ${c.description}` : ''}
                            {c.nationality ? ` : ${c.nationality}` : ''} · depuis le {c.startedOn.split('-').reverse().join('/')}
                            {c.endedOn ? ` jusqu’au ${c.endedOn.split('-').reverse().join('/')}` : ''}
                          </li>
                        ))}
                      </ul>
                      {canWrite ? (
                        <Button variant="outline" size="sm" onClick={() => setAdding('controls')}>
                          Modifier
                        </Button>
                      ) : null}
                    </>
                  )}
                </CardContent>
              </Card>
          </section>

          <section id="decisions" aria-labelledby="decisions-title" className="scroll-mt-20 space-y-4">
            <h2 id="decisions-title" className="text-base font-semibold">Registre des décisions</h2>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">{view.soleAssociate ? 'Registre des décisions de l’associé unique' : 'Registre des décisions des associés'}</h2>
                <div className="flex flex-wrap gap-2">
                  {canExport ? <ExportButton href={`${base}/export?document=decisions`} label="Registre (PDF)" /> : null}
                  {canWrite && adding !== 'decision' ? (
                    <Button size="sm" onClick={() => setAdding('decision')}>
                      <Plus aria-hidden />
                      Inscrire une décision
                    </Button>
                  ) : null}
                </div>
              </div>
              {canWrite && (view.toInscribe.approvals.length > 0 || view.toInscribe.distributions.length > 0) ? (
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <h3>À inscrire</h3>
                    </CardTitle>
                    <CardDescription>Décisions enregistrées sur leurs pages&nbsp;: leur texte est repris tel quel et figé.</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {view.toInscribe.approvals.map((a) => (
                      <div key={a.fiscalYearId} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Approbation des comptes de l’exercice {a.year}, le <DateDisplay value={a.approvedOn} />
                        </span>
                        <Button size="sm" variant="outline" loading={busy === a.fiscalYearId} onClick={() => void post(a.fiscalYearId, `${base}/decisions`, { kind: 'accounts-approval', fiscalYearId: a.fiscalYearId }, 'Approbation inscrite')}>
                          Inscrire
                        </Button>
                      </div>
                    ))}
                    {view.toInscribe.distributions.map((d) => (
                      <div key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Distribution de <Amount value={euros(d.totalCents)} /> décidée le <DateDisplay value={d.decidedOn} />
                        </span>
                        <Button size="sm" variant="outline" loading={busy === d.id} onClick={() => void post(d.id, `${base}/decisions`, { kind: 'dividend-distribution', distributionId: d.id }, 'Distribution inscrite')}>
                          Inscrire
                        </Button>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ) : null}
              {adding === 'decision' ? (
                <Card>
                  <CardContent className="pt-6">
                    <DecisionForm companyId={companyId} onDone={done} />
                  </CardContent>
                </Card>
              ) : null}
              {view.decisions.length === 0 ? <EmptyState bordered title="Aucune décision inscrite" description="Les décisions des associés sont répertoriées dans ce registre, numérotées dans l’ordre de leur inscription." /> : null}
              {view.decisions.map((d) => (
                <Card key={d.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <CardTitle>
                        <h3>
                          N° {d.number} du {d.decidedOn.split('-').reverse().join('/')}, {d.title}
                        </h3>
                      </CardTitle>
                      {canWrite && d.last ? (
                        <Button variant="ghost" size="icon" aria-label={`Annuler la décision n° ${d.number}`} onClick={() => void cancelLast(`${base}/decisions/${encodeURIComponent(d.id)}`, `Annuler la décision n° ${d.number} ?`)}>
                          <Undo2 aria-hidden />
                        </Button>
                      ) : null}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {d.blocks.map((b, i) => (
                      <BlockText key={i} block={b} />
                    ))}
                  </CardContent>
                </Card>
              ))}
          </section>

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
              <p className="text-muted-foreground mt-3 text-xs">
                Non couverts&nbsp;: les valeurs mobilières autres que les actions ordinaires, le démembrement de propriété, la tenue du registre par un intermédiaire habilité et la signature électronique des inscriptions.
              </p>
            </CardContent>
          </Card>
        </>
      )}
      {dialog}
      {sme.dialog}
    </div>
  )
}
