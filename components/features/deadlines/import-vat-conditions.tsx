'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import type { DeadlineSettings } from '@/lib/deadlines/settings'
import { importVatEligibilityOf, type ImportVatConditions } from '@/lib/vat-returns/imports'
import { formatIsoDateFr } from '@/lib/utils/date'

type Flag = 'establishedInEu' | 'singleDomiciliationApproval' | 'recordsSystem' | 'noSeriousInfringement' | 'solvent' | 'authorisedEconomicOperator'

/** The conditions of CGI art. 1695, II in the version of the day: 2015 and 2016 (option), 2017 to 2021 (authorisation). */
function flagsOf(day: string): Array<{ key: Flag; label: string }> {
  const eu = { key: 'establishedInEu' as const, label: 'Société établie dans l’Union européenne' }
  if (day < '2017-01-01') return [eu, { key: 'singleDomiciliationApproval', label: 'Agrément de procédure de dédouanement avec domiciliation unique' }]
  return [
    eu,
    { key: 'recordsSystem', label: 'Système de gestion des écritures douanières et fiscales permettant le suivi des opérations' },
    { key: 'noSeriousInfringement', label: 'Aucune infraction grave ou répétée aux dispositions douanières et fiscales' },
    { key: 'solvent', label: 'Solvabilité financière justifiée' },
    { key: 'authorisedEconomicOperator', label: 'Statut d’opérateur économique agréé (OEA)' },
  ]
}

const EMPTY: ImportVatConditions = { establishedInEu: true }

/**
 * The conditions of the option or authorisation to self-assess import VAT
 * (CGI art. 1695, II, 2015 to 2021), recorded with its day in the deadline
 * settings, and what `importVatOptionEligibility` of @kledg/law says of
 * them (lib/vat-returns/imports.ts importVatEligibilityOf). Shown once the
 * day is before 2022.
 */
export function ImportVatConditionsFields({
  authorisationOn,
  value,
  onChange,
  disabled,
}: {
  authorisationOn: string
  value: DeadlineSettings['importVatAuthorisationConditions']
  onChange: (value: DeadlineSettings['importVatAuthorisationConditions']) => void
  disabled: boolean
}) {
  const conditions = value ?? EMPTY
  const set = (patch: Partial<ImportVatConditions>) => onChange({ ...conditions, ...patch })
  const eligibility = importVatEligibilityOf(authorisationOn, value)
  const modern = authorisationOn >= '2017-01-01'
  return (
    <fieldset className="space-y-3 rounded-md border p-3 sm:col-span-2">
      <legend className="px-1 text-sm font-medium">Conditions remplies le {formatIsoDateFr(authorisationOn)}</legend>
      <ul className="space-y-2">
        {flagsOf(authorisationOn).map((flag) => (
          <li key={flag.key} className="flex items-center justify-between gap-3">
            <Label htmlFor={`import-vat-${flag.key}`} className="font-normal">
              {flag.label}
            </Label>
            <Switch id={`import-vat-${flag.key}`} checked={conditions[flag.key] === true} onCheckedChange={(checked) => set({ [flag.key]: checked })} disabled={disabled} />
          </li>
        ))}
      </ul>
      {modern ? (
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="import-vat-imports" className="font-normal">
            Importations dans l’Union au cours des douze mois précédant la demande
          </Label>
          <Input
            id="import-vat-imports"
            type="number"
            min={0}
            className="w-28"
            value={conditions.importsLastTwelveMonths ?? ''}
            onChange={(event) => set({ importsLastTwelveMonths: event.target.value === '' ? undefined : Math.max(0, Math.trunc(Number(event.target.value))) })}
            disabled={disabled}
          />
        </div>
      ) : null}
      {value === null ? (
        <p className="text-muted-foreground text-xs">Renseignez les conditions&nbsp;: Kledg vérifie alors qu’elles permettaient l’autoliquidation.</p>
      ) : eligibility === null ? null : (
        <p className={eligibility.eligible ? 'text-muted-foreground text-xs' : 'text-destructive text-xs'} role="status">
          {eligibility.eligible
            ? `Ces conditions permettaient l’autoliquidation de la TVA à l’importation (${eligibility.sources.map((s) => s.label).join(', ')}).`
            : `Ces conditions ne permettaient pas l’autoliquidation (${eligibility.sources.map((s) => s.label).join(', ')}) : la TVA à l’importation se payait alors en douane.`}
        </p>
      )}
    </fieldset>
  )
}
