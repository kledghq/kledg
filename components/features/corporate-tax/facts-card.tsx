'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Amount, Field } from '@/components/shared'
import { euros, sendJson } from '@/components/features/year-end/shared'
import type { CorporateTaxView } from '@/lib/corporate-tax/load-corporate-tax.service'
import { ACTIVITY_OPERATIONS, FOREIGN_EXPENSE_KINDS, RESEARCH_SIZES, type ActivityOperation, type CorporateTaxFacts, type ForeignExpenseFact } from '@/lib/corporate-tax/facts'

const SAVE_ERROR = 'Les informations de l’exercice n’ont pas été enregistrées. Réessayez dans un instant.'
const UNANSWERED = 'unanswered'

const SIZE_LABELS: Record<(typeof RESEARCH_SIZES)[number], string> = {
  small: 'Petite entreprise',
  medium: 'Moyenne entreprise',
  other: 'Ni petite ni moyenne',
}

const OPERATION_LABELS: Record<ActivityOperation, string> = {
  none: 'Aucun changement d’activité',
  added: 'Une activité ajoutée',
  'given-up': 'Une activité abandonnée ou transférée',
}

export const FOREIGN_KIND_LABELS: Record<ForeignExpenseFact['kind'], string> = {
  interest: 'Intérêts',
  royalties: 'Redevances',
  services: 'Rémunérations de services',
  accountPayment: 'Versement sur un compte tenu à l’étranger',
  other: 'Autre dépense',
}

const NEW_EXPENSE: ForeignExpenseFact = { label: '', kind: 'royalties', amountCents: 0 }

function Check({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}

/**
 * What the user says of the exercice that the books cannot tell
 * (lib/corporate-tax/facts.ts): the EU size for the innovation credit
 * (`researchTaxCredit`), a change of activity (`activityChange`), the
 * estimate of the contribution exceptionnelle (`exceptionalContributionPayment`)
 * and the expenses paid abroad (`foreignExpenseDeductibility`,
 * `returnStatements`), with what Kledg reads from them.
 */
export function FactsCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const [draft, setDraft] = React.useState<CorporateTaxFacts>(view.facts)
  const [expense, setExpense] = React.useState<ForeignExpenseFact | null>(null)
  const [saving, setSaving] = React.useState(false)
  const fy = view.fiscalYear
  if (!fy) return null
  const exceptionalShown = view.computation?.exceptionalContribution?.liable === true || draft.exceptionalEstimate !== undefined

  const save = async (next: CorporateTaxFacts) => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/corporate-tax/inputs`, 'PUT', { fiscalYearId: fy.id, facts: next }, SAVE_ERROR)
      toast.success('Informations enregistrées')
      setDraft(next)
      setExpense(null)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const expenses = draft.foreignExpenses ?? []
  const rows = view.foreignExpenses.rows

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Informations de l’exercice</h2>
        </CardTitle>
        <CardDescription>Ce que les comptes ne disent pas et que l’impôt demande&nbsp;: taille de l’entreprise, changement d’activité, dépenses payées à l’étranger.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Taille au sens du règlement (UE) n° 651/2014 (crédit d’impôt innovation)" htmlFor="is-facts-size">
            <Select value={draft.researchSize ?? UNANSWERED} onValueChange={(v) => setDraft({ ...draft, researchSize: v === UNANSWERED ? undefined : (v as CorporateTaxFacts['researchSize']) })} disabled={!canWrite}>
              <SelectTrigger id="is-facts-size">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNANSWERED}>Non indiquée</SelectItem>
                {RESEARCH_SIZES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {SIZE_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Changement d’activité réelle pendant l’exercice (CGI, art. 221, 5)" htmlFor="is-facts-activity">
            <Select value={draft.activityOperation ?? UNANSWERED} onValueChange={(v) => setDraft({ ...draft, activityOperation: v === UNANSWERED ? undefined : (v as ActivityOperation) })} disabled={!canWrite}>
              <SelectTrigger id="is-facts-activity">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNANSWERED}>Non indiqué</SelectItem>
                {ACTIVITY_OPERATIONS.map((o) => (
                  <SelectItem key={o} value={o}>
                    {OPERATION_LABELS[o]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {exceptionalShown ? (
            <>
              <Field label="Estimation de la contribution exceptionnelle retenue pour le versement anticipé" htmlFor="is-facts-estimate">
                <AmountInput
                  id="is-facts-estimate"
                  value={draft.exceptionalEstimate?.estimatedCents ?? null}
                  onValueChange={(v) => setDraft({ ...draft, exceptionalEstimate: v === null ? undefined : { ...draft.exceptionalEstimate, estimatedCents: v } })}
                  disabled={!canWrite}
                />
              </Field>
              <div className="sm:pt-6">
                <Check
                  id="is-facts-forecast"
                  checked={draft.exceptionalEstimate?.fromForecastAccounts ?? false}
                  onChange={(c) => draft.exceptionalEstimate && setDraft({ ...draft, exceptionalEstimate: { ...draft.exceptionalEstimate, fromForecastAccounts: c } })}
                  label="Estimation tirée du compte de résultat prévisionnel révisé"
                />
              </div>
            </>
          ) : null}
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Dépenses payées à l’étranger (CGI, art. 238 A)</p>
          <p className="text-muted-foreground text-xs">
            Intérêts, redevances et rémunérations de services versés à un bénéficiaire soumis à un régime fiscal privilégié ou établi dans un État ou territoire non coopératif, et versements sur un compte qui y est tenu. Kledg réintègre celles qui ne sont pas déductibles et dit si le relevé de l’article 54 quater est à joindre.
          </p>
          {expenses.length === 0 ? (
            <p className="text-muted-foreground text-sm">Aucune dépense indiquée.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {expenses.map((e, i) => {
                const row = rows[i]
                return (
                  <li key={`${e.label}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm">
                        {e.label} ({FOREIGN_KIND_LABELS[e.kind]})
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {!row
                          ? 'Non lue par Kledg.'
                          : row.covered === null
                            ? 'Hors du champ de l’article 238 A : déductible.'
                            : row.deductible
                              ? `Déductible avec les preuves indiquées${row.onStatement ? ', à porter sur le relevé de l’article 54 quater' : ''}.`
                              : 'Non déductible : réintégrée au résultat fiscal.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="num text-sm">
                        <Amount value={euros(e.amountCents)} />
                      </span>
                      {canWrite ? (
                        <Button variant="ghost" size="icon-sm" aria-label={`Retirer ${e.label}`} title="Retirer" onClick={() => void save({ ...draft, foreignExpenses: expenses.filter((_, j) => j !== i) })} disabled={saving}>
                          <Trash2 aria-hidden />
                        </Button>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {view.foreignExpenses.statement?.due ? (
            <p className="text-sm">
              Relevé des dépenses de l’article 238 A, troisième alinéa, à joindre à la déclaration de résultat (CGI, art. 54 quater)&nbsp;: <Amount value={euros(view.foreignExpenses.statement.totalCents)} />.
            </p>
          ) : null}
          {canWrite && expense ? (
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-3">
              <Field label="Bénéficiaire et objet" htmlFor="is-fe-label">
                <Input id="is-fe-label" value={expense.label} onChange={(ev) => setExpense({ ...expense, label: ev.target.value })} />
              </Field>
              <Field label="Nature" htmlFor="is-fe-kind">
                <Select value={expense.kind} onValueChange={(v) => setExpense({ ...expense, kind: v as ForeignExpenseFact['kind'] })}>
                  <SelectTrigger id="is-fe-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FOREIGN_EXPENSE_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {FOREIGN_KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Montant déduit" htmlFor="is-fe-amount">
                <AmountInput id="is-fe-amount" value={expense.amountCents} onValueChange={(v) => setExpense({ ...expense, amountCents: v ?? 0 })} />
              </Field>
              <Field label="Impôt sur les bénéfices payé par le bénéficiaire" htmlFor="is-fe-tax">
                <AmountInput id="is-fe-tax" value={expense.taxPaidCents ?? null} onValueChange={(v) => setExpense({ ...expense, taxPaidCents: v ?? undefined })} />
              </Field>
              <Field label="Impôt qu’il aurait payé en France" htmlFor="is-fe-french">
                <AmountInput id="is-fe-french" value={expense.frenchTaxCents ?? null} onValueChange={(v) => setExpense({ ...expense, frenchTaxCents: v ?? undefined })} />
              </Field>
              <div className="space-y-2 sm:col-span-3">
                <Check id="is-fe-nct" checked={expense.nonCooperativeState ?? false} onChange={(c) => setExpense({ ...expense, nonCooperativeState: c })} label="Bénéficiaire ou compte dans un État ou territoire non coopératif" />
                <Check id="is-fe-nottaxed" checked={expense.notTaxable ?? false} onChange={(c) => setExpense({ ...expense, notTaxable: c })} label="Bénéficiaire non imposable là où il est établi" />
                <Check id="is-fe-real" checked={expense.realOperationsProven ?? false} onChange={(c) => setExpense({ ...expense, realOperationsProven: c })} label="Preuve d’opérations réelles, ni anormales ni exagérées" />
                <Check id="is-fe-purpose" checked={expense.mainPurposeProven ?? false} onChange={(c) => setExpense({ ...expense, mainPurposeProven: c })} label="Preuve que l’objet principal n’est pas de localiser la dépense dans cet État" />
              </div>
              <div className="flex gap-2 sm:col-span-3">
                <Button onClick={() => void save({ ...draft, foreignExpenses: [...expenses, { ...expense, label: expense.label.trim() }] })} loading={saving} disabled={!expense.label.trim() || expense.amountCents <= 0}>
                  Ajouter la dépense
                </Button>
                <Button variant="ghost" onClick={() => setExpense(null)}>
                  Annuler
                </Button>
              </div>
            </div>
          ) : canWrite ? (
            <Button variant="outline" size="sm" onClick={() => setExpense(NEW_EXPENSE)}>
              <Plus aria-hidden />
              Ajouter une dépense
            </Button>
          ) : null}
        </div>

        {canWrite ? (
          <Button onClick={() => void save(draft)} loading={saving}>
            Enregistrer les informations
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
