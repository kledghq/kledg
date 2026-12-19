'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Pencil, UserPlus } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, DateDisplay, EmptyState, Field } from '@/components/shared'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { ContractKind } from '@/lib/payroll/compute-payslip'
import type { EmployeeContractView, EmployeeView } from '@/lib/payroll/manage-employees.service'
import { NOTICE_TYPES } from '@/lib/payroll/dsn/codes'
import { HEALTH_COVER_WAIVER_LABELS, HEALTH_COVER_WAIVERS, type HealthCoverWaiverKind } from '@/lib/payroll/health-cover'
import { BenefitsFields, benefitsBody, benefitsForm } from './payroll-benefits'
import type { PayrollNotice } from '@/lib/payroll/officer-notices.service'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { LOAD_ERROR, parseRateBp, rateInput } from './payroll-format'
import { AgreementLink, AgreementSelect, ClassificationFields, classificationBody, classificationForm } from './payroll-agreement'
import { classificationLabel, classificationOf } from '@/lib/payroll/collective-agreement'

const KIND_LABEL: Record<ContractKind, string> = { permanent: 'CDI', fixed_term: 'CDD', corporate_officer: 'Mandat social' }

const SAVE_ERROR = 'Le salarié n’a pas été enregistré. Réessayez dans un instant.'
const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/** The text fields of an employee, as typed. */
interface IdentityForm {
  firstName: string
  lastName: string
  usageName: string
  jobTitle: string
  employeeNumber: string
  nir: string
  birthDate: string
  birthPlace: string
  birthDepartment: string
  birthCountry: string
  addressLine: string
  postalCode: string
  city: string
  taxCountry: string
  /** Waiver of the collective health cover ('' when covered), its proof, whether the act provides it, its end. */
  waiver: string
  waiverProof: boolean
  waiverInAct: boolean
  waiverUntil: string
  /** Requests of the employee on the payment of its salary (C. trav. art. L3241-1 and L3242-1). */
  cashRequested: boolean
  advanceRequested: boolean
}

type TextKey = Exclude<keyof IdentityForm, 'waiverProof' | 'waiverInAct' | 'cashRequested' | 'advanceRequested'>

const EMPTY_IDENTITY: IdentityForm = { firstName: '', lastName: '', usageName: '', jobTitle: '', employeeNumber: '', nir: '', birthDate: '', birthPlace: '', birthDepartment: '', birthCountry: 'FR', addressLine: '', postalCode: '', city: '', taxCountry: '', waiver: '', waiverProof: false, waiverInAct: false, waiverUntil: '', cashRequested: false, advanceRequested: false }

const identityOf = (e: EmployeeView): IdentityForm => ({
  firstName: e.firstName,
  lastName: e.lastName,
  usageName: e.usageName ?? '',
  jobTitle: e.jobTitle ?? '',
  employeeNumber: e.employeeNumber ?? '',
  nir: e.nir ?? '',
  birthDate: e.birthDate ?? '',
  birthPlace: e.birthPlace ?? '',
  birthDepartment: e.birthDepartment ?? '',
  birthCountry: e.birthCountry ?? '',
  addressLine: e.addressLine ?? '',
  postalCode: e.postalCode ?? '',
  city: e.city ?? '',
  taxCountry: e.taxCountry ?? '',
  waiver: e.healthCoverWaiver?.kind ?? '',
  waiverProof: e.healthCoverWaiver?.proofGiven ?? false,
  waiverInAct: e.healthCoverWaiver?.providedByAct ?? false,
  waiverUntil: e.healthCoverWaiver?.until ?? '',
  cashRequested: e.cashPaymentRequested,
  advanceRequested: e.fortnightAdvanceRequested,
})

const identityBody = (f: IdentityForm) => ({
  firstName: f.firstName,
  lastName: f.lastName,
  usageName: orNull(f.usageName),
  jobTitle: orNull(f.jobTitle),
  employeeNumber: orNull(f.employeeNumber),
  nir: orNull(f.nir),
  birthDate: orNull(f.birthDate),
  birthPlace: orNull(f.birthPlace),
  birthDepartment: orNull(f.birthDepartment),
  birthCountry: orNull(f.birthCountry),
  addressLine: orNull(f.addressLine),
  postalCode: orNull(f.postalCode),
  city: orNull(f.city),
  taxCountry: orNull(f.taxCountry),
  healthCoverWaiver: (f.waiver || null) as HealthCoverWaiverKind | null,
  healthCoverWaiverProof: f.waiver ? f.waiverProof : false,
  healthCoverWaiverInAct: f.waiver ? f.waiverInAct : false,
  healthCoverWaiverUntil: f.waiver ? orNull(f.waiverUntil) : null,
  cashPaymentRequested: f.cashRequested,
  fortnightAdvanceRequested: f.advanceRequested,
})

function IdentityFields({ form, set, prefix }: { form: IdentityForm; set: (patch: Partial<IdentityForm>) => void; prefix: string }) {
  const text = (key: TextKey, label: string, extra: { optional?: boolean; hint?: string; inputMode?: 'numeric' } = {}) => (
    <Field label={label} htmlFor={`${prefix}-${key}`} optional={extra.optional} hint={extra.hint}>
      <Input id={`${prefix}-${key}`} inputMode={extra.inputMode} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  )
  return (
    <>
      {text('firstName', 'Prénom')}
      {text('lastName', 'Nom de naissance')}
      {text('usageName', 'Nom d’usage', { optional: true })}
      {text('jobTitle', 'Emploi', { optional: true })}
      {text('employeeNumber', 'Matricule', { optional: true })}
      {text('nir', 'NIR', { optional: true, hint: 'Les 13 premiers caractères du numéro de sécurité sociale, sans la clé. Requis pour la DSN.' })}
      <Field label="Date de naissance" htmlFor={`${prefix}-birthDate`} optional>
        <DateInput id={`${prefix}-birthDate`} value={form.birthDate} onValueChange={(v) => set({ birthDate: v })} />
      </Field>
      {text('birthPlace', 'Lieu de naissance', { optional: true })}
      {text('birthDepartment', 'Département de naissance', { optional: true, hint: '99 à l’étranger.' })}
      {text('birthCountry', 'Pays de naissance', { optional: true, hint: 'Code ISO, FR par exemple.' })}
      {text('addressLine', 'Adresse', { optional: true })}
      {text('postalCode', 'Code postal', { optional: true, inputMode: 'numeric' })}
      {text('city', 'Commune', { optional: true })}
      {text('taxCountry', 'Domicile fiscal hors de France', { optional: true, hint: 'Code ISO du pays, BE par exemple, si le salarié n’est pas domicilié fiscalement en France : sa paie supporte alors la retenue à la source de l’article 182 A du CGI au lieu du prélèvement à la source. Vide s’il est domicilié en France.' })}
      <HealthCoverWaiverFields form={form} set={set} prefix={prefix} />
      <div className="flex items-center gap-2">
        <Checkbox id={`${prefix}-cashRequested`} checked={form.cashRequested} onCheckedChange={(c) => set({ cashRequested: c === true })} />
        <Label htmlFor={`${prefix}-cashRequested`} className="font-normal">
          Demande de paiement en espèces (C. trav., art. L3241-1)
        </Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id={`${prefix}-advanceRequested`} checked={form.advanceRequested} onCheckedChange={(c) => set({ advanceRequested: c === true })} />
        <Label htmlFor={`${prefix}-advanceRequested`} className="font-normal">
          Demande d’acompte de quinzaine (C. trav., art. L3242-1)
        </Label>
      </div>
    </>
  )
}

/** The waiver of the collective health cover, with its proof (CSS art. R242-1-6, D911-2). */
function HealthCoverWaiverFields({ form, set, prefix }: { form: IdentityForm; set: (patch: Partial<IdentityForm>) => void; prefix: string }) {
  return (
    <>
      <Field label="Dispense de la complémentaire santé" htmlFor={`${prefix}-waiver`} optional hint="Le cas de dispense que le salarié a demandé par écrit (CSS, art. R242-1-6 et D911-2).">
        <Select value={form.waiver || 'none'} onValueChange={(v) => set({ waiver: v === 'none' ? '' : v })}>
          <SelectTrigger id={`${prefix}-waiver`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Aucune, le salarié est couvert</SelectItem>
            {HEALTH_COVER_WAIVERS.map((k) => (
              <SelectItem key={k} value={k}>
                {HEALTH_COVER_WAIVER_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {form.waiver ? (
        <>
          <Field label="Fin de la couverture ou du droit invoqué" htmlFor={`${prefix}-waiverUntil`} optional hint="Vide si elle court toujours.">
            <DateInput id={`${prefix}-waiverUntil`} value={form.waiverUntil} onValueChange={(v) => set({ waiverUntil: v })} />
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id={`${prefix}-waiverProof`} checked={form.waiverProof} onCheckedChange={(c) => set({ waiverProof: c === true })} />
            <Label htmlFor={`${prefix}-waiverProof`} className="font-normal">
              Justificatif reçu et conservé
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={`${prefix}-waiverInAct`} checked={form.waiverInAct} onCheckedChange={(c) => set({ waiverInAct: c === true })} />
            <Label htmlFor={`${prefix}-waiverInAct`} className="font-normal">
              Dispense prévue par l’acte de mise en place
            </Label>
          </div>
        </>
      ) : null}
    </>
  )
}

function EditEmployeeDialog({ url, employee, onClose, onSaved }: { url: string; employee: EmployeeView; onClose: () => void; onSaved: () => void }) {
  const contract: EmployeeContractView | undefined = employee.contracts[0]
  const [form, setForm] = React.useState(identityOf(employee))
  const [endDate, setEndDate] = React.useState(contract?.endDate ?? '')
  const [endReason, setEndReason] = React.useState(contract?.endReason ?? '')
  const [gross, setGross] = React.useState<number | null>(contract ? contract.monthlyGrossCents : null)
  const [share, setShare] = React.useState(contract ? String(Math.round(contract.workingTimeShare * 100)) : '100')
  const [withholding, setWithholding] = React.useState(contract?.withholdingRateBp === null || !contract ? '' : rateInput(contract.withholdingRateBp))
  const [rateId, setRateId] = React.useState(contract?.withholdingRateId ?? '')
  const [executive, setExecutive] = React.useState(contract?.executive ?? false)
  const [deathCover, setDeathCover] = React.useState(contract?.officerDeathCover ?? false)
  const [idcc, setIdcc] = React.useState(contract?.idcc ?? '')
  const [classification, setClassification] = React.useState(classificationForm(contract))
  const [pcsEse, setPcsEse] = React.useState(contract?.pcsEse ?? '')
  const [status, setStatus] = React.useState(contract?.conventionalStatus ?? '')
  const [reason, setReason] = React.useState(contract?.fixedTermReason ?? '')
  const [notice, setNotice] = React.useState({
    type: contract?.noticeType ?? '',
    start: contract?.noticeStartDate ?? '',
    end: contract?.noticeEndDate ?? '',
    notifiedOn: contract?.endNotifiedOn ?? '',
    lastPaidDay: contract?.lastPaidDay ?? '',
  })
  const setNoticeField = (patch: Partial<typeof notice>) => setNotice((n) => ({ ...n, ...patch }))
  const [benefits, setBenefits] = React.useState(benefitsForm(contract?.benefits ?? null))
  const [saving, setSaving] = React.useState(false)
  const set = (patch: Partial<IdentityForm>) => setForm((f) => ({ ...f, ...patch }))

  const save = async () => {
    const withholdingRateBp = withholding.trim() === '' ? null : parseRateBp(withholding)
    if (withholding.trim() !== '' && withholdingRateBp === null) return void toast.error('Le taux de prélèvement à la source est un pourcentage, deux décimales au plus.')
    const sharePercent = Number(share.replace(',', '.'))
    if (!(sharePercent > 0 && sharePercent <= 100)) return void toast.error('Le temps de travail est un pourcentage du temps plein, entre 1 et 100.')
    const k = classificationBody(idcc, classification)
    if ([k.agreementCoefficient, k.agreementLevel, k.agreementEchelon].some((n) => Number.isNaN(n))) return void toast.error('Le coefficient, le niveau et l’échelon sont des nombres entiers.')
    setSaving(true)
    try {
      const body = {
        employeeId: employee.id,
        ...identityBody(form),
        contract: contract
          ? {
              contractId: contract.id,
              endDate: orNull(endDate),
              endReason: orNull(endReason),
              executive,
              officerDeathCover: contract.kind === 'corporate_officer' ? deathCover : undefined,
              monthlyGrossCents: gross ?? 0,
              workingTimeShare: sharePercent / 100,
              withholdingRateBp,
              withholdingRateId: withholdingRateBp === null ? null : orNull(rateId),
              idcc: orNull(idcc),
              ...classificationBody(idcc, classification),
              pcsEse: orNull(pcsEse),
              conventionalStatus: orNull(status),
              fixedTermReason: contract.kind === 'fixed_term' ? orNull(reason) : undefined,
              noticeType: orNull(notice.type),
              noticeStartDate: orNull(notice.start),
              noticeEndDate: orNull(notice.end),
              endNotifiedOn: orNull(notice.notifiedOn),
              lastPaidDay: orNull(notice.lastPaidDay),
              benefits: benefitsBody(benefits),
            }
          : undefined,
      }
      await sendJson(url, 'PATCH', body, SAVE_ERROR)
      toast.success(`${form.firstName} ${form.lastName} enregistré`)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {employee.firstName} {employee.lastName}
          </DialogTitle>
          <DialogDescription>Identité déclarée dans la DSN et contrat dont les bulletins sont calculés.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <IdentityFields form={form} set={set} prefix="edit" />
          {contract ? (
            <>
              <Field label="Salaire brut mensuel" htmlFor="edit-gross" hint="Pour un temps plein ou le temps du contrat.">
                <AmountInput id="edit-gross" value={gross} onValueChange={setGross} />
              </Field>
              {contract.kind === 'corporate_officer' ? null : (
                <Field label="Temps de travail (%)" htmlFor="edit-share" hint="100 pour un temps plein.">
                  <Input id="edit-share" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
                </Field>
              )}
              <Field label="Taux de prélèvement à la source" htmlFor="edit-pas" optional hint="Vide : taux neutre.">
                <Input id="edit-pas" inputMode="decimal" value={withholding} onChange={(e) => setWithholding(e.target.value)} />
              </Field>
              {withholding.trim() === '' ? null : (
                <Field label="Identifiant du taux" htmlFor="edit-pas-id" optional hint="Sur le compte rendu de la DGFiP qui transmet le taux. Requis pour la DSN.">
                  <Input id="edit-pas-id" inputMode="numeric" value={rateId} onChange={(e) => setRateId(e.target.value)} />
                </Field>
              )}
              <Field label="Convention collective" htmlFor="edit-idcc" optional hint="Celle de l’activité principale de l’employeur (C. trav., art. L2261-2). Kledg vérifie les salaires minima des conventions de la liste.">
                <AgreementSelect id="edit-idcc" value={idcc} onChange={setIdcc} companyDefault />
              </Field>
              <ClassificationFields idcc={idcc} form={classification} set={(patch) => setClassification((k) => ({ ...k, ...patch }))} prefix="edit" />
              <Field label="PCS-ESE" htmlFor="edit-pcs" optional hint="Code de la profession, 462b par exemple. Requis pour la DSN.">
                <Input id="edit-pcs" value={pcsEse} onChange={(e) => setPcsEse(e.target.value)} />
              </Field>
              <Field label="Statut conventionnel (code DSN)" htmlFor="edit-status" optional hint="04 cadre, 05 profession intermédiaire, 06 employé, 07 ouvrier.">
                <Input id="edit-status" inputMode="numeric" value={status} onChange={(e) => setStatus(e.target.value)} />
              </Field>
              {contract.kind === 'fixed_term' ? (
                <Field label="Motif de recours (code DSN)" htmlFor="edit-recourse" optional hint="01 remplacement, 02 accroissement d’activité, 03 saisonnier.">
                  <Input id="edit-recourse" inputMode="numeric" value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
              ) : null}
              <Field label="Date de fin du contrat" htmlFor="edit-end" optional hint="Dernier jour travaillé ou de préavis.">
                <DateInput id="edit-end" value={endDate} onValueChange={setEndDate} />
              </Field>
              <Field label="Motif de fin (code DSN)" htmlFor="edit-reason" optional hint="031 pour la fin d’un CDD, par exemple.">
                <Input id="edit-reason" inputMode="numeric" value={endReason} onChange={(e) => setEndReason(e.target.value)} />
              </Field>
              {endDate && contract.kind !== 'corporate_officer' ? (
                <>
                  <Field label="Préavis" htmlFor="edit-notice" hint="Pour le signalement de fin de contrat (attestation employeur).">
                    <Select value={notice.type} onValueChange={(type) => setNoticeField({ type })}>
                      <SelectTrigger id="edit-notice" className="w-full">
                        <SelectValue placeholder="Choisir" />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(NOTICE_TYPES).map(([code, label]) => (
                          <SelectItem key={code} value={code}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Début du préavis" htmlFor="edit-notice-start" optional>
                    <DateInput id="edit-notice-start" value={notice.start} onValueChange={(start) => setNoticeField({ start })} />
                  </Field>
                  <Field label="Fin du préavis" htmlFor="edit-notice-end" optional>
                    <DateInput id="edit-notice-end" value={notice.end} onValueChange={(end) => setNoticeField({ end })} />
                  </Field>
                  <Field label="Date de notification de la rupture" htmlFor="edit-notified" optional hint="Envoi de la lettre de licenciement, par exemple.">
                    <DateInput id="edit-notified" value={notice.notifiedOn} onValueChange={(notifiedOn) => setNoticeField({ notifiedOn })} />
                  </Field>
                  <Field label="Dernier jour travaillé et payé" htmlFor="edit-last-paid" optional hint="Vide : la date de fin du contrat.">
                    <DateInput id="edit-last-paid" value={notice.lastPaidDay} onValueChange={(lastPaidDay) => setNoticeField({ lastPaidDay })} />
                  </Field>
                </>
              ) : null}
              <BenefitsFields form={benefits} set={(patch) => setBenefits((b) => ({ ...b, ...patch }))} />
              {contract.kind === 'corporate_officer' ? (
                <div className="flex items-center gap-2 self-end pb-2">
                  <Checkbox id="edit-death-cover" checked={deathCover} onCheckedChange={(c) => setDeathCover(c === true)} />
                  <Label htmlFor="edit-death-cover" className="font-normal">
                    Prévoyance décès des cadres payée par la société (1,50 % de la tranche 1, facultative pour un mandataire)
                  </Label>
                </div>
              ) : (
                <div className="flex items-center gap-2 self-end pb-2">
                  <Checkbox id="edit-executive" checked={executive} onCheckedChange={(c) => setExecutive(c === true)} />
                  <Label htmlFor="edit-executive" className="font-normal">
                    Cadre
                  </Label>
                </div>
              )}
            </>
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

export function EmployeesCard({ companyId, canWrite, version, onChange }: { companyId: string; canWrite: boolean; version: number; onChange: () => void }) {
  const url = `/api/companies/${encodeURIComponent(companyId)}/payroll/employees`
  const { data, error, loading, reload } = useJson<{ employees: EmployeeView[]; notices?: PayrollNotice[] }>(`${url}?v=${version}`, LOAD_ERROR)
  const [form, setForm] = React.useState<IdentityForm>(EMPTY_IDENTITY)
  const [kind, setKind] = React.useState<ContractKind>('permanent')
  const officer = kind === 'corporate_officer'
  const [executive, setExecutive] = React.useState(false)
  const [deathCover, setDeathCover] = React.useState(false)
  const [startDate, setStartDate] = React.useState('')
  const [endDate, setEndDate] = React.useState('')
  const [gross, setGross] = React.useState<number | null>(null)
  const [share, setShare] = React.useState('100')
  const [withholding, setWithholding] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [editing, setEditing] = React.useState<EmployeeView | null>(null)
  const set = (patch: Partial<IdentityForm>) => setForm((f) => ({ ...f, ...patch }))

  const add = async () => {
    const withholdingRateBp = withholding.trim() === '' ? null : parseRateBp(withholding)
    if (withholding.trim() !== '' && withholdingRateBp === null) return void toast.error('Le taux de prélèvement à la source est un pourcentage, deux décimales au plus.')
    const sharePercent = Number(share.replace(',', '.'))
    if (!(sharePercent > 0 && sharePercent <= 100)) return void toast.error('Le temps de travail est un pourcentage du temps plein, entre 1 et 100.')
    setSaving(true)
    try {
      const contract = { kind, executive: officer || executive, officerDeathCover: officer && deathCover, startDate, endDate: kind === 'fixed_term' && endDate ? endDate : null, monthlyGrossCents: gross ?? 0, workingTimeShare: officer ? 1 : sharePercent / 100, withholdingRateBp }
      const created = await sendJson<{ warnings?: string[] }>(url, 'POST', { ...identityBody(form), contract }, SAVE_ERROR)
      toast.success(`${form.firstName} ${form.lastName} ajouté`)
      for (const warning of created?.warnings ?? []) toast.warning(warning, { duration: 15_000 })
      setForm(EMPTY_IDENTITY)
      setGross(null)
      reload()
      onChange()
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
        <CardDescription>Chaque salarié, son identité pour la DSN et le contrat dont ses bulletins sont calculés.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data?.notices?.map((n) => (
          <Alert key={n.id} role="note" className="border-warning/30 bg-warning/10">
            <AlertDescription>{n.message}</AlertDescription>
          </Alert>
        ))}
        {error ? (
          <EmptyState title="Les salariés ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
        ) : !data || loading ? (
          <Skeleton aria-busy className="h-24 w-full" />
        ) : data.employees.length === 0 ? (
          <EmptyState title="Aucun salarié" description="Ajoutez un salarié et son contrat, ou importez la DSN d’un mois passé." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Salarié</TableHead>
                <TableHead>Contrat</TableHead>
                <TableHead>Du</TableHead>
                <TableHead>Au</TableHead>
                <TableHead>Convention collective</TableHead>
                <TableHead className="text-right">Brut mensuel</TableHead>
                {canWrite ? <TableHead className="sr-only">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.employees.map((e) => {
                const c = e.contracts[0]
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      {e.firstName} {e.lastName}
                      {e.nir ? null : <span className="text-warning ml-2 text-xs">NIR manquant</span>}
                      {e.healthCoverWaiver ? (
                        <span className={`ml-2 text-xs ${e.healthCoverWaiverCheck?.allowed === false ? 'text-warning' : 'text-muted-foreground'}`}>
                          {e.healthCoverWaiverCheck?.allowed === false ? `Dispense de mutuelle non admise (CSS, art. ${e.healthCoverWaiverCheck.rule})` : 'Dispensé de mutuelle'}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>{c ? `${KIND_LABEL[c.kind]}${c.executive && c.kind !== 'corporate_officer' ? ', cadre' : ''}${c.workingTimeShare < 1 ? `, ${Math.round(c.workingTimeShare * 100)} %` : ''}` : 'Aucun'}</TableCell>
                    <TableCell>{c ? <DateDisplay value={c.startDate} /> : null}</TableCell>
                    <TableCell>{c?.endDate ? <DateDisplay value={c.endDate} /> : null}</TableCell>
                    <TableCell>{c && c.kind !== 'corporate_officer' ? c.idcc ? <AgreementLink idcc={c.idcc} classification={classificationLabel(c.idcc, classificationOf(c))} /> : <span className="text-muted-foreground">Celle de la société</span> : null}</TableCell>
                    <TableCell className="text-right">{c ? <Amount value={euros(c.monthlyGrossCents)} /> : null}</TableCell>
                    {canWrite ? (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => setEditing(e)} aria-label={`Modifier ${e.firstName} ${e.lastName}`}>
                          <Pencil aria-hidden />
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {canWrite ? (
          <div className="grid gap-3 border-t pt-4 sm:grid-cols-3">
            <IdentityFields form={form} set={set} prefix="pay" />
            <Field label="Contrat" htmlFor="pay-kind">
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger id="pay-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="permanent">CDI</SelectItem>
                  <SelectItem value="fixed_term">CDD</SelectItem>
                  <SelectItem value="corporate_officer">Mandat social (président de SAS, SASU, dirigeant de SA)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label={officer ? 'Début du mandat' : 'Date d’embauche'} htmlFor="pay-start">
              <DateInput id="pay-start" value={startDate} onValueChange={setStartDate} />
            </Field>
            {kind === 'fixed_term' ? (
              <Field label="Date de fin" htmlFor="pay-end">
                <DateInput id="pay-end" value={endDate} onValueChange={setEndDate} />
              </Field>
            ) : null}
            <Field label={officer ? 'Rémunération brute mensuelle du mandat' : 'Salaire brut mensuel'} htmlFor="pay-gross" hint={officer ? 'Celle que fixe la décision des associés ou de l’associé unique.' : undefined}>
              <AmountInput id="pay-gross" value={gross} onValueChange={setGross} />
            </Field>
            {officer ? null : (
              <Field label="Temps de travail (%)" htmlFor="pay-share" hint="100 pour un temps plein.">
                <Input id="pay-share" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
              </Field>
            )}
            <Field label="Taux de prélèvement à la source" htmlFor="pay-pas" optional hint="Le taux transmis par l’administration, en pourcentage. Vide : taux neutre.">
              <Input id="pay-pas" inputMode="decimal" value={withholding} onChange={(e) => setWithholding(e.target.value)} />
            </Field>
            {officer ? (
              <div className="space-y-2 sm:col-span-3">
                <p className="text-muted-foreground text-sm">Assimilé salarié et cadre (CSS, art. L311-3)&nbsp;: ni assurance chômage, ni réduction générale, ni heures ou congés payés.</p>
                <div className="flex items-center gap-2">
                  <Checkbox id="pay-death-cover" checked={deathCover} onCheckedChange={(c) => setDeathCover(c === true)} />
                  <Label htmlFor="pay-death-cover" className="font-normal">
                    Prévoyance décès des cadres payée par la société (1,50 % de la tranche 1, facultative pour un mandataire)
                  </Label>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 sm:col-span-3">
                <Checkbox id="pay-executive" checked={executive} onCheckedChange={(c) => setExecutive(c === true)} />
                <Label htmlFor="pay-executive" className="font-normal">
                  Cadre (APEC, prévoyance des cadres)
                </Label>
              </div>
            )}
            <div className="sm:col-span-3">
              <Button variant="outline" onClick={() => void add()} loading={saving}>
                <UserPlus aria-hidden />
                {officer ? 'Ajouter le mandataire' : 'Ajouter le salarié'}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
      {editing ? (
        <EditEmployeeDialog
          url={url}
          employee={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
            onChange()
          }}
        />
      ) : null}
    </Card>
  )
}
