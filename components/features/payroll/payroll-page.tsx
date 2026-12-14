'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Calculator, ChevronRight, FileDown, FilePlus2, Info, Lock, Pencil, Trash2 } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay, EmptyState, Field, PageHeader } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { PayContractView, PayPeriodView, PayslipView } from '@/lib/payroll/pay-period.service'
import type { PayrollEntryResult } from '@/lib/payroll/prepare-payroll-entry.service'
import { payslipLayout } from '@/lib/payroll/payslip-layout'
import { toIsoDateUtc } from '@/lib/utils/date'
import { EmployeesCard } from './payroll-employees'
import { PAYROLL_BETA_NOTICE } from '@/lib/payroll/beta-notice'
import { formatRate, LOAD_ERROR, monthLabel, parseDecimal, parseRateBp, rateInput } from './payroll-format'
import { DsnCard, PayrollSettingsCard } from './payroll-settings-card'

export { parseRateBp } from './payroll-format'

const hours = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

function ElementsDialog({ base, month, contract, onClose, onSaved }: { base: string; month: string; contract: PayContractView; onClose: () => void; onSaved: () => void }) {
  const e = contract.elements
  const [absenceHours, setAbsenceHours] = React.useState(e.absenceHours ? hours(e.absenceHours) : '')
  const [absenceDays, setAbsenceDays] = React.useState(e.absenceDays ? String(e.absenceDays) : '')
  const [overtime, setOvertime] = React.useState(e.weeklyOvertimeHours.map(hours).join(' ; '))
  const [bonus, setBonus] = React.useState<number | null>(e.bonusCents || null)
  const [benefit, setBenefit] = React.useState<number | null>(e.benefitInKindCents || null)
  const [advance, setAdvance] = React.useState<number | null>(e.advanceCents || null)
  const [leave, setLeave] = React.useState(e.leaveDaysTaken ? hours(e.leaveDaysTaken) : '')
  const [indemnity, setIndemnity] = React.useState(e.endIndemnityOwed)
  const [saving, setSaving] = React.useState(false)
  const endsInMonth = contract.kind === 'fixed_term' && contract.endDate?.startsWith(month)
  // A corporate officer has no working time: no absence, overtime nor paid leave (docs/paie.md).
  const officer = contract.kind === 'corporate_officer'

  const save = async () => {
    const weeks = overtime.split(/[;\s]+/).filter(Boolean).map(parseDecimal)
    const numbers = { absenceHours: parseDecimal(absenceHours), absenceDays: parseDecimal(absenceDays), leaveDaysTaken: parseDecimal(leave) }
    if (Object.values(numbers).some((n) => n === null) || weeks.some((n) => n === null)) return void toast.error('Les heures et les jours sont des nombres, 7,5 par exemple.')
    setSaving(true)
    try {
      const elements = { ...numbers, absenceDays: Math.round(numbers.absenceDays ?? 0), weeklyOvertimeHours: weeks, bonusCents: bonus ?? 0, benefitInKindCents: benefit ?? 0, advanceCents: advance ?? 0, endIndemnityOwed: indemnity }
      await sendJson(`${base}/elements`, 'PUT', { month, contractId: contract.contractId, elements }, 'Les éléments du mois n’ont pas été enregistrés. Réessayez dans un instant.')
      toast.success(`Éléments de ${contract.employeeName} enregistrés`)
      onSaved()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {contract.employeeName}, {monthLabel(month)}
          </DialogTitle>
          <DialogDescription>Les éléments variables du mois. Calculez ensuite les bulletins.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {officer ? null : (
            <>
              <Field label="Heures d’absence non payées" htmlFor="el-absence-hours" hint="Retenue au prorata des heures du mois.">
                <Input id="el-absence-hours" inputMode="decimal" value={absenceHours} onChange={(ev) => setAbsenceHours(ev.target.value)} />
              </Field>
              <Field label="Jours d’absence" htmlFor="el-absence-days" hint="Jours calendaires, pour le plafond de la sécurité sociale.">
                <Input id="el-absence-days" inputMode="numeric" value={absenceDays} onChange={(ev) => setAbsenceDays(ev.target.value)} />
              </Field>
              <Field label="Heures au-delà de la durée du contrat, par semaine" htmlFor="el-overtime" className="sm:col-span-2" hint="Une valeur par semaine du mois, séparées par des points-virgules : 4 ; 0 ; 2,5.">
                <Input id="el-overtime" value={overtime} onChange={(ev) => setOvertime(ev.target.value)} />
              </Field>
            </>
          )}
          <Field label="Prime" htmlFor="el-bonus">
            <AmountInput id="el-bonus" value={bonus} onValueChange={setBonus} />
          </Field>
          <Field label="Avantage en nature" htmlFor="el-benefit" hint="Valeur soumise à cotisations, non versée.">
            <AmountInput id="el-benefit" value={benefit} onValueChange={setBenefit} />
          </Field>
          <Field label="Acompte versé dans le mois" htmlFor="el-advance">
            <AmountInput id="el-advance" value={advance} onValueChange={setAdvance} />
          </Field>
          {officer ? null : (
            <>
              <Field label="Jours de congés payés pris" htmlFor="el-leave" hint="Salaire maintenu ; indiqués sur le bulletin.">
                <Input id="el-leave" inputMode="decimal" value={leave} onChange={(ev) => setLeave(ev.target.value)} />
              </Field>
            </>
          )}
          {endsInMonth ? (
            <div className="flex items-center gap-2 sm:col-span-2">
              <Checkbox id="el-indemnity" checked={indemnity} onCheckedChange={(c) => setIndemnity(c === true)} />
              <Label htmlFor="el-indemnity" className="font-normal">
                Indemnité de fin de contrat due (C. trav., art. L1243-8&nbsp;; non due si le CDD se poursuit en CDI ou si le salarié refuse un CDI)
              </Label>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ElementsCard({ base, view, canWrite, onSaved }: { base: string; view: PayPeriodView; canWrite: boolean; onSaved: () => void }) {
  const [editing, setEditing] = React.useState<PayContractView | null>(null)
  const editable = canWrite && view.status !== 'closed' && view.source !== 'dsn'
  if (view.contracts.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Éléments variables</h3>
        </CardTitle>
        <CardDescription>Les contrats du mois, avec les absences, heures, primes et acomptes à reprendre sur le bulletin.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Salarié</TableHead>
              <TableHead className="text-right">Absences (h)</TableHead>
              <TableHead className="text-right">Heures en plus</TableHead>
              <TableHead className="text-right">Prime</TableHead>
              <TableHead className="text-right">Avantage en nature</TableHead>
              <TableHead className="text-right">Acompte</TableHead>
              {editable ? <TableHead className="sr-only">Actions</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.contracts.map((c) => (
              <TableRow key={c.contractId}>
                <TableCell>
                  {c.employeeName}
                  {c.startDate > `${view.month}-01` || (c.endDate && c.endDate < `${view.month}-31` && c.endDate.startsWith(view.month)) ? <span className="text-muted-foreground ml-2 text-xs">mois incomplet</span> : null}
                </TableCell>
                <TableCell className="text-right">{c.elements.absenceHours ? hours(c.elements.absenceHours) : ''}</TableCell>
                <TableCell className="text-right">{c.elements.weeklyOvertimeHours.length ? hours(c.elements.weeklyOvertimeHours.reduce((s, h) => s + h, 0)) : ''}</TableCell>
                <TableCell className="text-right">{c.elements.bonusCents ? <Amount value={euros(c.elements.bonusCents)} /> : null}</TableCell>
                <TableCell className="text-right">{c.elements.benefitInKindCents ? <Amount value={euros(c.elements.benefitInKindCents)} /> : null}</TableCell>
                <TableCell className="text-right">{c.elements.advanceCents ? <Amount value={euros(c.elements.advanceCents)} /> : null}</TableCell>
                {editable ? (
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(c)} aria-label={`Éléments de ${c.employeeName}`}>
                      <Pencil aria-hidden />
                    </Button>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      {editing ? (
        <ElementsDialog
          base={base}
          month={view.month}
          contract={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            onSaved()
          }}
        />
      ) : null}
    </Card>
  )
}

function PayslipCard({ base, payslip }: { base: string; payslip: PayslipView }) {
  const ytd = payslip.yearToDate
  // Rows of the model opened to their computed lines and the sources of their rules.
  const [open, setOpen] = React.useState<Set<string>>(() => new Set())
  const toggle = (key: string) =>
    setOpen((o) => {
      const next = new Set(o)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>Bulletin de {payslip.employeeName}</h3>
        </CardTitle>
        <CardDescription>{payslip.source === 'dsn' ? 'Montants repris de la DSN importée : le détail est dans l’ancien logiciel de paie.' : (
            <>
              Payé le <DateDisplay value={payslip.paymentDate} />. Cotisations regroupées selon le modèle du bulletin (C. trav., art. R3243-2)&nbsp;: ouvrez une ligne pour son détail et les sources de @kledg/law.
            </>
          )}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {payslip.source === 'kledg' ? (
          <Button variant="outline" size="sm" asChild>
            <a href={`${base}/payslips?payslipId=${encodeURIComponent(payslip.id)}`} download>
              <FileDown aria-hidden />
              Bulletin PDF
            </a>
          </Button>
        ) : null}
        {payslip.items.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Élément de salaire</TableHead>
                <TableHead className="text-right">Nombre</TableHead>
                <TableHead className="text-right">Taux</TableHead>
                <TableHead className="text-right">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payslip.items.map((i) => (
                <TableRow key={i.key}>
                  <TableCell>{i.label}</TableCell>
                  <TableCell className="text-right">{i.quantity === null ? '' : `${hours(i.quantity)} ${i.unit ?? ''}`}</TableCell>
                  <TableCell className="text-right">{i.rateCents === null ? null : <Amount value={euros(i.rateCents)} />}</TableCell>
                  <TableCell className="text-right">
                    <Amount value={euros(i.amountCents)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Salaire brut</TableCell>
                <TableCell className="text-right">
                  <Amount value={euros(payslip.grossCents)} />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        ) : null}
        {payslip.lines.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cotisations et contributions sociales</TableHead>
                <TableHead className="text-right">Base</TableHead>
                <TableHead className="text-right">Taux salarial</TableHead>
                <TableHead className="text-right">Part salariale</TableHead>
                <TableHead className="text-right">Taux patronal</TableHead>
                <TableHead className="text-right">Part patronale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payslipLayout(payslip.lines).map((r) => (
                <React.Fragment key={r.key}>
                  <TableRow>
                    <TableCell className={r.level === 'heading' ? 'font-medium' : 'pl-6'}>
                      {r.details.length ? (
                        <button
                          type="button"
                          aria-expanded={open.has(r.key)}
                          onClick={() => toggle(r.key)}
                          className="inline-flex items-center gap-1 text-left underline-offset-4 hover:underline"
                        >
                          <ChevronRight aria-hidden className={`size-3.5 shrink-0 transition-transform ${open.has(r.key) ? 'rotate-90' : ''}`} />
                          {r.label}
                        </button>
                      ) : (
                        r.label
                      )}
                    </TableCell>
                    <TableCell className="text-right">{r.baseCents === null ? null : <Amount value={euros(r.baseCents)} />}</TableCell>
                    <TableCell className="text-right">{formatRate(r.employeeRateBp)}</TableCell>
                    <TableCell className="text-right">{r.employeeCents ? <Amount value={euros(r.employeeCents)} /> : null}</TableCell>
                    <TableCell className="text-right">{formatRate(r.employerRateBp)}</TableCell>
                    <TableCell className="text-right">{r.employerCents ? <Amount value={euros(r.employerCents)} /> : null}</TableCell>
                  </TableRow>
                  {open.has(r.key)
                    ? r.details.map((l) => (
                        <TableRow key={`${r.key}-${l.key}`} className="text-muted-foreground text-xs">
                          <TableCell className="pl-10">
                            {l.label}
                            {l.sources.length ? (
                              <span className="block">
                                {l.sources.map((src, i) => (
                                  <React.Fragment key={src.url}>
                                    {i ? ', ' : null}
                                    <a href={src.url} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                                      {src.label}
                                    </a>
                                  </React.Fragment>
                                ))}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right">{l.baseCents === null ? null : <Amount value={euros(l.baseCents)} />}</TableCell>
                          <TableCell className="text-right">{formatRate(l.employeeRateBp)}</TableCell>
                          <TableCell className="text-right">{l.employeeCents ? <Amount value={euros(l.employeeCents)} /> : null}</TableCell>
                          <TableCell className="text-right">{formatRate(l.employerRateBp)}</TableCell>
                          <TableCell className="text-right">{l.employerCents ? <Amount value={euros(l.employerCents)} /> : null}</TableCell>
                        </TableRow>
                      ))
                    : null}
                </React.Fragment>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Total des cotisations et contributions</TableCell>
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
        ) : null}
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {(
            [
              ['Salaire brut', payslip.grossCents],
              ['Net imposable', payslip.taxableCents],
              ['Net à payer avant impôt', payslip.netBeforeTaxCents],
              [`Prélèvement à la source (${formatRate(payslip.withholdingRateBp) || 'taux non communiqué'} sur le net imposable)`, payslip.withholdingCents],
              ['Avantages en nature', payslip.benefitsInKindCents],
              ['Acompte', payslip.advanceCents],
              ['Net payé', payslip.netPayCents],
              ...(payslip.socialNetCents === null ? [] : ([['Montant net social', payslip.socialNetCents]] as const)),
              ['Coût employeur', payslip.employerCostCents],
              ['Brut cumulé de l’année', ytd.grossCents],
              ['Net imposable cumulé', ytd.taxableCents],
            ] as const
          )
            .filter(([label, cents]) => cents !== 0 || !['Avantages en nature', 'Acompte'].includes(label))
            .map(([label, cents]) => (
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

const STATUS: Record<PayPeriodView['status'], { label: string; variant: 'muted' | 'info' | 'success' }> = {
  none: { label: 'Non calculée', variant: 'muted' },
  open: { label: 'Calculée', variant: 'info' },
  closed: { label: 'Clôturée', variant: 'success' },
}

function PeriodCard({ companyId, month, canWrite, version, onChange }: { companyId: string; month: string; canWrite: boolean; version: number; onChange: () => void }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}/payroll`
  const { data: view, error, reload } = useJson<PayPeriodView>(`${base}/periods?month=${month}&v=${version}`, LOAD_ERROR)
  const [settings, setSettings] = React.useState<{ headcount: string; accident: string; mobility: string; population: string; paymentDate: string } | null>(null)
  const [selected, setSelected] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  const run = async (action: () => Promise<unknown>, success: (result: unknown) => string) => {
    setBusy(true)
    try {
      const result = await action()
      toast.success(success(result))
      setSettings(null)
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (error) return <EmptyState bordered title="La paie ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
  if (!view)
    return (
      <div aria-busy className="space-y-4">
        <Skeleton className="h-40 w-full" />
      </div>
    )

  const stored = view.settings ?? view.defaults
  const form = settings ?? {
    headcount: String(stored?.headcount ?? (view.contracts.length || 1)),
    accident: stored ? rateInput(stored.accidentRateBp) : '',
    mobility: stored ? rateInput(stored.mobilityRateBp) : '0',
    population: stored?.mobilityPopulation === null || stored?.mobilityPopulation === undefined ? '' : String(stored.mobilityPopulation),
    paymentDate: view.settings?.paymentDate ?? '',
  }
  const set = (patch: Partial<typeof form>) => setSettings({ ...form, ...patch })
  const editable = canWrite && view.status !== 'closed' && view.source !== 'dsn'

  const compute = () => {
    const accidentRateBp = parseRateBp(form.accident)
    const mobilityRateBp = parseRateBp(form.mobility || '0')
    if (accidentRateBp === null) return void toast.error('Indiquez le taux AT/MP notifié, en pourcentage.')
    if (mobilityRateBp === null) return void toast.error('Le taux de versement mobilité est un pourcentage.')
    const body = { month, settings: { headcount: Number(form.headcount) || 0, accidentRateBp, mobilityRateBp, mobilityPopulation: form.population.trim() ? Number(form.population) : null, paymentDate: form.paymentDate || null } }
    void run(() => sendJson(`${base}/periods`, 'PUT', body, 'La paie n’a pas été calculée. Réessayez dans un instant.'), () => `Paie de ${monthLabel(month)} calculée`)
  }
  const close = () => void run(() => sendJson(`${base}/periods/close`, 'POST', { month }, 'La paie n’a pas été clôturée. Réessayez dans un instant.'), () => `Paie de ${monthLabel(month)} clôturée`)
  const remove = () => void run(() => sendJson(`${base}/periods?month=${month}`, 'DELETE', undefined, 'Les bulletins n’ont pas été supprimés. Réessayez dans un instant.'), () => `Bulletins de ${monthLabel(month)} supprimés`)
  const prepare = () => void run(() => sendJson<PayrollEntryResult>(`${base}/entries`, 'POST', { month }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.'), (r) => (r as PayrollEntryResult | null)?.message ?? 'Écriture de paie préparée')

  const payslip = view.payslips.find((p) => p.id === selected) ?? view.payslips[0] ?? null
  const status = STATUS[view.status]

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <h2>Paie de {monthLabel(month)}</h2>
            <Badge variant={status.variant}>{view.source === 'dsn' ? 'Importée d’une DSN' : status.label}</Badge>
          </CardTitle>
          <CardDescription>Les valeurs que la loi laisse à l’employeur&nbsp;: le SMIC, les plafonds et les taux viennent de @kledg/law.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <Field label="Effectif du mois" htmlFor="pay-headcount" hint="Effectif moyen de l’entreprise (CSS, art. L130-1).">
            <Input id="pay-headcount" inputMode="numeric" value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Taux AT/MP notifié" htmlFor="pay-accident" hint="En pourcentage, 0,75 par exemple.">
            <Input id="pay-accident" inputMode="decimal" value={form.accident} onChange={(e) => set({ accident: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Taux de versement mobilité" htmlFor="pay-mobility" hint="0 hors périmètre d’une autorité de la mobilité.">
            <Input id="pay-mobility" inputMode="decimal" value={form.mobility} onChange={(e) => set({ mobility: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Population de l’autorité de la mobilité" htmlFor="pay-population" optional>
            <Input id="pay-population" inputMode="numeric" value={form.population} onChange={(e) => set({ population: e.target.value })} disabled={!editable} />
          </Field>
          <Field label="Date de paiement des salaires" htmlFor="pay-date" optional hint="Imprimée sur les bulletins. Vide : le dernier jour du mois.">
            <DateInput id="pay-date" value={form.paymentDate} onValueChange={(v) => set({ paymentDate: v })} disabled={!editable} />
          </Field>
          {canWrite ? (
            <div className="flex flex-wrap gap-2 sm:col-span-3">
              {editable ? (
                <Button onClick={compute} loading={busy}>
                  <Calculator aria-hidden />
                  {view.status === 'none' ? 'Calculer les bulletins' : 'Recalculer les bulletins'}
                </Button>
              ) : null}
              {view.status !== 'none' && view.source === 'kledg' ? (
                <Button variant="outline" onClick={prepare} loading={busy}>
                  <FilePlus2 aria-hidden />
                  Préparer l’écriture de paie
                </Button>
              ) : null}
              {view.status === 'open' ? (
                <Button variant="outline" onClick={close} loading={busy}>
                  <Lock aria-hidden />
                  Clôturer le mois
                </Button>
              ) : null}
              {view.status === 'open' ? (
                <Button variant="ghost" onClick={remove} loading={busy}>
                  <Trash2 aria-hidden />
                  Supprimer les bulletins
                </Button>
              ) : null}
            </div>
          ) : null}
          {view.dsnDeadline && view.source !== 'dsn' ? (
            <p className="text-muted-foreground text-xs sm:col-span-3">
              DSN du mois à déposer au plus tard le <DateDisplay value={view.dsnDeadline.deadline} />
              {view.dsnDeadline.postponed ? ', échéance reportée après un samedi, un dimanche ou un jour férié' : ''} (CSS, art. R133-14 et R243-6, {view.settings?.paymentDate && !view.settings.paymentDate.startsWith(month) ? 'paie versée le mois suivant' : 'paie versée dans le mois'}).
            </p>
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

      <ElementsCard base={base} view={view} canWrite={canWrite} onSaved={onChange} />

      {view.payslips.length === 0 ? (
        <EmptyState bordered title="Aucun bulletin pour ce mois" description={view.contracts.length ? 'Renseignez les éléments du mois puis calculez les bulletins.' : 'Aucun contrat ne couvre ce mois.'} />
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
          {payslip ? <PayslipCard base={base} payslip={payslip} /> : null}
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
  const [version, setVersion] = React.useState(0)
  const bump = () => setVersion((v) => v + 1)

  return (
    <div className="space-y-6">
      <PageHeader title="Paie" description="Les salariés, leurs bulletins du mois, l’écriture de paie et la DSN, calculés avec les règles de @kledg/law.">
        <Badge variant="info">Bêta</Badge>
      </PageHeader>
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Version bêta, à vérifier avant usage</AlertTitle>
        <AlertDescription>
          <p>{PAYROLL_BETA_NOTICE}</p>
          <p>Régime général, CDI, CDD et mandat social de président de SAS ou de SASU, à partir de janvier 2026&nbsp;; pas d’arrêt maladie indemnisé, de mutuelle obligatoire, d’indemnité de congés payés ni d’Alsace-Moselle. Vérifiez chaque bulletin, et la DSN avec DSN-val, avant de les remettre.</p>
        </AlertDescription>
      </Alert>
      {!canWrite ? (
        <EmptyState bordered title="Réservé aux administrateurs et aux comptables" description="Les salaires sont des données personnelles : seuls les administrateurs de la société et les comptables les consultent." />
      ) : (
        <>
          <PayrollSettingsCard companyId={companyId} />
          <EmployeesCard companyId={companyId} canWrite={canWrite} version={version} onChange={bump} />
          <div className="flex items-end gap-2">
            <Field label="Mois" htmlFor="pay-month" hint="AAAA-MM">
              <Input id="pay-month" value={typedMonth} onChange={(e) => setTypedMonth(e.target.value)} className="w-32" />
            </Field>
            <Button variant="outline" onClick={() => (/^\d{4}-(0[1-9]|1[0-2])$/.test(typedMonth) ? setMonth(typedMonth) : toast.error('Mois invalide : saisissez-le au format AAAA-MM.'))}>
              Afficher
            </Button>
          </div>
          <PeriodCard key={month} companyId={companyId} month={month} canWrite={canWrite} version={version} onChange={bump} />
          <DsnCard
            companyId={companyId}
            month={month}
            onImported={(r) => {
              bump()
              setMonth(r.month)
              setTypedMonth(r.month)
            }}
          />
        </>
      )}
    </div>
  )
}
