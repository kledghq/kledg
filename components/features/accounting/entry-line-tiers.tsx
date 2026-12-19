'use client'

import Link from 'next/link'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CommandEmpty, CommandGroup } from '@/components/ui/command'
import { Autocomplete, AutocompleteItem } from '@/components/ui/autocomplete'
import type { TiersKindValue } from '@/lib/tiers/rules'

/** A customer or supplier the entry form offers (GET /api/tiers). */
export interface EntryTiersOption {
  id: string
  kind: TiersKindValue
  name: string
  auxiliaryAccountNumber: string
  collectiveAccountCode: string | null
}

/** The tiers of a line: its auxiliary account number and name. */
export interface EntryLineTiersValue {
  auxiliaryAccountNumber?: string
  auxiliaryAccountLabel?: string
}

const KIND_TEXT: Record<TiersKindValue, { label: string; none: string; empty: string; missing: string }> = {
  CUSTOMER: { label: 'Client', none: 'Aucun client', empty: 'Aucun client trouvé.', missing: 'Aucun client enregistré.' },
  SUPPLIER: { label: 'Fournisseur', none: 'Aucun fournisseur', empty: 'Aucun fournisseur trouvé.', missing: 'Aucun fournisseur enregistré.' },
}

/**
 * The customer (41 account) or supplier (40 account) of one line of the
 * entry form (#268), searched by name or auxiliary account number. The
 * line keeps the auxiliary account like the lines of an invoice, so it
 * counts for that tiers in the auxiliary and aged balances.
 */
export function EntryLineTiers({
  companyId,
  index,
  kind,
  tiers,
  value,
  onChange,
}: {
  companyId: string
  /** Position of the line in the form, from 0. */
  index: number
  kind: TiersKindValue
  /** Every tiers of the company, null while they load. */
  tiers: EntryTiersOption[] | null
  value: EntryLineTiersValue
  onChange: (value: EntryLineTiersValue) => void
}) {
  const n = index + 1
  const text = KIND_TEXT[kind]
  const options = (tiers ?? []).filter((t) => t.kind === kind)
  const number = value.auxiliaryAccountNumber
  const known = number ? options.find((t) => t.auxiliaryAccountNumber === number) : undefined
  const selectedLabel = number ? `${number} - ${known?.name ?? value.auxiliaryAccountLabel ?? ''}`.replace(/ - $/, '') : undefined

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span aria-hidden className="text-muted-foreground text-xs">
        {text.label}
      </span>
      <div className="w-full max-w-sm">
        <Autocomplete
          id={`line-${index}-tiers`}
          label={`${text.label}, ligne ${n}`}
          selectedLabel={selectedLabel}
          placeholder={tiers === null ? 'Chargement…' : `Choisir un ${text.label.toLowerCase()} (nom ou code)`}
          disabled={tiers === null}
        >
          <CommandEmpty>{text.empty}</CommandEmpty>
          <CommandGroup className="pt-1">
            <AutocompleteItem value={text.none} onSelect={() => onChange({})}>
              <Check className={cn('mr-2 h-4 w-4', !number ? 'opacity-100' : 'opacity-0')} />
              {text.none}
            </AutocompleteItem>
            {options.map((t) => (
              <AutocompleteItem
                key={t.id}
                value={`${t.auxiliaryAccountNumber} ${t.name}`}
                onSelect={() => onChange({ auxiliaryAccountNumber: t.auxiliaryAccountNumber, auxiliaryAccountLabel: t.name })}
              >
                <Check className={cn('mr-2 h-4 w-4', number === t.auxiliaryAccountNumber ? 'opacity-100' : 'opacity-0')} />
                <span className="font-mono text-sm font-medium">{t.auxiliaryAccountNumber}</span>
                <span className="text-muted-foreground">-</span>
                <span className="truncate">{t.name}</span>
              </AutocompleteItem>
            ))}
          </CommandGroup>
        </Autocomplete>
      </div>
      {tiers !== null && options.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          {text.missing}{' '}
          <Link className="text-link underline-offset-4 hover:underline" href={`/${companyId}/tiers`}>
            Gérer les tiers
          </Link>
        </p>
      ) : null}
    </div>
  )
}
