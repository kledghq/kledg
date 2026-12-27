'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ClipboardCheck, FilePlus2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, EmptyState, PageHeader, StatCard, formatAmount, formatDisplayDate } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { docsUrl } from '@/lib/docs-links'
import type { YearEndInventory } from '@/lib/year-end/get-year-end-inventory.service'
import type { PrepareResult } from '@/lib/year-end/prepare-year-end-entries.service'
import type { AdjustmentStatus } from '@/lib/year-end/inventory'
import { movementText, provisionsPageUrl } from './provisions-page'
import { CurrencyClosingItem, EntryLink } from './currency-closing-item'
import { AdjustmentBadge, euros, sendJson, useJson } from './shared'
import * as Pcg_1211_13 from '@kledg/law/Pcg_1211_13'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import * as Pcg_420_8 from '@kledg/law/Pcg_420_8'
import { date, money, optional, UNIT } from '@kledg/law/valeurs'
import { roleAccount } from '@/lib/accounting/pcg-labels'

/** The grant account and the accounts of its yearly share (PCG art. 1211-13), through @kledg/law. */
const GRANT_SHARE = Pcg_1211_13.reprise({ quotePartIn: money(0) })

/** Conversion difference accounts (PCG art. 420-8): a receivable that decreases goes to the asset side, one that increases to the liability side, through @kledg/law. */
const conversionAccount = (augmentationIn: boolean) => optional(Pcg_420_8.ecartDeConversion({ elementIn: Pcg_420_8.ElementEnDevises.Creance(UNIT), augmentationIn }).compte)?.toString()
const CONVERSION_ASSET = conversionAccount(false)
const CONVERSION_LIABILITY = conversionAccount(true)

/** The account of the list of PCG art. 1121-1 (932-1 before 2025) for a role, in the fiscal year opened on `asOf` (Pcg_1121_1.compteDuRole, else Pcg2019_932_1.compteDuRole, of @kledg/law). */
function listedNumber(role: 'ProvisionsPourPertesDeChange' | 'PertesDeChangeFinancieres' | 'GainsDeChangeFinanciers', asOf: string): string {
  const day = date(asOf)
  const account = roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: day, roleIn: Pcg_1121_1.Role[role](UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: day, roleIn: Pcg2019_932_1.Role[role](UNIT) }))
  return account ? account.number : 'de la liste du PCG'
}

interface Row {
  id: string
  kind: 'provision' | 'grant' | 'accrual'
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
        // Charges à payer and produits à recevoir of the invoices issued after the closing (C. com. L123-20, L123-21)
        ...data.accruals.sides
          .filter((a) => a.status !== 'up_to_date' || a.entry !== null)
          .map((a) => ({
            id: a.side,
            kind: 'accrual' as const,
            label: a.side === 'purchase' ? 'Charges à payer (factures non parvenues)' : 'Produits à recevoir (factures à établir)',
            account: a.side === 'purchase' ? '4081' : '4181',
            movement: a.lines.length === 0 ? 'Plus rien à constater' : formatAmount(a.totalCents / 100),
            status: a.status,
            entry: a.entry,
          })),
      ]
    : []
  // Impairments only to assess: their page; otherwise the risks and charges first.
  const toAssessPage = data && data.provisions.some((p) => p.status === 'to_assess') && data.provisions.every((p) => p.status !== 'to_assess' || p.category !== 'RISK_CHARGE') ? 'impairments' : 'risks'
  // Foreign currencies: the entries are prepared from the closing rates recorded for the fiscal year (PCG art. 420-5, 420-7)
  const toPrepare =
    rows.filter((r) => r.status === 'to_post' || (r.status === 'to_correct' && r.entry !== null)).length +
    (data?.currencies.filter((c) => c.status === 'to_post' || c.status === 'to_correct').length ?? 0)

  const prepare = async () => {
    if (!data) return
    setPreparing(true)
    try {
      const result = await sendJson<PrepareResult>('/api/year-end/entries', 'POST', { companyId, fiscalYearId: data.fiscalYear.id }, "Les écritures n'ont pas été préparées. Réessayez dans un instant.")
      const count = result?.created.length ?? 0
      setSkipped(result?.skipped ?? [])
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
            <StatCard label="Quotes-parts de subventions" value={<Amount value={euros(data.totals.transfersCents)} />} hint={`Du compte ${GRANT_SHARE.compteDebite} au compte ${GRANT_SHARE.compteCredite}`} />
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
          {data.accruals.reversalsDue.length > 0 ? (
            <p className="text-sm" role="status">
              Charges à payer et produits à recevoir de l&apos;exercice précédent à contre-passer au {formatDisplayDate(data.fiscalYear.startDate, 'short')}&nbsp;:{' '}
              {data.accruals.reversalsDue.map((r, i) => (
                <React.Fragment key={r.id}>
                  {i > 0 ? ', ' : null}
                  <EntryLink companyId={companyId} entry={{ id: r.id, entryNumber: r.entryNumber }} />
                </React.Fragment>
              ))}
              . Les factures sont comptabilisées dans cet exercice.
            </p>
          ) : null}
          {data.accruals.skipped.length > 0 ? (
            <div className="text-sm" role="status">
              <p>Factures émises après la clôture que Kledg ne peut pas rattacher seul&nbsp;:</p>
              <ul className="list-disc pl-5">
                {data.accruals.skipped.map((s) => (
                  <li key={s.invoiceId}>
                    {s.tiersName}
                    {s.number ? `, n° ${s.number}` : ''}&nbsp;: {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.currencies.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Créances, dettes et liquidités en devises</CardTitle>
                <CardDescription>
                  {/* 1515, 666 and 766 from the list of accounts of the fiscal year (Pcg_1121_1.compteDuRole, PCG art. 1121-1) */}
                  Converties au dernier cours de l&apos;exercice (PCG art. 420-5 et 420-7)&nbsp;: écarts de conversion aux comptes {CONVERSION_ASSET} et {CONVERSION_LIABILITY}, provision pour pertes de change au
                  compte {listedNumber('ProvisionsPourPertesDeChange', data.fiscalYear.startDate)}, écarts sur les liquidités aux comptes {listedNumber('PertesDeChangeFinancieres', data.fiscalYear.startDate)} et{' '}
                  {listedNumber('GainsDeChangeFinanciers', data.fiscalYear.startDate)}. Enregistrez le cours de clôture, soit le nombre d&apos;euros pour une unité de la devise, puis préparez
                  les écritures. Seules les écritures portant un montant en devise sont lues.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y rounded-md border" aria-label="Devises à convertir">
                  {data.currencies.map((c) => (
                    <CurrencyClosingItem
                      key={c.currency}
                      companyId={companyId}
                      fiscalYearId={data.fiscalYear.id}
                      currency={c}
                      editable={canPrepare && !data.fiscalYear.isClosed}
                      onSaved={reload}
                    />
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
