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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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
  const [transport, setTransport] = React.useState<number | null>(e.transportPassCostCents || null)
  const [allowances, setAllowances] = React.useState<number | null>(e.sickAllowancesCents || null)
  const [incentive, setIncentive] = React.useState<number | null>(e.incentiveBonusCents || null)
  const [profitSharing, setProfitSharing] = React.useState<number | null>(e.profitSharingCents || null)
  const [termination, setTermination] = React.useState<number | null>(e.terminationIndemnityCents || null)
  const [conventional, setConventional] = React.useState<number | null>(e.terminationConventionalCents || null)
  const [pensionEntitled, setPensionEntitled] = React.useState(e.terminationPensionEntitled ?? false)
  const [terminationKind, setTerminationKind] = React.useState<string>(e.terminationKind ?? '')
  const [leaveOwed, setLeaveOwed] = React.useState(e.leaveDaysOwed ? hours(e.leaveDaysOwed) : '')
  const [saving, setSaving] = React.useState(false)
  const endsInMonth = contract.kind === 'fixed_term' && contract.endDate?.startsWith(month)
  const contractEndsInMonth = contract.kind !== 'corporate_officer' && contract.endDate?.startsWith(month)
  // A corporate officer has no working time: no absence, overtime nor paid leave (docs/paie.md).
  const officer = contract.kind === 'corporate_officer'
  // The office ends this month: the indemnity of cessation of office (CGI art. 80 duodecies, 2).
  const officeEndsInMonth = officer && contract.endDate?.startsWith(month)

  const save = async () => {
    const weeks = overtime.split(/[;\s]+/).filter(Boolean).map(parseDecimal)
    const numbers = { absenceHours: parseDecimal(absenceHours), absenceDays: parseDecimal(absenceDays), leaveDaysTaken: parseDecimal(leave), leaveDaysOwed: contractEndsInMonth ? parseDecimal(leaveOwed) : 0 }
    if (Object.values(numbers).some((n) => n === null) || weeks.some((n) => n === null)) return void toast.error('Les heures et les jours sont des nombres, 7,5 par exemple.')
    const mealCount = meals.trim() ? Number(meals) : 0
    if (!Number.isInteger(mealCount) || mealCount < 0) return void toast.error('Le nombre de repas est un nombre entier.')
    if (termination && !terminationKind) return void toast.error(officer ? 'Indiquez comment le mandat a pris fin.' : 'Indiquez comment le contrat a pris fin.')
    setSaving(true)
    try {
      const elements = { ...numbers, absenceDays: Math.round(numbers.absenceDays ?? 0), weeklyOvertimeHours: weeks, bonusCents: bonus ?? 0, benefitInKindCents: benefit ?? 0, meals: mealCount ? { count: mealCount, contributionPerMealCents: mealContribution ?? 0, canteen } : null, advanceCents: advance ?? 0, endIndemnityOwed: indemnity, transportPassCostCents: transport ?? 0, sickAllowancesCents: allowances ?? 0, incentiveBonusCents: incentive ?? 0, profitSharingCents: profitSharing ?? 0, terminationIndemnityCents: termination ?? 0, terminationConventionalCents: termination ? (conventional ?? 0) : 0, terminationPensionEntitled: termination !== null && terminationKind === 'agreed_termination' && pensionEntitled, terminationKind: termination ? terminationKind : null }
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
          <Field label="Intéressement versé" htmlFor="el-incentive" hint="Hors du brut, soumis à la CSG et au forfait social selon l’effectif (CSS, art. L137-15).">
            <AmountInput id="el-incentive" value={incentive} onValueChange={setIncentive} />
          </Field>
          <Field label="Participation versée" htmlFor="el-profit-sharing" hint="Prélevée sur la réserve spéciale de participation (compte 4246).">
            <AmountInput id="el-profit-sharing" value={profitSharing} onValueChange={setProfitSharing} />
          </Field>
          {officer ? null : (
            <>
              <Field label="Titres de transport achetés pour le mois" htmlFor="el-transport" hint="Abonnements de transport public ou de vélos en libre-service : l’employeur en rembourse la moitié (C. trav., art. R3261-1).">
                <AmountInput id="el-transport" value={transport} onValueChange={setTransport} />
              </Field>
              <Field label="Indemnités journalières du mois" htmlFor="el-allowances" hint="Pour un arrêt de travail : indemnités de la sécurité sociale et de la prévoyance financée par l’employeur, déduites du maintien de salaire (C. trav., art. D1226-5).">
                <AmountInput id="el-allowances" value={allowances} onValueChange={setAllowances} />
              </Field>
              <Field label="Jours de congés payés pris" htmlFor="el-leave" hint="Salaire maintenu ; indiqués sur le bulletin.">
                <Input id="el-leave" inputMode="decimal" value={leave} onChange={(ev) => setLeave(ev.target.value)} />
              </Field>
            </>
          )}
          {contractEndsInMonth ? (
            <>
              <Field label="Jours de congés payés dus" htmlFor="el-leave-owed" hint="Acquis et non pris à la fin du contrat : Kledg calcule l’indemnité compensatrice (C. trav., art. L3141-28).">
                <Input id="el-leave-owed" inputMode="decimal" value={leaveOwed} onChange={(ev) => setLeaveOwed(ev.target.value)} />
              </Field>
              <Field label="Indemnité de rupture" htmlFor="el-termination" hint="Vide pour un licenciement ou une rupture conventionnelle : Kledg porte l’indemnité légale d’après le motif de fin du contrat. Saisissez l’indemnité conventionnelle ou convenue si elle est plus élevée.">
                <AmountInput id="el-termination" value={termination} onValueChange={setTermination} />
              </Field>
              <Field label="Fin du contrat" htmlFor="el-termination-kind">
                <Select value={terminationKind || 'none'} onValueChange={(v) => setTerminationKind(v === 'none' ? '' : v)}>
                  <SelectTrigger id="el-termination-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Non indiquée</SelectItem>
                    <SelectItem value="agreed_termination">Rupture conventionnelle</SelectItem>
                    <SelectItem value="forced_retirement">Mise à la retraite</SelectItem>
                    <SelectItem value="dismissal">Licenciement</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {termination ? (
                <Field label="Indemnité conventionnelle" htmlFor="el-conventional" className="sm:col-span-2" hint="Si la convention collective prévoit plus que l’indemnité légale, que Kledg calcule. Kledg en déduit la part non imposable (CGI, art. 80 duodecies), la part exclue des cotisations et l’assiette de la CSG.">
                  <AmountInput id="el-conventional" value={conventional} onValueChange={setConventional} />
                </Field>
              ) : null}
              {termination && terminationKind === 'agreed_termination' ? (
                <div className="flex items-center gap-2 sm:col-span-2">
                  <Checkbox id="el-pension" checked={pensionEntitled} onCheckedChange={(c) => setPensionEntitled(c === true)} />
                  <Label htmlFor="el-pension" className="font-normal">
                    Le salarié peut liquider une pension de retraite d’un régime obligatoire (indemnité alors imposable)
                  </Label>
                </div>
              ) : null}
            </>
          ) : null}
          {officeEndsInMonth ? (
            <>
              <Field label="Indemnité de cessation des fonctions" htmlFor="el-termination" hint="Versée à la fin du mandat. Kledg en déduit la part non imposable (CGI, art. 80 duodecies, 2), la part exclue des cotisations et l’assiette de la CSG.">
                <AmountInput id="el-termination" value={termination} onValueChange={setTermination} />
              </Field>
              <Field label="Fin du mandat" htmlFor="el-termination-kind">
                <Select value={terminationKind || 'none'} onValueChange={(v) => setTerminationKind(v === 'none' ? '' : v)}>
                  <SelectTrigger id="el-termination-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Non indiquée</SelectItem>
                    <SelectItem value="officer_forced_departure">Départ contraint (révocation, non-renouvellement imposé)</SelectItem>
                    <SelectItem value="officer_departure">Autre départ (démission, fin de mandat voulue)</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </>
          ) : null}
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
