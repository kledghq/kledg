'use client'

import * as React from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowUpRight, CircleCheck, Download, FilePlus2, Info, Plus, Trash2, TriangleAlert } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatCard, StatusBadge } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { DeadlineStatusBadge } from '@/components/features/deadlines/deadline-status-badge'
import { MarkDeclarationDialog } from '@/components/features/deadlines/mark-declaration-dialog'
import { IferCard } from './ifer-card'
import type { TrackedDeadline } from '@/lib/declarations/status'
import type { CvaeAdjustment, LocalTaxesView } from '@/lib/local-taxes/load-local-taxes.service'
import type { CfeEntryResult } from '@/lib/local-taxes/prepare-cfe-entry.service'
import type { CvaeEntryResult } from '@/lib/local-taxes/prepare-cvae-entry.service'
import { formatBp, formatEuros, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import { AutreImpot, autresImpots } from '@kledg/law/Pcg_1214_44'
import { UNIT } from '@kledg/law/valeurs'
import { soldesBancaires } from '@kledg/law/Pcg_1215_51'
import { cvaeBoxPlace, type CvaeForm } from '@/lib/local-taxes/cvae-form-lines'
import { cfeCreationFigures, cfeInstalmentFigures, cfeMinimumExemptUpTo, cvaeAbolishedIn, cvaeFigures, cvaeInstalmentFigures } from './local-tax-law-figures'

const LOAD_ERROR = 'Les impôts locaux ne se sont pas chargés. Réessayez dans un instant.'
const SAVE_ERROR = 'Les informations n’ont pas été enregistrées. Réessayez dans un instant.'

/** The CET charge and the State account it is credited to (PCG art. 1214-44), and the bank account (art. 1215-51), through @kledg/law. */
const CET_RULE = autresImpots({ impotIn: AutreImpot.ContributionEconomiqueTerritoriale(UNIT) })
const CET_ACCOUNTS = { charge: String(CET_RULE.compteDeCharge), credit: String(CET_RULE.compteCredite) }
const BANK_ACCOUNT = String(soldesBancaires({ soldesIn: [] }).compte)

const LAW_NOT_HELD = 'règle non disponible pour cette année dans @kledg/law'

/** Day without its year: "31 décembre". */
const dayMonth = (day: string) => formatLawDay(day).replace(/ \d{4}$/, '').replace(/^1 /, '1er ')

/** Situation of the CFE of `year`, the reduction and the day of the 1447-C read from @kledg/law (CGI art. 1477, 1478, II). */
function situationText(situation: LocalTaxesView['cfe']['situation'], year: number): string {
  const creation = cfeCreationFigures(situation === 'half-base' ? year - 1 : year)
  if (situation === 'creation-year')
    return creation
      ? `Année de création de la société : pas de CFE cette année (CGI, art. 1478, II). Déposez la déclaration initiale 1447-C-SD au plus tard le ${dayMonth(creation.creationDueOn)}.`
      : `Année de création de la société (CGI, art. 1478, II) : ${LAW_NOT_HELD}.`
  if (situation === 'half-base')
    return creation
      ? `Première année d’imposition : la base est réduite de ${formatBp(creation.firstYearReductionBp)} (CGI, art. 1478, II). Pas d’acompte, puisqu’il n’y avait pas de CFE l’année précédente.`
      : `Première année d’imposition (CGI, art. 1478, II) : ${LAW_NOT_HELD}.`
  return SITUATION[situation]
}

const SITUATION: Record<'normal' | 'unknown', string> = {
  normal: 'La CFE se calcule sur la valeur locative des locaux utilisés et le taux voté par la commune : seul l’avis d’imposition, dans votre espace professionnel, donne le montant.',
  unknown: 'La date de création de la société n’est pas renseignée : Kledg ne peut pas dire si l’exonération de l’année de création s’applique.',
}

/** Where the CFE instalment comes from, with the share and threshold of CGI art. 1679 quinquies read from @kledg/law. */
function acompteFromText(from: LocalTaxesView['cfe']['schedule']['acompteFrom'], year: number): string {
  if (from === 'avis') return 'D’après l’avis d’acompte saisi.'
  const r = cfeInstalmentFigures(year)
  if (!r) return `Acompte de CFE (CGI, art. 1679 quinquies) : ${LAW_NOT_HELD}.`
  const threshold = formatEuros(r.thresholdCents)
  if (from === 'previous-year') return `${formatBp(r.shareBp)} de la CFE de l’année précédente, qui atteignait ${threshold} (CGI, art. 1679 quinquies).`
  if (from === 'none') return `Pas d’acompte : la CFE de l’année précédente était inférieure à ${threshold}, ou il n’y en avait pas.`
  return `Saisissez l’avis de l’année précédente pour savoir si un acompte est dû (${threshold} ou plus).`
}

const frEuros = (n: number | null) => ((n ?? 0) / 100).toLocaleString('fr-FR')

/** Hint of the cotisation minimum line: the reference turnover, the exemption, the band of the table. */
function minimumHint(minimum: LocalTaxesView['cfe']['minimum'], year: number): string {
  const exemptUpTo = cfeMinimumExemptUpTo(`${year}-01-01`)
  const exemption = exemptUpTo === null ? `Exonération de la cotisation minimum (CGI, art. 1647 D) : ${LAW_NOT_HELD}.` : `Pas de cotisation minimum jusqu’à ${formatEuros(exemptUpTo)} (CGI, art. 1647 D).`
  const turnover = `Chiffre d’affaires ${minimum.referenceYear} : ${frEuros(minimum.turnoverCents)} €`
  const twelve = minimum.turnoverTwelveMonthsCents !== null && minimum.turnoverTwelveMonthsCents !== minimum.turnoverCents ? `, soit ${frEuros(minimum.turnoverTwelveMonthsCents)} € ramené à douze mois` : ''
  if (minimum.exempt) return `${turnover}${twelve}. ${exemption}`
  const band = minimum.baseFloorCents !== null && minimum.baseCeilingCents !== null ? ` La commune fixe la base minimum de cette tranche entre ${frEuros(minimum.baseFloorCents)} € et ${frEuros(minimum.baseCeilingCents)} € (dernier barème publié, revalorisé chaque année).` : ''
  return `${turnover}${twelve}. ${exemption}${band}`
}

/** What the base of the CFE of the year rests on (cfe-check.ts), in French. */
const BASIS: Record<LocalTaxesView['cfe']['check']['basis'], string> = {
  none: 'Pas de CFE l’année de la création.',
  exempt: 'Pas de local à vous et un chiffre d’affaires de référence de 5 000 € ou moins : ni cotisation minimum ni CFE.',
  'minimum-base': 'Domiciliation ou local prêté : la CFE porte sur la base minimum que la commune fixe dans la fourchette de votre tranche (CGI, art. 1647 D).',
  'rental-value': 'Bureau loué ou à vous : la CFE porte sur sa valeur locative, au moins la base minimum de la commune.',
  unknown: 'Enregistrez le bureau loué ou la domiciliation sur la page Locaux pour que Kledg sache sur quelle base vous êtes imposé.',
}

/** The block of the CFE expectation: the basis, the base range, an amount range, the checks of the avis. */
function CfeExpectationBlock({ companyId, view }: { companyId: string; view: LocalTaxesView }) {
  const { cfe, year } = view
  const check = cfe.check
  const warnings = check.checks.filter((c) => c.level === 'warning')
  const notes = check.checks.filter((c) => c.level !== 'warning')
  return (
    <div className="space-y-3">
      <div className="divide-y">
        <Line
          label="Base de la CFE"
          value={check.baseRange ? `${frEuros(check.baseRange.floorCents)} à ${frEuros(check.baseRange.ceilingCents)}\u00a0€` : check.basis === 'exempt' || check.basis === 'none' ? 'Aucune' : 'Inconnue'}
          hint={`${BASIS[check.basis]}${cfe.situation === 'half-base' && check.baseRange ? ' L’année qui suit la création, la base est réduite de moitié : la fourchette part de la moitié du plancher.' : ''}`}
        />
        {check.amountRange && check.amountRange.highCents !== null && check.amountRange.highCents > 0 ? (
          <Line
            label="Montant attendu"
            value={`${frEuros(check.amountRange.lowCents)} à ${frEuros(check.amountRange.highCents)}\u00a0€`}
            hint={`La fourchette de la base au taux de l’avis ${year - 1} (${String(check.previousRatePercent).replace('.', ',')}\u00a0%) : pour le budget, en attendant l’avis.`}
          />
        ) : null}
        {cfe.avis?.baseCents ? <Line label="Base de l’avis" value={<Amount value={euros(cfe.avis.baseCents)} />} hint={check.ratePercent !== null ? `Soit un taux global de ${String(check.ratePercent).replace('.', ',')}\u00a0% (CFE, taxes additionnelles et frais).` : undefined} /> : null}
        <Line
          label="Établissements au 1er janvier"
          value={cfe.establishments.length === 0 ? 'Aucun' : cfe.establishments.map((e) => e.label).join(', ')}
          hint={
            cfe.establishments.length === 0
              ? cfe.premisesRecorded
                ? `Aucun local occupé au 1er janvier ${year} d’après la page Locaux.`
                : 'Aucun local enregistré : ajoutez le bureau loué ou la domiciliation sur la page Locaux.'
              : cfe.establishments.map((e) => e.premises.map((p) => `${p.label} (${p.occupancyLabel.toLowerCase()}${p.surfaceM2 ? `, ${p.surfaceM2} m²` : ''})`).join(', ')).join(' ; ')
          }
        />
      </div>
      {warnings.length > 0 ? (
        <Alert>
          <TriangleAlert aria-hidden />
          <AlertTitle>Avis à vérifier</AlertTitle>
          <AlertDescription>
            {warnings.map((w) => (
              <p key={w.message}>{w.message}</p>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}
      {notes.map((n) => (
        <p key={n.message} className="text-muted-foreground flex items-start gap-2 text-xs">
          {n.level === 'ok' ? <CircleCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
          {n.message}
        </p>
      ))}
      {cfe.declarations.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">Déclarations de CFE</p>
          {cfe.declarations.map((d) => (
            <div key={`${d.form}:${d.key}:${d.premisesId ?? ''}`} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm">
                  {d.form === 'C' ? 'Déclaration initiale 1447-C-SD' : 'Déclaration modificative 1447-M-SD'}, au plus tard le <DateDisplay value={d.dueOn} />
                </p>
                <p className="text-muted-foreground text-xs">{d.reason}</p>
              </div>
              <Button variant="outline" size="sm" asChild>
                <a href={`/api/companies/${encodeURIComponent(companyId)}/local-taxes/cfe-declaration?${new URLSearchParams({ year: String(d.year), form: d.form })}`} download>
                  <Download aria-hidden />
                  Fiche de préparation
                </a>
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">
        Les locaux viennent de la page{' '}
        <Link href={`/${companyId}/locaux`} className="text-link underline-offset-4 hover:underline">
          Locaux
        </Link>
        {' '}: un local pris dans une autre commune appelle une déclaration initiale, un local pris ou quitté dans la même commune une déclaration modificative.
      </p>
    </div>
  )
}

function PageSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-64 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

function useSave(companyId: string, year: number, onSaved: () => void) {
  const [saving, setSaving] = React.useState(false)
  const save = async (fields: Record<string, unknown>, success: string) => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/local-taxes`, 'PUT', { year, ...fields }, SAVE_ERROR)
      toast.success(success)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return { saving, save }
}

function Line({ label, value, hint, strong }: { label: string; value: React.ReactNode; hint?: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className={strong ? 'text-sm font-medium' : 'text-sm'}>{label}</p>
        {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
      </div>
      <span className={strong ? 'num shrink-0 text-sm font-medium' : 'num shrink-0 text-sm'}>{value}</span>
    </div>
  )
}

function CfeCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: LocalTaxesView; canWrite: boolean; onSaved: () => void }) {
  const { cfe, year } = view
  const instalment = cfeInstalmentFigures(year)
  const [total, setTotal] = React.useState<number | null>(cfe.avis?.totalCents ?? null)
  const [acompte, setAcompte] = React.useState<number | null>(cfe.avis?.acompteCents ?? null)
  const [noticeOn, setNoticeOn] = React.useState(cfe.avis?.noticeOn ?? '')
  const [base, setBase] = React.useState<number | null>(cfe.avis?.baseCents ?? null)
  const [counterpart, setCounterpart] = React.useState<'bank' | 'payable'>('bank')
  const [busy, setBusy] = React.useState<string | null>(null)
  const { saving, save } = useSave(companyId, year, onSaved)
  const [minimum, setMinimum] = React.useState<number | null>(cfe.minimum.cotisationCents)
  const minimumSave = useSave(companyId, year, onSaved)
  const submitMinimum = (event: React.FormEvent) => {
    event.preventDefault()
    void minimumSave.save({ cfeMinimumCents: minimum }, minimum === null ? 'Cotisation minimum retirée' : 'Cotisation minimum enregistrée')
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (total === null) {
      toast.error('Indiquez le montant total de l’avis.')
      return
    }
    void save({ cfe: { totalCents: total, acompteCents: acompte, baseCents: base, noticeOn: noticeOn || null } }, 'Avis de CFE enregistré')
  }

  const prepare = async (kind: 'acompte' | 'solde') => {
    setBusy(kind)
    try {
      const result = await sendJson<CfeEntryResult>(`/api/companies/${encodeURIComponent(companyId)}/local-taxes/entries`, 'POST', { year, kind, counterpart }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.')
      if (result) toast.success(result.message)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Cotisation foncière des entreprises {year}</h2>
        </CardTitle>
        <CardDescription>{situationText(cfe.situation, year)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="divide-y">
          <Line label="Avis d’imposition" value={cfe.avis ? <Amount value={euros(cfe.avis.totalCents)} /> : 'Non saisi'} hint={cfe.avis?.noticeOn ? `Avis du ${cfe.avis.noticeOn.split('-').reverse().join('/')}` : undefined} />
          <Line label={instalment?.dueOn ? `Acompte du ${dayMonth(instalment.dueOn)}` : 'Acompte'} value={<Amount value={euros(cfe.schedule.acompteCents)} />} hint={acompteFromText(cfe.schedule.acompteFrom, year)} />
          <Line
            label={cfe.payment ? `Solde du ${dayMonth(cfe.payment.balance.legalDate)}` : 'Solde'}
            value={cfe.schedule.balanceCents === null ? 'Avec l’avis' : <Amount value={euros(cfe.schedule.balanceCents)} />}
            hint={
              cfe.payment
                ? `Exigible à partir du ${dayMonth(cfe.payment.balance.payableFrom)} (CGI, art. 1679 quinquies).${cfe.payment.balance.dueOn !== cfe.payment.balance.legalDate ? ` Reporté au ${formatLawDay(cfe.payment.balance.dueOn)}, premier jour ouvrable (CGI, annexe IV, art. 199-0).` : ''}`
                : `Solde de CFE (CGI, art. 1679 quinquies) : ${LAW_NOT_HELD}.`
            }
            strong
          />
          <Line
            label={`Charge prévue au compte ${cfe.expected.account.code}`}
            value={cfe.expected.cents === null ? 'Non connue' : <Amount value={euros(cfe.expected.cents)} />}
            hint={
              cfe.expected.source === 'previous-year'
                ? `Estimation d’après la CFE ${year - 1}, pour le budget, en attendant l’avis.`
                : cfe.expected.months.length > 0
                  ? `Pour le budget : ${cfe.expected.months.map((m) => `${m.month.slice(5) === '06' ? 'juin' : 'décembre'} ${(m.cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €`).join(', ')}.`
                  : undefined
            }
          />
          {cfe.minimum.exempt !== null ? (
            <Line
              label="Cotisation minimum"
              value={cfe.minimum.exempt ? 'Exonérée' : 'Applicable'}
              hint={minimumHint(cfe.minimum, year)}
            />
          ) : null}
        </div>

        <CfeExpectationBlock companyId={companyId} view={view} />

        {canWrite ? (
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
            <Field label="Montant de l’avis" htmlFor="cfe-total">
              <AmountInput id="cfe-total" value={total} onValueChange={setTotal} />
            </Field>
            <Field label="Acompte demandé" htmlFor="cfe-acompte" optional>
              <AmountInput id="cfe-acompte" value={acompte} onValueChange={setAcompte} />
            </Field>
            <Field label="Base de l’avis" htmlFor="cfe-base" optional hint="Base nette imposée, pour la vérifier.">
              <AmountInput id="cfe-base" value={base} onValueChange={setBase} />
            </Field>
            <Field label="Date de l’avis" htmlFor="cfe-notice" optional hint="Date de mise en recouvrement du rôle, imprimée sur l’avis : Kledg en part pour la majoration d’un paiement en retard (CGI, art. 1731 B).">
              <DateInput id="cfe-notice" value={noticeOn} onValueChange={setNoticeOn} />
            </Field>
            <Button type="submit" variant="outline" loading={saving}>
              Enregistrer l’avis
            </Button>
          </form>
        ) : null}

        {canWrite ? (
          <form onSubmit={submitMinimum} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field
              label="Cotisation minimum de la commune"
              htmlFor="cfe-minimum"
              optional
              hint={`Le montant de la cotisation minimum de ${year} pour votre commune (CGI, art. 1647 D), lu sur l’avis : le dégrèvement du plafonnement ne ramène pas la contribution en dessous (CGI, art. 1647 B sexies, IV).`}
            >
              <AmountInput id="cfe-minimum" value={minimum} onValueChange={setMinimum} />
            </Field>
            <Button type="submit" variant="outline" loading={minimumSave.saving}>
              Enregistrer la cotisation minimum
            </Button>
          </form>
        ) : cfe.minimum.cotisationCents !== null ? (
          <div className="divide-y">
            <Line label="Cotisation minimum de la commune" value={<Amount value={euros(cfe.minimum.cotisationCents)} />} hint="Plancher du plafonnement en fonction de la valeur ajoutée (CGI, art. 1647 B sexies, IV)." />
          </div>
        ) : null}

        {canWrite && cfe.situation !== 'creation-year' ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">Écritures en brouillon</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-full space-y-2 sm:w-64">
                <Label htmlFor="cfe-counterpart">Contrepartie</Label>
                <Select value={counterpart} onValueChange={(v) => setCounterpart(v as 'bank' | 'payable')}>
                  <SelectTrigger id="cfe-counterpart" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank">Paiement ({CET_ACCOUNTS.charge} / {BANK_ACCOUNT})</SelectItem>
                    <SelectItem value="payable">Charge à payer ({CET_ACCOUNTS.charge} / {CET_ACCOUNTS.credit})</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {cfe.schedule.acompteCents > 0 ? (
                <Button variant="outline" onClick={() => void prepare('acompte')} loading={busy === 'acompte'}>
                  <FilePlus2 aria-hidden />
                  Préparer l’acompte
                </Button>
              ) : null}
              <Button variant="outline" onClick={() => void prepare('solde')} loading={busy === 'solde'} disabled={cfe.schedule.balanceCents === null}>
                <FilePlus2 aria-hidden />
                Préparer le solde
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              Datées du paiement enregistré dans le suivi des échéances, sinon de l’échéance. Kledg ne valide jamais ces écritures.
              {[cfe.drafts.acompte, cfe.drafts.solde]
                .filter((d) => d.entryId)
                .map((d) => (
                  <span key={d.reference}>
                    {' '}
                    <Link href={`/${companyId}/entries/${d.entryId}`} className="text-link underline-offset-4 hover:underline">
                      {d.reference} ({d.status === 'validated' ? 'validée' : 'brouillon'} {d.entryNumber})
                    </Link>
                  </span>
                ))}
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function AdjustmentsEditor({ companyId, view, canWrite, onSaved }: { companyId: string; view: LocalTaxesView; canWrite: boolean; onSaved: () => void }) {
  const adjustments = view.cvae.adjustments
  const [label, setLabel] = React.useState('')
  const [amount, setAmount] = React.useState<number | null>(null)
  const { saving, save } = useSave(companyId, view.year, onSaved)
  const add = (event: React.FormEvent) => {
    event.preventDefault()
    if (!label.trim() || amount === null) {
      toast.error('Indiquez un libellé et un montant.')
      return
    }
    const next: CvaeAdjustment = { id: `adj-${Date.now().toString(36)}`, label: label.trim(), amountCents: amount }
    void save({ cvaeAdjustments: [...adjustments, next] }, 'Ajustement enregistré').then(() => {
      setLabel('')
      setAmount(null)
    })
  }
  const remove = (id: string) => void save({ cvaeAdjustments: adjustments.filter((a) => a.id !== id) }, 'Ajustement retiré')
  return (
    <div className="space-y-2">
      {adjustments.map((a) => (
        <div key={a.id} className="flex items-center justify-between gap-3 text-sm">
          <span>{a.label}</span>
          <span className="flex items-center gap-2">
            <Amount value={euros(a.amountCents)} tone="signed" />
            {canWrite ? (
              <Button variant="ghost" size="icon-sm" aria-label={`Retirer l’ajustement ${a.label}`} title="Retirer" onClick={() => remove(a.id)} disabled={saving}>
                <Trash2 aria-hidden />
              </Button>
            ) : null}
          </span>
        </div>
      ))}
      {canWrite ? (
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
          <Field label="Ajustement de la valeur ajoutée" htmlFor="cvae-adj-label" hint="Loyers de plus de six mois ou de crédit-bail (à ajouter), production immobilisée, régimes particuliers...">
            <Input id="cvae-adj-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} placeholder="ex. loyers de crédit-bail" />
          </Field>
          <Field label="Montant" htmlFor="cvae-adj-amount" hint="Négatif pour déduire.">
            <AmountInput id="cvae-adj-amount" value={amount} onValueChange={setAmount} allowNegative />
          </Field>
          <Button type="submit" variant="outline" loading={saving}>
            <Plus aria-hidden />
            Ajouter
          </Button>
        </form>
      ) : null}
    </div>
  )
}

/** Where a box sits on the form of `year` (cvae-form-lines.ts): "1329-DEF, ligne 09, case G". */
function boxPlace(form: CvaeForm, year: number, box: string): string {
  const where = cvaeBoxPlace(form, year, box)
  return where ? `${form}, ${where}` : form
}

/**
 * What the books do not say about the CVAE forms of the year: the exemption
 * from the taxe additionnelle (box M0 of the 1329-AC, J0 of the 1329-DEF),
 * box D0, and the amounts of boxes G and H of both forms.
 */
function CvaeBoxesForm({ companyId, view, onSaved }: { companyId: string; view: LocalTaxesView; onSaved: () => void }) {
  const { boxes } = view.cvae
  const [exempt, setExempt] = React.useState(boxes.additionalTaxExempt)
  const [noCap, setNoCap] = React.useState(boxes.noValueAddedCap)
  const [exemptions, setExemptions] = React.useState<number | null>(boxes.exemptionsCents)
  const [reduction, setReduction] = React.useState<number | null>(boxes.reductionCents)
  const [acompteExemptions, setAcompteExemptions] = React.useState<number | null>(boxes.acompteExemptionsCents)
  const [acompteReduction, setAcompteReduction] = React.useState<number | null>(boxes.acompteReductionCents)
  const { saving, save } = useSave(companyId, view.year, onSaved)
  const place = (form: CvaeForm, box: string) => boxPlace(form, view.year, box)
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    void save(
      { cvaeBoxes: { additionalTaxExempt: exempt, noValueAddedCap: noCap, exemptionsCents: exemptions, reductionCents: reduction, acompteExemptionsCents: acompteExemptions, acompteReductionCents: acompteReduction } },
      'Cases des déclarations de CVAE enregistrées',
    )
  }
  return (
    <form onSubmit={submit} className="space-y-3" aria-label="Cases des déclarations de CVAE">
      <p className="text-sm font-medium">Cases des déclarations 1329-AC et 1329-DEF de {view.year}</p>
      <div className="flex items-start gap-2">
        <Checkbox id="cvae-additional-tax-exempt" checked={exempt} onCheckedChange={(checked) => setExempt(checked === true)} aria-describedby="cvae-additional-tax-exempt-hint" />
        <div className="space-y-1">
          <Label htmlFor="cvae-additional-tax-exempt">
            Société exonérée de la taxe additionnelle ({place('1329-AC', 'M0')}&nbsp;; {place('1329-DEF', 'J0')})
          </Label>
          <p id="cvae-additional-tax-exempt-hint" className="text-muted-foreground text-xs">
            Notamment&nbsp;: activité exclusivement non commerciale (CGI, art. 92), loueurs de chambres ou d’appartements meublés (CGI, art. 1459, 3°), chefs d’institution et maîtres de pension, sociétés d’assurance mutuelles, artisans inscrits au répertoire des
            métiers et non électeurs de la chambre de commerce et d’industrie, caisses de crédit agricole et de crédit mutuel, caisses d’épargne et de prévoyance, coopératives agricoles et sociétés d’intérêt collectif agricole, artisans pêcheurs et sociétés de
            pêche artisanale, entreprises totalement exonérées de CVAE de plein droit (notice de la déclaration 1329-DEF, cadre J0). Les exonérations facultatives de CVAE n’exonèrent pas de la taxe additionnelle.
          </p>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <Checkbox id="cvae-no-cap" checked={noCap} onCheckedChange={(checked) => setNoCap(checked === true)} aria-describedby="cvae-no-cap-hint" />
        <div className="space-y-1">
          <Label htmlFor="cvae-no-cap">Valeur ajoutée non plafonnée ({place('1329-DEF', 'D0')})</Label>
          <p id="cvae-no-cap-hint" className="text-muted-foreground text-xs">
            Pour certaines entreprises, notamment à caractère financier (notice de la déclaration 1329-DEF)&nbsp;: la CVAE se calcule sur toute la valeur ajoutée. Leur valeur ajoutée suit des règles propres, à reprendre dans les ajustements.
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`Exonérations (${place('1329-DEF', 'G')})`} htmlFor="cvae-exemptions" optional hint="Exonérations facultatives de CVAE acquises avant 2024 (CGI, art. 1586 nonies), que vous calculez.">
          <AmountInput id="cvae-exemptions" value={exemptions} onValueChange={setExemptions} />
        </Field>
        <Field label={`Réduction supplémentaire (${place('1329-DEF', 'H')})`} htmlFor="cvae-reduction" optional hint="Autre réduction à laquelle vous pouvez prétendre, sous votre responsabilité.">
          <AmountInput id="cvae-reduction" value={reduction} onValueChange={setReduction} />
        </Field>
        <Field label={`Exonérations de chaque acompte (${place('1329-AC', 'G')})`} htmlFor="cvae-acompte-exemptions" optional hint="Par relevé : la part exonérée, ou la proportion tirée de l’avis de CFE de l’année précédente (CGI, art. 1679 septies).">
          <AmountInput id="cvae-acompte-exemptions" value={acompteExemptions} onValueChange={setAcompteExemptions} />
        </Field>
        <Field label={`Réduction de chaque acompte (${place('1329-AC', 'H')})`} htmlFor="cvae-acompte-reduction" optional hint="Par relevé, pour ne pas verser plus que la CVAE que vous estimez due (CGI, art. 1679 septies).">
          <AmountInput id="cvae-acompte-reduction" value={acompteReduction} onValueChange={setAcompteReduction} />
        </Field>
      </div>
      <Button type="submit" variant="outline" loading={saving}>
        Enregistrer les cases
      </Button>
    </form>
  )
}

/** The 1329-DEF through the instalments paid: box M, line 27 (to pay) or line 28 (excess refunded). */
function CvaeSettlementLines({ view }: { view: LocalTaxesView }) {
  const c = view.cvae.computation
  if (!c) return null
  const s = c.settlement
  const paid = view.cvae.instalmentsPaid
  const place = (form: CvaeForm, box: string) => boxPlace(form, view.year, box)
  return (
    <div className="divide-y">
      <Line
        label={`Acomptes versés (${place('1329-DEF', 'M')})`}
        value={<Amount value={euros(s.instalmentsPaidCents)} />}
        hint={paid ? (paid.from === 'books' ? 'Paiements de CVAE trouvés en comptabilité (63511, 63513 ou 447).' : 'Montants indiqués comme payés dans les échéances des acomptes.') : 'Aucun acompte trouvé en comptabilité ni dans les échéances.'}
      />
      {s.refundCents > 0 ? (
        <Line label={`Excédent de versement (${place('1329-DEF', 'Z')})`} value={<Amount value={euros(s.refundCents)} />} hint="Restitué dans les soixante jours, déduction faite des autres impôts directs dus (CGI, art. 1679 septies)." strong />
      ) : (
        <Line label={`Solde à payer avec la déclaration (${place('1329-DEF', 'Y')})`} value={<Amount value={euros(s.toPayCents)} />} hint={s.fromForm ? 'Montant de la déclaration 1329-DEF de l’année.' : 'Liquidation de la loi (cvaeSettlement de @kledg/law, CGI art. 1586 ter à 1586 septies et 1679 septies)\u00a0: chaque impôt dû moins ses acomptes versés, comme sur la déclaration 1329-DEF.'} strong />
      )}
    </div>
  )
}

/** Draft entries of the relevés 1329-AC and of the liquidation 1329-DEF (prepare-cvae-entry.service.ts). */
function CvaeEntries({ companyId, view, onSaved }: { companyId: string; view: LocalTaxesView; onSaved: () => void }) {
  const [busy, setBusy] = React.useState<string | null>(null)
  const { year, cvae } = view
  const prepare = async (kind: 'acompte-1' | 'acompte-2' | 'liquidation') => {
    setBusy(kind)
    try {
      const result = await sendJson<CvaeEntryResult>(`/api/companies/${encodeURIComponent(companyId)}/local-taxes/cvae-entries`, 'POST', { year, kind }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.')
      if (result) toast.success(result.message)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const instalments = cvae.acomptes.due === true && cvae.acomptes.eachCents !== null
  const settlement = cvae.computation?.settlement
  const liquidation = settlement ? settlement.toPayCents > 0 || settlement.refundCents > 0 : false
  if (!instalments && !liquidation) return null
  return (
    <div className="flex flex-wrap gap-2">
      {instalments ? (
        <>
          <Button variant="outline" onClick={() => void prepare('acompte-1')} loading={busy === 'acompte-1'} disabled={cvae.acomptes.dispensed}>
            <FilePlus2 aria-hidden />
            Préparer le premier acompte
          </Button>
          <Button variant="outline" onClick={() => void prepare('acompte-2')} loading={busy === 'acompte-2'} disabled={cvae.acomptes.second?.dispensed ?? false}>
            <FilePlus2 aria-hidden />
            Préparer le second acompte
          </Button>
        </>
      ) : null}
      {liquidation ? (
        <Button variant="outline" onClick={() => void prepare('liquidation')} loading={busy === 'liquidation'}>
          <FilePlus2 aria-hidden />
          {settlement && settlement.refundCents > 0 ? 'Préparer l’excédent à restituer' : 'Préparer le solde de la 1329-DEF'}
        </Button>
      ) : null}
    </div>
  )
}

function CvaeCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: LocalTaxesView; canWrite: boolean; onSaved: () => void }) {
  const { cvae, year } = view
  const c = cvae.computation
  const title = <h2>Cotisation sur la valeur ajoutée des entreprises {year}</h2>
  const law = cvaeFigures(year)
  const instalments = cvaeInstalmentFigures(year)
  const abolishedFrom = law?.abolishedFrom ?? cvaeFigures(year - 1)?.abolishedFrom ?? null
  // The dispense of the 1329-AC printed on the form of the year, else on the last form that has one
  const dispenseCents = [0, 1, 2, 3].map((back) => cvaeInstalmentFigures(year - back)?.dispenseUpToCents ?? null).find((cents) => cents !== null) ?? null
  const dispense = dispenseCents === null ? 'le seuil du relevé' : formatEuros(dispenseCents)
  if (cvae.status !== 'in-force') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>
            {cvae.status === 'abolished'
              ? abolishedFrom === null
                ? `La CVAE n’existe plus pour ${year} (loi n° 2025-127 du 14 février 2025, art. 62) : rien à déclarer ni à payer.`
                : `La CVAE est supprimée à partir de ${abolishedFrom} (loi n° 2025-127 du 14 février 2025, art. 62) : rien à déclarer ni à payer pour ${year}. La dernière année imposée est ${abolishedFrom - 1}, déclarée en mai ${abolishedFrom}.`
              : `Kledg calcule la CVAE à partir de 2014. Pour ${year}, reportez-vous à vos déclarations 1330-CVAE et 1329-DEF de l’époque.`}
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {/* LAW-MISSING: turnover above which the maximum CVAE rate applies (50 M€), CGI art. 1586 quater, I, b (cvaeRate gives the rate rounded to the hundredth, which reaches the maximum below that turnover) */}
          Taux maximal de {cvae.maxRate} en {year}.{law?.abolishedFrom ? ` La CVAE est supprimée à partir de ${law.abolishedFrom}.` : ''} Déclaration 1330-CVAE au-delà de{' '}
          {law ? formatEuros(law.liabilityThresholdCents) : 'du seuil légal'} de chiffre d’affaires{cvae.zeroRateBelowCents === null ? '' : `, CVAE due au-delà de ${frEuros(cvae.zeroRateBelowCents)}\u00a0€`}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert role="note">
          {cvae.obligation.declaration === 'required' || cvae.obligation.cvaeDue ? <TriangleAlert aria-hidden /> : <CircleCheck aria-hidden />}
          <AlertTitle>{cvae.obligation.declaration === 'not-required' ? 'Rien à déclarer' : cvae.obligation.declaration === 'results-return-frame' ? 'Cadre CVAE de la liasse' : cvae.obligation.declaration === 'required' ? 'Déclaration 1330-CVAE' : 'À suivre'}</AlertTitle>
          <AlertDescription>
            <p>{cvae.obligation.text}</p>
          </AlertDescription>
        </Alert>
        {cvae.hints.map((hint) => (
          <Alert key={hint} role="note">
            <Info aria-hidden />
            <AlertDescription>
              <p>
                {hint}{' '}
                <Link href={`/${companyId}/informations#echeances`} className="text-link underline-offset-4 hover:underline">
                  Paramètres des échéances
                </Link>
              </p>
            </AlertDescription>
          </Alert>
        ))}
        {!cvae.period || !cvae.books || !c ? (
          <p className="text-muted-foreground text-sm">Aucun exercice ne se termine en {year}&nbsp;: la CVAE de cette année se calcule sur l’exercice clos au cours de l’année.</p>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              {cvae.period.fiscalYears.map((fy) => `Exercice du ${fy.startDate.split('-').reverse().join('/')} au ${fy.endDate.split('-').reverse().join('/')}`).join(', ')}
              {cvae.period.estimate ? ', en cours : estimation sur les écritures passées.' : '.'}
            </p>
            <div className="divide-y">
              <Line label="Chiffre d’affaires (comptes 70)" value={<Amount value={euros(cvae.books.turnoverCents)} />} hint={cvae.turnoverAnnualCents !== cvae.books.turnoverCents ? `Ramené à douze mois : ${((cvae.turnoverAnnualCents ?? 0) / 100).toLocaleString('fr-FR')} €${cvae.annualizedByDays ? ' (au prorata des jours : la période ne compte pas un nombre entier de mois, et le texte ne fixe pas la méthode)' : ''}` : undefined} />
              <Line label="Valeur ajoutée des soldes intermédiaires de gestion" value={<Amount value={euros(cvae.books.sigValueAddedCents)} />} />
              <Line label="Plus subventions d’exploitation, autres produits de gestion, transferts de charges" value={<Amount value={euros(cvae.books.subsidiesCents + cvae.books.otherProductsCents + cvae.books.chargeTransfersCents)} />} />
              <Line label="Moins autres charges de gestion courante (65)" value={<Amount value={euros(-cvae.books.otherChargesCents)} />} />
              <Line label="Ajustements saisis" value={<Amount value={euros(cvae.adjustmentsCents)} tone="signed" />} />
              <Line
                label="Valeur ajoutée retenue"
                value={<Amount value={euros(c.valueAdded.cents)} />}
                hint={
                  c.valueAdded.capped
                    ? law
                      ? `Plafonnée à ${formatPercent(law.lowCapPercent)} du chiffre d’affaires, ${formatPercent(law.highCapPercent)} au-delà de ${formatEuros(law.lowCapUpToCents)} (CGI, art. 1586 sexies, I, 7).`
                      : 'Plafonnée selon le chiffre d’affaires (CGI, art. 1586 sexies, I, 7).'
                    : cvae.boxes.noValueAddedCap
                      ? 'Sans plafonnement (case D0). Arrondie à l’euro, comme sur les déclarations.'
                      : 'Arrondie à l’euro, comme sur les déclarations.'
                }
                strong
              />
            </div>
            <AdjustmentsEditor companyId={companyId} view={view} canWrite={canWrite} onSaved={onSaved} />
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Taux effectif" value={c.taxable ? c.rateLabel : 'Non imposable'} hint={c.taxable ? 'Arrondi au centième (CGI, art. 1586 quater)' : `Chiffre d’affaires jusqu’à ${frEuros(c.zeroRateBelowCents)}\u00a0€`} />
              <StatCard label="CVAE" value={<Amount value={euros(c.cvaeCents)} />} hint={c.franchise ? (law?.franchiseUpToCents != null ? `Non due : ${formatEuros(law.franchiseUpToCents)} ou moins` : 'Non due (CGI, art. 1586 septies)') : c.minimumApplied ? 'Cotisation minimum (CGI, art. 1586 septies)' : c.exemptionsCents + c.reductionCents > 0 ? `Après ${frEuros(c.exemptionsCents + c.reductionCents)} € d’exonérations et de réduction (cases G et H)` : c.degrevementCents > 0 ? `Après un dégrèvement de ${(c.degrevementCents / 100).toLocaleString('fr-FR')} €` : 'Après dégrèvement'} />
              <StatCard label="Déclaration 1330-CVAE" value={c.declarationRequired ? 'Obligatoire' : 'Non requise'} hint={law ? `Au-delà de ${formatEuros(law.liabilityThresholdCents)} de chiffre d’affaires` : LAW_NOT_HELD} />
            </div>
            {c.minimumApplied ? (
              <p className="text-muted-foreground text-sm">
                {law && law.minimumAboveCents !== null
                  ? `En ${year}, la CVAE d’une entreprise dont le chiffre d’affaires dépassait ${formatEuros(law.minimumAboveCents)} ne pouvait pas être inférieure à la cotisation minimum de ${formatEuros(law.minimumCents)} (CGI, art. 1586 septies) : la CVAE de ${year} est portée à ce montant.`
                  : `La CVAE de ${year} est portée à la cotisation minimum (CGI, art. 1586 septies).`}
              </p>
            ) : null}
            {c.additionalTaxCents === null && c.taxable ? (
              <p className="text-muted-foreground text-sm">Kledg ne connaît pas le taux de la taxe additionnelle de {year} (de 2015 à 2019, il était calculé chaque année)&nbsp;: reprenez-le de votre déclaration de l’époque.</p>
            ) : null}
            {c.taxable ? (
              <div className="divide-y">
                {c.exemptionsCents > 0 ? <Line label="Exonérations (case G)" value={<Amount value={euros(-c.exemptionsCents)} />} /> : null}
                {c.reductionCents > 0 ? <Line label="Réduction supplémentaire (case H)" value={<Amount value={euros(-c.reductionCents)} />} /> : null}
                {c.complementaryCents > 0 ? <Line label={`Contribution complémentaire de ${year}${instalments?.complementaryPercent != null ? ` (${formatPercent(instalments.complementaryPercent)})` : ''}`} value={<Amount value={euros(c.complementaryCents)} />} /> : null}
                {c.additionalTaxCents !== null ? (
                  <>
                    <Line
                      label={`Taxe additionnelle pour frais de chambres de commerce et d’industrie (${c.additionalTaxRateLabel} de la CVAE)`}
                      value={<Amount value={euros(c.additionalTaxCents)} />}
                      hint={
                        c.additionalTaxExempt
                          ? 'Société exonérée (case J0 de la déclaration 1329-DEF, M0 des relevés 1329-AC).'
                          : 'CGI, art. 1600, III. Non due, notamment, par les activités exclusivement non commerciales et par les artisans inscrits au répertoire des métiers qui ne sont pas électeurs de la chambre de commerce : cochez alors la case d’exonération ci-dessous.'
                      }
                    />
                    <Line label="Total de la déclaration 1329-DEF, avant acomptes versés" value={<Amount value={euros(c.totalWithAdditionalTaxCents)} />} hint="Montants en euros entiers, comme sur la déclaration." strong />
                  </>
                ) : null}
              </div>
            ) : null}
            {c.cvaeCents > 0 || c.settlement.instalmentsPaidCents > 0 ? <CvaeSettlementLines view={view} /> : null}
            {cvae.acomptes.due ? (
              <p className="text-sm">
                Acomptes 1329-AC{instalments ? ` des ${dayMonth(instalments.firstDueOn)} et ${dayMonth(instalments.secondDueOn)}` : ''}&nbsp;: {cvae.acomptes.eachCents === null ? 'à calculer' : <Amount value={euros(cvae.acomptes.eachCents)} />} chacun, la CVAE {year - 1} dépassant{' '}
                {instalments ? formatEuros(instalments.thresholdCents) : 'le seuil légal'}.
                {cvae.acomptes.totalCents !== null && cvae.acomptes.additionalTaxCents !== null ? (
                  <>
                    {' '}
                    Avec la taxe additionnelle ({c.additionalTaxRateLabel}, soit <Amount value={euros(cvae.acomptes.additionalTaxCents)} />), chaque relevé s’élève à <Amount value={euros(cvae.acomptes.totalCents)} />.
                  </>
                ) : null}
                {cvae.acomptes.dispensed ? ` Ce total ne dépasse pas ${dispense} : vous êtes dispensé du paiement de l’acompte (relevé 1329-AC, ligne 19).` : null}
                {cvae.acomptes.dispenseNotChecked ? ` Ce total ne dépasse pas ${dispense} : les relevés 1329-AC qui prévoient la dispense (ligne 19) dispensent alors du paiement. Kledg n’a pas le relevé de ${year} : vérifiez-le avant de ne rien payer.` : null}
                {cvae.acomptes.complementaryCents !== null ? (
                  <>
                    {' '}
                    Acompte unique de contribution complémentaire, à verser au plus tard le {cvae.acomptes.complementaryDueOn ? formatLawDay(cvae.acomptes.complementaryDueOn) : 'jour du second acompte'}&nbsp;: <Amount value={euros(cvae.acomptes.complementaryCents)} /> (
                {instalments?.complementaryPercent != null ? `${formatPercent(instalments.complementaryPercent)} de la CVAE retenue pour le second acompte` : 'sur la CVAE retenue pour le second acompte'}, loi n° 2025-127, art. 62).
                  </>
                ) : null}
                {cvae.acomptes.second?.adjusted ? (
                  <>
                    {' '}
                    La déclaration de résultat des exercices clos en {cvae.instalmentReferences.september} est exigée{cvae.instalmentReferences.currentDeclarationDueOn ? ` le ${formatLawDay(cvae.instalmentReferences.currentDeclarationDueOn)}` : ''}, entre les deux acomptes&nbsp;: le second acompte est calculé sur sa valeur ajoutée (<Amount value={euros(cvae.acomptes.second.dueCents)} />) et ajuste le premier (
                    {cvae.acomptes.second.increaseCents > 0 ? (
                      <>
                        case J, augmentation de <Amount value={euros(cvae.acomptes.second.increaseCents)} />
                      </>
                    ) : cvae.acomptes.second.decreaseCents > 0 ? (
                      <>
                        case K, diminution de <Amount value={euros(cvae.acomptes.second.decreaseCents)} />
                      </>
                    ) : (
                      'sans écart'
                    )}
                    , CGI, art. 1679 septies). Relevé de septembre&nbsp;: <Amount value={euros(cvae.acomptes.second.totalCents)} />.
                  </>
                ) : null}
              </p>
            ) : cvae.acomptes.due === false ? (
              <p className="text-muted-foreground text-sm">
                Pas d’acompte de CVAE en {year}&nbsp;: la CVAE {year - 1} ne dépassait pas {instalments ? formatEuros(instalments.thresholdCents) : 'le seuil légal'}.
              </p>
            ) : null}
          </>
        )}
        {canWrite && cvae.status === 'in-force' && cvae.computation ? <CvaeEntries companyId={companyId} view={view} onSaved={onSaved} /> : null}
        {canWrite ? <CvaeBoxesForm companyId={companyId} view={view} onSaved={onSaved} /> : null}
      </CardContent>
    </Card>
  )
}

function DeadlinesCard({ companyId, view, canWrite, canListReceipts }: { companyId: string; view: LocalTaxesView; canWrite: boolean; canListReceipts: boolean }) {
  const [marking, setMarking] = React.useState<TrackedDeadline | null>(null)
  const [saved, setSaved] = React.useState<Record<string, TrackedDeadline>>({})
  const deadlines = view.deadlines.map((d) => saved[d.id] ?? d)
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Échéances et paiements</h2>
        </CardTitle>
        <CardDescription>
          Les échéances de CFE et de CVAE de {view.year}. Enregistrez ce que vous avez déposé ou payé&nbsp;: le calendrier des{' '}
          <Link href={`/${companyId}/echeances`} className="text-link underline-offset-4 hover:underline">
            échéances
          </Link>{' '}
          et l’accueil le montrent.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {deadlines.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune échéance de CFE ou de CVAE pour {view.year} avec les paramètres actuels.</p>
        ) : (
          <ul className="divide-y" aria-label="Échéances des impôts locaux">
            {deadlines.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-24 text-sm">
                  <DateDisplay value={d.date} />
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  {d.label}
                  <span className="text-muted-foreground block font-mono text-xs">{d.form}</span>
                </span>
                <DeadlineStatusBadge deadline={d} today={view.today} />
                {canWrite ? (
                  <Button variant="outline" size="xs" onClick={() => setMarking(d)} aria-label={`Enregistrer le dépôt ou le paiement : ${d.label}`}>
                    <CircleCheck aria-hidden />
                    {d.status.record ? 'Modifier' : 'Enregistrer'}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {marking ? (
        <MarkDeclarationDialog
          key={marking.id}
          companyId={companyId}
          deadline={marking}
          open
          onOpenChange={(open) => !open && setMarking(null)}
          onSaved={(updated) => setSaved((current) => ({ ...current, [updated.id]: updated }))}
          canListReceipts={canListReceipts}
        />
      ) : null}
    </Card>
  )
}

/**
 * Impôts locaux (docs/impots-locaux.md): the CFE of a year from the avis the
 * user enters (acompte, balance, expected charge, draft entries) and the
 * CVAE from the value added of the books (rates of the law in force,
 * abolished from 2030), the plafonnement estimate and the deadlines of both
 * taxes with their status. Kledg prepares; the user pays on impots.gouv.fr.
 */
export function LocalTaxesPage({ companyId }: { companyId: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const canListReceipts = can({ expenses: ['submit'], banking: ['read'] })
  const yearParam = searchParams?.get('annee') ?? ''
  const base = `/api/companies/${encodeURIComponent(companyId)}/local-taxes`
  const { data, error, loading, reload } = useJson<LocalTaxesView>(`${base}${/^\d{4}$/.test(yearParam) ? `?year=${yearParam}` : ''}`, LOAD_ERROR)
  const view = data && (!yearParam || String(data.year) === yearParam) ? data : null

  const chooseYear = (year: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    params.set('annee', year)
    router.replace(`${pathname}?${params.toString()}`)
  }
  const exportUrl = (format: 'pdf' | 'csv') => `${base}/export?${new URLSearchParams({ ...(view ? { year: String(view.year) } : {}), format })}`
  const key = view ? `${view.year}:${JSON.stringify([view.cfe.avis, view.cfe.minimum.cotisationCents, view.cvae.adjustments, view.cvae.boxes])}` : ''

  return (
    <div className="space-y-6">
      <PageHeader
        title="Impôts locaux (CFE, CVAE)"
        description="La cotisation foncière des entreprises d’après votre avis d’imposition, la CVAE calculée sur la valeur ajoutée des comptes, leurs échéances et leurs paiements. Vous déclarez et payez sur impots.gouv.fr."
        actions={
          canExport && view ? (
            <>
              <Button asChild variant="outline">
                <a href={exportUrl('pdf')} download>
                  <Download aria-hidden />
                  PDF
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={exportUrl('csv')} download>
                  <Download aria-hidden />
                  CSV
                </a>
              </Button>
            </>
          ) : null
        }
      />

      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous payez</AlertTitle>
        <AlertDescription>
          <p>
            L’avis de CFE et les déclarations de CVAE sont dans votre espace professionnel sur{' '}
            <a href="https://www.impots.gouv.fr/professionnel" target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
              impots.gouv.fr
              <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
            . Kledg ne dépose et ne paie rien.
          </p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les impôts locaux ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy>
          <PageSkeleton />
        </div>
      ) : (
        <>
          <div className="w-full space-y-2 sm:w-48">
            <Label htmlFor="local-taxes-year">Année</Label>
            <Select value={String(view.year)} onValueChange={chooseYear}>
              <SelectTrigger id="local-taxes-year" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {view.years.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                    {cvaeAbolishedIn(y) ? ' (sans CVAE)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <section className="grid gap-3 sm:grid-cols-3" aria-label="En bref">
            <StatCard label={`CFE ${view.year}`} value={view.cfe.avis ? <Amount value={euros(view.cfe.avis.totalCents)} /> : view.cfe.situation === 'creation-year' ? 'Exonérée' : 'Avis à saisir'} hint={view.cfe.expected.source === 'previous-year' ? `Prévue : ${((view.cfe.expected.cents ?? 0) / 100).toLocaleString('fr-FR')} € (CFE ${view.year - 1})` : undefined} />
            <StatCard
              label={`CVAE ${view.year}`}
              value={view.cvae.status === 'abolished' ? 'Supprimée' : view.cvae.computation ? <Amount value={euros(view.cvae.computation.totalCents)} /> : 'Non calculée'}
              hint={[view.cvae.status === 'in-force' && view.cvae.period?.estimate ? 'Estimation, exercice en cours' : null, view.cvae.computation?.additionalTaxCents ? `Plus ${frEuros(view.cvae.computation.additionalTaxCents)} € de taxe additionnelle` : null].filter(Boolean).join('. ') || undefined}
            />
            <StatCard
              label="Plafonnement (estimation)"
              value={view.plafonnement ? <Amount value={euros(view.plafonnement.excessCents)} /> : 'Avis à saisir'}
              hint={view.plafonnement ? `Au-delà de ${(view.plafonnement.rate / 1000).toFixed(3).replace('.', ',')} % de la valeur ajoutée, à demander avec le 1327-CET-SD. ${view.plafonnement.minimumCfeCents === null ? 'Le dégrèvement ne ramène pas la contribution sous la cotisation minimum de la commune : saisissez-la dans la carte de la CFE, l’estimation l’ignore tant qu’elle manque' : `Sans ramener la contribution sous la cotisation minimum de la commune (${frEuros(view.plafonnement.minimumCfeCents)} €)`}` : 'CGI, art. 1647 B sexies'}
            />
          </section>

          <CfeCard key={`cfe-${key}`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />
          <IferCard key={`ifer-${key}`} companyId={companyId} year={view.year} canWrite={canWrite} />
          <CvaeCard key={`cvae-${key}`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />
          <DeadlinesCard key={`deadlines-${key}`} companyId={companyId} view={view} canWrite={canWrite} canListReceipts={canListReceipts} />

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
                <StatusBadge tone="info">Non couvert</StatusBadge> la mensualisation de la CFE, les frais de gestion, les régimes particuliers de valeur ajoutée (banques, holdings, location), les groupes et la répartition par établissement.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
