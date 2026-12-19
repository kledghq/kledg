'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Calculator, FileDown, FilePlus2, Lock, LockOpen, Send, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, ConfirmDialog, DateDisplay, EmptyState, Field, PageHeader } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { parisIsoDay } from '@/lib/utils/date'
import type { PayMonthView, PayPeriodView, PayslipView } from '@/lib/payroll/pay-period.service'
import type { PayrollEntryResult } from '@/lib/payroll/prepare-payroll-entry.service'
import { SALARY_PAYMENT_LABELS, SALARY_PAYMENT_METHODS, salaryPaymentHint, type SalaryPaymentMethod } from '@/lib/payroll/salary-payment'
import { mobilityRateCapHint } from '@/lib/payroll/mobility'
import { ElementsTable } from './payroll-elements'
import { DsnExportCard, DsnImportCard } from './payroll-dsn'
import { DsnEventsCard } from './payroll-dsn-events'
import { EmployeesCard } from './payroll-employees'
import { EquityGainsCard } from './payroll-equity-gains'
import { AnnualObligationsCard } from './payroll-annual'
import { LOAD_ERROR, monthLabel, parseRateBp, rateInput } from './payroll-format'
import { MonthSelect, monthStatus, useMonthParam, usePayMonths } from './payroll-months'
import { PayrollSettingsCard } from './payroll-settings-card'
import { PayslipDetail } from './payslip-view'

export { parseRateBp } from './payroll-format'

const apiBase = (companyId: string) => `/api/companies/${encodeURIComponent(companyId)}/payroll`
const pageBase = (companyId: string) => `/${companyId}/paie`

/** What the payroll of Kledg covers, shown where a month is computed. */
const SCOPE =
  'Régime général, CDI, CDD et mandat social de président de SAS ou de SASU, à partir de janvier 2026 ; pas d’arrêt maladie indemnisé, de mutuelle obligatoire, d’indemnité de congés payés ni d’Alsace-Moselle. Vérifiez chaque bulletin, et la DSN avec DSN-val, avant de les remettre.'

/** Salaries are personal data: the payroll pages are for the company's administrators and accountants. */
function useCanPay() {
  const { can } = useCompanyAccess()
  return can({ entries: ['create'] })
}

function Restricted() {
  return <EmptyState bordered title="Réservé aux administrateurs et aux comptables" description="Les salaires sont des données personnelles : seuls les administrateurs de la société et les comptables les consultent." />
}

function LoadError({ error, reload }: { error: string; reload: () => void }) {
  return (
    <EmptyState
      bordered
      title="La paie ne s’est pas chargée"
      description={error}
      action={
        <Button size="sm" onClick={reload}>
          Réessayer
        </Button>
      }
    />
  )
}

/** The month of a page: the one in the address, else the month to work on. */
function usePageMonth(companyId: string, version: number, enabled: boolean) {
  const months = usePayMonths(companyId, version, enabled)
  const [param, setParam] = useMonthParam()
  const month = param ?? months.data?.current ?? null
  const view: PayMonthView | null = month ? (months.data?.months.find((m) => m.month === month) ?? { month, status: 'none', source: null, payslips: 0, dsnExportedAt: null }) : null
  return { months, month, view, setMonth: setParam }
}

/** The payslips of a month: who, gross, net paid, net social and cost, each opening its own page. */
export function PayslipsTable({ companyId, payslips }: { companyId: string; payslips: PayslipView[] }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Salarié</TableHead>
            <TableHead className="text-right">Brut</TableHead>
            <TableHead className="text-right">Net payé</TableHead>
            <TableHead className="text-right">Montant net social</TableHead>
            <TableHead className="text-right">Coût employeur</TableHead>
            <TableHead className="sr-only">PDF</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {payslips.map((p) => (
            <TableRow key={p.id}>
              <TableCell>
                <Link href={`${pageBase(companyId)}/bulletins/${encodeURIComponent(p.id)}`} className="text-link underline-offset-4 hover:underline">
                  {p.employeeName}
                </Link>
                {p.notes.length ? <span className="text-muted-foreground ml-2 text-xs">{p.notes.length === 1 ? '1 note' : `${p.notes.length} notes`}</span> : null}
              </TableCell>
              <TableCell className="text-right">
                <Amount value={euros(p.grossCents)} />
              </TableCell>
              <TableCell className="text-right">
                <Amount value={euros(p.netPayCents)} />
              </TableCell>
              <TableCell className="text-right">{p.socialNetCents === null ? null : <Amount value={euros(p.socialNetCents)} />}</TableCell>
              <TableCell className="text-right">
                <Amount value={euros(p.employerCostCents)} />
              </TableCell>
              <TableCell className="text-right">
                {p.source === 'kledg' ? (
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`${apiBase(companyId)}/payslips?payslipId=${encodeURIComponent(p.id)}`} download aria-label={`Bulletin PDF de ${p.employeeName}`}>
                      <FileDown aria-hidden />
                    </a>
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

type StepState = 'done' | 'current' | 'later'
const STEP_BADGE: Record<StepState, { label: string; variant: 'success' | 'info' | 'muted' }> = {
  done: { label: 'Fait', variant: 'success' },
  current: { label: 'À faire', variant: 'info' },
  later: { label: 'À venir', variant: 'muted' },
}

function Step({ n, title, state, description, children }: { n: number; title: string; state: StepState; description?: React.ReactNode; children?: React.ReactNode }) {
  const badge = STEP_BADGE[state]
  return (
    <li>
      <Card className={state === 'later' ? 'opacity-70' : undefined} aria-current={state === 'current' ? 'step' : undefined}>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-3">
            <h2>
              {n}. {title}
            </h2>
            <Badge variant={badge.variant}>{badge.label}</Badge>
          </CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        {children ? <CardContent className="space-y-3">{children}</CardContent> : null}
      </Card>
    </li>
  )
}

function MonthFlow({ companyId, month, canWrite, version, onChange }: { companyId: string; month: string; canWrite: boolean; version: number; onChange: () => void }) {
  const base = apiBase(companyId)
  const { data: view, error, reload } = useJson<PayPeriodView>(`${base}/periods?month=${month}&v=${version}`, LOAD_ERROR)
  const [settings, setSettings] = React.useState<{ headcount: string; accident: string; mobility: string; population: string; paymentDate: string; paymentMethod: SalaryPaymentMethod } | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [confirmClose, setConfirmClose] = React.useState(false)
  const [confirmReopen, setConfirmReopen] = React.useState(false)

  const run = async (action: () => Promise<unknown>, success: (result: unknown) => string) => {
    setBusy(true)
    try {
      const result = await action()
      toast.success(success(result))
      setSettings(null)
      onChange()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  if (error) return <LoadError error={error} reload={reload} />
  if (!view) return <Skeleton aria-busy className="h-64 w-full" />

  const label = monthLabel(month)
  if (view.source === 'dsn')
    return (
      <div className="space-y-6">
        <EmptyState bordered title={`Paie de ${label} reprise d’une DSN`} description="Les montants viennent de la DSN déposée avec l’ancien logiciel : le mois est clos et le détail est dans ce logiciel." />
        {view.payslips.length ? <PayslipsTable companyId={companyId} payslips={view.payslips} /> : null}
      </div>
    )

  const stored = view.settings ?? view.defaults
  const form = settings ?? {
    headcount: String(stored?.headcount ?? view.employerHeadcount.payslipHeadcount ?? (view.contracts.length || 1)),
    accident: stored ? rateInput(stored.accidentRateBp) : '',
    mobility: stored ? rateInput(stored.mobilityRateBp) : '0',
    population: stored?.mobilityPopulation === null || stored?.mobilityPopulation === undefined ? '' : String(stored.mobilityPopulation),
    paymentDate: view.settings?.paymentDate ?? '',
    paymentMethod: stored?.paymentMethod ?? 'transfer',
  }
  const set = (patch: Partial<typeof form>) => setSettings({ ...form, ...patch })
  const closed = view.status === 'closed'
  const editable = canWrite && !closed
  const computed = view.status !== 'none'
  const entryDone = view.draft.status !== 'none'
  const dsnDone = view.dsnExportedAt !== null

  const compute = () => {
    const accidentRateBp = parseRateBp(form.accident)
    const mobilityRateBp = parseRateBp(form.mobility || '0')
    if (accidentRateBp === null) return void toast.error('Indiquez le taux AT/MP notifié, en pourcentage.')
    if (mobilityRateBp === null) return void toast.error('Le taux de versement mobilité est un pourcentage.')
    const body = { month, settings: { headcount: Number(form.headcount) || 0, accidentRateBp, mobilityRateBp, mobilityPopulation: form.population.trim() ? Number(form.population) : null, paymentDate: form.paymentDate || null, paymentMethod: form.paymentMethod } }
    void run(() => sendJson(`${base}/periods`, 'PUT', body, 'La paie n’a pas été calculée. Réessayez dans un instant.'), () => `Paie de ${label} calculée`)
  }
  const close = async () => {
    if (await run(() => sendJson(`${base}/periods/close`, 'POST', { month }, 'La paie n’a pas été clôturée. Réessayez dans un instant.'), () => `Paie de ${label} clôturée`)) setConfirmClose(false)
  }
  const reopen = async () => {
    if (await run(() => sendJson(`${base}/periods/reopen`, 'POST', { month }, 'La paie n’a pas été rouverte. Réessayez dans un instant.'), () => `Paie de ${label} rouverte`)) setConfirmReopen(false)
  }
  const remove = () => void run(() => sendJson(`${base}/periods?month=${month}`, 'DELETE', undefined, 'Les bulletins n’ont pas été supprimés. Réessayez dans un instant.'), () => `Bulletins de ${label} supprimés`)
  const prepare = () => void run(() => sendJson<PayrollEntryResult>(`${base}/entries`, 'POST', { month }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.'), (r) => (r as PayrollEntryResult | null)?.message ?? 'Écriture de paie préparée')

  const state = (done: boolean, ready: boolean): StepState => (done ? 'done' : ready ? 'current' : 'later')

  return (
    <ol className="space-y-4">
      <Step
        n={1}
        title="Éléments du mois"
        state={state(computed, true)}
        description="Les valeurs que la loi laisse à l’employeur ; le SMIC, les plafonds et les taux viennent de @kledg/law. Les paramètres reprennent ceux du mois précédent."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label="Effectif du mois"
            htmlFor="pay-headcount"
            hint={
              view.employerHeadcount.headcount === null
                ? 'Effectif salarié annuel de l’entreprise (CSS, art. L130-1) : Kledg ne peut pas le calculer, saisissez-le.'
                : `Calculé par Kledg : ${String(view.employerHeadcount.headcount).replace('.', ',')}, moyenne des mois de ${Number(month.slice(0, 4)) - 1} (CSS, art. L130-1 et R130-1)${view.employerHeadcount.headcount !== view.employerHeadcount.payslipHeadcount ? `, soit ${view.employerHeadcount.payslipHeadcount} pour les seuils` : ''}.`
            }
          >
            <Input id="pay-headcount" inputMode="numeric" value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Taux AT/MP notifié" htmlFor="pay-accident" hint={
              view.notifiedAccidentRate ? (
                <>
                  En pourcentage. Taux du compte AT/MP depuis le <DateDisplay value={view.notifiedAccidentRate.from} />&nbsp;: {rateInput(view.notifiedAccidentRate.rateBp)}&nbsp;%.
                </>
              ) : (
                'En pourcentage, 0,75 par exemple : le taux notifié sur le compte AT/MP de net-entreprises.fr.'
              )
            }>
            <Input id="pay-accident" inputMode="decimal" value={form.accident} onChange={(e) => set({ accident: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Date de paiement des salaires" htmlFor="pay-date" optional hint="Imprimée sur les bulletins. Vide : le dernier jour du mois.">
            <DateInput id="pay-date" value={form.paymentDate} onValueChange={(v) => set({ paymentDate: v })} disabled={!editable} />
          </Field>
          <Field label="Mode de paiement des salaires" htmlFor="pay-method" hint={salaryPaymentHint(form.paymentDate || `${month}-01`)}>
            <Select value={form.paymentMethod} onValueChange={(v) => set({ paymentMethod: v as SalaryPaymentMethod })} disabled={!editable}>
              <SelectTrigger id="pay-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SALARY_PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {SALARY_PAYMENT_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Taux de versement mobilité" htmlFor="pay-mobility" hint="0 hors périmètre d’une autorité de la mobilité.">
            <Input id="pay-mobility" inputMode="decimal" value={form.mobility} onChange={(e) => set({ mobility: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Population de l’autorité de la mobilité" htmlFor="pay-population" optional hint={mobilityRateCapHint(form.paymentDate || `${month}-01`, form.population.trim() ? Number(form.population) : null)}>
            <Input id="pay-population" inputMode="numeric" value={form.population} onChange={(e) => set({ population: e.target.value })} disabled={!editable} />
          </Field>
        </div>
        {view.contracts.length ? (
          <ElementsTable base={base} view={view} canWrite={canWrite} onSaved={onChange} />
        ) : (
          <p className="text-muted-foreground text-sm">
            Aucun contrat ne couvre ce mois.{' '}
            <Link href={`${pageBase(companyId)}/salaries`} className="text-link underline-offset-4 hover:underline">
              Ajouter un salarié ou le président
            </Link>
          </p>
        )}
      </Step>

      <Step n={2} title="Calculer les bulletins" state={state(computed, view.contracts.length > 0)} description={SCOPE}>
        {editable && view.contracts.length ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={compute} loading={busy}>
              <Calculator aria-hidden />
              {computed ? 'Recalculer les bulletins' : 'Calculer les bulletins'}
            </Button>
            {computed ? (
              <Button variant="ghost" onClick={remove} loading={busy}>
                <Trash2 aria-hidden />
                Supprimer les bulletins
              </Button>
            ) : null}
          </div>
        ) : null}
      </Step>

      <Step n={3} title="Vérifier les bulletins" state={state(computed && entryDone, computed)} description={computed ? 'Ouvrez chaque bulletin pour son détail et ses sources, et téléchargez-le.' : undefined}>
        {view.payslips.length ? <PayslipsTable companyId={companyId} payslips={view.payslips} /> : null}
        {view.paymentChecks.some((c) => c.level !== 'info') ? (
          <ul className="text-warning list-disc space-y-1 pl-5 text-sm" aria-label="Paiement des salaires">
            {view.paymentChecks
              .filter((c) => c.level !== 'info')
              .map((c) => (
                <li key={c.message}>{c.message}</li>
              ))}
          </ul>
        ) : null}
        {view.paymentChecks.some((c) => c.level === 'info') ? (
          <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm" aria-label="Acomptes demandés">
            {view.paymentChecks
              .filter((c) => c.level === 'info')
              .map((c) => (
                <li key={c.message}>{c.message}</li>
              ))}
          </ul>
        ) : null}
      </Step>

      <Step n={4} title="Écriture de paie" state={state(entryDone, computed)} description={computed ? 'Une écriture en brouillon dans le journal des opérations diverses, au dernier jour du mois.' : undefined}>
        {computed && canWrite ? (
          <div className="flex flex-wrap items-center gap-3">
            {!closed ? (
              <Button variant={entryDone ? 'outline' : 'default'} onClick={prepare} loading={busy}>
                <FilePlus2 aria-hidden />
                {entryDone ? 'Préparer de nouveau l’écriture' : 'Préparer l’écriture de paie'}
              </Button>
            ) : null}
            {view.draft.entryId ? (
              <Link href={`/${companyId}/entries/${view.draft.entryId}`} className="text-link text-sm underline-offset-4 hover:underline">
                {view.draft.reference} ({view.draft.status === 'validated' ? 'validée' : 'brouillon'} {view.draft.entryNumber})
              </Link>
            ) : null}
          </div>
        ) : null}
      </Step>

      <Step
        n={5}
        title="DSN"
        state={state(dsnDone, computed && entryDone)}
        description={
          view.dsnDeadline ? (
            <>
              À déposer au plus tard le <DateDisplay value={view.dsnDeadline.deadline} />
              {view.dsnDeadline.postponed ? ', échéance reportée après un samedi, un dimanche ou un jour férié' : ''} (CSS, art. R133-14 et R243-6, {view.settings?.paymentDate && !view.settings.paymentDate.startsWith(month) ? 'paie versée le mois suivant' : 'paie versée dans le mois'}).
              {dsnDone ? (
                <>
                  {' '}
                  Exportée le <DateDisplay value={(view.dsnExportedAt as string).slice(0, 10)} />.{' '}
                  {view.dsnFiledOn ? (
                    <>
                      Déposée le <DateDisplay value={view.dsnFiledOn} />.
                    </>
                  ) : (
                    <>
                      L’export n’est pas le dépôt : déposez-la sur net-entreprises.fr, puis marquez-la déposée sur la page{' '}
                      <Link href={`/${companyId}/echeances`} className="text-link underline-offset-4 hover:underline">
                        Échéances
                      </Link>
                      , sans quoi elle y apparaît en retard après son échéance.
                    </>
                  )}
                </>
              ) : null}
            </>
          ) : undefined
        }
      >
        {computed ? (
          <Button variant={dsnDone ? 'outline' : 'default'} asChild>
            <Link href={`${pageBase(companyId)}/dsn?mois=${month}`}>
              <Send aria-hidden />
              {dsnDone ? 'Voir la DSN' : 'Exporter la DSN'}
            </Link>
          </Button>
        ) : null}
      </Step>

      <Step
        n={6}
        title="Clôturer le mois"
        state={state(closed, computed && dsnDone)}
        description={
          closed ? (
            view.replaceableUntil ? (
              <>
                Le mois est clos. Jusqu’au <DateDisplay value={view.replaceableUntil} />, veille de l’échéance de sa DSN, il peut être rouvert pour le corriger&nbsp;: la DSN exportée ensuite remplace celle déposée (annule et remplace). Après, une correction se fait sur un mois suivant.
              </>
            ) : (
              'Le mois est clos : ses bulletins ne changent plus.'
            )
          ) : dsnDone ? (
            'Une fois clôturé, le mois ne change plus : une correction se fait sur un mois suivant.'
          ) : (
            'Possible une fois la DSN du mois exportée.'
          )
        }
      >
        {canWrite && computed && !closed ? (
          <Button onClick={() => setConfirmClose(true)} disabled={!dsnDone} loading={busy}>
            <Lock aria-hidden />
            Clôturer {label}
          </Button>
        ) : null}
        {canWrite && closed && view.replaceableUntil && parisIsoDay(new Date()) <= view.replaceableUntil ? (
          <Button variant="outline" onClick={() => setConfirmReopen(true)} loading={busy}>
            <LockOpen aria-hidden />
            Rouvrir {label}
          </Button>
        ) : null}
        <ConfirmDialog
          open={confirmReopen}
          onOpenChange={setConfirmReopen}
          title={`Rouvrir la paie de ${label} ?`}
          description="Recalculez ensuite les bulletins puis exportez la DSN : elle remplacera celle déjà déposée. Une écriture de paie validée se contre-passe avant d’en préparer une nouvelle. Les fichiers déjà exportés restent dans l’historique."
          confirmLabel="Rouvrir"
          tone="default"
          loading={busy}
          onConfirm={reopen}
        />
        <ConfirmDialog
          open={confirmClose}
          onOpenChange={setConfirmClose}
          title={`Clôturer la paie de ${label} ?`}
          description="Les bulletins, l’écriture et la DSN du mois restent tels qu’ils sont : une correction se fera sur un mois suivant."
          confirmLabel="Clôturer"
          tone="default"
          loading={busy}
          onConfirm={close}
        />
      </Step>
    </ol>
  )
}

/** Paie du mois (/paie): the month to work on and its steps, from the variable elements to the closing. */
export function PayrollPage({ companyId }: { companyId: string }) {
  const canWrite = useCanPay()
  const [version, setVersion] = React.useState(0)
  const bump = () => setVersion((v) => v + 1)
  const { months, month, setMonth } = usePageMonth(companyId, version, canWrite)

  return (
    <div className="space-y-6">
      <PageHeader title="Paie du mois" description="Les éléments du mois, les bulletins, l’écriture de paie et la DSN, calculés avec les règles de @kledg/law." />
      {!canWrite ? (
        <Restricted />
      ) : months.error ? (
        <LoadError error={months.error} reload={months.reload} />
      ) : !months.data || !month ? (
        <Skeleton aria-busy className="h-64 w-full" />
      ) : (
        <>
          <MonthSelect months={months.data.months} value={month} onChange={setMonth} />
          <MonthFlow key={month} companyId={companyId} month={month} canWrite={canWrite} version={version} onChange={bump} />
        </>
      )}
      {canWrite ? <AnnualObligationsCard companyId={companyId} canWrite={canWrite} /> : null}
    </div>
  )
}

/** Bulletins de paie (/paie/bulletins): the payslips of a month. */
export function PayslipsPage({ companyId }: { companyId: string }) {
  const canWrite = useCanPay()
  const { months, month, view, setMonth } = usePageMonth(companyId, 0, canWrite)
  const period = useJson<PayPeriodView>(month && view && view.status !== 'none' ? `${apiBase(companyId)}/periods?month=${month}` : null, LOAD_ERROR)

  return (
    <div className="space-y-6">
      <PageHeader title="Bulletins de paie" description="Les bulletins d’un mois : ouvrez-en un pour son détail, ou téléchargez son PDF." />
      {!canWrite ? (
        <Restricted />
      ) : months.error ? (
        <LoadError error={months.error} reload={months.reload} />
      ) : !months.data || !month || !view ? (
        <Skeleton aria-busy className="h-40 w-full" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <MonthSelect months={months.data.months} value={month} onChange={setMonth} />
            <Badge variant={monthStatus(view).variant}>{monthStatus(view).label}</Badge>
          </div>
          {view.status === 'none' ? (
            <EmptyState
              bordered
              title={`Aucun bulletin pour ${monthLabel(month)}`}
              description="Calculez la paie du mois pour obtenir ses bulletins."
              action={
                <Button size="sm" asChild>
                  <Link href={`${pageBase(companyId)}?mois=${month}`}>Paie du mois</Link>
                </Button>
              }
            />
          ) : period.error ? (
            <LoadError error={period.error} reload={period.reload} />
          ) : !period.data ? (
            <Skeleton aria-busy className="h-40 w-full" />
          ) : (
            <PayslipsTable companyId={companyId} payslips={period.data.payslips} />
          )}
        </>
      )}
    </div>
  )
}

/** A payslip on its own page (/paie/bulletins/[id]), with its address to share. */
export function PayslipPage({ companyId, payslipId }: { companyId: string; payslipId: string }) {
  const canWrite = useCanPay()
  const base = apiBase(companyId)
  const { data, error, reload } = useJson<PayslipView>(canWrite ? `${base}/payslips?payslipId=${encodeURIComponent(payslipId)}&format=json` : null, LOAD_ERROR)

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? `Bulletin de ${data.employeeName}, ${monthLabel(data.month)}` : 'Bulletin de paie'}
        actions={
          data ? (
            <Button variant="outline" asChild>
              <Link href={`${pageBase(companyId)}/bulletins?mois=${data.month}`}>Bulletins de {monthLabel(data.month)}</Link>
            </Button>
          ) : undefined
        }
      />
      {!canWrite ? <Restricted /> : error ? <LoadError error={error} reload={reload} /> : !data ? <Skeleton aria-busy className="h-96 w-full" /> : <PayslipDetail base={base} payslip={data} />}
    </div>
  )
}

/** Salariés (/paie/salaries): the employees, the président, and their contracts. */
export function EmployeesPage({ companyId }: { companyId: string }) {
  const canWrite = useCanPay()
  const [version, setVersion] = React.useState(0)
  return (
    <div className="space-y-6">
      <PageHeader title="Salariés" description="Les salariés et le président rémunéré, avec l’identité que déclare la DSN et leurs contrats." />
      {!canWrite ? (
        <Restricted />
      ) : (
        <>
          <EmployeesCard companyId={companyId} canWrite={canWrite} version={version} onChange={() => setVersion((v) => v + 1)} />
          <EquityGainsCard companyId={companyId} canWrite={canWrite} />
        </>
      )}
    </div>
  )
}

/** DSN (/paie/dsn): the DSN of a month to export, the signalements d'évènement, and the DSN of past months to import. */
export function DsnPage({ companyId }: { companyId: string }) {
  const canWrite = useCanPay()
  const [version, setVersion] = React.useState(0)
  const bump = () => setVersion((v) => v + 1)
  const { months, month, view, setMonth } = usePageMonth(companyId, version, canWrite)
  return (
    <div className="space-y-6">
      <PageHeader title="DSN" description="La déclaration sociale nominative de chaque mois, à contrôler avec DSN-val puis à déposer sur net-entreprises.fr." />
      {!canWrite ? (
        <Restricted />
      ) : months.error ? (
        <LoadError error={months.error} reload={months.reload} />
      ) : !months.data || !month || !view ? (
        <Skeleton aria-busy className="h-40 w-full" />
      ) : (
        <>
          <MonthSelect months={months.data.months} value={month} onChange={setMonth} />
          <DsnExportCard key={month} companyId={companyId} month={view} onExported={bump} />
          <DsnEventsCard companyId={companyId} />
          <DsnImportCard
            companyId={companyId}
            onImported={(r) => {
              bump()
              setMonth(r.month)
            }}
          />
        </>
      )}
    </div>
  )
}

/** Réglages de la paie (/paie/reglages): the establishment declared, the DSN contact, the organisms and the headcounts. */
export function PayrollSettingsPage({ companyId }: { companyId: string }) {
  const canWrite = useCanPay()
  return (
    <div className="space-y-6">
      <PageHeader title="Réglages de la paie" description="Ce que la DSN déclare de l’entreprise, une fois pour toutes." />
      {!canWrite ? <Restricted /> : <PayrollSettingsCard companyId={companyId} />}
    </div>
  )
}
