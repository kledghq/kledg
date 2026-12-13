'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ClipboardCheck, FilePlus2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, EmptyState, Field, PageHeader, StatCard, formatAmount, formatDisplayDate } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { docsUrl } from '@/lib/docs-links'
import type { YearEndInventory } from '@/lib/year-end/get-year-end-inventory.service'
import type { PrepareResult } from '@/lib/year-end/prepare-year-end-entries.service'
import type { AdjustmentStatus } from '@/lib/year-end/inventory'
import { movementText, provisionsPageUrl } from './provisions-page'
import { AdjustmentBadge, euros, sendJson, useJson } from './shared'

interface Row {
  id: string
  kind: 'provision' | 'grant'
  label: string
  account: string
  movement: string
  status: AdjustmentStatus
  entry: { id: string; entryNumber: string } | null
}

/**
 * Year-end work (inventaire de clôture): every provision, impairment and
 * investment grant of the fiscal year with the entry it needs, and one
 * action that prepares the missing ones as drafts. Validating them stays
 * the user's act, on the Écritures page.
 */
export function YearEndPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canPrepare = can({ entries: ['create'] })
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const [preparing, setPreparing] = React.useState(false)
  const [skipped, setSkipped] = React.useState<PrepareResult['skipped']>([])
  // Closing rate typed per currency: euros for one unit (PCG art. 420-5, 420-7)
  const [rates, setRates] = React.useState<Record<string, string>>({})
  const url = fiscalYearId ? `/api/year-end?${new URLSearchParams({ companyId, fiscalYearId })}` : null
  const { data, error, reload } = useJson<YearEndInventory>(url, "L'inventaire de clôture ne s'est pas chargé. Réessayez dans un instant.")

  const rows: Row[] = data
    ? [
        ...data.provisions
          .filter((p) => p.status !== 'not_in_year')
          .map((p) => ({
            id: p.id,
            kind: 'provision' as const,
            label: p.label,
            account: p.accountCode,
            movement: p.status === 'to_assess' ? 'À évaluer' : p.reversalRefused ? 'Reprise interdite' : movementText(p.proposedCents + p.bookedCents),
            status: p.status,
            entry: p.entry,
          })),
        ...data.grants
          .filter((g) => g.status !== 'not_in_year')
          .map((g) => ({
            id: g.id,
            kind: 'grant' as const,
            label: g.label,
            account: g.transferAccountCode,
            movement: `Quote-part ${formatAmount((g.bookedCents + g.proposedCents) / 100)}`,
            status: g.status,
            entry: g.entry,
          })),
      ]
    : []
  // Impairments only to assess: their page; otherwise the risks and charges first.
  const toAssessPage = data && data.provisions.some((p) => p.status === 'to_assess') && data.provisions.every((p) => p.status !== 'to_assess' || p.category !== 'RISK_CHARGE') ? 'impairments' : 'risks'
  const closingRates = Object.fromEntries(Object.entries(rates).flatMap(([currency, rate]) => (rate.trim() ? [[currency, rate.trim()]] : [])))
  const toPrepare =
    rows.filter((r) => r.status === 'to_post' || (r.status === 'to_correct' && r.entry !== null)).length +
    (data?.currencies.filter((c) => c.status === 'to_post' || closingRates[c.currency] !== undefined).length ?? 0)

  const prepare = async () => {
    if (!data) return
    setPreparing(true)
    try {
      const result = await sendJson<PrepareResult>('/api/year-end/entries', 'POST', { companyId, fiscalYearId: data.fiscalYear.id, ...(Object.keys(closingRates).length > 0 ? { closingRates } : {}) }, "Les écritures n'ont pas été préparées. Réessayez dans un instant.")
      const count = result?.created.length ?? 0
      setSkipped(result?.skipped ?? [])
      setRates({})
      toast.success(count === 0 ? 'Rien à préparer' : count === 1 ? '1 écriture préparée en brouillon' : `${count} écritures préparées en brouillon`)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPreparing(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Travaux de clôture"
        description="Les dotations, reprises et quotes-parts de subventions de l'exercice. Kledg les prépare en brouillon, vous les vérifiez et les validez avant de clôturer."
        docsHref={docsUrl('fiscalYear')}
        actions={
          canPrepare && data && !data.fiscalYear.isClosed ? (
            <Button onClick={prepare} loading={preparing} disabled={toPrepare === 0}>
              <FilePlus2 aria-hidden />
              Préparer les écritures
            </Button>
          ) : null
        }
      />
      <FiscalYearSelector id="year-end-fiscal-year" companyId={companyId} value={fiscalYearId} onValueChange={setFiscalYearId} showLabel={false} showPeriod={false} className="w-48" />

      {error ? (
        <EmptyState bordered title="L'inventaire ne s'est pas chargé" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !data ? (
        <div className="space-y-6" aria-busy>
          <div className="grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-lg" />
            ))}
          </div>
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Dotations à comptabiliser" value={<Amount value={euros(data.totals.dotationsCents)} />} hint="Provisions et dépréciations en hausse" />
            <StatCard label="Reprises à comptabiliser" value={<Amount value={euros(data.totals.reprisesCents)} />} hint="Risques réduits ou disparus" />
            <StatCard label="Quotes-parts de subventions" value={<Amount value={euros(data.totals.transfersCents)} />} hint="Du compte 139 au compte 747" />
          </div>
          {data.totals.toAssess > 0 ? (
            <p className="text-sm" role="status">
              {data.totals.toAssess === 1 ? '1 provision ou dépréciation attend' : `${data.totals.toAssess} provisions ou dépréciations attendent`} son montant à la clôture&nbsp;:{' '}
              <Link className="text-link underline-offset-4 hover:underline" href={provisionsPageUrl(companyId, toAssessPage)}>
                évaluez-les
              </Link>
              .
            </p>
          ) : null}
          {skipped.length > 0 ? (
            <ul className="text-sm" role="alert">
              {skipped.map((s) => (
                <li key={`${s.kind}-${s.itemId}`}>
                  <span className="font-medium">{s.label}</span>&nbsp;: {s.reason}
                </li>
              ))}
            </ul>
          ) : null}
          {data.goodwillTests.some((g) => !g.tested) ? (
            <p className="text-sm" role="status">
              Fonds commercial non amorti ({data.goodwillTests.filter((g) => !g.tested).map((g) => g.label).join(', ')})&nbsp;: un test de dépréciation est à réaliser à chaque clôture,
              même sans indice de perte de valeur (PCG art. 214-15). Comparez sa valeur nette comptable à sa valeur actuelle, puis{' '}
              <Link className="text-link underline-offset-4 hover:underline" href={provisionsPageUrl(companyId, 'impairments')}>
                enregistrez le résultat dans Dépréciations
              </Link>
              , même s&apos;il est nul.
            </p>
          ) : null}
          {data.conversionReversals.length > 0 ? (
            <p className="text-sm" role="status">
              Écarts de conversion de l&apos;exercice précédent à contre-passer au {formatDisplayDate(data.fiscalYear.startDate, 'short')}&nbsp;:{' '}
              {data.conversionReversals.map((r, i) => (
                <React.Fragment key={r.entryId}>
                  {i > 0 ? ', ' : null}
                  {r.currency} <EntryLink companyId={companyId} entry={{ id: r.entryId, entryNumber: r.entryNumber }} />
                </React.Fragment>
              ))}
              . Les créances et dettes en devises reviennent ainsi à leur montant d&apos;origine.
            </p>
          ) : null}
          {data.currencies.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Créances, dettes et liquidités en devises</CardTitle>
                <CardDescription>
                  Converties au dernier cours de l&apos;exercice (PCG art. 420-5 et 420-7)&nbsp;: écarts de conversion aux comptes 476 et 477, provision pour pertes de change au
                  compte 1515, écarts sur les liquidités aux comptes 666 et 766. Indiquez le cours de clôture, soit le nombre d&apos;euros pour une unité de la devise, puis préparez
                  les écritures. Seules les écritures portant un montant en devise sont lues.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y rounded-md border" aria-label="Devises à convertir">
                  {data.currencies.map((c) => (
                    <li key={c.currency} className="space-y-2 px-3 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{c.currency}</span>
                        <AdjustmentBadge status={c.status} />
                        {c.conversionEntry ? <EntryLink companyId={companyId} entry={c.conversionEntry} /> : null}
                        {c.resultEntry ? <EntryLink companyId={companyId} entry={c.resultEntry} /> : null}
                      </div>
                      {c.positions.length > 0 ? (
                        <ul className="text-muted-foreground text-sm">
                          {c.positions.map((p) => (
                            <li key={`${p.accountCode}-${p.auxiliaryAccountNumber ?? ''}`}>
                              {POSITION_LABELS[p.kind]} {p.accountCode}
                              {p.auxiliaryAccountNumber ? ` ${p.auxiliaryAccountNumber}` : ''}&nbsp;: {formatAmount(p.foreignCents / 100, { currency: false })} {c.currency}, comptabilisé pour{' '}
                              <Amount value={euros(p.bookedCents)} />
                            </li>
                          ))}
                        </ul>
                      ) : c.status === 'to_post' ? (
                        <p className="text-muted-foreground text-sm">
                          Plus rien dans cette devise&nbsp;: la provision pour pertes de change de <Amount value={euros(c.bookedProvisionCents)} /> est à reprendre.
                        </p>
                      ) : null}
                      {c.warnings.map((w) => (
                        <p key={w} className="text-sm" role="alert">
                          {w}
                        </p>
                      ))}
                      {canPrepare && !data.fiscalYear.isClosed && c.positions.length > 0 ? (
                        <Field label={`Cours de clôture, euros pour 1 ${c.currency}`} htmlFor={`closing-rate-${c.currency}`} className="max-w-xs">
                          <Input
                            id={`closing-rate-${c.currency}`}
                            inputMode="decimal"
                            placeholder="0,925"
                            value={rates[c.currency] ?? ''}
                            onChange={(e) => setRates((previous) => ({ ...previous, [c.currency]: e.target.value }))}
                          />
                        </Field>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
          {rows.length === 0 && data.currencies.length > 0 ? null : rows.length === 0 ? (
            <EmptyState
              bordered
              icon={ClipboardCheck}
              title="Rien à comptabiliser pour cet exercice"
              description="Aucune provision, dépréciation ni subvention ne concerne cet exercice. Enregistrez-les sur leurs pages si la clôture en demande."
              action={
                <>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={provisionsPageUrl(companyId, 'risks')}>Risques et charges</Link>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={provisionsPageUrl(companyId, 'impairments')}>Dépréciations</Link>
                  </Button>
                </>
              }
              secondaryAction={
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/${companyId}/investment-grants`}>Subventions d&apos;investissement</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Écritures d&apos;inventaire {data.fiscalYear.year}</CardTitle>
                <CardDescription>
                  Au journal OD, datées du {formatDisplayDate(data.fiscalYear.endDate, 'short')}. Une écriture modifiée ou contre-passée est relue&nbsp;: Kledg propose ce qui
                  manque encore.
                </CardDescription>
              </CardHeader>
              <CardContent className="@container/list">
                <ul className="divide-y rounded-md border @min-[56rem]/list:hidden" aria-label="Écritures d'inventaire">
                  {rows.map((r) => (
                    <li key={`${r.kind}-${r.id}`} className="space-y-1 px-3 py-3">
                      <p className="text-sm font-medium">{r.label}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <AdjustmentBadge status={r.status} />
                        <span className="text-sm">{r.movement}</span>
                      </div>
                      {r.entry ? <EntryLink companyId={companyId} entry={r.entry} /> : null}
                    </li>
                  ))}
                </ul>
                <div className="hidden rounded-md border @min-[56rem]/list:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Élément</TableHead>
                        <TableHead>Compte</TableHead>
                        <TableHead numeric>Mouvement</TableHead>
                        <TableHead>Statut</TableHead>
                        <TableHead>Écriture</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={`${r.kind}-${r.id}`}>
                          <TableCell className="max-w-md font-medium">{r.label}</TableCell>
                          <TableCell className="font-mono text-xs">{r.account}</TableCell>
                          <TableCell numeric>{r.movement}</TableCell>
                          <TableCell>
                            <AdjustmentBadge status={r.status} />
                          </TableCell>
                          <TableCell>{r.entry ? <EntryLink companyId={companyId} entry={r.entry} /> : <span className="text-muted-foreground">-</span>}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

const POSITION_LABELS = { receivable: 'Créance', debt: 'Dette', cash: 'Liquidités' } as const

function EntryLink({ companyId, entry }: { companyId: string; entry: { id: string; entryNumber: string } }) {
  return (
    <Link className="text-link font-mono text-xs underline-offset-4 hover:underline" href={`/${companyId}/entries/${entry.id}`}>
      {entry.entryNumber}
    </Link>
  )
}
