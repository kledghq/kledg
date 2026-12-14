'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'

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
import { DateDisplay, EmptyState, Field } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { EmployeeView } from '@/lib/payroll/manage-employees.service'
import type { WorkAccidentView } from '@/lib/payroll/work-accidents.service'
import { LOAD_ERROR } from './payroll-format'

const api = (companyId: string) => `/api/companies/${encodeURIComponent(companyId)}/payroll`
const SAVE_ERROR = 'L’accident n’a pas été enregistré. Réessayez dans un instant.'

interface AccidentForm {
  id: string | null
  contractId: string
  occurredOn: string
  occurredTime: string
  knownOn: string
  knownTime: string
  commute: boolean
  place: string
  circumstances: string
  declaredOn: string
  declarationRef: string
  victimSheetGivenOn: string
  minorRegister: boolean
}

const EMPTY: AccidentForm = { id: null, contractId: '', occurredOn: '', occurredTime: '', knownOn: '', knownTime: '', commute: false, place: '', circumstances: '', declaredOn: '', declarationRef: '', victimSheetGivenOn: '', minorRegister: false }
const orNull = (v: string) => (v.trim() ? v.trim() : null)

const formOf = (a: WorkAccidentView): AccidentForm => ({
  id: a.id,
  contractId: a.contractId,
  occurredOn: a.occurredOn,
  occurredTime: a.occurredTime ?? '',
  knownOn: a.knownOn,
  knownTime: a.knownTime ?? '',
  commute: a.commute,
  place: a.place ?? '',
  circumstances: a.circumstances ?? '',
  declaredOn: a.declaredOn ?? '',
  declarationRef: a.declarationRef ?? '',
  victimSheetGivenOn: a.victimSheetGivenOn ?? '',
  minorRegister: a.minorRegister,
})

function DeclarationStatus({ accident }: { accident: WorkAccidentView }) {
  if (accident.minorRegister) return <Badge variant="muted">Registre des accidents bénins</Badge>
  if (accident.declaredOn)
    return (
      <Badge variant="success">
        Déclaré le <DateDisplay value={accident.declaredOn} />
      </Badge>
    )
  return (
    <Badge variant="warning">
      À déclarer
      {accident.declarationDeadline ? (
        <>
          {' '}
          avant le <DateDisplay value={accident.declarationDeadline.deadline} />
        </>
      ) : (
        ' sous 48 heures'
      )}
    </Badge>
  )
}

/**
 * Work accidents: what the employer records to declare an accident to the CPAM within 48 hours, Sundays and public
 * holidays excluded (CSS art. L441-2, R441-3), and to hand the feuille d'accident to the victim (L441-5). The
 * declaration is made on net-entreprises or ameli.
 */
export function WorkAccidentsCard({ companyId }: { companyId: string }) {
  const [version, setVersion] = React.useState(0)
  const bump = () => setVersion((v) => v + 1)
  const accidents = useJson<{ accidents: WorkAccidentView[] }>(`${api(companyId)}/accidents?v=${version}`, LOAD_ERROR)
  const employees = useJson<{ employees: EmployeeView[] }>(`${api(companyId)}/employees`, LOAD_ERROR)
  const [form, setForm] = React.useState<AccidentForm | null>(null)
  const [busy, setBusy] = React.useState(false)
  const set = (patch: Partial<AccidentForm>) => setForm((f) => (f ? { ...f, ...patch } : f))

  // The président is covered too (CSS art. L311-3, 23°).
  const contracts = (employees.data?.employees ?? []).flatMap((e) => e.contracts.map((c) => ({ id: c.id, label: `${e.firstName} ${e.lastName}` })))

  const save = async () => {
    if (!form) return
    setBusy(true)
    try {
      const facts = {
        occurredOn: form.occurredOn,
        occurredTime: orNull(form.occurredTime),
        knownOn: form.knownOn,
        knownTime: orNull(form.knownTime),
        commute: form.commute,
        place: orNull(form.place),
        circumstances: orNull(form.circumstances),
        declaredOn: form.minorRegister ? null : orNull(form.declaredOn),
        declarationRef: form.minorRegister ? null : orNull(form.declarationRef),
        victimSheetGivenOn: orNull(form.victimSheetGivenOn),
        minorRegister: form.minorRegister,
      }
      if (form.id) await sendJson(`${api(companyId)}/accidents`, 'PATCH', { accidentId: form.id, ...facts }, SAVE_ERROR)
      else await sendJson(`${api(companyId)}/accidents`, 'POST', { contractId: form.contractId, ...facts }, SAVE_ERROR)
      toast.success('Accident enregistré')
      setForm(null)
      bump()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setBusy(true)
    try {
      await sendJson(`${api(companyId)}/accidents?accidentId=${encodeURIComponent(id)}`, 'DELETE', undefined, 'L’accident n’a pas été supprimé. Réessayez dans un instant.')
      toast.success('Accident supprimé')
      bump()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Accidents du travail</h2>
        </CardTitle>
        <CardDescription>
          Un accident du travail ou de trajet d’un salarié ou du président se déclare à la CPAM dans les 48 heures, dimanches et jours fériés non compris, à partir du moment où vous l’apprenez (CSS, art. R441-3), sur net-entreprises.fr ou ameli.fr. Remettez aussi la feuille d’accident à la victime. L’arrêt qui suit se saisit dans les signalements d’évènements.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {accidents.error ? (
          <p className="text-destructive text-sm">{accidents.error}</p>
        ) : !accidents.data ? (
          <Skeleton aria-busy className="h-24 w-full" />
        ) : (
          <>
            {form ? (
              <div className="space-y-3 rounded-md border p-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  {form.id ? null : (
                    <Field label="Victime" htmlFor="acc-contract">
                      <Select value={form.contractId} onValueChange={(contractId) => set({ contractId })}>
                        <SelectTrigger id="acc-contract" className="w-full">
                          <SelectValue placeholder="Choisir" />
                        </SelectTrigger>
                        <SelectContent>
                          {contracts.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                  <Field label="Date de l’accident" htmlFor="acc-on">
                    <DateInput id="acc-on" value={form.occurredOn} onValueChange={(occurredOn) => set({ occurredOn })} />
                  </Field>
                  <Field label="Heure de l’accident" htmlFor="acc-time" optional>
                    <Input id="acc-time" type="time" value={form.occurredTime} onChange={(e) => set({ occurredTime: e.target.value })} />
                  </Field>
                  <Field label="Appris par l’employeur le" htmlFor="acc-known" hint="Point de départ des 48 heures.">
                    <DateInput id="acc-known" value={form.knownOn} onValueChange={(knownOn) => set({ knownOn })} />
                  </Field>
                  <Field label="À quelle heure" htmlFor="acc-known-time" optional>
                    <Input id="acc-known-time" type="time" value={form.knownTime} onChange={(e) => set({ knownTime: e.target.value })} />
                  </Field>
                  <Field label="Lieu" htmlFor="acc-place" optional>
                    <Input id="acc-place" value={form.place} onChange={(e) => set({ place: e.target.value })} />
                  </Field>
                  <Field label="Circonstances" htmlFor="acc-circumstances" optional className="sm:col-span-3">
                    <Textarea id="acc-circumstances" rows={2} value={form.circumstances} onChange={(e) => set({ circumstances: e.target.value })} />
                  </Field>
                  <div className="flex items-center gap-2 self-end pb-2">
                    <Checkbox id="acc-commute" checked={form.commute} onCheckedChange={(c) => set({ commute: c === true })} />
                    <Label htmlFor="acc-commute" className="font-normal">
                      Accident de trajet
                    </Label>
                  </div>
                  <div className="flex items-center gap-2 self-end pb-2 sm:col-span-2">
                    <Checkbox id="acc-minor" checked={form.minorRegister} onCheckedChange={(c) => set({ minorRegister: c === true })} />
                    <Label htmlFor="acc-minor" className="font-normal">
                      Sans arrêt ni soins médicaux, inscrit au registre des accidents bénins (CSS, art. L441-4)
                    </Label>
                  </div>
                  {form.minorRegister ? null : (
                    <>
                      <Field label="Déclaré à la CPAM le" htmlFor="acc-declared" optional>
                        <DateInput id="acc-declared" value={form.declaredOn} onValueChange={(declaredOn) => set({ declaredOn })} />
                      </Field>
                      <Field label="Référence de la déclaration" htmlFor="acc-ref" optional>
                        <Input id="acc-ref" value={form.declarationRef} onChange={(e) => set({ declarationRef: e.target.value })} />
                      </Field>
                    </>
                  )}
                  <Field label="Feuille d’accident remise le" htmlFor="acc-sheet" optional>
                    <DateInput id="acc-sheet" value={form.victimSheetGivenOn} onValueChange={(victimSheetGivenOn) => set({ victimSheetGivenOn })} />
                  </Field>
                </div>
                <div className="flex gap-2">
                  <Button onClick={() => void save()} loading={busy}>
                    Enregistrer
                  </Button>
                  <Button variant="ghost" onClick={() => setForm(null)}>
                    Annuler
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setForm(EMPTY)} disabled={!contracts.length}>
                <Plus aria-hidden />
                Saisir un accident
              </Button>
            )}
            {accidents.data.accidents.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Victime</TableHead>
                    <TableHead>Accident</TableHead>
                    <TableHead>Déclaration</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {accidents.data.accidents.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.employeeName}</TableCell>
                      <TableCell>
                        {a.commute ? 'Trajet, le ' : 'Le '}
                        <DateDisplay value={a.occurredOn} />
                        {a.occurredTime ? ` à ${a.occurredTime}` : ''}
                      </TableCell>
                      <TableCell>
                        <DeclarationStatus accident={a} />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" aria-label={`Modifier l’accident de ${a.employeeName}`} onClick={() => setForm(formOf(a))}>
                            <Pencil aria-hidden />
                          </Button>
                          {a.declaredOn ? null : (
                            <Button variant="ghost" size="sm" aria-label={`Supprimer l’accident de ${a.employeeName}`} onClick={() => void remove(a.id)} loading={busy}>
                              <Trash2 aria-hidden />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : form ? null : (
              <EmptyState title="Aucun accident du travail" description="Saisissez l’accident dès que vous l’apprenez : Kledg affiche la date limite de sa déclaration." />
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
