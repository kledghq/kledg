'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { FileDown, FileText, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay, EmptyState, Field } from '@/components/shared'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { downloadFile } from '@/components/features/reports/download-file'
import { ACCIDENT_REASONS, NOTICE_TYPES, RETURN_REASONS, STOPPAGE_REASONS } from '@/lib/payroll/dsn/codes'
import type { ContractEndView, SignalKind, SignalSent, WorkStoppageView } from '@/lib/payroll/dsn/dsn-events.service'
import type { EventDeadlineView } from '@/lib/payroll/dsn/deadline'
import type { EmployeeView } from '@/lib/payroll/manage-employees.service'
import { LOAD_ERROR } from './payroll-format'

const api = (companyId: string) => `/api/companies/${encodeURIComponent(companyId)}/payroll`

/** Drafts of the documents handed over at the end of a contract (lib/payroll/end-of-contract-documents.service.ts), never sent. */
const END_DOCUMENTS = [
  { kind: 'certificate', label: 'Certificat de travail', title: 'Projet de certificat de travail, avec le maintien des garanties santé et prévoyance (PDF)' },
  { kind: 'receipt', label: 'Solde de tout compte', title: 'Projet de reçu pour solde de tout compte, d’après le dernier bulletin (PDF)' },
  { kind: 'france-travail', label: 'Attestation France Travail', title: 'Données de l’attestation employeur, transmise par le signalement de fin de contrat (PDF)' },
] as const
const SAVE_ERROR = 'L’arrêt n’a pas été enregistré. Réessayez dans un instant.'

const SIGNAL_TYPES: Record<SignalSent['type'], string> = { normal: 'Signalé', replace: 'Remplacé', cancel: 'Annulé' }

function SignalBadge({ sent, deadline }: { sent: SignalSent | null; deadline?: EventDeadlineView | null }) {
  if (!sent && deadline)
    return (
      <div className="space-y-1">
        <Badge variant="warning">
          À signaler avant le <DateDisplay value={deadline.deadline} />
        </Badge>
        <p className="text-muted-foreground text-xs">
          {deadline.shortDeadline ? '5 jours ouvrés (CSS, art. R133-14).' : 'Avec la DSN mensuelle du mois (CSS, art. R133-14).'}
          {deadline.previousMonthDsnDeadline ? (
            <>
              {' '}
              La DSN du mois précédent est due au plus tard le <DateDisplay value={deadline.previousMonthDsnDeadline} />.
            </>
          ) : null}
        </p>
      </div>
    )
  if (!sent) return <Badge variant="warning">À signaler</Badge>
  return (
    <Badge variant={sent.type === 'cancel' ? 'muted' : 'success'}>
      {SIGNAL_TYPES[sent.type]} le <DateDisplay value={sent.createdOn} />
    </Badge>
  )
}

interface StoppageForm {
  id: string | null
  contractId: string
  reason: string
  lastWorkedDay: string
  expectedEndDate: string
  knownOn: string
  accidentDate: string
  subrogation: boolean
  subrogationStartDate: string
  subrogationEndDate: string
  returnDate: string
  returnReason: string
  certifiedWithin48Hours: boolean
}

const EMPTY: StoppageForm = { id: null, contractId: '', reason: '01', lastWorkedDay: '', expectedEndDate: '', knownOn: '', accidentDate: '', subrogation: false, subrogationStartDate: '', subrogationEndDate: '', returnDate: '', returnReason: '', certifiedWithin48Hours: true }
const orNull = (v: string) => (v.trim() ? v : null)

const formOf = (s: WorkStoppageView): StoppageForm => ({
  id: s.id,
  contractId: s.contractId,
  reason: s.reason,
  lastWorkedDay: s.lastWorkedDay,
  expectedEndDate: s.expectedEndDate,
  knownOn: s.knownOn,
  accidentDate: s.accidentDate ?? '',
  subrogation: s.subrogation,
  subrogationStartDate: s.subrogationStartDate ?? '',
  subrogationEndDate: s.subrogationEndDate ?? '',
  returnDate: s.returnDate ?? '',
  returnReason: s.returnReason ?? '',
  certifiedWithin48Hours: s.certifiedWithin48Hours,
})

/** The employer's sick pay of a stoppage, from @kledg/law (C. trav. art. L1226-1, D1226-1 to D1226-4). */
function SickPayLine({ sickPay }: { sickPay: WorkStoppageView['sickPay'] }) {
  if (!sickPay) return null
  if (!sickPay.entitled) {
    return <div className="text-muted-foreground text-xs">{sickPay.enoughService ? 'Pas de maintien de salaire : avis reçu après 48 heures.' : 'Pas de maintien de salaire : moins d’un an d’ancienneté.'}</div>
  }
  return (
    <div className="text-muted-foreground text-xs">
      Maintien de salaire : {sickPay.waitingDays ? `${sickPay.waitingDays} jours de carence, ` : ''}
      {sickPay.daysAt90} jours à 90 %{sickPay.daysAtTwoThirds ? `, ${sickPay.daysAtTwoThirds} jours aux deux tiers` : ''}, soit <Amount value={euros(sickPay.guaranteeCents)} /> avant indemnités journalières.
    </div>
  )
}

function StoppageFields({ form, set, contracts }: { form: StoppageForm; set: (patch: Partial<StoppageForm>) => void; contracts: Array<{ id: string; label: string }> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {form.id ? null : (
        <Field label="Salarié" htmlFor="stop-contract">
          <Select value={form.contractId} onValueChange={(contractId) => set({ contractId })}>
            <SelectTrigger id="stop-contract" className="w-full">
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
      <Field label="Motif" htmlFor="stop-reason">
        <Select value={form.reason} onValueChange={(reason) => set({ reason })}>
          <SelectTrigger id="stop-reason" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(STOPPAGE_REASONS).map(([code, label]) => (
              <SelectItem key={code} value={code}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Dernier jour travaillé" htmlFor="stop-last">
        <DateInput id="stop-last" value={form.lastWorkedDay} onValueChange={(lastWorkedDay) => set({ lastWorkedDay })} />
      </Field>
      <Field label="Fin prévisionnelle de l’arrêt" htmlFor="stop-end" hint="Sur l’avis d’arrêt de travail.">
        <DateInput id="stop-end" value={form.expectedEndDate} onValueChange={(expectedEndDate) => set({ expectedEndDate })} />
      </Field>
      <Field label="Connu de l’employeur le" htmlFor="stop-known" hint="Point de départ du délai du signalement.">
        <DateInput id="stop-known" value={form.knownOn} onValueChange={(knownOn) => set({ knownOn })} />
      </Field>
      {ACCIDENT_REASONS.includes(form.reason) ? (
        <Field label="Date de l’accident ou de la première constatation" htmlFor="stop-accident">
          <DateInput id="stop-accident" value={form.accidentDate} onValueChange={(accidentDate) => set({ accidentDate })} />
        </Field>
      ) : null}
      <div className="flex items-center gap-2 self-end pb-2">
        <Checkbox id="stop-certified" checked={form.certifiedWithin48Hours} onCheckedChange={(c) => set({ certifiedWithin48Hours: c === true })} />
        <Label htmlFor="stop-certified" className="font-normal">
          Avis d’arrêt reçu dans les 48 heures (maintien de salaire, C. trav., art. L1226-1)
        </Label>
      </div>
      <div className="flex items-center gap-2 self-end pb-2">
        <Checkbox id="stop-subrogation" checked={form.subrogation} onCheckedChange={(c) => set({ subrogation: c === true })} />
        <Label htmlFor="stop-subrogation" className="font-normal">
          Subrogation (l’employeur perçoit les indemnités journalières)
        </Label>
      </div>
      {form.subrogation ? (
        <>
          <Field label="Début de la subrogation" htmlFor="stop-sub-start">
            <DateInput id="stop-sub-start" value={form.subrogationStartDate} onValueChange={(subrogationStartDate) => set({ subrogationStartDate })} />
          </Field>
          <Field label="Fin de la subrogation" htmlFor="stop-sub-end" optional>
            <DateInput id="stop-sub-end" value={form.subrogationEndDate} onValueChange={(subrogationEndDate) => set({ subrogationEndDate })} />
          </Field>
        </>
      ) : null}
      <Field label="Reprise anticipée le" htmlFor="stop-return" optional hint="Seulement avant la fin prévisionnelle.">
        <DateInput id="stop-return" value={form.returnDate} onValueChange={(returnDate) => set({ returnDate })} />
      </Field>
      {form.returnDate ? (
        <Field label="Motif de la reprise" htmlFor="stop-return-reason">
          <Select value={form.returnReason} onValueChange={(returnReason) => set({ returnReason })}>
            <SelectTrigger id="stop-return-reason" className="w-full">
              <SelectValue placeholder="Choisir" />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(RETURN_REASONS).map(([code, label]) => (
                <SelectItem key={code} value={code}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
    </div>
  )
}

/**
 * Signalements d'évènement: the work stoppages (nature 04), the early returns (05) and the ends of contract (07),
 * each exported as its own DSN file. Exported again, a signalement replaces the one sent; the one of an end of
 * contract can also be cancelled.
 */
export function DsnEventsCard({ companyId }: { companyId: string }) {
  const [version, setVersion] = React.useState(0)
  const bump = () => setVersion((v) => v + 1)
  const events = useJson<{ stoppages: WorkStoppageView[]; contractEnds: ContractEndView[] }>(`${api(companyId)}/stoppages?v=${version}`, LOAD_ERROR)
  const employees = useJson<{ employees: EmployeeView[] }>(`${api(companyId)}/employees`, LOAD_ERROR)
  const [form, setForm] = React.useState<StoppageForm | null>(null)
  const [busy, setBusy] = React.useState(false)
  const set = (patch: Partial<StoppageForm>) => setForm((f) => (f ? { ...f, ...patch } : f))

  const contracts = (employees.data?.employees ?? []).flatMap((e) => e.contracts.filter((c) => c.kind !== 'corporate_officer').map((c) => ({ id: c.id, label: `${e.firstName} ${e.lastName}` })))

  const save = async () => {
    if (!form) return
    setBusy(true)
    try {
      const facts = {
        reason: form.reason,
        lastWorkedDay: form.lastWorkedDay,
        expectedEndDate: form.expectedEndDate,
        knownOn: form.knownOn,
        accidentDate: ACCIDENT_REASONS.includes(form.reason) ? orNull(form.accidentDate) : null,
        subrogation: form.subrogation,
        subrogationStartDate: form.subrogation ? orNull(form.subrogationStartDate) : null,
        subrogationEndDate: form.subrogation ? orNull(form.subrogationEndDate) : null,
        returnDate: orNull(form.returnDate),
        returnReason: form.returnDate ? orNull(form.returnReason) : null,
        certifiedWithin48Hours: form.certifiedWithin48Hours,
      }
      if (form.id) await sendJson(`${api(companyId)}/stoppages`, 'PATCH', { stoppageId: form.id, ...facts }, SAVE_ERROR)
      else await sendJson(`${api(companyId)}/stoppages`, 'POST', { contractId: form.contractId, ...facts }, SAVE_ERROR)
      toast.success('Arrêt enregistré')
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
      await sendJson(`${api(companyId)}/stoppages?stoppageId=${encodeURIComponent(id)}`, 'DELETE', undefined, 'L’arrêt n’a pas été supprimé. Réessayez dans un instant.')
      toast.success('Arrêt supprimé')
      bump()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const exportSignal = async (kind: SignalKind, id: string, options: { cancel?: boolean } = {}) => {
    setBusy(true)
    try {
      const headers = await downloadFile(`${api(companyId)}/dsn/signals?kind=${kind}&id=${encodeURIComponent(id)}${options.cancel ? '&cancel=true' : ''}`, `DSN_${kind}.dsn`)
      const raw = headers.get('X-Dsn-Warnings')
      const warnings = raw ? (JSON.parse(decodeURIComponent(raw)) as string[]) : []
      toast.success(options.cancel ? 'Signalement d’annulation exporté' : 'Signalement exporté', warnings.length ? { description: warnings.join(' ') } : undefined)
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
          <h2>Signalements d’évènements</h2>
        </CardTitle>
        <CardDescription>
          Arrêts de travail, reprises anticipées et fins de contrat se signalent chacun par une DSN à part, en plus de la DSN mensuelle. Exporté de nouveau, un signalement remplace celui déposé&nbsp;; celui d’une fin de contrat peut aussi être annulé.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {events.error ? (
          <p className="text-destructive text-sm">{events.error}</p>
        ) : !events.data ? (
          <Skeleton aria-busy className="h-24 w-full" />
        ) : (
          <>
            <section className="space-y-3" aria-labelledby="dsn-stoppages">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="dsn-stoppages" className="text-sm font-medium">
                  Arrêts de travail
                </h3>
                {form ? null : (
                  <Button variant="outline" size="sm" onClick={() => setForm(EMPTY)} disabled={!contracts.length}>
                    <Plus aria-hidden />
                    Saisir un arrêt
                  </Button>
                )}
              </div>
              {form ? (
                <div className="space-y-3 rounded-md border p-4">
                  <StoppageFields form={form} set={set} contracts={contracts} />
                  <div className="flex gap-2">
                    <Button onClick={() => void save()} loading={busy}>
                      Enregistrer
                    </Button>
                    <Button variant="ghost" onClick={() => setForm(null)}>
                      Annuler
                    </Button>
                  </div>
                </div>
              ) : null}
              {events.data.stoppages.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Salarié</TableHead>
                      <TableHead>Motif</TableHead>
                      <TableHead>Arrêt</TableHead>
                      <TableHead>Signalement</TableHead>
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.data.stoppages.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{s.employeeName}</TableCell>
                        <TableCell>{s.reasonLabel}</TableCell>
                        <TableCell>
                          après le <DateDisplay value={s.lastWorkedDay} />, jusqu’au <DateDisplay value={s.expectedEndDate} />
                          {s.earlyReturn && s.returnDate ? (
                            <>
                              {' '}
                              (reprise le <DateDisplay value={s.returnDate} />)
                            </>
                          ) : null}
                          <SickPayLine sickPay={s.sickPay} />
                        </TableCell>
                        <TableCell className="space-y-1">
                          <SignalBadge sent={s.stoppageSignal} deadline={s.stoppageDeadline} />
                          {s.earlyReturn ? (
                            <div>
                              <span className="text-muted-foreground text-xs">Reprise&nbsp;: </span>
                              <SignalBadge sent={s.returnSignal} deadline={s.returnDeadline} />
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            <Button variant="outline" size="sm" onClick={() => void exportSignal('work_stoppage', s.id)} loading={busy}>
                              <FileDown aria-hidden />
                              {s.stoppageSignal ? 'Remplacer le signalement' : 'Signaler l’arrêt'}
                            </Button>
                            {s.earlyReturn ? (
                              <Button variant="outline" size="sm" onClick={() => void exportSignal('work_return', s.id)} loading={busy}>
                                <FileDown aria-hidden />
                                {s.returnSignal ? 'Remplacer la reprise' : 'Signaler la reprise'}
                              </Button>
                            ) : null}
                            <Button variant="ghost" size="sm" aria-label={`Modifier l’arrêt de ${s.employeeName}`} onClick={() => setForm(formOf(s))}>
                              <Pencil aria-hidden />
                            </Button>
                            {s.stoppageSignal ? null : (
                              <Button variant="ghost" size="sm" aria-label={`Supprimer l’arrêt de ${s.employeeName}`} onClick={() => void remove(s.id)} loading={busy}>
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
                <EmptyState title="Aucun arrêt de travail" description="Saisissez l’arrêt dès que vous en avez connaissance : son signalement part dans les jours qui suivent." />
              )}
            </section>

            <section className="space-y-3" aria-labelledby="dsn-ends">
              <h3 id="dsn-ends" className="text-sm font-medium">
                Fins de contrat
              </h3>
              {events.data.contractEnds.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Salarié</TableHead>
                      <TableHead>Fin du contrat</TableHead>
                      <TableHead>Préavis</TableHead>
                      <TableHead>Signalement</TableHead>
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.data.contractEnds.map((c) => (
                      <TableRow key={c.contractId}>
                        <TableCell>{c.employeeName}</TableCell>
                        <TableCell>
                          <DateDisplay value={c.endDate} />
                        </TableCell>
                        <TableCell>{c.noticeType ? NOTICE_TYPES[c.noticeType] ?? c.noticeType : <span className="text-warning text-xs">À renseigner dans la fiche du salarié</span>}</TableCell>
                        <TableCell>{c.payComputed ? <SignalBadge sent={c.signal} deadline={c.deadline} /> : (
                            <span className="text-muted-foreground text-xs">
                              Calculez la paie du mois de la fin
                              {c.deadline && !c.signal ? (
                                <>
                                  , à signaler avant le <DateDisplay value={c.deadline.deadline} />
                                </>
                              ) : null}
                            </span>
                          )}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {END_DOCUMENTS.map((d) => (
                              <Button key={d.kind} variant="ghost" size="sm" asChild>
                                <a href={`${api(companyId)}/end-of-contract?contractId=${encodeURIComponent(c.contractId)}&document=${d.kind}&format=pdf`} title={d.title}>
                                  <FileText aria-hidden />
                                  {d.label}
                                </a>
                              </Button>
                            ))}
                            {c.payComputed ? (
                              <Button variant="outline" size="sm" onClick={() => void exportSignal('end_of_contract', c.contractId)} loading={busy}>
                                <FileDown aria-hidden />
                                {c.signal && c.signal.type !== 'cancel' ? 'Remplacer le signalement' : 'Signaler la fin'}
                              </Button>
                            ) : null}
                            {c.signal && c.signal.type !== 'cancel' ? (
                              <Button variant="ghost" size="sm" onClick={() => void exportSignal('end_of_contract', c.contractId, { cancel: true })} loading={busy}>
                                <Undo2 aria-hidden />
                                Annuler le signalement
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState title="Aucune fin de contrat" description="Une date de fin saisie dans la fiche d’un salarié fait apparaître son contrat ici, avec les projets de certificat de travail, de reçu pour solde de tout compte et d’attestation France Travail." />
              )}
            </section>
            <p className="text-muted-foreground text-xs">Contrôlez chaque fichier avec DSN-val avant de le déposer sur net-entreprises.fr&nbsp;: Kledg ne le dépose pas.</p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
