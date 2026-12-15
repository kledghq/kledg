'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Pencil } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, Field } from '@/components/shared'
import { euros, sendJson } from '@/components/features/year-end/shared'
import type { PayContractView, PayPeriodView } from '@/lib/payroll/pay-period.service'
import { hours, monthLabel, parseDecimal } from './payroll-format'

function ElementsDialog({ base, month, contract, onClose, onSaved }: { base: string; month: string; contract: PayContractView; onClose: () => void; onSaved: () => void }) {
  const e = contract.elements
  const [absenceHours, setAbsenceHours] = React.useState(e.absenceHours ? hours(e.absenceHours) : '')
  const [absenceDays, setAbsenceDays] = React.useState(e.absenceDays ? String(e.absenceDays) : '')
  const [overtime, setOvertime] = React.useState(e.weeklyOvertimeHours.map(hours).join(' ; '))
  const [bonus, setBonus] = React.useState<number | null>(e.bonusCents || null)
  const [benefit, setBenefit] = React.useState<number | null>(e.benefitInKindCents || null)
  const [advance, setAdvance] = React.useState<number | null>(e.advanceCents || null)
  const [meals, setMeals] = React.useState(e.meals?.count ? String(e.meals.count) : '')
  const [mealContribution, setMealContribution] = React.useState<number | null>(e.meals?.contributionPerMealCents || null)
  const [canteen, setCanteen] = React.useState(e.meals?.canteen ?? false)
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
    const mealCount = meals.trim() ? Number(meals) : 0
    if (!Number.isInteger(mealCount) || mealCount < 0) return void toast.error('Le nombre de repas est un nombre entier.')
    setSaving(true)
    try {
      const elements = { ...numbers, absenceDays: Math.round(numbers.absenceDays ?? 0), weeklyOvertimeHours: weeks, bonusCents: bonus ?? 0, benefitInKindCents: benefit ?? 0, meals: mealCount ? { count: mealCount, contributionPerMealCents: mealContribution ?? 0, canteen } : null, advanceCents: advance ?? 0, endIndemnityOwed: indemnity }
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
          <Field label="Repas fournis dans le mois" htmlFor="el-meals" hint="Évalués au forfait de l’arrêté du 25 février 2025 (art. 1), hors déplacements professionnels.">
            <Input id="el-meals" inputMode="numeric" value={meals} onChange={(ev) => setMeals(ev.target.value)} />
          </Field>
          {meals.trim() && meals.trim() !== '0' ? (
            <>
              <Field label="Participation du salarié par repas" htmlFor="el-meal-contribution" optional>
                <AmountInput id="el-meal-contribution" value={mealContribution} onValueChange={setMealContribution} />
              </Field>
              <div className="flex items-center gap-2 self-end pb-2">
                <Checkbox id="el-canteen" checked={canteen} onCheckedChange={(c) => setCanteen(c === true)} />
                <Label htmlFor="el-canteen" className="font-normal">
                  Repas pris dans une cantine d’entreprise
                </Label>
              </div>
            </>
          ) : null}
          <Field label="Autre avantage en nature" htmlFor="el-benefit" hint="À sa valeur, soumise à cotisations et non versée. Logement, véhicule et outils numériques s’évaluent depuis le contrat.">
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

/** The contracts of the month with their variable elements, each editable in a dialog while the month is open. */
export function ElementsTable({ base, view, canWrite, onSaved }: { base: string; view: PayPeriodView; canWrite: boolean; onSaved: () => void }) {
  const [editing, setEditing] = React.useState<PayContractView | null>(null)
  const editable = canWrite && view.status !== 'closed' && view.source !== 'dsn'
  if (view.contracts.length === 0) return null
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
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
                <TableCell className="text-right">
                  {c.elements.benefitInKindCents ? <Amount value={euros(c.elements.benefitInKindCents)} /> : null}
                  {c.elements.meals?.count ? <span className="text-muted-foreground block text-xs">{c.elements.meals.count} repas</span> : null}
                </TableCell>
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
      </div>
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
    </div>
  )
}
