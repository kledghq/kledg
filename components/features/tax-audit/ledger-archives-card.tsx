'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Archive, Download, FileText, ShieldCheck } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { DateDisplay, useConfirm } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import { responseError } from '@/hooks/use-cursor-list'
import type { ArchivablePeriod, LedgerArchivesView, LedgerArchiveVerification } from '@/lib/accounting/integrity/ledger-archive.service'
import type { CashRegisterStatus } from '@/lib/accounting/integrity/cash-register'
import { formatEuros, formatLawDay, lawToday } from '@/lib/utils/law-format'
import { archiveLegalBasis } from '@/lib/accounting/integrity/archive-basis'

const LOAD_ERROR = 'Les archives ne se sont pas chargées. Réessayez dans un instant.'
const ARCHIVE_ERROR = 'L’archivage a échoué. Réessayez dans un instant.'
const VERIFY_ERROR = 'La vérification a échoué. Réessayez dans un instant.'

const day = (iso: string) => iso.split('-').reverse().join('/')
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`

const cite = (sources: ReadonlyArray<{ label: string }>) => sources.map((source) => source.label).join(' ; ')

/**
 * The obligation of the company's own cash system (CGI art. 286, I, 3° bis;
 * CIBS art. L216-40 from 2027), from @kledg/law (cash-register.ts): stated
 * as conditional, since Kledg does not know whether the company records
 * sales to customers without an invoice. Exempt or not, the proof accepted
 * and how it changes on 1 January, what the attestation of its cash-system
 * publisher must hold, the fine of CGI art. 1770 duodecies. Kledg is not a
 * cash system and gives no attestation nor certificate.
 */
function CashRegisterObligation({ status }: { status: CashRegisterStatus }) {
  const notCashSystem = (
    <p data-testid="not-a-cash-system">
      Kledg est un logiciel de comptabilité, pas un système de caisse&nbsp;: il ne délivre ni attestation ni certificat pour votre caisse. Demandez-les à l’éditeur de votre logiciel ou système de caisse.
    </p>
  )
  if (!status.applicable) {
    return (
      <Alert data-testid="cash-register-obligation">
        <FileText aria-hidden />
        <AlertTitle>Votre système de caisse</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>Kledg ne connaît pas la règle des systèmes de caisse en vigueur au {formatLawDay(status.asOf)}&nbsp;: vérifiez l’obligation avec votre conseil.</p>
          {notCashSystem}
        </AlertDescription>
      </Alert>
    )
  }
  const attestation = status.proof.publisherAttestationAccepted
  const check = status.attestationCheck
  return (
    <Alert>
      <FileText aria-hidden />
      <AlertTitle>Votre système de caisse</AlertTitle>
      <AlertDescription className="space-y-2">
        <p data-testid="cash-register-obligation">
          {status.exempt
            ? `Au ${formatLawDay(status.asOf)}, la société relève de la franchise en base : elle est dispensée de l’obligation des systèmes de caisse (${cite(status.sources)}).`
            : `Si la société enregistre des ventes à des clients particuliers sans facture dans une caisse ou un logiciel d’encaissement, ce système doit remplir les conditions d’${status.conditions.map((c) => c.label.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' et $1')} des données. Au ${formatLawDay(status.asOf)}, elle le prouve par ${attestation ? 'l’attestation individuelle de l’éditeur de son système de caisse ou le certificat d’un organisme accrédité' : 'le certificat d’un organisme accrédité'} (${cite(status.sources)}).`}
          {status.upcoming
            ? ` À partir du ${formatLawDay(status.upcoming.asOf)}, ${status.upcoming.exempt ? 'la société en sera dispensée' : status.exempt ? 'la dispense ne vaudra plus' : 'la règle change'}${status.upcoming.publisherAttestationAccepted ? '' : ' et seul le certificat d’un organisme accrédité prouvera la conformité, l’attestation de l’éditeur ne suffisant plus'} (${cite(status.upcoming.sources)}).`
            : null}
        </p>
        {status.fine ? (
          <p data-testid="cash-register-fine">
            Sans {attestation ? 'attestation ni certificat' : 'certificat'}, l’amende est de {formatEuros(status.fine.perSoftwareCents)} par logiciel ou système de caisse, avec {status.fine.complyWithinDays} jours pour se mettre en conformité{status.fine.newFineIfNotComplied ? ', puis une nouvelle amende' : ''} ({cite(status.fine.sources)}).
          </p>
        ) : null}
        {check && !status.exempt ? (
          <div className="space-y-1" data-testid="attestation-check">
            <p className="font-medium">Vérifier l’attestation de votre éditeur de caisse ({check.source.label})</p>
            <p>Volet 1, rempli et signé par l’éditeur ({check.publisherSignedBy.toLowerCase()})&nbsp;: {check.publisherFields.map((f) => (f.optional ? `${f.label} (facultatif)` : f.label)).join(' ; ')}.</p>
            <p>
              Volet 2, à remplir et signer par la société ({check.companySignedBy.toLowerCase()})&nbsp;: {check.companyFields.map((f) => f.label).join(' ; ')}.
              {check.validOnlyWithPart2 ? ' L’attestation ne vaut qu’avec le volet 2 rempli et signé.' : ''}
            </p>
            <p>
              Une fausse attestation, ou son usage, est punie de {check.falseAttestationPenalty.prisonYears} ans d’emprisonnement et de {formatEuros(check.falseAttestationPenalty.fineCents)} d’amende ({check.falseAttestationPenalty.source.label}).
            </p>
          </div>
        ) : null}
        {notCashSystem}
      </AlertDescription>
    </Alert>
  )
}

/**
 * Archives of Kledg's own books by closed period (archive-basis.ts,
 * docs/conformite.md): the archives made, the closed periods left to
 * archive, the check of an archive; then, apart, the obligation of the
 * company's own cash system, for which Kledg gives no attestation.
 */
export function LedgerArchivesCard({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canArchive = can({ closing: ['execute'] })
  const canExport = can({ reports: ['export'] })
  const base = `/api/companies/${encodeURIComponent(companyId)}/ledger-archives`
  const { data, error, loading, reload } = useJson<LedgerArchivesView>(base, LOAD_ERROR)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [checks, setChecks] = React.useState<Record<string, LedgerArchiveVerification>>({})
  const { confirm, dialog } = useConfirm()

  const archive = async (period: ArchivablePeriod) => {
    const ok = await confirm({
      title: 'Archiver la période close ?',
      description: `Les écritures validées du ${day(period.periodStart)} au ${day(period.periodEnd)} (exercice ${period.fiscalYear}) seront figées dans une archive qui ne se modifie ni ne se supprime.`,
      confirmLabel: 'Archiver',
    })
    if (!ok) return
    setBusy(period.fiscalYearId)
    try {
      await sendJson(base, 'POST', { fiscalYearId: period.fiscalYearId }, ARCHIVE_ERROR)
      toast.success('Période archivée.')
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const verify = async (id: string) => {
    setBusy(id)
    try {
      const response = await fetch(`${base}/${encodeURIComponent(id)}/verify`)
      if (!response.ok) throw new Error(await responseError(response, VERIFY_ERROR))
      const result = (await response.json()) as LedgerArchiveVerification
      setChecks((c) => ({ ...c, [id]: result }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card data-testid="ledger-archives">
      {dialog}
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Archive aria-hidden className="size-5" />
          Archives du grand livre
        </CardTitle>
        <CardDescription>
          Chaque période close s’archive une fois&nbsp;: FEC de la période, notice en français et manifeste, avec leur empreinte ({cite(archiveLegalBasis(lawToday()))}).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {error ? (
          <p className="text-destructive">{error}</p>
        ) : !data || loading ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            {data.archivable.length > 0 ? (
              <ul className="space-y-2">
                {data.archivable.map((period) => (
                  <li key={period.fiscalYearId} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Exercice {period.fiscalYear}&nbsp;: période close du {day(period.periodStart)} au {day(period.periodEnd)}, pas encore archivée.
                    </span>
                    {canArchive ? (
                      <Button size="sm" onClick={() => archive(period)} disabled={busy === period.fiscalYearId}>
                        Archiver la période
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Aucune période close ne reste à archiver. Clôturez une période (Clôture des périodes) pour pouvoir l’archiver.</p>
            )}
            {data.archives.length > 0 ? (
              <ul className="divide-y rounded-md border">
                {data.archives.map((a) => {
                  const check = checks[a.id]
                  return (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div className="space-y-1">
                        <p className="font-medium">
                          Exercice {a.fiscalYear}, du {day(a.periodStart)} au {day(a.periodEnd)}
                          {a.reason === 'closing' ? ' (clôture de l’exercice)' : ''}
                        </p>
                        <p className="text-muted-foreground">
                          {plural(a.entryCount, 'écriture', 'écritures')}, archivée le <DateDisplay value={a.createdAt} />, conservée jusqu’au {day(a.keepUntil)}. SHA-256&nbsp;: <span className="font-mono break-all">{a.sha256}</span>
                        </p>
                        {check ? (
                          <p data-testid={`archive-check-${a.id}`} className={check.ok ? 'text-success' : 'text-destructive'}>
                            {check.ok
                              ? 'Archive intacte, conforme aux écritures et aux scellements.'
                              : [
                                  check.fileIntact ? null : 'Le fichier ne correspond plus à son empreinte.',
                                  check.entriesMatch ? null : 'Les écritures de la période ne correspondent plus à l’archive.',
                                  ...check.ledgerProblems,
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => verify(a.id)} disabled={busy === a.id}>
                          <ShieldCheck aria-hidden />
                          Vérifier
                        </Button>
                        {canExport ? (
                          <Button size="sm" variant="outline" asChild>
                            <a href={`${base}/${encodeURIComponent(a.id)}`} download>
                              <Download aria-hidden />
                              Télécharger
                            </a>
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </>
        )}

        {data ? <CashRegisterObligation status={data.cashRegister} /> : null}
      </CardContent>
    </Card>
  )
}
