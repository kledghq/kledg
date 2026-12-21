'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Download, FilePlus2, Info, Plus, Trash2 } from 'lucide-react'
import { dividendWithholding, nonResidentWithholdingRate, withholdingExemptionDeadline } from '@kledg/law'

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
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatCard, useConfirm } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { DistributionView, DividendsView } from '@/lib/dividends/load-dividends.service'
import type { Form2777EntryResult } from '@/lib/dividends/prepare-2777-entry.service'
import type { RecordedPaymentResult } from '@/lib/dividends/record-dividend-payment.service'
import type { DividendBeneficiary } from '@/lib/dividends/rules'
import { TREATY_FORMS } from '@/lib/dividends/law-missing'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { formatBp, formatEuros, formatLawDay } from '@/lib/utils/law-format'

const LOAD_ERROR = 'Les dividendes ne se sont pas chargés. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`

const REGIME: Record<string, string> = {
  pfnl: 'Prélèvement forfaitaire et prélèvements sociaux',
  'pfnl-dispensed': 'Dispense de prélèvement forfaitaire, prélèvements sociaux',
  'non-resident': 'Retenue à la source (non-résident)',
  'non-resident-exempt': 'Non-résident exonéré',
  none: 'Aucune retenue (personne morale)',
}

let nextId = 0
const newId = () => `b${Date.now().toString(36)}${(nextId++).toString(36)}`

function StatusBadge({ deadline }: { deadline: TrackedDeadline | null }) {
  if (!deadline) return null
  const variant = deadline.status.status === 'overdue' ? 'warning' : deadline.status.settled ? 'success' : 'muted'
  return <Badge variant={variant}>{deadline.status.label}</Badge>
}

type Draft = Omit<DividendBeneficiary, 'grossCents'> & { grossCents: number | null }

const blankRow = (over: Partial<Draft> = {}): Draft => ({
  id: newId(),
  shareholderId: null,
  name: '',
  kind: 'natural',
  resident: true,
  withholdingExempt: false,
  referenceIncomeCents: null,
  jointTaxation: false,
  exemptionRequestedOn: null,
  nonCooperativeState: false,
  rateOverrideBp: null,
  treatyFormsHeld: false,
  grossCents: null,
  ...over,
})

/**
 * The rate of the retenue à la source of CGI art. 187 on a dividend paid on
 * `paidOn` to the non-resident of `row` (nonResidentWithholdingRate of
 * @kledg/law: 12,8 % for a natural person, the normal rate of art. 219 for
 * a legal person, 75 % in a non-cooperative State), for the hint of the
 * treaty rate; null when the law holds no rule that day.
 */
function statutoryRateText(row: Draft, paidOn: string): string | null {
  const law = nonResidentWithholdingRate({ asOf: paidOn, beneficiary: row.kind === 'natural' ? 'natural_person' : 'legal_person', income: 'other', nonCooperativeState: row.nonCooperativeState ?? false })
  return law.applicable ? `${formatBp(Math.round(law.ratePercent * 100))} au ${formatLawDay(paidOn)}` : null
}

/**
 * What @kledg/law says of the exemption asked by an associé for a payment
 * on `paidOn` (dividendWithholding: CGI art. 117 quater, I, 1; art. 242
 * quater): granted, or why not. Null until the figures are entered.
 */
function exemptionVerdict(row: Draft, paidOn: string): { granted: boolean; text: string } | null {
  if (row.referenceIncomeCents === null || !row.exemptionRequestedOn) return null
  const law = dividendWithholding({ asOf: paidOn, residentInFrance: true, referenceIncomeCents: row.referenceIncomeCents, jointTaxation: row.jointTaxation, exemptionRequestedOn: row.exemptionRequestedOn, grossCents: 0 })
  if (!law.applicable) return null
  const year = paidOn.slice(0, 4)
  if (law.exempted) return { granted: true, text: `Dispense accordée pour les paiements de ${year}\u00a0: seuls les prélèvements sociaux sont retenus.` }
  if (!law.exemptionAllowed) return { granted: false, text: `Revenu fiscal de référence au-dessus de ${formatEuros(law.exemptionThresholdCents)}\u00a0: le prélèvement forfaitaire est retenu sur les paiements de ${year}.` }
  return { granted: false, text: `Demande à remettre au plus tard le ${formatLawDay(law.exemptionRequestDeadline)} pour les paiements de ${year}\u00a0: le prélèvement forfaitaire est retenu.` }
}

function DistributionForm({ companyId, view, initial, onDone }: { companyId: string; view: DividendsView; initial: DistributionView | null; onDone: () => void }) {
  const closed = view.fiscalYears.filter((fy) => fy.endDate < view.today || fy.isClosed)
  const [fiscalYearId, setFiscalYearId] = React.useState(initial?.fiscalYear.id ?? closed[closed.length - 1]?.id ?? view.fiscalYears[0]?.id ?? '')
  const [decidedOn, setDecidedOn] = React.useState(initial?.decidedOn ?? '')
  const [note, setNote] = React.useState(initial?.note ?? '')
  const [rows, setRows] = React.useState<Draft[]>(
    initial?.beneficiaries.map((b) => ({ ...b })) ??
      (view.shareholders.length > 0
        ? view.shareholders.map((s) => blankRow({ shareholderId: s.id, name: s.name, kind: s.kind }))
        : [blankRow()]),
  )
  const [saving, setSaving] = React.useState(false)
  const update = (i: number, patch: Partial<Draft>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const save = async () => {
    setSaving(true)
    try {
      const body = { fiscalYearId, decidedOn, note: note.trim() || null, beneficiaries: rows.map((r) => ({ ...r, grossCents: r.grossCents ?? 0 })) }
      const base = `/api/companies/${encodeURIComponent(companyId)}/dividends`
      await sendJson(initial ? `${base}/${encodeURIComponent(initial.id)}` : base, initial ? 'PUT' : 'POST', body, SAVE_ERROR)
      toast.success(initial ? 'Distribution modifiée' : 'Distribution enregistrée')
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
        <Field label="Exercice dont le résultat est distribué" htmlFor="div-fy">
          <Select value={fiscalYearId} onValueChange={setFiscalYearId}>
            <SelectTrigger id="div-fy" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {view.fiscalYears.map((fy) => (
                <SelectItem key={fy.id} value={fy.id}>
                  Exercice {fy.year} (clos le {fy.endDate.split('-').reverse().join('/')})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Date de la décision des associés" htmlFor="div-decided" hint="Approbation des comptes : les dividendes sont à payer dans les neuf mois suivant la clôture.">
          <DateInput id="div-decided" value={decidedOn} onValueChange={setDecidedOn} />
        </Field>
      </div>
      {rows.map((r, i) => (
        <fieldset key={r.id} className="space-y-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">{r.name || `Bénéficiaire ${i + 1}`}</legend>
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem_12rem_auto] sm:items-end">
            <Field label="Nom" htmlFor={`div-name-${r.id}`}>
              <Input id={`div-name-${r.id}`} value={r.name} onChange={(e) => update(i, { name: e.target.value })} />
            </Field>
            <Field label="Personne" htmlFor={`div-kind-${r.id}`}>
              <Select value={r.kind} onValueChange={(v) => update(i, { kind: v as Draft['kind'] })}>
                <SelectTrigger id={`div-kind-${r.id}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="natural">Physique</SelectItem>
                  <SelectItem value="legal">Morale</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Dividende brut" htmlFor={`div-gross-${r.id}`}>
              <AmountInput id={`div-gross-${r.id}`} value={r.grossCents} onValueChange={(v) => update(i, { grossCents: v })} />
            </Field>
            <Button variant="ghost" size="icon" aria-label={`Retirer ${r.name || 'le bénéficiaire'}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} disabled={rows.length === 1}>
              <Trash2 aria-hidden />
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id={`div-resident-${r.id}`} checked={r.resident} onCheckedChange={(c) => update(i, { resident: c === true, withholdingExempt: false, referenceIncomeCents: null, jointTaxation: false, exemptionRequestedOn: null, nonCooperativeState: false, rateOverrideBp: null, treatyFormsHeld: false })} />
              <Label htmlFor={`div-resident-${r.id}`} className="font-normal">
                Domicilié en France
              </Label>
            </div>
            {r.kind === 'natural' || !r.resident ? (
              <div className="flex items-center gap-2">
                <Checkbox id={`div-exempt-${r.id}`} checked={r.withholdingExempt} onCheckedChange={(c) => update(i, { withholdingExempt: c === true })} />
                <Label htmlFor={`div-exempt-${r.id}`} className="font-normal">
                  {r.resident ? 'Dispense de prélèvement forfaitaire demandée' : 'Exonéré de retenue à la source'}
                </Label>
              </div>
            ) : null}
          </div>
          {r.kind === 'natural' && r.resident && r.withholdingExempt ? <ExemptionFields row={r} paidOn={decidedOn || view.today} update={(patch) => update(i, patch)} /> : null}
          {r.resident ? (
            <div className="flex items-center gap-2">
              <Checkbox id={`div-etnc-res-${r.id}`} checked={r.nonCooperativeState ?? false} onCheckedChange={(c) => update(i, { nonCooperativeState: c === true })} />
              <Label htmlFor={`div-etnc-res-${r.id}`} className="font-normal">
                Payé hors de France dans un État ou territoire non coopératif (CGI, art. 238-0 A)&nbsp;: retenue à la source de l’article 119 bis, 2
              </Label>
            </div>
          ) : null}
          {!r.resident && !r.withholdingExempt ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox id={`div-etnc-${r.id}`} checked={r.nonCooperativeState ?? false} onCheckedChange={(c) => update(i, { nonCooperativeState: c === true })} />
                <Label htmlFor={`div-etnc-${r.id}`} className="font-normal">
                  Payé dans un État ou territoire non coopératif (CGI, art. 238-0 A)
                </Label>
              </div>
              <Field
                label="Taux de la convention fiscale"
                htmlFor={`div-rate-${r.id}`}
                optional
                hint={`En pourcentage, sauf convention. Vide : le taux de l’article 187 du CGI${statutoryRateText(r, decidedOn || view.today) ? ` (${statutoryRateText(r, decidedOn || view.today)})` : ''}.`}
              >
                <Input
                  id={`div-rate-${r.id}`}
                  inputMode="decimal"
                  className="sm:w-40"
                  value={r.rateOverrideBp === null ? '' : String(r.rateOverrideBp / 100).replace('.', ',')}
                  onChange={(e) => {
                    const typed = e.target.value.trim().replace(',', '.')
                    const n = Number(typed)
                    update(i, { rateOverrideBp: typed === '' || !Number.isFinite(n) ? null : Math.round(n * 100) })
                  }}
                />
              </Field>
              {r.rateOverrideBp !== null ? (
                <div className="flex items-center gap-2">
                  <Checkbox id={`div-forms-${r.id}`} checked={r.treatyFormsHeld ?? false} onCheckedChange={(c) => update(i, { treatyFormsHeld: c === true })} />
                  <Label htmlFor={`div-forms-${r.id}`} className="font-normal">
                    La société détient les formulaires {TREATY_FORMS.forms} remplis par le bénéficiaire et visés par l’administration de son pays
                  </Label>
                </div>
              ) : null}
              {r.rateOverrideBp !== null && !r.treatyFormsHeld ? (
                <p className="text-muted-foreground text-sm">Sans ces formulaires, Kledg applique le taux de l’article 187 du CGI. Kledg ne remplit pas la partie du bénéficiaire.</p>
              ) : null}
            </div>
          ) : null}
        </fieldset>
      ))}
      <Button variant="outline" size="sm" onClick={() => setRows([...rows, blankRow()])}>
        <Plus aria-hidden />
        Ajouter un bénéficiaire
      </Button>
      <Field label="Note" htmlFor="div-note" optional>
        <Input id="div-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex justify-end">
        <Button onClick={() => void save()} loading={saving}>
          Enregistrer
        </Button>
      </div>
    </div>
  )
}

function ExemptionFields({ row, paidOn, update }: { row: Draft; paidOn: string; update: (patch: Partial<Draft>) => void }) {
  const verdict = exemptionVerdict(row, paidOn)
  const deadline = withholdingExemptionDeadline({ asOf: paidOn })
  const hint = deadline.applicable ? `Celui de ${deadline.referenceIncomeYear}, sur l’attestation remise par l’associé au plus tard le ${formatLawDay(deadline.deadline)}.` : 'Sur l’attestation remise par l’associé.'
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-[12rem_12rem_auto] sm:items-end">
        <Field label="Revenu fiscal de référence" htmlFor={`div-rfr-${row.id}`} hint={hint}>
          <AmountInput id={`div-rfr-${row.id}`} value={row.referenceIncomeCents} onValueChange={(v) => update({ referenceIncomeCents: v })} />
        </Field>
        <Field label="Date de la demande" htmlFor={`div-asked-${row.id}`}>
          <DateInput id={`div-asked-${row.id}`} value={row.exemptionRequestedOn ?? ''} onValueChange={(v) => update({ exemptionRequestedOn: v || null })} />
        </Field>
        <div className="flex items-center gap-2 pb-2">
          <Checkbox id={`div-joint-${row.id}`} checked={row.jointTaxation} onCheckedChange={(c) => update({ jointTaxation: c === true })} />
          <Label htmlFor={`div-joint-${row.id}`} className="font-normal">
            Imposition commune (couple)
          </Label>
        </div>
      </div>
      {verdict ? <p className={verdict.granted ? 'text-muted-foreground text-sm' : 'text-warning text-sm'}>{verdict.text}</p> : null}
    </div>
  )
}

function PaymentForm({ companyId, distribution, today, onDone }: { companyId: string; distribution: DistributionView; today: string; onDone: () => void }) {
  const open = distribution.beneficiaries.filter((b) => b.remainingCents > 0)
  const [beneficiaryId, setBeneficiaryId] = React.useState(open[0]?.id ?? '')
  const chosen = open.find((b) => b.id === beneficiaryId)
  const [paidOn, setPaidOn] = React.useState(today)
  const [gross, setGross] = React.useState<number | null>(chosen?.remainingCents ?? null)
  const [saving, setSaving] = React.useState(false)
  if (open.length === 0) return null

  const save = async () => {
    setSaving(true)
    try {
      const result = await sendJson<RecordedPaymentResult>(
        `/api/companies/${encodeURIComponent(companyId)}/dividends/payments`,
        'POST',
        { distributionId: distribution.id, beneficiaryId, paidOn, grossCents: gross ?? 0 },
        SAVE_ERROR,
      )
      if (result) toast.success(result.message)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-[1fr_10rem_12rem_auto] sm:items-end">
      <Field label="Bénéficiaire" htmlFor={`pay-b-${distribution.id}`}>
        <Select
          value={beneficiaryId}
          onValueChange={(v) => {
            setBeneficiaryId(v)
            setGross(open.find((b) => b.id === v)?.remainingCents ?? null)
          }}
        >
          <SelectTrigger id={`pay-b-${distribution.id}`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {open.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Date du paiement" htmlFor={`pay-d-${distribution.id}`}>
        <DateInput id={`pay-d-${distribution.id}`} value={paidOn} onValueChange={setPaidOn} />
      </Field>
      <Field label="Montant brut" htmlFor={`pay-g-${distribution.id}`}>
        <AmountInput id={`pay-g-${distribution.id}`} value={gross} onValueChange={setGross} />
      </Field>
      <Button onClick={() => void save()} loading={saving}>
        Enregistrer le paiement
      </Button>
    </div>
  )
}

function DistributionCard({ companyId, view, d, canWrite, reload }: { companyId: string; view: DividendsView; d: DistributionView; canWrite: boolean; reload: () => void }) {
  const [editing, setEditing] = React.useState(false)
  const { confirm, dialog } = useConfirm()
  const base = `/api/companies/${encodeURIComponent(companyId)}/dividends`
  const remove = async (url: string, title: string) => {
    if (!(await confirm({ title, confirmLabel: 'Supprimer', tone: 'destructive' }))) return
    try {
      await sendJson(url, 'DELETE', undefined, SAVE_ERROR)
      toast.success('Supprimé')
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const mismatch = d.allocatedCents !== null && d.allocatedCents !== d.totalCents
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>
            Dividendes de l’exercice {d.fiscalYear.year}, décidés le <DateDisplay value={d.decidedOn} />
          </h3>
        </CardTitle>
        <CardDescription>
          {formatEuros(d.totalCents)} votés, {formatEuros(d.paidCents)} payés.{' '}
          {d.paymentDeadline ? (
            <>
              À payer au plus tard le <DateDisplay value={d.paymentDeadline} /> (Code de commerce, art. L232-13).
            </>
          ) : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {d.allocatedCents === null ? (
          <Alert role="note">
            <Info aria-hidden />
            <AlertDescription>
              <p>
                L’affectation du résultat {d.fiscalYear.year} n’est pas comptabilisée&nbsp;: elle porte les dividendes au compte {view.accounts.payable}, que les paiements soldent.{' '}
                <Link href={`/${companyId}/fiscal-years`} className="text-link underline-offset-4 hover:underline">
                  Affecter le résultat (Exercices)
                </Link>
              </p>
            </AlertDescription>
          </Alert>
        ) : mismatch ? (
          <Alert role="note">
            <Info aria-hidden />
            <AlertDescription>
              <p>
                L’affectation du résultat porte {formatEuros(d.allocatedCents)} au compte {view.accounts.payable}, la distribution {formatEuros(d.totalCents)}&nbsp;: vérifiez les montants.
              </p>
            </AlertDescription>
          </Alert>
        ) : null}
        <ul className="divide-y text-sm">
          {d.beneficiaries.map((b) => (
            <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                {b.name} <span className="text-muted-foreground">({b.kind === 'natural' ? 'personne physique' : 'personne morale'}{b.resident ? '' : ', non-résident'}{!b.resident && b.nonCooperativeState ? ', État non coopératif' : ''}{b.withholdingExempt ? ', dispensé' : ''})</span>
              </span>
              <span className="num">
                <Amount value={euros(b.grossCents)} /> dont reste <Amount value={euros(b.remainingCents)} />
              </span>
            </li>
          ))}
        </ul>
        {d.payments.length > 0 ? (
          <div>
            <h4 className="mb-1 text-sm font-medium">Paiements</h4>
            <ul className="divide-y text-sm">
              {d.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <DateDisplay value={p.paidOn} /> {p.beneficiaryName}
                    <span className="text-muted-foreground"> · {REGIME[p.regime]}</span>
                    {p.entry ? (
                      <>
                        {' · '}
                        <Link href={`/${companyId}/entries/${p.entry.id}`} className="text-link underline-offset-4 hover:underline">
                          écriture {p.entry.number} ({p.entry.status === 'draft' ? 'brouillon' : 'validée'})
                        </Link>
                      </>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="num">
                      brut <Amount value={euros(p.grossCents)} />, retenu <Amount value={euros(p.grossCents - p.netCents)} />, net <Amount value={euros(p.netCents)} />
                    </span>
                    {canWrite ? (
                      <Button variant="ghost" size="icon" aria-label={`Supprimer le paiement du ${p.paidOn.split('-').reverse().join('/')}`} onClick={() => void remove(`${base}/payments/${encodeURIComponent(p.id)}`, 'Supprimer ce paiement et son écriture en brouillon ?')}>
                        <Trash2 aria-hidden />
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {canWrite ? <PaymentForm key={`${d.id}:${d.paidCents}`} companyId={companyId} distribution={d} today={view.today} onDone={reload} /> : null}
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(!editing)}>
              {editing ? 'Fermer' : 'Modifier'}
            </Button>
            {d.payments.length === 0 ? (
              <Button variant="ghost" size="sm" onClick={() => void remove(`${base}/${encodeURIComponent(d.id)}`, 'Supprimer cette distribution ?')}>
                <Trash2 aria-hidden />
                Supprimer
              </Button>
            ) : null}
          </div>
        ) : null}
        {editing ? (
          <DistributionForm
            companyId={companyId}
            view={view}
            initial={d}
            onDone={() => {
              setEditing(false)
              reload()
            }}
          />
        ) : null}
        {dialog}
      </CardContent>
    </Card>
  )
}

/**
 * Dividends (docs/dividendes.md): the distributions voted and their
 * payments with what is withheld and their draft entries, the 2777-SD of
 * each month and the IFU of each year with their deadlines. Kledg
 * prepares; the company files and pays on impots.gouv.fr.
 */
export function DividendsPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const base = `/api/companies/${encodeURIComponent(companyId)}/dividends`
  const { data: view, error, loading, reload } = useJson<DividendsView>(base, LOAD_ERROR)
  const [creating, setCreating] = React.useState(false)
  const [busy, setBusy] = React.useState<string | null>(null)

  const prepare2777 = async (month: string) => {
    setBusy(month)
    try {
      const result = await sendJson<Form2777EntryResult>(`${base}/2777-entry`, 'POST', { month }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.')
      if (result) toast.success(result.message)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const social = view?.law.socialBp
  const socialTotal = social ? social.csg + social.crds + social.solidarity : null
  const dispense = view?.law.dispense

  return (
    <div className="space-y-6">
      <PageHeader title="Dividendes" description="Distributions votées, paiements aux associés, prélèvements retenus à la source, déclaration 2777 du mois et IFU de l’année." />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous déclarez et payez</AlertTitle>
        <AlertDescription>
          <p>Vous versez les dividendes depuis votre banque, puis déposez et payez la 2777 et déposez l’IFU dans votre espace professionnel sur impots.gouv.fr. Kledg calcule, prépare les écritures en brouillon et les documents.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les dividendes ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3" aria-label="En bref">
            <StatCard label="Prélèvement forfaitaire non libératoire" value={view.law.flatTaxRateBp === null ? 'Non disponible' : formatBp(view.law.flatTaxRateBp)} hint="Retenu sur les dividendes des personnes physiques domiciliées en France (CGI, art. 117 quater)" />
            <StatCard label="Prélèvements sociaux" value={socialTotal === null ? 'Non disponibles' : formatBp(socialTotal)} hint={social ? `CSG ${formatBp(social.csg)}, CRDS ${formatBp(social.crds)}, prélèvement de solidarité ${formatBp(social.solidarity)}` : undefined} />
            <StatCard
              label={dispense ? `Dispense du prélèvement forfaitaire en ${dispense.paymentYear}` : 'Dispense du prélèvement forfaitaire'}
              value={dispense ? `${formatEuros(dispense.singleCents)} / ${formatEuros(dispense.jointCents)}` : 'Non disponible'}
              hint={dispense ? `Revenu fiscal de référence ${dispense.referenceYear} sous ce seuil (personne seule / couple), demande au plus tard le ${formatLawDay(dispense.requestBy)}` : undefined}
            />
          </section>
          {!view.corporateTax ? (
            <Alert role="note">
              <Info aria-hidden />
              <AlertDescription>
                <p>La société n’est pas enregistrée à l’impôt sur les sociétés&nbsp;: vérifiez ses régimes fiscaux, l’IFU l’indique pour l’abattement de 40 %.</p>
              </AlertDescription>
            </Alert>
          ) : null}

          <section className="space-y-4" aria-labelledby="div-distributions">
            <div className="flex items-center justify-between gap-2">
              <h2 id="div-distributions" className="text-lg font-semibold">
                Distributions
              </h2>
              {canWrite && !creating ? (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus aria-hidden />
                  Nouvelle distribution
                </Button>
              ) : null}
            </div>
            {creating ? (
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h3>Nouvelle distribution</h3>
                  </CardTitle>
                  <CardDescription>Les dividendes votés à l’approbation des comptes, par associé. L’écriture de la décision est celle de l’affectation du résultat.</CardDescription>
                </CardHeader>
                <CardContent>
                  <DistributionForm
                    companyId={companyId}
                    view={view}
                    initial={null}
                    onDone={() => {
                      setCreating(false)
                      reload()
                    }}
                  />
                </CardContent>
              </Card>
            ) : null}
            {view.distributions.length === 0 && !creating ? <EmptyState bordered title="Aucune distribution" description="Enregistrez les dividendes votés pour suivre leur paiement, la 2777 et l’IFU." /> : null}
            {view.distributions.map((d) => (
              <DistributionCard key={`${d.id}:${d.paidCents}:${d.totalCents}`} companyId={companyId} view={view} d={d} canWrite={canWrite} reload={reload} />
            ))}
          </section>

          {view.forms2777.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Déclarations 2777</h2>
                </CardTitle>
                <CardDescription>Une par mois de paiement avec une retenue, à déposer et payer à la date indiquée. Bases et montants arrondis à l’euro, comme sur le formulaire.</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                {view.forms2777.map((f) => (
                  <div key={f.month} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {monthLabel(f.month)}&nbsp;: <Amount value={euros(f.totalCents)} /> à verser au plus tard le <DateDisplay value={f.dueDate} />
                      </span>
                      <StatusBadge deadline={f.deadline} />
                    </div>
                    <ul className="text-muted-foreground text-sm">
                      {f.lines.map((l, i) => (
                        <li key={`${l.code}-${i}`} className="flex justify-between gap-4">
                          <span>
                            {l.code === 'conventional' ? '' : `${l.code} `}
                            {l.label} (base {formatEuros(l.baseCents)})
                          </span>
                          <Amount value={euros(l.amountCents)} decimals={0} />
                        </li>
                      ))}
                    </ul>
                    {f.notice ? <p className="text-muted-foreground text-sm">{f.notice}</p> : null}
                    <div className="flex flex-wrap gap-2">
                      {canExport ? (
                        <Button variant="outline" size="sm" asChild>
                          <a href={`${base}/export?document=2777&month=${f.month}`}>
                            <Download aria-hidden />
                            Document 2777
                          </a>
                        </Button>
                      ) : null}
                      {canWrite ? (
                        <Button variant="outline" size="sm" onClick={() => void prepare2777(f.month)} loading={busy === f.month}>
                          <FilePlus2 aria-hidden />
                          Préparer l’écriture de paiement
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {view.ifus.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>IFU (2561)</h2>
                </CardTitle>
                <CardDescription>Un par année de paiement, à la date indiquée. Montants arrondis à l’euro, comme sur le formulaire.</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                {view.ifus.map((ifu) => (
                  <div key={ifu.year} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        Revenus distribués en {ifu.year}, à déclarer{ifu.electronicFiling ? ' en ligne' : ''}
                        {ifu.beneficiaryCopy ? ', copie à chaque bénéficiaire,' : ''} au plus tard le <DateDisplay value={ifu.dueDate} />
                      </span>
                      <StatusBadge deadline={ifu.deadline} />
                    </div>
                    {ifu.notice ? <p className="text-muted-foreground text-sm">{ifu.notice}</p> : null}
                    <ul className="text-sm">
                      {ifu.beneficiaries.map((b) => (
                        <li key={b.beneficiaryId + b.name} className="flex flex-wrap justify-between gap-2 py-1">
                          <span>
                            {b.name}
                            {b.boxes.length > 0 ? <span className="text-muted-foreground"> · {b.boxes.map((box) => `${box.zone}${box.box ? ` (case ${box.box})` : ''} ${formatEuros(box.amountCents)}`).join(', ')}</span> : null}
                          </span>
                          {canExport ? (
                            <a href={`${base}/export?document=ifu&year=${ifu.year}&beneficiaryId=${encodeURIComponent(b.shareholderId ?? b.beneficiaryId)}`} className="text-link text-sm underline-offset-4 hover:underline">
                              Copie du bénéficiaire
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {canExport ? (
                      <Button variant="outline" size="sm" asChild>
                        <a href={`${base}/export?document=ifu&year=${ifu.year}`}>
                          <Download aria-hidden />
                          Document IFU {ifu.year}
                        </a>
                      </Button>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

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
                Non couverts&nbsp;: les acomptes sur dividendes, les distributions en nature, les crédits d’impôt conventionnels et le formulaire 5000 des non-résidents.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
