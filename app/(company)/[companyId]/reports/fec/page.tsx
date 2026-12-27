'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import Link from 'next/link'
import { CheckCircle2, AlertTriangle, Download, FileText } from 'lucide-react'
import { logger } from '@/lib/logger'

import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { NoCompanySelected } from '@/components/features/companies/no-company-selected'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { PageHeader } from '@/components/shared'
import { docsUrl } from '@/lib/docs-links'
import { plural } from '@/lib/utils/plural'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { date, textInForce } from '@kledg/law/valeurs'
import { fecEcritures, fecFileNameOf, type FecEntry } from '@/lib/fec/law'
import { lawToday } from '@/lib/utils/law-format'
import type { FecNumbering } from '@/lib/fec/validator'

/** An example of the name of the FEC (LPF art. A47 A-1, IX), through @kledg/law: a SIREN and the last 31 December. */
const FEC_NAME_EXAMPLE = (() => {
  const closing = `${Number(lawToday().slice(0, 4)) - 1}-12-31`
  return textInForce(Lpf_a47_a_1, closing) ? fecFileNameOf('123456789', Lpf_a47_a_1.nomDuFichier({ dateAppreciationIn: date(closing) })) : 'aucune règle de nom connue à cette date'
})()

/**
 * Which entries the FEC holds and in what order (LPF art. A47 A-1, VII 1° and
 * 3°), in words: read from Lpf_a47_a_1.ecritures on small probe files, today.
 */
const FEC_ORDER_TEXT = (() => {
  const asOf = lawToday()
  if (!textInForce(Lpf_a47_a_1, asOf)) return 'écritures validées (ordre des écritures non disponible dans @kledg/law à cette date)'
  const order = (entries: FecEntry[]) => Lpf_a47_a_1.ecritures({ dateAppreciationIn: date(asOf), ecrituresIn: fecEcritures(entries) })
  const byValidation = order([{ number: 1, validatedOn: '2025-02-01' }, { number: 2, validatedOn: '2025-01-01' }])
  const openingsFirst = order([{ number: 1, validatedOn: '2025-01-01' }, { number: 2, validatedOn: '2025-01-01', opening: true }])
  const withoutCentralisation = order([{ number: 1, validatedOn: '2025-01-01', centralisation: true }])
  const withoutClosing = order([{ number: 1, validatedOn: '2025-01-01', incomeExpenseClosing: true }])
  const parts = [
    `écritures validées${byValidation.horsOrdreDeValidation.length > 0 ? ' dans l’ordre de validation' : ''}`,
    openingsFirst.reprisesMalNumerotees.length > 0 ? 'à-nouveaux en tête' : null,
    withoutCentralisation.exclues.length > 0 && withoutClosing.exclues.length > 0 ? 'sans écritures de centralisation ni de solde des comptes de charges et de produits' : null,
  ]
  return parts.filter(Boolean).join(', ')
})()

interface FecIssue {
  line: number | null
  message: string
}

interface FecReport {
  fileName: string
  entries: number
  lines: number
  valid: boolean
  errors: FecIssue[]
  warnings: FecIssue[]
  stats?: { numbering: FecNumbering }
}

/** How the entry numbers of the file read (lib/fec/validator.ts). */
const NUMBERING_LABELS: Record<FecNumbering, string> = {
  global: 'numérotation unique pour tous les journaux',
  journal: 'numérotation propre à chaque journal',
  ambiguous: 'numérotation ambiguë (unique ou par journal, le fichier ne permet pas de trancher)',
  unchecked: 'numérotation non vérifiable',
}

/** File name sent by the server (SirenFECAAAAMMJJ.txt). */
function fileNameOf(response: Response): string | null {
  const header = response.headers.get('Content-Disposition') ?? ''
  const encoded = /filename\*=UTF-8''([^;]+)/.exec(header)?.[1]
  if (encoded) return decodeURIComponent(encoded)
  return /filename="([^"]+)"/.exec(header)?.[1] ?? null
}

export default function FECExportPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  const [selectedFiscalYearId, setSelectedFiscalYearId] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [report, setReport] = useState<FecReport | null>(null)

  const handleExport = async () => {
    if (!companyId || !selectedFiscalYearId) {
      toast.error("Choisissez l'exercice à exporter")
      return
    }

    setLoading(true)
    setReport(null)
    try {
      const query = new URLSearchParams({ companyId, fiscalYearId: selectedFiscalYearId })
      const response = await fetch(`/api/fec?${query.toString()}`)
      if (!response.ok) {
        const error = await response.json()
        toast.error(error.error || "Le FEC n'a pas été exporté. Réessayez.")
        return
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileNameOf(response) ?? 'FEC.txt'
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      toast.success('FEC exporté')

      // Compliance check of the same file (art. A47 A-1 du LPF)
      const check = await fetch(`/api/fec?${query.toString()}&report=1`)
      if (check.ok) setReport(await check.json())
    } catch (error) {
      logger.error('Error exporting FEC:', error)
      toast.error("Le FEC n'a pas été exporté. Vérifiez votre connexion et réessayez.")
    } finally {
      setLoading(false)
    }
  }

  if (!companyId) {
    return (
      <NoCompanySelected
        description="Veuillez sélectionner une société pour exporter le FEC"
      />
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="FEC"
        description="Le fichier des écritures comptables à remettre à l'administration fiscale en cas de contrôle."
        docsHref={docsUrl('fec')}
      />
      <Card>
        <CardHeader>
          <CardTitle>Exporter un exercice</CardTitle>
          <CardDescription>
            Un FEC par exercice, au format de l&apos;article A47 A-1 du livre des procédures fiscales&nbsp;: {FEC_ORDER_TEXT}, fichier nommé du SIREN, de FEC et de la date de clôture
            ({FEC_NAME_EXAMPLE} par exemple). Kledg contrôle le fichier
            à l&apos;export&nbsp;; avant de le remettre, vous pouvez aussi le tester avec Test Compta Demat de la DGFiP.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <FiscalYearSelector
            companyId={companyId}
            value={selectedFiscalYearId}
            onValueChange={setSelectedFiscalYearId}
            showLabel={true}
          />

          <Button onClick={handleExport} loading={loading} disabled={!selectedFiscalYearId}>
            <Download aria-hidden />
            Exporter le FEC
          </Button>

          {report && (
            <Alert variant={report.valid ? 'default' : 'destructive'}>
              {report.valid ? <CheckCircle2 aria-hidden /> : <AlertTriangle aria-hidden />}
              <AlertTitle>
                {report.valid ? 'Aucune anomalie détectée par Kledg' : `${plural(report.errors.length, 'anomalie')} dans le fichier`}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {report.fileName} : {plural(report.entries, 'écriture')}, {plural(report.lines, 'ligne')}
                  {report.stats ? `, ${NUMBERING_LABELS[report.stats.numbering]}` : ''}.
                </p>
                {[...report.errors, ...report.warnings].length > 0 && (
                  <ul className="mt-2 list-disc pl-5 space-y-1">
                    {[...report.errors, ...report.warnings].slice(0, 20).map((issue, i) => (
                      <li key={i}>
                        {issue.line ? `Ligne ${issue.line}\u00a0: ` : ''}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Documentation des traitements</CardTitle>
          <CardDescription>
            À remettre avec le FEC lors d&apos;un contrôle&nbsp;: la description des procédures comptables et des traitements informatisés de Kledg (journaux, numérotation, validation, verrouillage, production du FEC), que le contrôle d&apos;une comptabilité
            informatisée couvre (LPF, art. L13, IV). Établie à partir des réglages et des données de la société, datée du jour.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href={`/api/accounting-procedures/export?${new URLSearchParams({ companyId, format: 'pdf' })}`} download>
              <FileText aria-hidden />
              Télécharger en PDF
            </a>
          </Button>
          <Button variant="ghost" asChild>
            <a href={`/api/accounting-procedures/export?${new URLSearchParams({ companyId, format: 'md' })}`} download>
              Télécharger en Markdown
            </a>
          </Button>
          <Button variant="ghost" asChild>
            <Link href={`/${companyId}/controle-fiscal`}>Contrôle fiscal et conservation</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
