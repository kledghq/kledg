'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { FileDown, FileUp } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { FileInput } from '@/components/ui/file-input'
import { Label } from '@/components/ui/label'
import { DateDisplay, Field } from '@/components/shared'
import { sendJson } from '@/components/features/year-end/shared'
import { downloadFile } from '@/components/features/reports/download-file'
import type { DsnImportResult } from '@/lib/payroll/dsn/dsn.service'
import type { PayMonthView } from '@/lib/payroll/pay-period.service'
import { monthLabel } from './payroll-format'

const dsnUrl = (companyId: string) => `/api/companies/${encodeURIComponent(companyId)}/payroll/dsn`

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

/**
 * Exports the DSN mensuelle of a month computed in Kledg. A real file (not a test one) lets the month close; the
 * month remembers when, until it is computed again. Exported again after a real one, the file replaces it (annule et
 * remplace intégral), until the day before the due date.
 */
export function DsnExportCard({ companyId, month, onExported }: { companyId: string; month: PayMonthView; onExported: () => void }) {
  const [test, setTest] = React.useState(false)
  const [exporting, setExporting] = React.useState(false)
  const [warnings, setWarnings] = React.useState<string[]>([])
  const label = monthLabel(month.month)
  const exportable = month.status !== 'none' && month.source !== 'dsn'

  const exportFile = async () => {
    setExporting(true)
    try {
      const headers = await downloadFile(`${dsnUrl(companyId)}?month=${month.month}&test=${test}`, `DSN_${month.month}.dsn`)
      setWarnings(dsnWarnings(headers.get('X-Dsn-Warnings')))
      toast.success(test ? `DSN de test de ${label} exportée` : `DSN de ${label} exportée`)
      onExported()
    } catch (e) {
      setWarnings([])
      toast.error((e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>DSN de {label}</h2>
        </CardTitle>
        <CardDescription>
          {month.source === 'dsn'
            ? 'Mois repris d’une DSN déjà déposée avec l’ancien logiciel : rien à exporter.'
            : month.status === 'none'
              ? 'Calculez d’abord les bulletins du mois : la DSN reprend leurs montants.'
              : month.dsnExportedAt
                ? (
                    <>
                      Exportée le <DateDisplay value={month.dsnExportedAt.slice(0, 10)} />. Exportée de nouveau, elle remplace la DSN déposée (annule et remplace intégral), jusqu’à la veille de son échéance.
                    </>
                  )
                : 'Le mois se clôture une fois sa DSN exportée.'}
        </CardDescription>
      </CardHeader>
      {exportable ? (
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void exportFile()} loading={exporting}>
              <FileDown aria-hidden />
              Exporter la DSN de {label}
            </Button>
            <div className="flex items-center gap-2">
              <Checkbox id="pay-dsn-test" checked={test} onCheckedChange={(c) => setTest(c === true)} />
              <Label htmlFor="pay-dsn-test" className="font-normal">
                Fichier de test (ne permet pas de clôturer le mois)
              </Label>
            </div>
          </div>
          {warnings.length ? (
            <div role="status" className="space-y-1">
              <p className="text-sm font-medium">À compléter avant le dépôt</p>
              {warnings.map((w) => (
                <p key={w} className="text-warning text-xs">
                  {w}
                </p>
              ))}
            </div>
          ) : null}
          <p className="text-muted-foreground text-xs">Contrôlez le fichier avec DSN-val avant de le déposer sur net-entreprises.fr&nbsp;: Kledg ne le dépose pas et ne paie pas les cotisations.</p>
        </CardContent>
      ) : null}
    </Card>
  )
}

/** Imports the DSN mensuelles filed with the previous software, to carry the year-to-date amounts on. */
export function DsnImportCard({ companyId, onImported }: { companyId: string; onImported: (result: DsnImportResult) => void }) {
  const [file, setFile] = React.useState<File | null>(null)
  const [importing, setImporting] = React.useState(false)
  const [result, setResult] = React.useState<DsnImportResult | null>(null)

  const importFile = async () => {
    if (!file) return void toast.error('Choisissez un fichier DSN.')
    setImporting(true)
    try {
      const content = await readDsnFile(file)
      const imported = await sendJson<DsnImportResult>(dsnUrl(companyId), 'POST', { fileName: file.name, content }, 'La DSN n’a pas été importée. Réessayez dans un instant.')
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
          <h2>Reprendre l’historique</h2>
        </CardTitle>
        <CardDescription>Importez les DSN mensuelles déposées avec l’ancien logiciel, dans l’ordre des mois&nbsp;: Kledg reprend les salariés, les contrats et les cumuls de l’année.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="DSN mensuelle d’un mois passé" htmlFor="pay-dsn-file" hint="Fichier .dsn ou .txt, une DSN par fichier.">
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
      </CardContent>
    </Card>
  )
}
