'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowUpRight, Download, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatusBadge } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { ExerciceStatement, GeneralExpensesView } from '@/lib/general-expenses/load-general-expenses.service'
import type { GeneralExpensesInputs, StatementStatus } from '@/lib/general-expenses/rules'
import { ORIGIN_TEXT } from '@/lib/general-expenses/labels'
import { formatEuros } from '@/lib/utils/law-format'
import { formHeading } from '@/lib/forms/millesime'

const LOAD_ERROR = 'Le relevé des frais généraux ne s’est pas chargé. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

const STATUS: Record<StatementStatus, { tone: 'success' | 'warning' | 'neutral'; label: string }> = {
  required: { tone: 'warning', label: 'Relevé à déposer' },
  'not-required': { tone: 'success', label: 'Relevé non dû' },
  'to-check': { tone: 'warning', label: 'À vérifier' },
  'not-held': { tone: 'neutral', label: 'Seuils inconnus' },
}

const INPUT_FIELDS: Array<{ key: Exclude<keyof GeneralExpensesInputs, 'note'>; label: string; hint: string }> = [
  { key: 'vehiclesAndPropertyCents', label: 'Véhicules et autres biens (cadre III)', hint: 'Dépenses et charges des véhicules et immeubles dont ces personnes disposent en dehors des locaux professionnels, amortissements compris.' },
  { key: 'travelCents', label: 'Voyages et déplacements (cadre II)', hint: 'Frais de voyage et de déplacement exposés par ces personnes. Vide : Kledg compte les comptes 6251 et 6256.' },
  { key: 'giftsCents', label: 'Cadeaux (cadre IV)', hint: 'Cadeaux de toute nature, hors objets publicitaires de faible valeur. Vide : Kledg compte le compte 6234.' },
  { key: 'receptionCents', label: 'Réceptions (cadre V)', hint: 'Frais de réception, spectacles compris. Vide : Kledg compte le compte 6257.' },
]

function InputsForm({ companyId, statement, onDone }: { companyId: string; statement: ExerciceStatement; onDone: () => void }) {
  const [values, setValues] = React.useState<GeneralExpensesInputs>(statement.inputs)
  const [saving, setSaving] = React.useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/general-expenses`, 'PUT', { fiscalYearId: statement.fiscalYear.id, ...values, note: values.note?.trim() || null }, SAVE_ERROR)
      toast.success('Montants enregistrés')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {INPUT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} htmlFor={`ge-${f.key}`} hint={f.hint}>
            <AmountInput id={`ge-${f.key}`} value={values[f.key]} onValueChange={(v) => setValues({ ...values, [f.key]: v })} />
          </Field>
        ))}
      </div>
      <Field label="Note" htmlFor="ge-note">
        <Textarea id="ge-note" value={values.note ?? ''} onChange={(e) => setValues({ ...values, note: e.target.value })} maxLength={2000} />
      </Field>
      <Button onClick={() => void save()} loading={saving}>
        Enregistrer
      </Button>
    </div>
  )
}

function Categories({ view }: { view: GeneralExpensesView }) {
  const { current, previous } = view
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Catégories de frais et seuils</caption>
        <thead>
          <tr className="text-muted-foreground border-b text-left">
            <th scope="col" className="py-2 pr-2 font-medium">Cadre</th>
            <th scope="col" className="py-2 pr-2 font-medium">Catégorie</th>
            <th scope="col" className="py-2 pr-2 text-right font-medium">Seuil</th>
            <th scope="col" className="py-2 pr-2 text-right font-medium">{current.fiscalYear.year}</th>
            <th scope="col" className="py-2 text-right font-medium">{previous ? previous.fiscalYear.year : 'Exercice précédent'}</th>
          </tr>
        </thead>
        <tbody>
          {current.categories.map((c) => {
            const p = previous?.categories.find((x) => x.category === c.category)
            return (
              <tr key={c.category} className="border-b last:border-0">
                <td className="py-2 pr-2">{c.frame}</td>
                <td className="py-2 pr-2">
                  {c.title}
                  <span className="text-muted-foreground">
                    {' '}
                    ({ORIGIN_TEXT[c.origin]}
                    {c.upperBound ? ', majorant' : ''})
                  </span>
                  {c.exceeded ? (
                    <>
                      {' '}
                      <StatusBadge tone="warning">Seuil dépassé</StatusBadge>
                    </>
                  ) : null}
                </td>
                <td className="py-2 pr-2 text-right">
                  <Amount value={euros(c.thresholdCents)} />
                </td>
                <td className="py-2 pr-2 text-right">
                  <Amount value={euros(c.amountCents)} />
                </td>
                <td className="py-2 text-right">{p ? <Amount value={euros(p.amountCents)} /> : null}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function BestPaid({ statement, title }: { statement: ExerciceStatement; title: string }) {
  return (
    <div className="space-y-2">
      <h3 className="font-medium">{title}</h3>
      {statement.bestPaid.length === 0 ? (
        <p className="text-muted-foreground text-sm">Aucun bulletin de paie dans Kledg pour cet exercice.</p>
      ) : (
        <ol className="divide-y text-sm">
          {statement.bestPaid.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>
                {p.rank}. {p.name}
                {p.jobTitle ? <span className="text-muted-foreground">, {p.jobTitle}</span> : null}
              </span>
              <span className="text-muted-foreground">
                directes <Amount value={euros(p.directPayCents)} />, avantages en nature <Amount value={euros(p.benefitsInKindCents)} />, total <Amount value={euros(p.totalCents)} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {statement.unattributedPayCents > 0 ? <p className="text-muted-foreground text-sm">Rémunérations du compte 641 sans bulletin de paie dans Kledg&nbsp;: {formatEuros(statement.unattributedPayCents)}.</p> : null}
    </div>
  )
}

/** The 2067-SD of the millésime as @kledg/law fills it (Releve2067_2026_releve.releveDeFraisGeneraux): columns of cadre A, totals, column 10 and cadre C, in whole euros. */
function Form2067Table({ statement }: { statement: ExerciceStatement }) {
  const form = statement.form
  if (!form) return <p className="text-muted-foreground text-sm">Kledg ne connaît pas encore le formulaire 2067-SD qui couvre cet exercice&nbsp;: reportez les montants ci-dessus sur le formulaire.</p>
  const COLUMNS = [
    { index: 0, label: 'Rémunérations directes (1)' },
    { index: 2, label: 'Avantages en nature (3)' },
    { index: 4, label: 'Total des rémunérations (5)' },
    { index: 8, label: 'Total (9)' },
  ]
  const unknown = <span className="text-muted-foreground">inconnu</span>
  return (
    <div className="space-y-3 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-muted-foreground border-b text-left">
            <th className="py-2 pr-2 font-medium">Personne</th>
            {COLUMNS.map((c) => (
              <th key={c.index} className="py-2 pr-2 text-right font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {form.lines.map((l) => (
            <tr key={l.id}>
              <td className="py-2 pr-2">{l.name}</td>
              {COLUMNS.map((c) => (
                <td key={c.index} className="py-2 pr-2 text-right">
                  <Amount value={l.columns[c.index]} decimals={0} />
                </td>
              ))}
            </tr>
          ))}
          <tr className="font-medium">
            <td className="py-2 pr-2">Totaux</td>
            {COLUMNS.map((c) => (
              <td key={c.index} className="py-2 pr-2 text-right">
                <Amount value={form.totals[c.index]} decimals={0} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <dt className="text-muted-foreground">Cadeaux et réceptions (colonne 10)</dt>
        <dd className="text-right">
          <Amount value={form.column10} decimals={0} />
        </dd>
        <dt className="text-muted-foreground">Cadre C, total des frais généraux de l’exercice</dt>
        <dd className="text-right">
          <Amount value={form.expenses} decimals={0} />
        </dd>
        <dt className="text-muted-foreground">Cadre C, bénéfice imposable de l’exercice</dt>
        <dd className="text-right">{form.taxableProfit === null ? unknown : <Amount value={form.taxableProfit} decimals={0} />}</dd>
        <dt className="text-muted-foreground">Cadre C, frais généraux de l’exercice précédent</dt>
        <dd className="text-right">{form.previousExpenses === null ? unknown : <Amount value={form.previousExpenses} decimals={0} />}</dd>
        <dt className="text-muted-foreground">Cadre C, bénéfice imposable de l’exercice précédent</dt>
        <dd className="text-right">{form.previousTaxableProfit === null ? unknown : <Amount value={form.previousTaxableProfit} decimals={0} />}</dd>
      </dl>
    </div>
  )
}

/**
 * Relevé détaillé des frais généraux, 2067-SD (docs/frais-generaux.md):
 * whether the exercice needs one, its five categories against the
 * thresholds of CGI ann. IV art. 4 J, the best-paid persons from the
 * payroll, what the user enters, and the PDF worksheet. Kledg prepares;
 * the company files the relevé with its 2065.
 */
export function GeneralExpensesPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ entries: ['create'], reports: ['export'] })
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const base = `/api/companies/${encodeURIComponent(companyId)}/general-expenses`
  const { data: view, error, loading, reload } = useJson<GeneralExpensesView>(fiscalYearId ? `${base}?fiscalYearId=${encodeURIComponent(fiscalYearId)}` : null, LOAD_ERROR)
  const status = view ? STATUS[view.current.status] : null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relevé des frais généraux (2067)"
        description="Rémunérations des personnes les mieux payées, voyages, véhicules, cadeaux et réceptions, comparés aux seuils de l’article 4 J de l’annexe IV au CGI."
        actions={
          view && canExport ? (
            <Button variant="outline" asChild>
              <a href={`${base}/export?fiscalYearId=${encodeURIComponent(view.current.fiscalYear.id)}`}>
                <Download aria-hidden />
                PDF
              </a>
            </Button>
          ) : null
        }
      />
      <FiscalYearSelector id="ge-fiscal-year" companyId={companyId} value={fiscalYearId} onValueChange={setFiscalYearId} showLabel={false} showPeriod={false} className="w-48" />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous déposez</AlertTitle>
        <AlertDescription>
          <p>
            Le relevé se dépose en ligne avec la déclaration de résultat (
            <Link className="text-link underline-offset-4 hover:underline" href={`/${companyId}/reports/liasse-fiscale`}>
              liasse fiscale
            </Link>
            ). Kledg le prépare à partir de la paie et des écritures validées&nbsp;; complétez ce que les comptes ne disent pas.
          </p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Le relevé ne s’est pas chargé" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          {!view.corporateTax ? (
            <Alert role="note">
              <Info aria-hidden />
              <AlertDescription>
                <p>La société n’est pas enregistrée à l’impôt sur les sociétés&nbsp;: le relevé 2067 accompagne la déclaration 2065. Vérifiez ses régimes fiscaux.</p>
              </AlertDescription>
            </Alert>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <h2>Exercice {view.current.fiscalYear.year}</h2>
                {status ? <StatusBadge tone={status.tone}>{status.label}</StatusBadge> : null}
              </CardTitle>
              <CardDescription>
                {view.due ? (
                  <>
                    À déposer avec la déclaration de résultat, au plus tard le <DateDisplay value={view.due.date} /> (<DateDisplay value={view.due.extendedDate} /> en ligne).
                  </>
                ) : (
                  'Date de dépôt inconnue pour cette clôture.'
                )}{' '}
                {view.current.thresholds ? `${view.current.thresholds.persons} personnes les mieux rémunérées, effectif retenu ${view.current.employees}.` : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {view.current.reasons.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {view.current.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : null}
              <Categories view={view} />
            </CardContent>
          </Card>

          {view.warnings.length > 0 ? (
            <Alert>
              <Info aria-hidden />
              <AlertTitle>À vérifier</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-5">
                  {view.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Personnes les mieux rémunérées (cadre I)</h2>
              </CardTitle>
              <CardDescription>D’après les bulletins de paie de Kledg&nbsp;: rémunérations directes et avantages en nature. Ajoutez sur le formulaire les remboursements de frais et allocations qui leur ont été versés.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <BestPaid statement={view.current} title={`Exercice ${view.current.fiscalYear.year}`} />
              {view.previous ? <BestPaid statement={view.previous} title={`Exercice ${view.previous.fiscalYear.year}`} /> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{view.current.form ? formHeading('2067-SD', view.current.form) : 'Formulaire 2067-SD'}</h2>
              </CardTitle>
              <CardDescription>Les montants du formulaire, en euros, des personnes les mieux rémunérées classées par leur total de rémunérations. Les allocations, remboursements, voyages et véhicules de chaque personne ne sont pas dans Kledg&nbsp;: complétez-les sur le formulaire.</CardDescription>
            </CardHeader>
            <CardContent>
              <Form2067Table statement={view.current} />
            </CardContent>
          </Card>

          {canWrite ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Ce que les comptes ne disent pas</h2>
                </CardTitle>
                <CardDescription>Montants de l’exercice {view.current.fiscalYear.year} engagés pour les personnes les mieux rémunérées. Un champ vide laisse Kledg lire les comptes.</CardDescription>
              </CardHeader>
              <CardContent>
                <InputsForm key={`${view.current.fiscalYear.id}:${JSON.stringify(view.current.inputs)}`} companyId={companyId} statement={view.current} onDone={reload} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Sources</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {view.sources.map((s) => (
                  <li key={s.url + s.label}>
                    <a href={s.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
                      {s.label}
                      <ArrowUpRight aria-hidden className="size-3.5" />
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
