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
import { PUBLISHER_TODO, type CashRegisterStatus } from '@/lib/accounting/integrity/cash-register'
import { formatEuros, formatLawDay } from '@/lib/utils/law-format'
import { DRAFT_BANNER } from '@/lib/accounting/integrity/attestation-draft'

const LOAD_ERROR = 'Les archives ne se sont pas chargées. Réessayez dans un instant.'
const ARCHIVE_ERROR = 'L’archivage a échoué. Réessayez dans un instant.'
const VERIFY_ERROR = 'La vérification a échoué. Réessayez dans un instant.'

const day = (iso: string) => iso.split('-').reverse().join('/')
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`

const cite = (sources: ReadonlyArray<{ label: string }>) => sources.map((source) => source.label).join(' ; ')

/**
 * The obligation of CGI art. 286, I, 3° bis for the company today, from
 * @kledg/law (cash-register.ts): exempt or not, the four conditions with
 * what Kledg does, the proof accepted and how it changes on 1 January, the
 * fine of CGI art. 1770 duodecies, the draft attestation and what stays for
 * the publisher.
 */
function CashRegisterObligation({ status, base }: { status: CashRegisterStatus; base: string }) {
  if (!status.applicable) {
    return (
      <Alert data-testid="cash-register-obligation">
        <FileText aria-hidden />
        <AlertDescription>
          <p>Kledg ne connaît pas la règle des logiciels d’encaissement en vigueur au {formatLawDay(status.asOf)}&nbsp;: vérifiez l’obligation avec votre conseil.</p>
        </AlertDescription>
      </Alert>
    )
  }
  const attestation = status.proof.publisherAttestationAccepted
  return (
    <>
      <p data-testid="cash-register-obligation">
        {status.exempt
          ? `Au ${formatLawDay(status.asOf)}, la société relève de la franchise en base : elle est dispensée de cette obligation (${cite(status.sources)}).`
          : `Au ${formatLawDay(status.asOf)}, une société qui enregistre dans Kledg des ventes à des particuliers sans facture doit utiliser un logiciel qui remplit les quatre conditions et le prouver par ${attestation ? 'un certificat d’un organisme accrédité ou une attestation de l’éditeur' : 'un certificat d’un organisme accrédité'} (${cite(status.sources)}).`}
        {status.upcoming
          ? ` À partir du ${formatLawDay(status.upcoming.asOf)}, ${status.upcoming.exempt ? 'la société en sera dispensée' : status.exempt ? 'la dispense ne vaudra plus' : 'la règle change'}${status.upcoming.publisherAttestationAccepted ? '' : ' et seul le certificat d’un organisme accrédité prouvera la conformité, l’attestation de l’éditeur ne suffisant plus'} (${cite(status.upcoming.sources)}).`
          : null}
      </p>
      <div className="space-y-1">
        <p className="font-medium">Les quatre conditions et ce que fait Kledg</p>
        <ul className="list-disc space-y-1 pl-5">
          {status.conditions.map((c) => (
            <li key={c.id}>
              <span className="font-medium">{c.label}</span>&nbsp;: {c.kledg}
            </li>
          ))}
        </ul>
      </div>

      <Alert>
        <FileText aria-hidden />
        <AlertTitle>Attestation de l’éditeur&nbsp;: projet seulement</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>
            {attestation
              ? 'La conformité se prouve par un certificat d’un organisme accrédité ou par une attestation individuelle de l’éditeur, signée par son représentant légal (volet 1) puis par la société (volet 2). Kledg n’en a pas encore : le projet ci-dessous est à compléter.'
              : 'La conformité se prouve par un certificat d’un organisme accrédité : l’attestation de l’éditeur n’est plus acceptée. Kledg n’a pas de certificat ; le projet ci-dessous ne vaut pas preuve.'}{' '}
            {DRAFT_BANNER}
          </p>
          {status.fine ? (
            <p data-testid="attestation-fine">
              Sans {attestation ? 'certificat ni attestation' : 'certificat'}, l’amende est de {formatEuros(status.fine.perSoftwareCents)} par logiciel, avec {status.fine.complyWithinDays} jours pour se mettre en conformité{status.fine.newFineIfNotComplied ? ', puis une nouvelle amende' : ''} ({cite(status.fine.sources)}).
            </p>
          ) : null}
          <p className="font-medium">Ce qui reste à l’éditeur</p>
          <ul className="list-disc space-y-1 pl-5">
            {PUBLISHER_TODO.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <Button size="sm" variant="outline" asChild>
            <a href={`${base}/attestation`} download>
              <Download aria-hidden />
              Télécharger le projet d’attestation
            </a>
          </Button>
        </AlertDescription>
      </Alert>
    </>
  )
}

/**
 * Archives of the ledger by closed period (CGI art. 286, I, 3° bis,
 * docs/conformite.md): the archives made, the closed periods left to
 * archive, the check of an archive, the four conditions with what Kledg
 * does, and the draft of the publisher's attestation with what stays for
 * the publisher. Kledg never signs nor sends the attestation.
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
          Chaque période close s’archive une fois&nbsp;: FEC de la période, notice en français et manifeste, avec leur empreinte (CGI, art. 286, I, 3° bis&nbsp;; BOI-TVA-DECLA-30-10-30, § 220 à 260). L’obligation vise la société qui enregistre dans Kledg des ventes à des particuliers sans facture.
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

        {data ? <CashRegisterObligation status={data.cashRegister} base={base} /> : null}
      </CardContent>
    </Card>
  )
}
