'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { FileDown, FileUp, Save } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { FileInput } from '@/components/ui/file-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, Field } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import { downloadFile } from '@/components/features/reports/download-file'
import type { DsnImportResult } from '@/lib/payroll/dsn/dsn.service'
import type { PayrollSettingsView } from '@/lib/payroll/payroll-settings.service'
import { LOAD_ERROR, monthLabel } from './payroll-format'
import { Badge } from '@/components/ui/badge'
import { PAYROLL_BETA_NOTICE } from '@/lib/payroll/beta-notice'

const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/** The establishment declared, the DSN contact, the organisms and the headcounts of the five previous years. */
export function PayrollSettingsCard({ companyId }: { companyId: string }) {
  const url = `/api/companies/${encodeURIComponent(companyId)}/payroll/settings`
  const { data, error, loading, reload } = useJson<PayrollSettingsView>(url, LOAD_ERROR)
  const [form, setForm] = React.useState<Record<'establishmentId' | 'contactName' | 'contactEmail' | 'contactPhone' | 'urssafId' | 'pensionId' | 'paymentIban' | 'accidentRiskCode' | 'headcounts', string> | null>(null)
  const [saving, setSaving] = React.useState(false)

  if (error) return <EmptyState bordered title="Les réglages de la paie ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
  if (!data || loading) return <Skeleton aria-busy className="h-32 w-full" />
  const shown = form ?? {
    establishmentId: data.establishmentId ?? '',
    contactName: data.contactName ?? '',
    contactEmail: data.contactEmail ?? '',
    contactPhone: data.contactPhone ?? '',
    urssafId: data.urssafId ?? '',
    pensionId: data.pensionId ?? '',
    paymentIban: data.paymentIban ?? '',
    accidentRiskCode: data.accidentRiskCode ?? '',
    headcounts: data.previousHeadcounts.join(' ; '),
  }
  const set = (patch: Partial<typeof shown>) => setForm({ ...shown, ...patch })

  const save = async () => {
    const headcounts = shown.headcounts
      .split(/[;,\s]+/)
      .filter(Boolean)
      .map(Number)
    if (headcounts.some((n) => !Number.isInteger(n) || n < 0)) return void toast.error('Les effectifs sont des nombres entiers, séparés par des points-virgules.')
    setSaving(true)
    try {
      await sendJson(
        url,
        'PUT',
        {
          establishmentId: orNull(shown.establishmentId),
          contactName: orNull(shown.contactName),
          contactEmail: orNull(shown.contactEmail),
          contactPhone: orNull(shown.contactPhone),
          urssafId: orNull(shown.urssafId),
          pensionId: orNull(shown.pensionId),
          paymentIban: orNull(shown.paymentIban.replace(/\s+/g, '')),
          accidentRiskCode: orNull(shown.accidentRiskCode),
          previousHeadcounts: headcounts,
        },
        'Les réglages de la paie n’ont pas été enregistrés. Réessayez dans un instant.',
      )
      toast.success('Réglages de la paie enregistrés')
      setForm(null)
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
          <h2>Réglages de la paie</h2>
        </CardTitle>
        <CardDescription>L’établissement employeur, le contact de la DSN et les organismes destinataires.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-3">
        <Field label="Établissement employeur" htmlFor="pay-establishment" hint="Par défaut, l’établissement principal.">
          <Select value={shown.establishmentId || 'main'} onValueChange={(v) => set({ establishmentId: v === 'main' ? '' : v })}>
            <SelectTrigger id="pay-establishment" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="main">Établissement principal</SelectItem>
              {data.establishments.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name ?? 'Établissement'} ({e.siret})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Contact DSN" htmlFor="pay-contact-name">
          <Input id="pay-contact-name" value={shown.contactName} onChange={(e) => set({ contactName: e.target.value })} />
        </Field>
        <Field label="E-mail du contact" htmlFor="pay-contact-email">
          <Input id="pay-contact-email" type="email" value={shown.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
        </Field>
        <Field label="Téléphone du contact" htmlFor="pay-contact-phone">
          <Input id="pay-contact-phone" type="tel" value={shown.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
        </Field>
        <Field label="SIRET de l’URSSAF" htmlFor="pay-urssaf" hint="L’URSSAF de l’établissement, sur ses avis.">
          <Input id="pay-urssaf" inputMode="numeric" value={shown.urssafId} onChange={(e) => set({ urssafId: e.target.value })} />
        </Field>
        <Field label="SIRET du groupe de retraite complémentaire" htmlFor="pay-pension" hint="Le groupe de protection sociale AGIRC-ARRCO de l’entreprise, sur ses appels.">
          <Input id="pay-pension" inputMode="numeric" value={shown.pensionId} onChange={(e) => set({ pensionId: e.target.value })} />
        </Field>
        <Field label="IBAN prélevé" htmlFor="pay-iban" hint="Compte prélevé pour les paiements que la DSN ordonne (URSSAF, retraite, impôt).">
          <Input id="pay-iban" value={shown.paymentIban} onChange={(e) => set({ paymentIban: e.target.value })} />
        </Field>
        <Field label="Code risque accident du travail" htmlFor="pay-risk" hint="Sur la notification du taux AT/MP, 722ZE par exemple.">
          <Input id="pay-risk" value={shown.accidentRiskCode} onChange={(e) => set({ accidentRiskCode: e.target.value })} />
        </Field>
        <Field label="Effectifs des années précédentes" htmlFor="pay-headcounts" className="sm:col-span-3" hint="Effectif annuel moyen, de l’année la plus récente à la plus ancienne, séparés par des points-virgules : il décide du franchissement des seuils (CSS, art. L130-1).">
          <Input id="pay-headcounts" value={shown.headcounts} onChange={(e) => set({ headcounts: e.target.value })} />
        </Field>
        <div className="sm:col-span-3">
          <Button variant="outline" onClick={() => void save()} loading={saving}>
            <Save aria-hidden />
            Enregistrer les réglages
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** Text of a DSN file: UTF-8 when it decodes, ISO-8859-1 (the charset of the norm) otherwise. */
async function readDsnFile(file: File): Promise<string> {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes)
  }
}

/** The warnings of an export, sent as URI-encoded JSON in a header. */
function dsnWarnings(header: string | null): string[] {
  if (!header) return []
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(header))
    return Array.isArray(parsed) ? parsed.filter((w): w is string => typeof w === 'string') : []
  } catch {
    return []
  }
}

/** Imports the DSN of past months and exports the DSN of a computed month. */
export function DsnCard({ companyId, month, onImported }: { companyId: string; month: string; onImported: (result: DsnImportResult) => void }) {
  const url = `/api/companies/${encodeURIComponent(companyId)}/payroll/dsn`
  const [file, setFile] = React.useState<File | null>(null)
  const [importing, setImporting] = React.useState(false)
  const [test, setTest] = React.useState(true)
  const [result, setResult] = React.useState<DsnImportResult | null>(null)
  const [exporting, setExporting] = React.useState(false)
  const [exportWarnings, setExportWarnings] = React.useState<string[]>([])

  const exportFile = async () => {
    setExporting(true)
    try {
      const headers = await downloadFile(`${url}?month=${month}&test=${test}`, `DSN_${month}.dsn`)
      setExportWarnings(dsnWarnings(headers.get('X-Dsn-Warnings')))
      toast.success(`DSN de ${monthLabel(month)} exportée`)
    } catch (e) {
      setExportWarnings([])
      toast.error((e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const importFile = async () => {
    if (!file) return void toast.error('Choisissez un fichier DSN.')
    setImporting(true)
    try {
      const content = await readDsnFile(file)
      const imported = await sendJson<DsnImportResult>(url, 'POST', { fileName: file.name, content }, 'La DSN n’a pas été importée. Réessayez dans un instant.')
      if (imported) {
        setResult(imported)
        toast.success(`DSN de ${monthLabel(imported.month)} importée`)
        onImported(imported)
      }
      setFile(null)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setImporting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>DSN</h2>
        </CardTitle>
        <CardDescription>Importez les DSN mensuelles déposées avec l’ancien logiciel, puis exportez celle des mois calculés dans Kledg.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="DSN mensuelle d’un mois passé" htmlFor="pay-dsn-file" hint="Fichier .dsn ou .txt, une DSN par fichier, dans l’ordre des mois.">
            <FileInput id="pay-dsn-file" accept=".dsn,.txt,.edi,text/plain" fileName={file?.name ?? null} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Button variant="outline" onClick={() => void importFile()} loading={importing} disabled={!file}>
            <FileUp aria-hidden />
            Importer
          </Button>
        </div>
        {result ? (
          <div role="status" className="text-sm">
            <p>
              {monthLabel(result.month)} : {result.payslips} bulletin{result.payslips > 1 ? 's' : ''}, {result.employeesCreated} salarié{result.employeesCreated > 1 ? 's' : ''} ajouté{result.employeesCreated > 1 ? 's' : ''}, {result.contractsCreated} contrat{result.contractsCreated > 1 ? 's' : ''} ajouté{result.contractsCreated > 1 ? 's' : ''}.
            </p>
            {result.warnings.map((w: string) => (
              <p key={w} className="text-warning text-xs">
                {w}
              </p>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <Button variant="outline" onClick={() => void exportFile()} loading={exporting}>
            <FileDown aria-hidden />
            Exporter la DSN de {monthLabel(month)}
          </Button>
          <div className="flex items-center gap-2">
            <Checkbox id="pay-dsn-test" checked={test} onCheckedChange={(c) => setTest(c === true)} />
            <Label htmlFor="pay-dsn-test" className="font-normal">
              Fichier de test
            </Label>
          </div>
          {exportWarnings.length ? (
            <div role="status" className="w-full space-y-1">
              <p className="text-sm font-medium">À compléter avant le dépôt</p>
              {exportWarnings.map((w) => (
                <p key={w} className="text-warning text-xs">
                  {w}
                </p>
              ))}
            </div>
          ) : null}
          <p className="text-muted-foreground w-full text-xs">
            <Badge variant="info" className="mr-2">
              Bêta
            </Badge>
            {PAYROLL_BETA_NOTICE}
          </p>
          <p className="text-muted-foreground w-full text-xs">Contrôlez le fichier avec DSN-val avant de le déposer sur net-entreprises.fr&nbsp;: Kledg ne le dépose pas et ne paie pas les cotisations.</p>
        </div>
      </CardContent>
    </Card>
  )
}
