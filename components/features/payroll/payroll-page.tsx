'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Calculator, FilePlus2, Info, UserPlus } from 'lucide-react'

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
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay, EmptyState, Field, PageHeader } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { EmployeeView } from '@/lib/payroll/manage-employees.service'
import type { PayPeriodView, PayslipView } from '@/lib/payroll/pay-period.service'
import type { PayrollEntryResult } from '@/lib/payroll/prepare-payroll-entry.service'
import type { PayPeriodSettings } from '@/lib/payroll/schemas'
import { toIsoDateUtc } from '@/lib/utils/date'

const LOAD_ERROR = 'La paie ne s’est pas chargée. Réessayez dans un instant.'

/** "0,75" to 75 basis points; null when the text is not a rate with two decimals at most. */
export function parseRateBp(text: string): number | null {
  const typed = text.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(typed)) return null
  const bp = Math.round(Number(typed) * 100)
  return bp <= 10_000 ? bp : null
}
const formatRate = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} %`)
const rateInput = (bp: number) => (bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2, useGrouping: false })

function EmployeesCard({ companyId, canWrite }: { companyId: string; canWrite: boolean }) {
  const url = `/api/companies/${encodeURIComponent(companyId)}/payroll/employees`
  const { data, error, loading, reload } = useJson<{ employees: EmployeeView[] }>(url, LOAD_ERROR)
  const [firstName, setFirstName] = React.useState('')
  const [lastName, setLastName] = React.useState('')
  const [kind, setKind] = React.useState<'permanent' | 'fixed_term'>('permanent')
  const [executive, setExecutive] = React.useState(false)
  const [startDate, setStartDate] = React.useState('')
  const [endDate, setEndDate] = React.useState('')
  const [gross, setGross] = React.useState<number | null>(null)
  const [withholding, setWithholding] = React.useState('')
  const [saving, setSaving] = React.useState(false)

  const add = async () => {
    const withholdingRateBp = withholding.trim() === '' ? null : parseRateBp(withholding)
    if (withholding.trim() !== '' && withholdingRateBp === null) {
      toast.error('Le taux de prélèvement à la source est un pourcentage, deux décimales au plus.')
      return
    }
    setSaving(true)
    try {
      await sendJson(url, 'POST', { firstName, lastName, jobTitle: null, contract: { kind, executive, startDate, endDate: kind === 'fixed_term' && endDate ? endDate : null, monthlyGrossCents: gross ?? 0, workingTimeShare: 1, withholdingRateBp } }, 'Le salarié n’a pas été enregistré. Réessayez dans un instant.')
      toast.success(`${firstName} ${lastName} ajouté`)
      setFirstName('')
      setLastName('')
      setGross(null)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Salariés</h2>
        </CardTitle>
        <CardDescription>Chaque salarié avec le contrat dont ses bulletins sont calculés.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <EmptyState title="Les salariés ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
        ) : !data || loading ? (
          <Skeleton aria-busy className="h-24 w-full" />
        ) : data.employees.length === 0 ? (
          <EmptyState title="Aucun salarié" description="Ajoutez un salarié et son contrat pour calculer sa paie." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Salarié</TableHead>
                <TableHead>Contrat</TableHead>
                <TableHead>Depuis le</TableHead>
                <TableHead className="text-right">Brut mensuel</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.employees.map((e) => {
                const c = e.contracts[0]
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      {e.firstName} {e.lastName}
                    </TableCell>
                    <TableCell>{c ? `${c.kind === 'fixed_term' ? 'CDD' : 'CDI'}${c.executive ? ', cadre' : ''}` : 'Aucun'}</TableCell>
                    <TableCell>{c ? <DateDisplay value={c.startDate} /> : null}</TableCell>
                    <TableCell className="text-right">{c ? <Amount value={euros(c.monthlyGrossCents)} /> : null}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {canWrite ? (
          <div className="grid gap-3 border-t pt-4 sm:grid-cols-3">
            <Field label="Prénom" htmlFor="pay-first-name">
              <Input id="pay-first-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </Field>
            <Field label="Nom" htmlFor="pay-last-name">
              <Input id="pay-last-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </Field>
            <Field label="Contrat" htmlFor="pay-kind">
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger id="pay-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="permanent">CDI</SelectItem>
                  <SelectItem value="fixed_term">CDD</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Date d’embauche" htmlFor="pay-start">
              <DateInput id="pay-start" value={startDate} onValueChange={setStartDate} />
            </Field>
            {kind === 'fixed_term' ? (
              <Field label="Date de fin" htmlFor="pay-end">
                <DateInput id="pay-end" value={endDate} onValueChange={setEndDate} />
              </Field>
            ) : null}
            <Field label="Salaire brut mensuel" htmlFor="pay-gross">
              <AmountInput id="pay-gross" value={gross} onValueChange={setGross} />
            </Field>
            <Field label="Taux de prélèvement à la source" htmlFor="pay-pas" optional hint="Le taux transmis par l’administration, en pourcentage. Vide : taux neutre.">
              <Input id="pay-pas" inputMode="decimal" value={withholding} onChange={(e) => setWithholding(e.target.value)} />
            </Field>
            <div className="flex items-center gap-2 sm:col-span-3">
              <Checkbox id="pay-executive" checked={executive} onCheckedChange={(c) => setExecutive(c === true)} />
              <Label htmlFor="pay-executive" className="font-normal">
                Cadre (APEC, prévoyance des cadres)
              </Label>
            </div>
            <div className="sm:col-span-3">
              <Button variant="outline" onClick={() => void add()} loading={saving}>
                <UserPlus aria-hidden />
                Ajouter le salarié
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function PayslipCard({ payslip }: { payslip: PayslipView }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Bulletin de {payslip.employeeName}</h3>
        </CardTitle>
        <CardDescription>Chaque ligne vient d’une règle de @kledg/law, avec sa source.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Libellé</TableHead>
              <TableHead className="text-right">Base</TableHead>
              <TableHead className="text-right">Taux salarial</TableHead>
              <TableHead className="text-right">Part salariale</TableHead>
              <TableHead className="text-right">Taux patronal</TableHead>
              <TableHead className="text-right">Part patronale</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium">Salaire brut</TableCell>
              <TableCell className="text-right">
                <Amount value={euros(payslip.grossCents)} />
              </TableCell>
              <TableCell colSpan={4} />
            </TableRow>
            {payslip.lines.map((l) => (
              <TableRow key={l.key}>
                <TableCell>
                  {l.sources[0] ? (
                    <a href={l.sources[0].url} target="_blank" rel="noreferrer" title={l.sources.map((s) => s.label).join(', ')} className="text-link underline-offset-4 hover:underline">
                      {l.label}
                    </a>
                  ) : (
                    l.label
                  )}
                </TableCell>
                <TableCell className="text-right">{l.baseCents === null ? null : <Amount value={euros(l.baseCents)} />}</TableCell>
                <TableCell className="text-right">{formatRate(l.employeeRateBp)}</TableCell>
                <TableCell className="text-right">{l.employeeCents ? <Amount value={euros(l.employeeCents)} /> : null}</TableCell>
                <TableCell className="text-right">{formatRate(l.employerRateBp)}</TableCell>
                <TableCell className="text-right">{l.employerCents ? <Amount value={euros(l.employerCents)} /> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={3}>Total des cotisations</TableCell>
              <TableCell className="text-right">
                <Amount value={euros(payslip.employeeContributionsCents)} />
              </TableCell>
              <TableCell />
              <TableCell className="text-right">
                <Amount value={euros(payslip.employerContributionsCents)} />
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {(
            [
              ['Net à payer avant impôt', payslip.grossCents - payslip.employeeContributionsCents],
              ['Net imposable', payslip.taxableCents],
              ['Prélèvement à la source', payslip.withholdingCents],
              ['Net à payer', payslip.netPayCents],
              ['Coût employeur', payslip.employerCostCents],
            ] as const
          ).map(([label, cents]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt>{label}</dt>
              <dd className="num font-medium">
                <Amount value={euros(cents)} />
              </dd>
            </div>
          ))}
        </dl>
        {payslip.notes.map((n) => (
          <p key={n} className="text-muted-foreground text-xs">
            {n}
          </p>
        ))}
      </CardContent>
    </Card>
  )
}

function PeriodCard({ companyId, month, canWrite }: { companyId: string; month: string; canWrite: boolean }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}/payroll`
  const { data, error, loading, reload } = useJson<PayPeriodView>(`${base}/periods?month=${month}`, LOAD_ERROR)
  const [computed, setComputed] = React.useState<PayPeriodView | null>(null)
  const view = computed?.month === month ? computed : data
  const [settings, setSettings] = React.useState<{ smic: number | null; headcount: string; eleven: boolean; accident: string; mobility: string; population: string } | null>(null)
  const [selected, setSelected] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  const stored: PayPeriodSettings | null = view?.settings ?? null
  const form = settings ?? {
    smic: stored?.hourlySmicCents ?? null,
    headcount: String(stored?.headcount ?? 1),
    eleven: stored?.elevenOrMore ?? false,
    accident: stored ? rateInput(stored.accidentRateBp) : '',
    mobility: stored ? rateInput(stored.mobilityRateBp) : '0',
    population: stored?.mobilityPopulation === null || stored?.mobilityPopulation === undefined ? '' : String(stored.mobilityPopulation),
  }
  const set = (patch: Partial<typeof form>) => setSettings({ ...form, ...patch })

  const compute = async () => {
    const accidentRateBp = parseRateBp(form.accident)
    const mobilityRateBp = parseRateBp(form.mobility || '0')
    if (form.smic === null) return void toast.error('Indiquez le SMIC horaire du mois.')
    if (accidentRateBp === null) return void toast.error('Indiquez le taux AT/MP notifié, en pourcentage.')
    if (mobilityRateBp === null) return void toast.error('Le taux de versement mobilité est un pourcentage.')
    setBusy(true)
    try {
      const body = { month, settings: { hourlySmicCents: form.smic, headcount: Number(form.headcount) || 0, elevenOrMore: form.eleven, accidentRateBp, mobilityRateBp, mobilityPopulation: form.population.trim() ? Number(form.population) : null } }
      const result = await sendJson<PayPeriodView>(`${base}/periods`, 'PUT', body, 'La paie n’a pas été calculée. Réessayez dans un instant.')
      if (result) setComputed(result)
      toast.success(`Paie de ${month} calculée`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const prepare = async () => {
    setBusy(true)
    try {
      const result = await sendJson<PayrollEntryResult>(`${base}/entries`, 'POST', { month }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.')
      if (result) toast.success(result.message)
      setComputed(null)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (error) return <EmptyState bordered title="La paie ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
  if (!view || (loading && !computed))
    return (
      <div aria-busy className="space-y-4">
        <Skeleton className="h-40 w-full" />
      </div>
    )
  const payslip = view.payslips.find((p) => p.id === selected) ?? view.payslips[0] ?? null

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Paie de {month}</h2>
          </CardTitle>
          <CardDescription>Les valeurs que la loi laisse à l’employeur ou à un décret que Kledg ne tient pas encore.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <Field label="SMIC horaire du mois" htmlFor="pay-smic" hint="Fixé par décret.">
            <AmountInput id="pay-smic" value={form.smic} onValueChange={(v) => set({ smic: v })} disabled={!canWrite} />
          </Field>
          <Field label="Effectif" htmlFor="pay-headcount">
            <Input id="pay-headcount" inputMode="numeric" value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} disabled={!canWrite} />
          </Field>
          <Field label="Taux AT/MP notifié" htmlFor="pay-accident" hint="En pourcentage, 0,75 par exemple.">
            <Input id="pay-accident" inputMode="decimal" value={form.accident} onChange={(e) => set({ accident: e.target.value })} disabled={!canWrite} />
          </Field>
          <Field label="Taux de versement mobilité" htmlFor="pay-mobility" hint="0 hors périmètre d’une autorité de la mobilité.">
            <Input id="pay-mobility" inputMode="decimal" value={form.mobility} onChange={(e) => set({ mobility: e.target.value })} disabled={!canWrite} />
          </Field>
          <Field label="Population de l’autorité de la mobilité" htmlFor="pay-population" optional>
            <Input id="pay-population" inputMode="numeric" value={form.population} onChange={(e) => set({ population: e.target.value })} disabled={!canWrite} />
          </Field>
          <div className="flex items-center gap-2 self-end pb-2">
            <Checkbox id="pay-eleven" checked={form.eleven} onCheckedChange={(c) => set({ eleven: c === true })} disabled={!canWrite} />
            <Label htmlFor="pay-eleven" className="font-normal">
              Seuil de 11 salariés atteint (CSS, art. L130-1)
            </Label>
          </div>
          {canWrite ? (
            <div className="flex flex-wrap gap-2 sm:col-span-3">
              <Button onClick={() => void compute()} loading={busy}>
                <Calculator aria-hidden />
                Calculer les bulletins
              </Button>
              {view.payslips.length > 0 ? (
                <Button variant="outline" onClick={() => void prepare()} loading={busy}>
                  <FilePlus2 aria-hidden />
                  Préparer l’écriture de paie
                </Button>
              ) : null}
            </div>
          ) : null}
          {view.draft.entryId ? (
            <p className="text-muted-foreground text-xs sm:col-span-3">
              Écriture{' '}
              <Link href={`/${companyId}/entries/${view.draft.entryId}`} className="text-link underline-offset-4 hover:underline">
                {view.draft.reference} ({view.draft.status === 'validated' ? 'validée' : 'brouillon'} {view.draft.entryNumber})
              </Link>
            </p>
          ) : null}
        </CardContent>
      </Card>

      {view.skipped.map((s) => (
        <Alert key={s.contractId} role="note">
          <Info aria-hidden />
          <AlertDescription>
            <p>
              {s.employeeName}&nbsp;: {s.reason}
            </p>
          </AlertDescription>
        </Alert>
      ))}

      {view.payslips.length === 0 ? (
        <EmptyState bordered title="Aucun bulletin pour ce mois" description="Renseignez les valeurs du mois puis calculez les bulletins." />
      ) : (
        <>
          <div className="w-full space-y-2 sm:w-72">
            <Label htmlFor="pay-payslip">Bulletin</Label>
            <Select value={payslip?.id ?? ''} onValueChange={setSelected}>
              <SelectTrigger id="pay-payslip" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {view.payslips.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.employeeName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {payslip ? <PayslipCard payslip={payslip} /> : null}
        </>
      )}
    </div>
  )
}

export function PayrollPage({ companyId, initialMonth }: { companyId: string; initialMonth?: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const [month, setMonth] = React.useState(initialMonth ?? toIsoDateUtc(new Date()).slice(0, 7))
  const [typedMonth, setTypedMonth] = React.useState(month)

  return (
    <div className="space-y-6">
      <PageHeader title="Paie" description="Les salariés, leurs bulletins du mois et l’écriture de paie, calculés avec les règles de @kledg/law." />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Version de travail</AlertTitle>
        <AlertDescription>
          <p>Mois complets à partir de janvier 2026, sans absences, entrées ou sorties en cours de mois, ni DSN. Vérifiez chaque bulletin avant de le remettre.</p>
        </AlertDescription>
      </Alert>
      {!canWrite ? (
        <EmptyState bordered title="Réservé aux administrateurs et aux comptables" description="Les salaires sont des données personnelles : seuls les administrateurs de la société et les comptables les consultent." />
      ) : (
        <>
          <EmployeesCard companyId={companyId} canWrite={canWrite} />
          <div className="flex items-end gap-2">
            <Field label="Mois" htmlFor="pay-month" hint="AAAA-MM">
              <Input id="pay-month" value={typedMonth} onChange={(e) => setTypedMonth(e.target.value)} className="w-32" />
            </Field>
            <Button variant="outline" onClick={() => (/^\d{4}-(0[1-9]|1[0-2])$/.test(typedMonth) ? setMonth(typedMonth) : toast.error('Mois invalide : saisissez-le au format AAAA-MM.'))}>
              Afficher
            </Button>
          </div>
          <PeriodCard key={month} companyId={companyId} month={month} canWrite={canWrite} />
        </>
      )}
    </div>
  )
}
