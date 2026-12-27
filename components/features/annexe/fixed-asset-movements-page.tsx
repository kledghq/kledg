'use client'

import * as React from 'react'
import { Download, Package } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, EmptyState, HelpTip, PageHeader, StatusBadge } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { downloadFile } from '@/components/features/reports/download-file'
import { useJson } from '@/components/features/year-end/shared'
import { LiasseAnswersEditor } from '@/components/features/liasse/liasse-answers-editor'
import { docsUrl } from '@/lib/docs-links'
import { COLUMN_LABELS } from '@/lib/annexe/fixed-asset-document'
import type { DisposalReport, FixedAssetReport } from '@/lib/annexe/fixed-asset-report'
import type { FormRow } from '@/lib/annexe/movements'
import type { LiasseGridId } from '@/lib/liasse/answers'
import * as Cgi_200_a from '@kledg/law/Cgi_200_a'
import { date, money, textInForce, UNIT, int, isoDate, percentOf } from '@kledg/law/valeurs'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_39_duodecies from '@kledg/law/Cgi_39_duodecies'
import * as Cgi_39_quindecies from '@kledg/law/Cgi_39_quindecies'
import { percentOf4 } from '@/lib/law/numbers'
import { formatBp, formatFraction } from '@/lib/utils/law-format'

/** One form as a table: a row per line, the box code under each amount. */
function FormTable<C extends string>({ rows, columns, labels, caption }: { rows: FormRow<C>[]; columns: readonly C[]; labels: Record<C, string>; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table aria-label={caption}>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-56">Ligne</TableHead>
            {columns.map((c) => (
              <TableHead key={c} numeric className="min-w-32">
                {labels[c]}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id} className={r.isTotal ? 'font-medium' : undefined}>
              <TableCell>
                {r.label}
                {r.accounts.length > 0 ? <span className="text-muted-foreground block font-mono text-xs">{r.accounts.join(', ')}</span> : null}
              </TableCell>
              {columns.map((c) => (
                <TableCell key={c} numeric>
                  {r.boxes[c] === null ? <span className="text-muted-foreground">Non suivi</span> : <Amount value={r.boxes[c]} decimals={0} />}
                  {r.codes[c] ? <span className="text-muted-foreground block font-mono text-xs">{r.codes[c]}</span> : null}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

const day = (iso: string) => iso.split('-').reverse().join('/')
const signed = (wholeEuros: number | null) => (wholeEuros === null ? <span className="text-muted-foreground">Non déterminé</span> : <Amount value={wholeEuros} decimals={0} />)

/**
 * Disposals of the year: one line per asset that left (2033-C-SD cadre III
 * and 2059-A-SD cadre I, the column numbers of 2059-A under the headings),
 * then the box totals of 2033-C.
 */
function DisposalTable({ disposals }: { disposals: DisposalReport }) {
  if (disposals.rows.length === 0) {
    return <p className="text-muted-foreground text-sm">Aucune sortie d&apos;immobilisation enregistrée dans l&apos;exercice. Enregistrez une vente ou une mise au rebut depuis la page Immobilisations.</p>
  }
  const heading = (label: string, column: string) => (
    <TableHead numeric className="min-w-32">
      {label}
      <span className="text-muted-foreground block font-mono text-xs font-normal">2059-A col. {column}</span>
    </TableHead>
  )
  return (
    <>
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label="Plus et moins-values de l'exercice">
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">Immobilisation</TableHead>
              {heading("Valeur d'origine", '2')}
              {heading('Valeur nette réévaluée', '3')}
              {heading('Amortissements', '4')}
              {heading('Autres amortissements', '5')}
              {heading('Valeur résiduelle', '6')}
              {heading('Prix de cession', '7')}
              {heading('Plus ou moins-value', '8')}
              {heading('Court terme', '9')}
              {heading('Long terme', '10')}
            </TableRow>
          </TableHeader>
          <TableBody>
            {disposals.rows.map((r) => (
              <TableRow key={r.fixedAssetId}>
                <TableCell>
                  {r.label}
                  <span className="text-muted-foreground block text-xs">
                    {r.kindLabel}, acquise le {day(r.acquisitionDate)}, sortie le {day(r.disposalDate)} ({r.assetAccountCode})
                  </span>
                </TableCell>
                <TableCell numeric><Amount value={r.euros.gross} decimals={0} /></TableCell>
                <TableCell numeric>{r.euros.revaluedNet === null ? <span className="text-muted-foreground">-</span> : <Amount value={r.euros.revaluedNet} decimals={0} />}</TableCell>
                <TableCell numeric><Amount value={r.euros.depreciation} decimals={0} /></TableCell>
                <TableCell numeric><Amount value={r.euros.otherDepreciation} decimals={0} /></TableCell>
                <TableCell numeric><Amount value={r.euros.residual} decimals={0} /></TableCell>
                <TableCell numeric><Amount value={r.euros.price} decimals={0} /></TableCell>
                <TableCell numeric><Amount value={r.euros.gain} decimals={0} /></TableCell>
                <TableCell numeric>{signed(r.euros.shortTerm)}</TableCell>
                <TableCell numeric>{signed(r.euros.longTerm)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label="2033-C-SD, cadre III, totaux">
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">2033-C-SD, cadre III</TableHead>
              <TableHead className="w-20">Case</TableHead>
              <TableHead numeric className="min-w-32">Montant</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {disposals.form2033c.map((t) => (
              <TableRow key={t.box}>
                <TableCell>
                  {t.label}
                  {t.note ? <span className="text-muted-foreground block text-xs">{t.note}</span> : null}
                </TableCell>
                <TableCell className="font-mono">{t.box}</TableCell>
                <TableCell numeric>{t.euros === null ? <span className="text-muted-foreground">Non suivi</span> : <Amount value={t.euros} decimals={0} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}

/**
 * 2059-A-SD beyond the lines of the assets: the typed lines 13 to 20 that
 * hold something, then cadres A, B and C; and, at the impôt sur le revenu,
 * what the year carries to 2059-C-SD cadre I.
 */
/**
 * Rates of the columns of 2059-A-SD, read from Cgi_219.tauxPlusValueLongTerme at the closing
 * of the exercice: 19 % (listed real-estate shares, also the rate of art. 208 C),
 * 15 % (venture capital units) and 0 % (titres de participation), CGI art. 219, I, a.
 */
function gainRateLabels(asOf: string): { at19: string; at15: string; at0: string } {
  const rate = (nature: Cgi_219.NatureGain) => {
    if (!textInForce(Cgi_219, asOf)) return 'taux non disponible'
    const r = Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: date(asOf), natureIn: nature })
    return r.regimeLongTerme ? formatBp(Math.round(percentOf(r.taux) * 100)) : 'taux non disponible'
  }
  // At the impôt sur le revenu the long-term gains bear the rate of CGI art. 200 A, 1 (art. 39 quindecies, I, 1), Cgi_200_a.impositionForfaitaire of @kledg/law
  const incomeTaxRate = textInForce(Cgi_200_a, asOf) ? formatFraction(percentOf4(Cgi_200_a.impositionForfaitaire({ dateAppreciationIn: date(asOf), revenusBrutsIn: money(0) }).taux) / 100) : 'taux non disponible'
  return {
    at19: rate(Cgi_219.NatureGain.TitresPreponderanceImmobiliereCotes(UNIT)),
    at15: `${rate(Cgi_219.NatureGain.PartsDeCapitalRisque(UNIT))} ou ${incomeTaxRate}`,
    at0: rate(Cgi_219.NatureGain.TitresDeParticipation(UNIT)),
  }
}

/** How long an asset must be held for a long-term gain (CGI art. 39 duodecies), read from Cgi_39_duodecies.regimePlusOuMoinsValue on `asOf`: "deux ans au moins". */
function longTermHoldingText(asOf: string): string {
  const acquiredOn = `${Number(asOf.slice(0, 4)) - 10}${asOf.slice(4)}`
  if (!textInForce(Cgi_39_duodecies, asOf)) return 'depuis la durée légale (CGI, art. 39 duodecies, non disponible dans @kledg/law à cette date)'
  const r = Cgi_39_duodecies.regimePlusOuMoinsValue({ dateAppreciationIn: date(asOf), dateAcquisitionIn: date(acquiredOn), bienAmortissableIn: false, resultatDeCessionIn: money(0), amortissementsDeduitsIn: money(0) })
  const years = Number(isoDate(r.finDesDeuxAns).slice(0, 4)) - Number(acquiredOn.slice(0, 4))
  const words = ['', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans']
  return `${words[years] ?? `${years} ans`} au moins`
}

/** The exercices on whose long-term gains a net long-term loss is set off, read from Cgi_39_quindecies.reportDesMoinsValues on `asOf` (CGI art. 39 quindecies, I, 2): "des dix exercices suivants". */
function longTermLossCarryForwardText(asOf: string): string {
  const r = Cgi_39_quindecies.reportDesMoinsValues({ dateAppreciationIn: date(asOf) })
  if (!r.applicable || !textInForce(Cgi_39_quindecies, asOf)) return 'des exercices suivants, dans le délai légal (non disponible dans @kledg/law à cette date)'
  const exercices = int(r.exercicesDeReport)
  const words: Record<number, string> = { 1: "de l'exercice", 5: 'des cinq exercices', 10: 'des dix exercices' }
  return `${words[exercices] ?? `des ${exercices} exercices`} suivant${exercices > 1 ? 's' : ''}`
}

function GainsSummary({ disposals, asOf }: { disposals: DisposalReport; asOf: string }) {
  const { otherItems, cadreA, cadreB, cadreC } = disposals.form2059a
  const rates = gainRateLabels(asOf)
  const typed = otherItems.filter((i) => i.shortTerm !== 0 || i.longTerm19 !== 0 || i.longTerm15 !== 0 || i.longTerm0 !== 0 || i.taxableAt19 !== 0)
  if (disposals.rows.length === 0 && typed.length === 0) return null
  const unknown = <span className="text-muted-foreground">Non suivi</span>
  const results: Array<{ label: string; euros: number | null }> = [
    { label: 'Cadre A. Plus ou moins-value nette à court terme (colonne 9, lignes 1 à 20)', euros: cadreA },
    { label: 'Cadre B. Plus ou moins-value nette à long terme (colonne 10, lignes 1 à 20)', euros: cadreB?.total ?? null },
    { label: `Dont à ${rates.at19}`, euros: cadreB?.at19 ?? null },
    { label: `Dont à ${rates.at15}`, euros: cadreB?.at15 ?? null },
    { label: `Dont à ${rates.at0}`, euros: cadreB?.at0 ?? null },
    { label: `Cadre C. Autres plus-values taxables à ${rates.at19} (colonne 11)`, euros: cadreC },
  ]
  return (
    <>
      {typed.length > 0 ? (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label="2059-A-SD, autres éléments">
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">2059-A-SD, II. Autres éléments</TableHead>
                <TableHead numeric className="min-w-28">Court terme</TableHead>
                <TableHead numeric className="min-w-28">Long terme {rates.at19}</TableHead>
                <TableHead numeric className="min-w-28">Long terme {rates.at15}</TableHead>
                <TableHead numeric className="min-w-28">Long terme {rates.at0}</TableHead>
                <TableHead numeric className="min-w-28">Taxable à {rates.at19}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {typed.map((i) => (
                <TableRow key={i.line}>
                  <TableCell>
                    <span className="font-mono text-xs">{i.line}</span> {i.label}
                  </TableCell>
                  <TableCell numeric>{signed(i.shortTerm)}</TableCell>
                  <TableCell numeric>{signed(i.longTerm19)}</TableCell>
                  <TableCell numeric>{signed(i.longTerm15)}</TableCell>
                  <TableCell numeric>{signed(i.longTerm0)}</TableCell>
                  <TableCell numeric>{signed(i.taxableAt19)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label="2059-A-SD, résultats">
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-56">2059-A-SD, résultats</TableHead>
              <TableHead numeric className="min-w-32">Montant</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {results.map((r) => (
              <TableRow key={r.label}>
                <TableCell>{r.label}</TableCell>
                <TableCell numeric>{r.euros === null ? unknown : signed(r.euros)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {disposals.form2059c ? (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label="2059-C-SD, cadre I, exercice">
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">2059-C-SD, cadre I (impôt sur le revenu)</TableHead>
                <TableHead numeric className="min-w-32">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Rappel de la plus-value de l&apos;exercice relevant du taux de {rates.at15}</TableCell>
                <TableCell numeric><Amount value={disposals.form2059c.yearGain} decimals={0} /></TableCell>
              </TableRow>
              <TableRow>
                <TableCell>
                  Moins-values nettes de l&apos;exercice (ligne N, colonne 1)
                  <span className="text-muted-foreground block text-xs">À imputer sur les plus-values à long terme {longTermLossCarryForwardText(asOf)} (CGI, art. 39 quindecies, I, 2).</span>
                </TableCell>
                <TableCell numeric><Amount value={disposals.form2059c.yearLoss} decimals={0} /></TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      ) : null}
    </>
  )
}

/** The grids typed on this page (lib/liasse/answers.ts). */
const ANSWER_GRIDS: readonly LiasseGridId[] = ['origin2054', 'components2054', 'disposals2059A', 'otherItems2059A']

/**
 * Forms 2054-SD, 2055-SD and 2033-C-SD of a fiscal year, read from the
 * entries, with the checks against the balance sheet and the fixed asset
 * register, and the PDF and CSV exports.
 */

export function FixedAssetMovementsPage({ companyId }: { companyId: string }) {
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const [exporting, setExporting] = React.useState<'pdf' | 'csv' | null>(null)
  const url = fiscalYearId ? `/api/reports/fixed-asset-movements?${new URLSearchParams({ companyId, fiscalYearId })}` : null
  const { data, error, reload } = useJson<FixedAssetReport>(url, "Les tableaux des immobilisations ne se sont pas chargés. Réessayez dans un instant.")

  const exportAs = async (format: 'pdf' | 'csv') => {
    setExporting(format)
    try {
      await downloadFile(`/api/reports/fixed-asset-movements/export?${new URLSearchParams({ companyId, fiscalYearId, format })}`, `Immobilisations.${format}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setExporting(null)
    }
  }
  const differing = data?.checks.filter((c) => !c.ok) ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Immobilisations et amortissements"
        description="Les mouvements de l'exercice ligne par ligne des formulaires 2054, 2055 et 2033-C, lus dans les écritures validées et rapprochés du bilan et du registre des immobilisations, puis les plus et moins-values des sorties (2033-C cadre III, 2059-A)."
        docsHref={docsUrl('depreciation')}
        actions={
          data ? (
            <>
              <Button variant="outline" loading={exporting === 'csv'} onClick={() => exportAs('csv')}>
                <Download aria-hidden />
                CSV
              </Button>
              <Button variant="outline" loading={exporting === 'pdf'} onClick={() => exportAs('pdf')}>
                <Download aria-hidden />
                PDF
              </Button>
            </>
          ) : null
        }
      />
      <FiscalYearSelector id="fixed-asset-fiscal-year" companyId={companyId} value={fiscalYearId} onValueChange={setFiscalYearId} showLabel={false} showPeriod={false} className="w-48" />

      {error ? (
        <EmptyState bordered title="Les tableaux ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !data ? (
        <Skeleton className="h-96 w-full rounded-lg" aria-busy />
      ) : data.form2054.every((r) => r.amounts.closing === 0 && r.amounts.opening === 0) && data.form2055.every((r) => r.amounts.closing === 0) ? (
        <EmptyState
          bordered
          icon={Package}
          title="Aucune immobilisation dans les écritures de l'exercice"
          description="Les comptes 20 à 28 n'ont ni solde ni mouvement validé. Enregistrez les acquisitions dans Immobilisations, puis validez leurs écritures."
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Contrôles
                {differing.length === 0 ? <StatusBadge tone="success">Concordants</StatusBadge> : <StatusBadge tone="warning">{differing.length} à vérifier</StatusBadge>}
              </CardTitle>
              <CardDescription>La valeur brute à la fin doit égaler l&apos;actif immobilisé brut du bilan&nbsp;; le registre des immobilisations doit expliquer les mouvements.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {differing.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5">
                  {differing.map((c) => (
                    <li key={c.id}>
                      <span className="font-medium">{c.label}</span>&nbsp;: {c.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{data.checks.length} contrôles, tous concordants.</p>
              )}
              {data.warnings.length > 0 ? (
                <ul className="text-muted-foreground list-disc space-y-1 pl-5">
                  {data.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>

          {/* The three forms stacked (no tabs): a company files 2054 and 2055 (réel normal) or 2033-C (simplifié) */}
          <section aria-labelledby="form-2054-title" className="space-y-4">
            <h2 id="form-2054-title" className="text-base font-semibold">
              2054, immobilisations
            </h2>
            <p className="text-muted-foreground text-sm">
              Régime réel normal, formulaire 2054-SD.{' '}
              <HelpTip term="Virements de poste à poste">Une immobilisation en cours mise en service passe du compte 23 au compte de l&apos;immobilisation&nbsp;: elle sort d&apos;une ligne et entre dans une autre.</HelpTip>
            </p>
            <FormTable caption="2054-SD, cadre A" rows={data.form2054} columns={['opening', 'revaluation', 'increase'] as const} labels={COLUMN_LABELS.asset} />
            <FormTable caption="2054-SD, cadre B" rows={data.form2054} columns={['transferOut', 'disposal', 'closing', 'origin'] as const} labels={COLUMN_LABELS.asset} />
            {data.components2054.some((c) => c.euros !== null) ? (
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label="2054-SD, dont composants">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-56">Dont composants</TableHead>
                      <TableHead className="w-20">Case</TableHead>
                      <TableHead numeric className="min-w-32">Montant</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.components2054.map((c) => (
                      <TableRow key={c.box}>
                        <TableCell>{c.label}</TableCell>
                        <TableCell className="font-mono">{c.box}</TableCell>
                        <TableCell numeric>{c.euros === null ? <span className="text-muted-foreground">-</span> : <Amount value={c.euros} decimals={0} />}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </section>
          <section aria-labelledby="form-2055-title" className="space-y-4">
            <h2 id="form-2055-title" className="text-base font-semibold">
              2055, amortissements
            </h2>
            <p className="text-muted-foreground text-sm">Régime réel normal, formulaire 2055-SD, cadre A. Les amortissements dérogatoires (cadre B) se ventilent sur la page Liasse fiscale.</p>
            <FormTable caption="2055-SD, cadre A" rows={data.form2055} columns={['opening', 'allowance', 'decrease', 'closing'] as const} labels={COLUMN_LABELS.depreciation} />
          </section>
          <section aria-labelledby="form-2033c-title" className="space-y-4">
            <h2 id="form-2033c-title" className="text-base font-semibold">
              2033-C, régime simplifié
            </h2>
            <p className="text-muted-foreground text-sm">Régime simplifié, formulaire 2033-C-SD, cadres I et II. Le cadre III est plus bas, avec les plus et moins-values.</p>
            <FormTable caption="2033-C-SD, cadre I" rows={data.form2033c.assets} columns={['opening', 'increase', 'decrease', 'closing'] as const} labels={COLUMN_LABELS.simplified} />
            <FormTable caption="2033-C-SD, cadre II" rows={data.form2033c.depreciation} columns={['opening', 'allowance', 'decrease', 'closing'] as const} labels={COLUMN_LABELS.depreciation} />
          </section>
          <section aria-labelledby="disposals-title" className="space-y-4">
            <h2 id="disposals-title" className="text-base font-semibold">
              Plus et moins-values (2033-C cadre III, 2059-A)
            </h2>
            <p className="text-muted-foreground text-sm">
              Les sorties enregistrées au registre, amortissements arrêtés au jour de la sortie. Une ligne par immobilisation, à reporter au cadre III du 2033-C-SD
              (régime simplifié) ou au cadre I du 2059-A-SD (régime réel normal).{' '}
              <HelpTip term="Court et long terme">
                À l&apos;IS, tout est à court terme, déjà dans le résultat comptable. À l&apos;IR, un bien détenu {longTermHoldingText(data.fiscalYear.endDate)} donne du long terme&nbsp;: la plus-value au-delà des amortissements, ou toute la plus ou moins-value d&apos;un bien non amortissable.
              </HelpTip>
            </p>
            <DisposalTable disposals={data.disposals} />
            <GainsSummary disposals={data.disposals} asOf={data.fiscalYear.endDate} />
          </section>
          <LiasseAnswersEditor
            companyId={companyId}
            fiscalYearId={data.fiscalYear.id}
            grids={ANSWER_GRIDS}
            dynamicRows={{ disposals2059A: data.disposals.rows.map((r) => ({ id: r.fixedAssetId, label: r.label })) }}
            title="Saisies des tableaux 2054 et 2059-A"
            description={"Valeur d'origine des immobilisations réévaluées et composants (2054), valeur nette réévaluée, autres amortissements et lignes 13 à 20 (2059-A)\u00a0: ce que ni les écritures ni le registre ne disent. Les montants se saisissent avec leurs centimes, Kledg les arrondit à l'euro."}
            onSaved={reload}
          />
        </>
      )}
    </div>
  )
}
