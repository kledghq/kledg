'use client'

/**
 * What the user tells Kledg about the approval of the accounts: the
 * decision (date, place, chair), the officers, attendance and votes, the
 * choices on the result, the size category, the management report texts
 * and the filing. Validated by the same schema as the API
 * (lib/approval/schemas.ts); nothing is prefilled with a guess, the pack
 * lists what each document still misses.
 */

import * as React from 'react'
import { Controller, useFieldArray, useForm, useWatch, type Control } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { AmountInput } from '@/components/ui/amount-input'
import { DateInput } from '@/components/ui/date-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Amount, Field, HelpTip } from '@/components/shared'
import { ApprovalDetailsSchema, MAX_SHARE_CATEGORIES, RESOLUTION_IDS, categoryTotals, type ApprovalDetails } from '@/lib/approval/schemas'
import type { ApprovalView } from '@/lib/approval/get-approval.service'
import { SIZE_LABELS } from '@/lib/approval/size'
import { STAKE_THRESHOLDS, stakeOutcome } from '@/lib/approval/stakes'
import { legalReserveRule } from '@/components/features/accounting/legal-reserve-copy'
import { formatEuros, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import * as Ccom_d123_200 from '@kledg/law/Ccom_d123_200'
import * as Ccom_l123_16 from '@kledg/law/Ccom_l123_16'
import * as Ccom_l123_16_1 from '@kledg/law/Ccom_l123_16_1'
import { absent, cents, date, int, integer, money, optional, present, textInForce, UNIT } from '@kledg/law/valeurs'
import { decisionDay, priorDividendsRule, saQuorums, sarlAmendmentRule, sarlSecondConsultationHint, sarlWrittenConsultationHint } from './approval-law-copy'

/** "du vingtième, du dixième, [...] ou de la moitié": the fractions of C. com. L233-6 as @kledg/law names them (lib/approval/stakes). */
const STAKE_FRACTIONS = `${STAKE_THRESHOLDS.slice(0, -1).map((t) => t.of).join(', ')} ou ${STAKE_THRESHOLDS[STAKE_THRESHOLDS.length - 1].of}`

type FormInput = z.input<typeof ApprovalDetailsSchema>
type FormOutput = z.output<typeof ApprovalDetailsSchema>

const euros = (cents: number) => cents / 100

type PaymentDelaysView = NonNullable<ApprovalView['pack']['managementReport']['paymentDelays']>

/** The tables of C. com. D441-6, I that Kledg writes in the management report, from its invoices (lib/late-payments/payment-delays.ts). */
function PaymentDelaysSummary({ delays }: { delays: PaymentDelaysView }) {
  const tables = [
    { title: 'Factures reçues non réglées à la clôture', table: delays.received },
    { title: 'Factures émises non réglées à la clôture', table: delays.issued },
  ]
  return (
    <section aria-label="Délais de paiement des fournisseurs et des clients" className="space-y-3">
      <p className="text-sm font-medium">Délais de paiement des fournisseurs et des clients</p>
      <p className="text-xs text-muted-foreground">
        Le rapport d&apos;une société dont les comptes sont certifiés donne ces tableaux (C. com. art. L. 441-14 et D. 441-6)&nbsp;: Kledg les calcule à partir des factures comptabilisées, montants TTC, et les écrit dans le rapport.
      </p>
      {tables.map(({ title, table }) => (
        <div key={table.direction} className="overflow-x-auto">
          <table className="w-full text-sm" aria-label={title}>
            <caption className="text-left text-xs text-muted-foreground">{title}</caption>
            <thead>
              <tr>
                <th className="text-left font-medium">Retard</th>
                <th className="text-right font-medium">Factures</th>
                <th className="text-right font-medium">Montant TTC</th>
                <th className="text-right font-medium">{table.direction === 'received' ? 'Part des achats' : 'Part du chiffre d’affaires'}</th>
              </tr>
            </thead>
            <tbody>
              {table.cells.map((c) => (
                <tr key={c.band}>
                  <td>{c.label}</td>
                  <td className="text-right tabular-nums">{c.count}</td>
                  <td className="text-right">
                    <Amount value={euros(c.amountCents)} />
                  </td>
                  <td className="text-right tabular-nums">{c.shareBp === null ? '' : formatPercent(c.shareBp / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {table.excluded.count > 0 ? (
            <p className="text-xs text-muted-foreground">
              {table.excluded.count} facture{table.excluded.count > 1 ? 's' : ''} lettrée{table.excluded.count > 1 ? 's' : ''} sans paiement enregistré, exclue{table.excluded.count > 1 ? 's' : ''} des tableaux&nbsp;: <Amount value={euros(table.excluded.amountCents)} />.
            </p>
          ) : null}
        </div>
      ))}
    </section>
  )
}

/**
 * The size rule in words (C. com. L123-16, L123-16-1, D123-200) for a fiscal
 * year opened on `openedOn`, read from Ccom_l123_16.categorieEntreprise and
 * Ccom_d123_200.seuils: how many of the three thresholds must be exceeded,
 * whether over two consecutive exercices, and the thresholds themselves.
 */
function sizeRuleHelp(openedOn: string): string {
  const day = date(openedOn)
  if (!textInForce(Ccom_d123_200, openedOn) || !textInForce(Ccom_l123_16, openedOn)) return 'Seuils de taille du Code de commerce (art. L123-16, D123-200) non disponibles dans @kledg/law pour cet exercice.'
  const thresholds = Ccom_d123_200.seuils({ dateAppreciationIn: day })
  const micro = thresholds.micro
  const exercice = (totalAssetsCents: number, revenueCents: number, employees: number): Ccom_l123_16_1.Exercice => ({ totalBilan: money(totalAssetsCents), chiffreAffaires: money(revenueCents), salaries: integer(employees), dureeMois: integer(12) })
  const zero = exercice(0, 0, 0)
  const above = (count: number) =>
    exercice(count >= 2 ? cents(micro.totalBilan) + 100 : 0, count >= 1 ? cents(micro.chiffreAffaires) + 100 : 0, count >= 3 ? int(micro.salaries) + 1 : 0)
  const category = (exerciceIn: Ccom_l123_16_1.Exercice, previous: Ccom_l123_16_1.Exercice | null) =>
    Ccom_l123_16.categorieEntreprise({ dateAppreciationIn: day, exerciceIn, exercicePrecedentIn: previous === null ? absent : present(previous), categorieAnterieureIn: Ccom_l123_16.Categorie.Micro(UNIT) })
  const needed = [1, 2, 3].find((count) => category(above(count), null).categorieDeLExercice.tag !== 'Micro')
  const consecutive = category(above(3), zero).categorie.tag === 'Micro' && category(above(3), above(3)).categorie.tag !== 'Micro'
  const count = needed === undefined ? 'Les' : `${['Un', 'Deux', 'Trois'][needed - 1]} des`
  const set = (t: Ccom_d123_200.Seuil) => `bilan ${formatEuros(cents(t.totalBilan))}, chiffre d'affaires ${formatEuros(cents(t.chiffreAffaires))}, ${t.salaries} salariés`
  const medium = optional(thresholds.moyenne)
  const sets = [`micro\u00a0: ${set(micro)}`, `petite\u00a0: ${set(thresholds.petite)}`, medium ? `moyenne\u00a0: ${set(medium)}` : null].filter(Boolean).join('\u00a0; ')
  const texts = (
    [
      ['Code de commerce, art. L123-16', Ccom_l123_16],
      ['Code de commerce, art. L123-16-1', Ccom_l123_16_1],
      ['Code de commerce, art. D123-200', Ccom_d123_200],
    ] as const
  )
    .filter(([, module]) => textInForce(module, openedOn))
    .map(([label]) => label)
  return `${count} trois seuils (bilan, chiffre d'affaires, effectif) ${consecutive ? 'sur deux exercices consécutifs' : 'sur le dernier exercice'} (${texts.join(', ')}). Seuils ${sets}.`
}

const STATUS_LABELS = { present: 'Présent', represented: 'Représenté', remote: 'À distance', absent: 'Absent' } as const
const YES_NO = [
  { value: 'yes', label: 'Oui' },
  { value: 'no', label: 'Non' },
]

/** A select bound to a string value; '' shows the placeholder. */
function Choice({
  id,
  value,
  onChange,
  options,
  placeholder = 'Choisir',
}: {
  id: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string; disabled?: boolean }>
  placeholder?: string
}) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** A boolean asked as Oui / Non, null until answered. */
function YesNo({ control, name, id }: { control: Control<FormInput>; name: 'hasAuditor' | 'groupMember' | 'filedOnline' | 'auditorFacts.groupHeadRequired'; id: string }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Choice
          id={id}
          value={field.value === true ? 'yes' : field.value === false ? 'no' : ''}
          onChange={(v) => field.onChange(v === 'yes')}
          options={YES_NO}
        />
      )}
    />
  )
}

function NumberInput({ value, onChange, id, placeholder }: { value: number | null | undefined; onChange: (value: number | null) => void; id: string; placeholder?: string }) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      value={value === null || value === undefined ? '' : String(value)}
      onChange={(e) => {
        const text = e.target.value.replace(/\s/g, '')
        if (text === '') return onChange(null)
        if (/^\d+$/.test(text)) onChange(Number(text))
      }}
    />
  )
}

/** Names separated by commas or semicolons, kept as typed while the list follows ("Actions ordinaires, Actions de préférence"). */
function CategoriesInput({ value, onChange, id }: { value: string[]; onChange: (value: string[]) => void; id: string }) {
  const parse = (text: string) => [...new Set(text.split(/[,;]/).map((name) => name.trim()).filter(Boolean))].slice(0, MAX_SHARE_CATEGORIES)
  const [text, setText] = React.useState(value.join(', '))
  // Follow a value set from outside (reset, cancel) without rewriting what is being typed
  if (parse(text).join('|') !== value.join('|')) setText(value.join(', '))
  return (
    <Input
      id={id}
      autoComplete="off"
      placeholder="ex. Actions ordinaires, Actions de préférence"
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        onChange(parse(e.target.value))
      }}
    />
  )
}

/** A share in percent, typed with a decimal comma or point (two decimals at most); empty reads as 0. */
function PercentInput({ value, onChange, id }: { value: number | null | undefined; onChange: (value: number) => void; id: string }) {
  const shown = value === null || value === undefined ? '' : String(value).replace('.', ',')
  const [text, setText] = React.useState(shown)
  // Follow a value set from outside (reset, cancel) without rewriting what is being typed ("12," reads as 12)
  const typed = text.trim() === '' ? 0 : Number(text.replace(',', '.'))
  if (typed !== (value ?? 0)) setText(shown)
  return (
    <Input
      id={id}
      inputMode="decimal"
      autoComplete="off"
      placeholder="0"
      className="num"
      value={text}
      onChange={(e) => {
        const next = e.target.value.replace(/\s/g, '')
        if (!/^\d{0,3}([.,]\d{0,2})?$/.test(next)) return
        setText(next)
        onChange(next === '' || next === ',' || next === '.' ? 0 : Number(next.replace(',', '.')))
      }}
    />
  )
}

const RESOLUTION_TITLES: Record<(typeof RESOLUTION_IDS)[number], string> = {
  approval: 'Approbation des comptes',
  agreements: 'Conventions réglementées',
  allocation: 'Affectation du résultat',
  continuation: 'Décision sur la dissolution anticipée de la société',
  powers: 'Pouvoirs pour les formalités',
}

const NO_VOTE = { unanimous: false, for: 0, against: 0, abstain: 0 }

/**
 * The saved details with every field the form shows present: react-hook-form
 * compares values and defaults key by key, so a field missing from the
 * defaults would read as an edit once its control registers it. The decision
 * mode shown is the regime's default until the user picks one.
 */
function formDefaults(view: ApprovalView): FormInput {
  const d = view.details
  return {
    ...d,
    decisionMode: d.decisionMode ?? view.pack.decisionMode,
    meeting: { ...d.meeting, date: d.meeting.date ?? null, convocationDate: d.meeting.convocationDate ?? null },
    chair: { name: d.chair?.name ?? null, title: d.chair?.title ?? null },
    tellers: { first: d.tellers.first ?? null, second: d.tellers.second ?? null },
    statutoryRule: d.statutoryRule ?? null,
    sarlBefore2005: d.sarlBefore2005 ?? false,
    saListed: d.saListed ?? false,
    extraordinaryStatutoryQuorum: {
      firstCallPercent: d.extraordinaryStatutoryQuorum?.firstCallPercent ?? null,
      secondCallPercent: d.extraordinaryStatutoryQuorum?.secondCallPercent ?? null,
    },
    votes: Object.fromEntries(view.pack.resolutions.map((r) => [r.id, d.votes[r.id] ?? NO_VOTE])),
    priorDividends: d.priorDividends ?? null,
    shareCategories: d.shareCategories ?? [],
    stakesTaken: d.stakesTaken ?? [],
    nonDeductibleExpensesCents: d.nonDeductibleExpensesCents ?? null,
    regulatedAgreements: d.regulatedAgreements ?? null,
    hasAuditor: d.hasAuditor ?? null,
    auditorFacts: {
      groupFigures: d.auditorFacts?.groupFigures ?? null,
      groupHeadRequired: d.auditorFacts?.groupHeadRequired ?? null,
      associatesRequest: d.auditorFacts?.associatesRequest ?? false,
    },
    groupMember: d.groupMember ?? null,
    filedOnline: d.filedOnline ?? null,
    approvedOn: d.approvedOn ?? null,
    filedOn: d.filedOn ?? null,
  }
}

export function ApprovalForm({
  view,
  saving,
  onSave,
}: {
  view: ApprovalView
  saving: boolean
  onSave: (details: ApprovalDetails) => Promise<void>
}) {
  const { pack, context } = view
  const regime = pack.regime
  const defaults = React.useMemo(() => formDefaults(view), [view])
  const form = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(ApprovalDetailsSchema), defaultValues: defaults })
  const { control, register, handleSubmit, reset, formState } = form
  const officers = useFieldArray({ control, name: 'officers' })
  const stakes = useFieldArray({ control, name: 'stakesTaken' })
  const stakeValues = useWatch({ control, name: 'stakesTaken' }) ?? []
  const categories = useWatch({ control, name: 'shareCategories' }) ?? []
  const mode = useWatch({ control, name: 'decisionMode' }) ?? pack.decisionMode
  const produce = useWatch({ control, name: 'managementReport.produce' })
  const secondCall = useWatch({ control, name: 'meeting.secondCall' })
  const safeguard = useWatch({ control, name: 'safeguardProceedings' })
  const sarlBefore2005 = useWatch({ control, name: 'sarlBefore2005' })
  const category = useWatch({ control, name: 'size.category' })
  const meetingDate = useWatch({ control, name: 'meeting.date' })
  // Rules of @kledg/law read on the day of the decision (today until it is typed)
  const lawDay = decisionDay(meetingDate)
  const { quorums, reserveRule, priorRule, sarlRule } = React.useMemo(
    () => ({ quorums: saQuorums(lawDay), reserveRule: legalReserveRule(lawDay), priorRule: priorDividendsRule(lawDay), sarlRule: sarlAmendmentRule(lawDay) }),
    [lawDay],
  )

  React.useEffect(() => reset(defaults), [defaults, reset])

  React.useEffect(() => {
    if (!formState.isDirty || saving) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [formState.isDirty, saving])

  if (!regime) return null
  const sole = regime.sole
  const meetingWord = sole ? 'de la décision' : mode === 'written' ? 'limite de réponse' : "de l'assemblée"
  const suggestions = [...new Set([...view.persons.map((p) => p.name), ...pack.holders.filter((h) => h.kind === 'PHYSICAL').map((h) => h.name)])]
  const resolutionIds = pack.resolutions.map((r) => r.id)
  const previousYears = [context.fiscalYear.year - 1, context.fiscalYear.year - 2, context.fiscalYear.year - 3]
  const showReport = pack.managementReport.required === true || produce

  return (
    <form onSubmit={handleSubmit((values) => onSave(values))} className="space-y-6" noValidate>
      <datalist id="approval-people">
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <Card>
        <CardHeader>
          <CardTitle>{sole ? "Décision de l'associé unique" : 'Décision des associés'}</CardTitle>
          <CardDescription>{regime.decidingBody.replace(/^./, (c) => c.toUpperCase())} approuve les comptes et décide de l&apos;affectation du résultat.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {regime.decisionModes.length > 1 ? (
            <Field label="Mode de décision" htmlFor="approval-mode" help="La consultation écrite n'est possible que si les statuts la prévoient.">
              <Controller
                control={control}
                name="decisionMode"
                render={({ field }) => (
                  <Choice
                    id="approval-mode"
                    value={field.value ?? pack.decisionMode ?? ''}
                    onChange={field.onChange}
                    options={regime.decisionModes.map((m) => ({ value: m, label: m === 'meeting' ? 'Assemblée' : 'Consultation écrite' }))}
                  />
                )}
              />
            </Field>
          ) : null}
          {!sole && mode === 'written' ? (
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <Controller
                  control={control}
                  name="statutesAllowWrittenConsultation"
                  render={({ field }) => <Checkbox id="approval-written-clause" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                />
                <Label htmlFor="approval-written-clause">Les statuts prévoient la consultation écrite</Label>
              </div>
              <p className="text-muted-foreground text-xs">
                {regime.form === 'SARL'
                  ? sarlWrittenConsultationHint(lawDay)
                  : regime.form === 'SCI'
                    ? 'Sans cette clause, la décision se prend en assemblée (C. civ. art. 1853).'
                    : 'Les statuts fixent les formes des décisions collectives (C. com. art. L. 227-9).'}
              </p>
            </div>
          ) : null}
          <Field label={`Date ${meetingWord}`} htmlFor="approval-date">
            <Controller control={control} name="meeting.date" render={({ field }) => <DateInput id="approval-date" value={field.value ?? ''} onValueChange={field.onChange} />} />
          </Field>
          {!sole && mode === 'meeting' ? (
            <>
              <Field label="Heure" htmlFor="approval-time">
                <Input id="approval-time" placeholder="ex. 10 h 00" {...register('meeting.time')} />
              </Field>
              <Field label="Lieu" htmlFor="approval-place">
                <Input id="approval-place" placeholder="ex. au siège social" {...register('meeting.place')} />
              </Field>
              <Field label="Président de séance" htmlFor="approval-chair">
                <Input id="approval-chair" list="approval-people" autoComplete="off" {...register('chair.name')} />
              </Field>
              <Field label="Secrétaire" htmlFor="approval-secretary" optional={regime.form !== 'SA'} hint={regime.form === 'SA' ? 'Désigné par le bureau, actionnaire ou non (C. com. art. R. 225-101).' : undefined}>
                <Input id="approval-secretary" list="approval-people" autoComplete="off" {...register('secretary')} />
              </Field>
              {regime.form === 'SA' ? (
                <>
                  <Field
                    label="Premier scrutateur"
                    htmlFor="approval-teller-1"
                    hint={`Les deux actionnaires présents disposant du plus grand nombre de voix qui acceptent la fonction (C. com. art. R. 225-101)${pack.tellers.suggested.length ? `\u00a0: ${pack.tellers.suggested.join(' et ')}` : ''}.`}
                  >
                    <Input id="approval-teller-1" list="approval-tellers" autoComplete="off" {...register('tellers.first')} />
                  </Field>
                  <Field label="Second scrutateur" htmlFor="approval-teller-2" optional={pack.tellers.needed < 2}>
                    <Input id="approval-teller-2" list="approval-tellers" autoComplete="off" {...register('tellers.second')} />
                  </Field>
                  <datalist id="approval-tellers">
                    {pack.tellers.suggested.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </>
              ) : null}
            </>
          ) : null}
          {!sole ? (
            <Field
              label={mode === 'written' ? "Date d'envoi de la consultation" : "Date d'envoi de la convocation"}
              htmlFor="approval-convocation"
              hint={pack.deadlines.convocation ? `Au plus tard le ${pack.deadlines.convocation.split('-').reverse().join('/')}` : undefined}
            >
              <Controller
                control={control}
                name="meeting.convocationDate"
                render={({ field }) => <DateInput id="approval-convocation" value={field.value ?? ''} onValueChange={field.onChange} />}
              />
            </Field>
          ) : null}
          {regime.majority === 'sarl' || regime.majority === 'sa' ? (
            <div className="flex items-center gap-2 sm:col-span-2">
              <Controller
                control={control}
                name="meeting.secondCall"
                render={({ field }) => <Checkbox id="approval-second" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
              />
              <Label htmlFor="approval-second">{regime.majority === 'sarl' ? 'Deuxième consultation' : 'Deuxième convocation'}</Label>
            </div>
          ) : null}
          {regime.majority === 'sarl' && secondCall ? (
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <Controller
                  control={control}
                  name="statutesExcludeSecondConsultation"
                  render={({ field }) => <Checkbox id="approval-second-excluded" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                />
                <Label htmlFor="approval-second-excluded">Les statuts écartent la règle de la deuxième consultation</Label>
              </div>
              <p className="text-muted-foreground text-xs">
                {sarlSecondConsultationHint(lawDay)}
              </p>
            </div>
          ) : null}
          {regime.majority === 'sa' && !secondCall ? (
            <Field
              label="Quorum des statuts (%)"
              htmlFor="approval-sa-quorum"
              optional
              hint={
                quorums
                  ? `À remplir si les statuts prévoient un quorum plus élevé que ${quorums.ordinary} des actions ayant le droit de vote (${quorums.ordinarySource}).`
                  : "Kledg ne connaît pas le quorum légal à cette date."
              }
            >
              <Controller
                control={control}
                name="saStatutoryQuorumPercent"
                render={({ field }) => <NumberInput id="approval-sa-quorum" value={field.value ?? null} onChange={field.onChange} placeholder={quorums ? String(quorums.ordinaryPercent) : undefined} />}
              />
            </Field>
          ) : null}
          {regime.majority === 'sa' ? (
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <Controller
                  control={control}
                  name="saListed"
                  render={({ field }) => <Checkbox id="approval-sa-listed" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                />
                <Label htmlFor="approval-sa-listed">Actions admises aux négociations sur un marché réglementé</Label>
              </div>
              <p className="text-muted-foreground text-xs">
                {quorums
                  ? `À la date de l'assemblée, les statuts d'une société cotée ${quorums.listedMayRaise ? 'peuvent' : 'ne peuvent pas'} prévoir de quorum plus élevé que le quorum légal (${quorums.extraordinarySource} et ${quorums.ordinarySource}).`
                  : "Kledg ne connaît pas la règle du quorum à cette date."}
              </p>
            </div>
          ) : null}
          {regime.form === 'SARL' && resolutionIds.includes('continuation') ? (
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <Controller
                  control={control}
                  name="sarlBefore2005"
                  render={({ field }) => <Checkbox id="approval-sarl-2005" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                />
                <Label htmlFor="approval-sarl-2005">{sarlRule ? `SARL constituée le ${formatLawDay(sarlRule.formerLastFormationDay)} au plus tard` : 'SARL constituée avant la règle de 2005'}</Label>
              </div>
              <p className="text-muted-foreground text-xs">
                {sarlRule
                  ? `Sauf option prise à l'unanimité pour la règle de 2005, la décision sur la dissolution anticipée se prend à ${formatPercent(sarlRule.formerMajorityPercent)} des parts sociales${sarlRule.formerWithoutQuorum ? ', sans quorum' : ''} (${sarlRule.source}).`
                  : 'Kledg ne connaît pas la règle à cette date.'}
              </p>
            </div>
          ) : null}
          {resolutionIds.includes('continuation') && (regime.form === 'SA' || (regime.form === 'SARL' && !sarlBefore2005)) ? (
            <Controller
              key={secondCall ? 'second' : 'first'}
              control={control}
              name={secondCall ? 'extraordinaryStatutoryQuorum.secondCallPercent' : 'extraordinaryStatutoryQuorum.firstCallPercent'}
              render={({ field, fieldState }) => (
                <Field
                  label={secondCall ? 'Quorum des statuts pour les décisions extraordinaires, deuxième convocation (%)' : 'Quorum des statuts pour les décisions extraordinaires (%)'}
                  htmlFor="approval-extraordinary-quorum"
                  optional
                  className="sm:col-span-2"
                  error={fieldState.error?.message}
                  hint={
                    regime.form === 'SA'
                      ? quorums
                        ? `À remplir si les statuts prévoient un quorum plus élevé que ${secondCall ? quorums.extraordinarySecond : quorums.extraordinaryFirst} des actions ayant le droit de vote pour la décision sur la dissolution anticipée (${quorums.extraordinarySource}).`
                        : 'Kledg ne connaît pas le quorum légal à cette date.'
                      : sarlRule
                        ? `À remplir si les statuts prévoient un quorum plus élevé que ${formatPercent(secondCall ? sarlRule.secondCallPercent : sarlRule.firstCallPercent)} des parts sociales pour la décision sur la dissolution anticipée (${sarlRule.source}).`
                        : 'Kledg ne connaît pas le quorum légal à cette date.'
                  }
                >
                  <NumberInput
                    id="approval-extraordinary-quorum"
                    value={field.value ?? null}
                    onChange={field.onChange}
                    placeholder={
                      regime.form === 'SA'
                        ? quorums
                          ? String(secondCall ? quorums.extraordinarySecondPercent : quorums.extraordinaryFirstPercent)
                          : undefined
                        : sarlRule
                          ? String(secondCall ? sarlRule.secondCallPercent : sarlRule.firstCallPercent)
                          : undefined
                    }
                  />
                </Field>
              )}
            />
          ) : null}
          {pack.equityAlert || safeguard ? (
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <Controller
                  control={control}
                  name="safeguardProceedings"
                  render={({ field }) => <Checkbox id="approval-safeguard" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                />
                <Label htmlFor="approval-safeguard">Société en sauvegarde ou en redressement judiciaire, ou bénéficiant d&apos;un plan</Label>
              </div>
              <p className="text-muted-foreground text-xs">
                Les règles sur les capitaux propres inférieurs à la moitié du capital ne s&apos;appliquent alors pas (C. com. art. L. 223-42 et L. 225-248, dernier alinéa).
              </p>
            </div>
          ) : null}
          <Field label="Ville du greffe (RCS)" htmlFor="approval-rcs" hint="Elle figure sur l'extrait Kbis.">
            <Input id="approval-rcs" placeholder="ex. Lyon" {...register('rcsCity')} />
          </Field>
          <Field label="Ville de signature" htmlFor="approval-city">
            <Input id="approval-city" placeholder="ex. Lyon" {...register('signatureCity')} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dirigeants</CardTitle>
          <CardDescription>
            Le {regime.officerTitle.singular} signe les documents.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {officers.fields.map((f, index) => (
            <div key={f.id} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field label="Nom" htmlFor={`officer-${index}`}>
                <Input id={`officer-${index}`} list="approval-people" autoComplete="off" {...register(`officers.${index}.name`)} />
              </Field>
              <Field label="Qualité" htmlFor={`officer-title-${index}`} optional>
                <Input id={`officer-title-${index}`} placeholder={regime.officerTitle.singular} {...register(`officers.${index}.title`)} />
              </Field>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Retirer ce dirigeant" title="Retirer" onClick={() => officers.remove(index)}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          {officers.fields.length < 10 ? (
            <Button type="button" variant="outline" size="sm" onClick={() => officers.append({ name: '', title: '' })}>
              <Plus aria-hidden />
              Ajouter un dirigeant
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{sole ? 'Associé unique' : 'Présence et votes'}</CardTitle>
          <CardDescription>
            {sole
              ? 'Les associés viennent des informations de la société.'
              : `Une voix par ${regime.form === 'SA' || regime.form === 'SAS' ? 'action' : 'part'}. Les associés et leurs titres viennent des informations de la société.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Controller
            control={control}
            name="attendance"
            render={({ field }) => {
              const rows = field.value ?? []
              const set = (shareholderId: string, patch: { status?: 'present' | 'represented' | 'remote' | 'absent'; proxy?: string }) => {
                const current = rows.find((r) => r.shareholderId === shareholderId)
                const next = { shareholderId, status: current?.status ?? 'present', proxy: current?.proxy ?? null, ...patch }
                field.onChange([...rows.filter((r) => r.shareholderId !== shareholderId), next])
              }
              return (
                <ul className="divide-y rounded-md border">
                  {pack.holders.map((h) => {
                    const row = rows.find((r) => r.shareholderId === h.id)
                    return (
                      <li key={h.id} className="grid gap-3 px-3 py-3 sm:grid-cols-[1fr_10rem_1fr] sm:items-end">
                        <div className="text-sm">
                          <p className="font-medium">{h.name}</p>
                          <p className="text-muted-foreground num text-xs">{h.shares === null ? 'Nombre de titres non renseigné' : `${h.shares.toLocaleString('fr-FR')} titres`}</p>
                        </div>
                        {sole ? (
                          <span className="text-muted-foreground text-sm">Associé unique</span>
                        ) : (
                          <Field label="Présence" htmlFor={`presence-${h.id}`}>
                            <Choice
                              id={`presence-${h.id}`}
                              value={row?.status ?? ''}
                              onChange={(v) => set(h.id, { status: v as 'present' })}
                              options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))}
                            />
                          </Field>
                        )}
                        {sole && h.kind === 'PHYSICAL' ? null : (
                          <Field label={sole ? 'Représentant' : 'Représenté par'} htmlFor={`proxy-${h.id}`} optional={!sole}>
                            <Input
                              id={`proxy-${h.id}`}
                              list="approval-people"
                              autoComplete="off"
                              value={row?.proxy ?? ''}
                              onChange={(e) => set(h.id, { proxy: e.target.value, ...(sole ? { status: 'present' as const } : {}) })}
                            />
                          </Field>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )
            }}
          />

          {regime.majority === 'statutes' ? (
            <Controller
              control={control}
              name="statutoryRule"
              render={({ field }) => {
                const rule = field.value
                const set = (patch: Partial<NonNullable<typeof rule>>) =>
                  field.onChange({ kind: 'majority', base: 'cast', percent: 50, quorumPercent: null, article: null, ...(rule ?? {}), ...patch })
                return (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Règle des statuts"
                      htmlFor="rule-kind"
                      help={regime.form === 'SCI' ? "Sans clause des statuts, les décisions d'une société civile se prennent à l'unanimité (C. civ. art. 1852)." : 'Les statuts de la SAS fixent la majorité des décisions collectives (C. com. art. L. 227-9).'}
                    >
                      <Choice
                        id="rule-kind"
                        value={rule?.kind ?? ''}
                        onChange={(v) => set({ kind: v as 'majority' })}
                        options={[
                          { value: 'majority', label: 'Majorité' },
                          { value: 'unanimity', label: 'Unanimité des associés' },
                        ]}
                      />
                    </Field>
                    <Field label="Article des statuts" htmlFor="rule-article" optional>
                      <Input id="rule-article" placeholder="ex. 18" value={rule?.article ?? ''} onChange={(e) => set({ article: e.target.value })} />
                    </Field>
                    {rule?.kind === 'majority' ? (
                      <>
                        <Field label="Voix comptées" htmlFor="rule-base">
                          <Choice
                            id="rule-base"
                            value={rule.base ?? 'cast'}
                            onChange={(v) => set({ base: v as 'cast' })}
                            options={[
                              { value: 'cast', label: 'Voix exprimées' },
                              { value: 'present', label: 'Voix des présents et représentés' },
                              { value: 'all', label: 'Voix de tous les associés' },
                            ]}
                          />
                        </Field>
                        <Field label="Plus de (%)" htmlFor="rule-percent">
                          <NumberInput id="rule-percent" value={rule.percent ?? 50} onChange={(v) => set({ percent: v ?? 50 })} />
                        </Field>
                        <Field label="Quorum (%)" htmlFor="rule-quorum" optional>
                          <NumberInput id="rule-quorum" value={rule.quorumPercent ?? null} onChange={(v) => set({ quorumPercent: v })} />
                        </Field>
                      </>
                    ) : null}
                  </div>
                )
              }}
            />
          ) : null}

          {!sole ? (
            <div className="space-y-3">
              <h3 className="text-sm font-medium">Résultat des votes</h3>
              {resolutionIds.map((id) => (
                <Controller
                  key={id}
                  control={control}
                  name={`votes.${id}`}
                  render={({ field }) => {
                    const vote = field.value ?? { unanimous: false, for: 0, against: 0, abstain: 0 }
                    const set = (patch: Partial<typeof vote>) => field.onChange({ ...vote, ...patch })
                    return (
                      <fieldset className="grid gap-3 rounded-md border px-3 py-3 sm:grid-cols-4 sm:items-end">
                        <legend className="px-1 text-sm font-medium">{RESOLUTION_TITLES[id]}</legend>
                        <div className="flex items-center gap-2 sm:col-span-4">
                          <Checkbox id={`vote-unanimous-${id}`} checked={Boolean(vote.unanimous)} onCheckedChange={(c) => set({ unanimous: c === true })} />
                          <Label htmlFor={`vote-unanimous-${id}`}>Adoptée à l&apos;unanimité des présents et représentés</Label>
                        </div>
                        {!vote.unanimous ? (
                          <>
                            <Field label="Pour" htmlFor={`vote-for-${id}`}>
                              <NumberInput id={`vote-for-${id}`} value={vote.for ?? 0} onChange={(v) => set({ for: v ?? 0 })} />
                            </Field>
                            <Field label="Contre" htmlFor={`vote-against-${id}`}>
                              <NumberInput id={`vote-against-${id}`} value={vote.against ?? 0} onChange={(v) => set({ against: v ?? 0 })} />
                            </Field>
                            <Field label="Abstentions" htmlFor={`vote-abstain-${id}`}>
                              <NumberInput id={`vote-abstain-${id}`} value={vote.abstain ?? 0} onChange={(v) => set({ abstain: v ?? 0 })} />
                            </Field>
                          </>
                        ) : null}
                      </fieldset>
                    )
                  }}
                />
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Résultat et affectation</CardTitle>
          <CardDescription>
            Résultat de l&apos;exercice&nbsp;: <Amount value={euros(pack.resultCents)} tone="signed" />. La réserve légale est calculée par Kledg
            {pack.plan.legalReserveRequired
              ? reserveRule
                ? ` (${reserveRule.levy} du bénéfice, jusqu’à ${reserveRule.cap} du capital, ${reserveRule.source})`
                : ''
              : ' (non applicable à cette forme)'}.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Dividendes" htmlFor="alloc-dividends" hint={pack.resultCents > 0 ? <>Distribuable&nbsp;: <Amount value={euros(pack.plan.distributableCents)} /></> : undefined}>
            <Controller
              control={control}
              name="allocation.dividendsCents"
              render={({ field }) => <AmountInput id="alloc-dividends" value={field.value ?? 0} onValueChange={(c) => field.onChange(c ?? 0)} />}
            />
          </Field>
          <Field label="Autres réserves" htmlFor="alloc-reserves">
            <Controller
              control={control}
              name="allocation.otherReservesCents"
              render={({ field }) => <AmountInput id="alloc-reserves" value={field.value ?? 0} onValueChange={(c) => field.onChange(c ?? 0)} />}
            />
          </Field>
          <Field label="Réserves statutaires" htmlFor="alloc-statutory" help={"Dotation que les statuts imposent\u00a0: elle se déduit du bénéfice distribuable (C. com. art. L. 232-11)."}>
            <Controller
              control={control}
              name="allocation.statutoryReservesCents"
              render={({ field }) => <AmountInput id="alloc-statutory" value={field.value ?? 0} onValueChange={(c) => field.onChange(c ?? 0)} />}
            />
          </Field>
          <Field
            label="Distribution prélevée sur les autres réserves"
            htmlFor="alloc-from-reserves"
            help="En plus des dividendes pris sur le bénéfice distribuable, qui se distribue en priorité. La décision nomme le poste de réserves prélevé (C. com. art. L. 232-11)."
            hint={context.balances.freeReservesCents !== undefined ? <>Autres réserves&nbsp;: <Amount value={euros(context.balances.freeReservesCents)} /></> : undefined}
          >
            <Controller
              control={control}
              name="allocation.fromReservesCents"
              render={({ field }) => <AmountInput id="alloc-from-reserves" value={field.value ?? 0} onValueChange={(c) => field.onChange(c ?? 0)} />}
            />
          </Field>
          {pack.plan.errors.length > 0 && pack.resultCents !== 0 ? <p className="text-destructive text-sm sm:col-span-2">{pack.plan.errors.join(' ')}</p> : null}
          {pack.resultCents > 0 ? (
            <p className="text-muted-foreground text-sm sm:col-span-2">
              Réserve légale <Amount value={euros(pack.plan.legalReserveCents)} />, report à nouveau <Amount value={euros(pack.plan.retainedEarningsCents)} />.
            </p>
          ) : null}

          {pack.priorDividendsRequired ? (
            <Controller
              control={control}
              name="priorDividends"
              render={({ field }) => {
                const rows = field.value ?? null
                const byCategory = categories.length > 1
                const amountOf = (year: number) => rows?.find((r) => r.year === year)?.amountCents ?? 0
                const eligibleOf = (year: number) => rows?.find((r) => r.year === year)?.eligibleCents ?? null
                const splitOf = (year: number) => rows?.find((r) => r.year === year)?.byCategory ?? []
                const rowOf = (y: number, patch: { year: number; amountCents?: number; eligibleCents?: number | null }) => ({
                  year: y,
                  amountCents: y === patch.year && patch.amountCents !== undefined ? patch.amountCents : amountOf(y),
                  eligibleCents: y === patch.year && patch.eligibleCents !== undefined ? patch.eligibleCents : eligibleOf(y),
                  byCategory: [],
                })
                // One line per category of the company, in its order; the amounts of the year are their sums
                const categoryOf = (year: number, name: string) => splitOf(year).find((c) => c.category.toLowerCase() === name.toLowerCase())
                const setCategory = (year: number, name: string, patch: { amountCents?: number; eligibleCents?: number | null }) =>
                  field.onChange(
                    previousYears.map((y) => {
                      const split = categories.map((category) => {
                        const current = categoryOf(y, category)
                        const base = { category, amountCents: current?.amountCents ?? 0, eligibleCents: current?.eligibleCents ?? null }
                        return y === year && category === name ? { ...base, ...patch } : base
                      })
                      return { year: y, ...categoryTotals(split), byCategory: split }
                    }),
                  )
                return (
                  <fieldset className="space-y-3 sm:col-span-2">
                    <legend className="flex items-center gap-1 text-sm font-medium">
                      Dividendes des {priorRule?.exercices ?? ''} exercices précédents
                      <HelpTip term="Article 243 bis du CGI">
                        Le procès-verbal rappelle les dividendes distribués au titre des {priorRule?.exercices ?? ''} exercices précédents, et pour chacun la part éligible à l&apos;abattement de {priorRule?.allowance ?? ''} (dividendes
                        versés à des personnes physiques domiciliées en France, CGI art. 158, 3, 2°) et la part non éligible, ventilées par catégorie d&apos;actions ou de parts quand la société en a
                        plusieurs.
                      </HelpTip>
                    </legend>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="prior-answered"
                        checked={rows !== null}
                        onCheckedChange={(c) => field.onChange(c === true ? previousYears.map((year) => ({ year, amountCents: 0, eligibleCents: null, byCategory: [] })) : null)}
                      />
                      <Label htmlFor="prior-answered">Renseigner les montants (0 quand aucun dividende)</Label>
                    </div>
                    {view.prefilled?.priorDividends ? (
                      <p className="text-muted-foreground text-xs">Prérempli d&apos;après les distributions enregistrées dans Kledg pour ces exercices, la part éligible étant celle versée aux personnes physiques domiciliées en France&nbsp;: vérifiez puis enregistrez.</p>
                    ) : null}
                    {rows !== null ? (
                      <Controller
                        control={control}
                        name="shareCategories"
                        render={({ field: names, fieldState }) => (
                          <Field
                            label="Catégories d'actions ou de parts"
                            htmlFor="prior-categories"
                            optional
                            error={fieldState.error?.message ?? (Array.isArray(fieldState.error) ? fieldState.error.find(Boolean)?.message : undefined)}
                            hint="À remplir si la société a plusieurs catégories de titres, séparées par des virgules (ex. Actions ordinaires, Actions de préférence) : le rappel est alors ventilé par catégorie (CGI art. 243 bis)."
                          >
                            <CategoriesInput
                              id="prior-categories"
                              value={names.value ?? []}
                              onChange={(next) => {
                                names.onChange(next)
                                // The split follows the categories: lines of a category removed go, and a single category has no split
                                const kept = new Set(next.map((n) => n.toLowerCase()))
                                field.onChange(
                                  rows.map((r) => {
                                    const split = next.length > 1 ? (r.byCategory ?? []).filter((c) => kept.has(c.category.toLowerCase())) : []
                                    return split.length > 0 ? { ...r, ...categoryTotals(split.map((c) => ({ amountCents: c.amountCents, eligibleCents: c.eligibleCents ?? null }))), byCategory: split } : { ...r, byCategory: [] }
                                  }),
                                )
                              }}
                            />
                          </Field>
                        )}
                      />
                    ) : null}
                    {rows !== null && !byCategory ? (
                      <div className="grid gap-3 sm:grid-cols-3">
                        {previousYears.map((year) => (
                          <div key={year} className="space-y-2">
                            <Field label={`Exercice ${year}`} htmlFor={`prior-${year}`}>
                              <AmountInput
                                id={`prior-${year}`}
                                value={amountOf(year)}
                                onValueChange={(c) => field.onChange(previousYears.map((y) => rowOf(y, { year, amountCents: c ?? 0 })))}
                              />
                            </Field>
                            {amountOf(year) > 0 && pack.subjectToCorporateTax ? (
                              <Field label={`Dont éligible à l'abattement de ${priorRule?.allowance ?? ''} (${year})`} htmlFor={`prior-eligible-${year}`}>
                                <AmountInput
                                  id={`prior-eligible-${year}`}
                                  value={eligibleOf(year)}
                                  onValueChange={(c) => field.onChange(previousYears.map((y) => rowOf(y, { year, eligibleCents: c })))}
                                />
                              </Field>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {rows !== null && byCategory ? (
                      <div className="grid gap-3 sm:grid-cols-3">
                        {previousYears.map((year) => (
                          <div key={year} className="space-y-2">
                            <p className="text-sm font-medium">
                              Exercice {year}&nbsp;: <Amount value={euros(amountOf(year))} />
                            </p>
                            {categories.map((name, index) => (
                              <div key={name} className="space-y-2">
                                <Field label={`${name} (${year})`} htmlFor={`prior-${year}-category-${index}`}>
                                  <AmountInput
                                    id={`prior-${year}-category-${index}`}
                                    value={categoryOf(year, name)?.amountCents ?? 0}
                                    onValueChange={(c) => setCategory(year, name, { amountCents: c ?? 0 })}
                                  />
                                </Field>
                                {(categoryOf(year, name)?.amountCents ?? 0) > 0 && pack.subjectToCorporateTax ? (
                                  <Field label={`Dont éligible à l'abattement de ${priorRule?.allowance ?? ''} (${name}, ${year})`} htmlFor={`prior-eligible-${year}-category-${index}`}>
                                    <AmountInput
                                      id={`prior-eligible-${year}-category-${index}`}
                                      value={categoryOf(year, name)?.eligibleCents ?? null}
                                      onValueChange={(c) => setCategory(year, name, { eligibleCents: c })}
                                    />
                                  </Field>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </fieldset>
                )
              }}
            />
          ) : null}

          {pack.subjectToCorporateTax ? (
            <Field label="Dépenses non déductibles (CGI art. 39, 4)" htmlFor="approval-nd" optional hint="Dépenses somptuaires à approuver ; 0 s'il n'y en a pas.">
              <Controller
                control={control}
                name="nonDeductibleExpensesCents"
                render={({ field }) => <AmountInput id="approval-nd" value={field.value ?? null} onValueChange={(c) => field.onChange(c)} />}
              />
            </Field>
          ) : null}
          {regime.regulatedAgreements ? (
            <Field label={`Conventions réglementées (art. ${regime.regulatedAgreements.article})`} htmlFor="approval-agreements">
              <Controller
                control={control}
                name="regulatedAgreements"
                render={({ field }) => (
                  <Choice
                    id="approval-agreements"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    options={[
                      { value: 'none', label: 'Aucune convention conclue' },
                      { value: 'some', label: 'Des conventions ont été conclues' },
                    ]}
                  />
                )}
              />
            </Field>
          ) : null}
          <Field label="Commissaire aux comptes" htmlFor="approval-auditor">
            <YesNo control={control} name="hasAuditor" id="approval-auditor" />
          </Field>
          {pack.auditor ? (
            <>
              <div className="flex items-center gap-2 sm:col-span-2">
                <Controller
                  control={control}
                  name="auditorFacts.associatesRequest"
                  render={({ field }) => <Checkbox id="approval-auditor-request" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                />
                <Label htmlFor="approval-auditor-request">Des associés détenant au moins le tiers du capital ont demandé la désignation d’un commissaire aux comptes</Label>
              </div>
              {pack.auditor.controlledBy.length > 0 ? (
                <Field
                  label={`${pack.auditor.controlledBy.map((c) => c.name).join(', ')} doit désigner un commissaire aux comptes comme tête de groupe`}
                  htmlFor="approval-auditor-head"
                  hint="La société qui contrôle la société dépasse, avec les sociétés qu’elle contrôle, deux des trois seuils des petits groupes."
                >
                  <YesNo control={control} name="auditorFacts.groupHeadRequired" id="approval-auditor-head" />
                </Field>
              ) : null}
              {pack.auditor.controls.length > 0 ? (
                <Controller
                  control={control}
                  name="auditorFacts.groupFigures"
                  render={({ field }) => {
                    const value = field.value ?? null
                    const set = (patch: Partial<NonNullable<typeof value>>) => {
                      const next = { balanceSheetTotalCents: value?.balanceSheetTotalCents ?? 0, turnoverCents: value?.turnoverCents ?? 0, averageHeadcount: value?.averageHeadcount ?? 0, ...patch }
                      field.onChange(next.balanceSheetTotalCents === 0 && next.turnoverCents === 0 && next.averageHeadcount === 0 ? null : next)
                    }
                    return (
                      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
                        <Field label="Total du bilan cumulé du groupe" htmlFor="approval-group-assets" optional hint={`Avec ${pack.auditor?.controls.map((c) => c.name).join(', ')}.`}>
                          <AmountInput id="approval-group-assets" value={value?.balanceSheetTotalCents ?? null} onValueChange={(c) => set({ balanceSheetTotalCents: c ?? 0 })} />
                        </Field>
                        <Field label="Chiffre d’affaires cumulé du groupe" htmlFor="approval-group-turnover" optional>
                          <AmountInput id="approval-group-turnover" value={value?.turnoverCents ?? null} onValueChange={(c) => set({ turnoverCents: c ?? 0 })} />
                        </Field>
                        <Field label="Effectif moyen cumulé du groupe" htmlFor="approval-group-headcount" optional>
                          <NumberInput id="approval-group-headcount" value={value?.averageHeadcount ?? null} onChange={(n) => set({ averageHeadcount: n ?? 0 })} />
                        </Field>
                      </div>
                    )
                  }}
                />
              ) : null}
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Taille de la société et dépôt</CardTitle>
          <CardDescription>
            D&apos;après les écritures&nbsp;: chiffre d&apos;affaires <Amount value={euros(context.figures.revenueCents)} />, total du bilan <Amount value={euros(context.figures.totalAssetsCents)} />. Catégorie suggérée&nbsp;:{' '}
            {SIZE_LABELS[pack.size.proposed].toLowerCase()}
            {pack.size.certain ? '' : ', à confirmer'}.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Effectif moyen"
            htmlFor="approval-employees"
            hint={
              context.companyFacts?.averageHeadcount !== null && context.companyFacts?.averageHeadcount !== undefined
                ? `Calculé par la paie de Kledg : ${String(context.companyFacts.averageHeadcount).replace('.', ',')} (moyenne des mois de l’exercice, C. com. art. D123-200), retenu pour la catégorie.`
                : 'Kledg ne le calcule pas sans la paie de l’exercice : saisissez-le.'
            }
          >
            <Controller control={control} name="size.employees" render={({ field }) => <NumberInput id="approval-employees" value={field.value ?? null} onChange={field.onChange} />} />
          </Field>
          <Field
            label="Catégorie retenue"
            htmlFor="approval-category"
            help={sizeRuleHelp(context.fiscalYear.startDate)}
          >
            <Controller
              control={control}
              name="size.category"
              render={({ field }) => (
                <Choice id="approval-category" value={field.value ?? ''} onChange={field.onChange} options={Object.entries(SIZE_LABELS).map(([value, label]) => ({ value, label }))} />
              )}
            />
          </Field>
          {regime.filing.required ? (
            <>
              <Field label="La société contrôle une autre société ou est contrôlée par une société" htmlFor="approval-group" hint="Groupe au sens de l'article L. 233-16 du Code de commerce, qu'il établisse ou non des comptes consolidés.">
                <YesNo control={control} name="groupMember" id="approval-group" />
              </Field>
              <Field label="Publication" htmlFor="approval-confidentiality" help="Option de confidentialité au dépôt (C. com. art. L. 232-25).">
                <Controller
                  control={control}
                  name="confidentiality"
                  render={({ field }) => (
                    <Choice
                      id="approval-confidentiality"
                      value={field.value ?? 'none'}
                      onChange={field.onChange}
                      options={pack.confidentiality.choices.map((c) => ({ value: c.value, label: c.label, disabled: !c.available && c.value !== field.value }))}
                    />
                  )}
                />
              </Field>
              <Field label="Dépôt en ligne" htmlFor="approval-online" hint="Deux mois au lieu d'un pour déposer.">
                <YesNo control={control} name="filedOnline" id="approval-online" />
              </Field>
            </>
          ) : null}
          <div className="flex items-center gap-2 sm:col-span-2">
            <Controller
              control={control}
              name="excludedEntity"
              render={({ field }) => <Checkbox id="approval-excluded" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
            />
            <Label htmlFor="approval-excluded">Établissement de crédit, assurance, société cotée ou organisme faisant appel à la générosité publique</Label>
          </div>
          <Field label="Date d'approbation des comptes" htmlFor="approval-approved" hint="Elle fixe la date limite de dépôt dans les échéances.">
            <Controller control={control} name="approvedOn" render={({ field }) => <DateInput id="approval-approved" value={field.value ?? ''} onValueChange={field.onChange} />} />
          </Field>
          {regime.filing.required ? (
            <Field label="Date de dépôt au greffe" htmlFor="approval-filed">
              <Controller control={control} name="filedOn" render={({ field }) => <DateInput id="approval-filed" value={field.value ?? ''} onValueChange={field.onChange} />} />
            </Field>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{regime.form === 'SCI' ? 'Rapport écrit de la gérance' : 'Rapport de gestion'}</CardTitle>
          <CardDescription>{pack.managementReport.reason || 'Indiquez la catégorie de la société.'}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {pack.managementReport.required !== true ? (
            <div className="flex items-center gap-2">
              <Controller
                control={control}
                name="managementReport.produce"
                render={({ field }) => <Checkbox id="report-produce" checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
              />
              <Label htmlFor="report-produce">Établir le rapport quand même</Label>
            </div>
          ) : null}
          {showReport || category === 'medium' || category === 'large' ? (
            <>
              <Field label="Activité et situation de la société" htmlFor="report-activity">
                <Textarea id="report-activity" rows={5} {...register('managementReport.activity')} />
              </Field>
              {regime.form !== 'SCI' ? (
                <>
                  <Field label="Événements importants depuis la clôture" htmlFor="report-events" hint="Écrivez « Aucun » s'il n'y en a pas.">
                    <Textarea id="report-events" rows={3} {...register('managementReport.postClosingEvents')} />
                  </Field>
                  <Field label="Recherche et développement" htmlFor="report-research" hint="Écrivez « Aucune » s'il n'y en a pas.">
                    <Textarea id="report-research" rows={3} {...register('managementReport.research')} />
                  </Field>
                  <Field label="Situation d'endettement" htmlFor="report-debt" hint="C. com. art. L. 232-1, II, 1°." optional={pack.managementReport.required !== true}>
                    <Textarea id="report-debt" rows={3} {...register('managementReport.debt')} />
                  </Field>
                  <Field label="Succursales existantes" htmlFor="report-branches" hint="Écrivez « Aucune » s'il n'y en a pas (C. com. art. L. 232-1, II, 3°)." optional={pack.managementReport.required !== true}>
                    <Textarea id="report-branches" rows={2} {...register('managementReport.branches')} />
                  </Field>
                  {pack.managementReport.keyIndicators ? (
                    <Field
                      label="Indicateurs clés de performance"
                      htmlFor="report-key-indicators"
                      hint="Indicateurs de nature financière et, le cas échéant, non financière ayant trait à l'activité, dans la mesure nécessaire à la compréhension de la situation (C. com. art. L. 232-1, II, 4°)."
                      optional={pack.managementReport.required !== true}
                    >
                      <Textarea id="report-key-indicators" rows={3} {...register('managementReport.keyIndicators')} />
                    </Field>
                  ) : null}
                  <Field label="Principaux risques et incertitudes" htmlFor="report-risks" hint="C. com. art. L. 232-1, II, 5°." optional={pack.managementReport.required !== true}>
                    <Textarea id="report-risks" rows={3} {...register('managementReport.risks')} />
                  </Field>
                  {pack.managementReport.patronage ? (
                    <Field
                      label="Mécénat"
                      htmlFor="report-patronage"
                      optional={pack.managementReport.required !== true}
                      hint={
                        <>
                          Dons ouvrant droit à la réduction d&apos;impôt (CGI art. 238 bis), bénéficiaires, actions soutenues, effets attendus et contreparties reçues&nbsp;; «&nbsp;Aucun&nbsp;» s&apos;il n&apos;y en a pas (C. com. art. L. 232-1, II, 5° bis, rapports établis depuis le 1er janvier 2027).
                          {context.figures.donationsCents ? (
                            <>
                              {' '}
                              Dons comptabilisés sur l&apos;exercice (6238, 6713)&nbsp;: <Amount value={euros(context.figures.donationsCents)} />.
                            </>
                          ) : null}
                        </>
                      }
                    >
                      <Textarea id="report-patronage" rows={3} {...register('managementReport.patronage')} />
                    </Field>
                  ) : null}
                  {pack.managementReport.financialInstruments ? (
                    <Field
                      label="Instruments financiers et exposition aux risques"
                      htmlFor="report-financial-instruments"
                      hint="Objectifs et politique de gestion des risques financiers, exposition aux risques de prix, de crédit, de liquidité et de trésorerie, lorsque cela est pertinent (C. com. art. L. 232-1, II, 6°)."
                      optional={pack.managementReport.required !== true}
                    >
                      <Textarea id="report-financial-instruments" rows={3} {...register('managementReport.financialInstruments')} />
                    </Field>
                  ) : null}
                  {pack.managementReport.intangibleResources ? (
                    <Field label="Ressources incorporelles essentielles" htmlFor="report-intangible" hint={"Grande entreprise\u00a0: ressources dont dépend le modèle commercial et en quoi elles créent de la valeur (C. com. art. L. 232-1, II, 7°)."} optional={pack.managementReport.required !== true}>
                      <Textarea id="report-intangible" rows={3} {...register('managementReport.intangibleResources')} />
                    </Field>
                  ) : null}
                  <Field
                    label="Prises de participation et de contrôle de l'exercice"
                    htmlFor="report-participations"
                    optional={pack.managementReport.required !== true}
                    hint={
                      <>
                        Participation de plus {STAKE_FRACTIONS} du capital d&apos;une société ayant son siège en France, ou prise de contrôle&nbsp;; «&nbsp;Aucune&nbsp;» s&apos;il n&apos;y en a pas (C. com. art. L. 233-6).
                        {context.figures.participationsAcquiredCents ? (
                          <>
                            {' '}
                            {/* LAW-MISSING: the accounts of the participations (261, 266), PCG list art. 1121-1: no article assigns them; lib reads their debits */}
                            Débits des comptes 261 et 266 sur l&apos;exercice&nbsp;: <Amount value={euros(context.figures.participationsAcquiredCents)} />.
                          </>
                        ) : null}
                      </>
                    }
                  >
                    <Textarea id="report-participations" rows={3} {...register('managementReport.participations')} />
                  </Field>
                  <fieldset className="space-y-3">
                    <legend className="flex items-center gap-1 text-sm font-medium">
                      Participations dont la part a changé pendant l&apos;exercice
                      <HelpTip term="Article L. 233-6 du Code de commerce">
                        Indiquez la part du capital détenue à l&apos;ouverture et à la clôture de l&apos;exercice&nbsp;: Kledg repère les seuils franchis (plus {STAKE_FRACTIONS} du capital d&apos;une société ayant son siège en France) et écrit la mention dans le rapport.
                      </HelpTip>
                    </legend>
                    {stakes.fields.map((f, index) => {
                      const outcome = stakeOutcome({
                        seatInFrance: stakeValues[index]?.seatInFrance ?? true,
                        openingPercent: stakeValues[index]?.openingPercent ?? 0,
                        closingPercent: stakeValues[index]?.closingPercent ?? 0,
                        controlTaken: stakeValues[index]?.controlTaken ?? false,
                      }, context.fiscalYear.endDate)
                      return (
                        <div key={f.id} className="space-y-2 rounded-md border p-3">
                          <div className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_8rem_auto]">
                            <Field label="Société" htmlFor={`stake-company-${index}`}>
                              <Input id={`stake-company-${index}`} autoComplete="off" {...register(`stakesTaken.${index}.company`)} />
                            </Field>
                            <Field label="Part à l'ouverture (%)" htmlFor={`stake-opening-${index}`}>
                              <Controller
                                control={control}
                                name={`stakesTaken.${index}.openingPercent`}
                                render={({ field }) => <PercentInput id={`stake-opening-${index}`} value={field.value} onChange={field.onChange} />}
                              />
                            </Field>
                            <Field label="Part à la clôture (%)" htmlFor={`stake-closing-${index}`}>
                              <Controller
                                control={control}
                                name={`stakesTaken.${index}.closingPercent`}
                                render={({ field }) => <PercentInput id={`stake-closing-${index}`} value={field.value} onChange={field.onChange} />}
                              />
                            </Field>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label="Retirer cette participation" title="Retirer" onClick={() => stakes.remove(index)}>
                              <Trash2 aria-hidden />
                            </Button>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                            <div className="flex items-center gap-2">
                              <Controller
                                control={control}
                                name={`stakesTaken.${index}.seatInFrance`}
                                render={({ field }) => <Checkbox id={`stake-france-${index}`} checked={field.value !== false} onCheckedChange={(c) => field.onChange(c === true)} />}
                              />
                              <Label htmlFor={`stake-france-${index}`}>Siège social en France</Label>
                            </div>
                            <div className="flex items-center gap-2">
                              <Controller
                                control={control}
                                name={`stakesTaken.${index}.controlTaken`}
                                render={({ field }) => <Checkbox id={`stake-control-${index}`} checked={Boolean(field.value)} onCheckedChange={(c) => field.onChange(c === true)} />}
                              />
                              <Label htmlFor={`stake-control-${index}`}>Contrôle pris pendant l&apos;exercice</Label>
                            </div>
                          </div>
                          <p className="text-muted-foreground text-xs" data-testid={`stake-outcome-${index}`}>
                            {outcome.mentionRequired
                              ? outcome.crossed.length > 0
                                ? `Seuil franchi\u00a0: plus ${outcome.crossed.map((id) => STAKE_THRESHOLDS.find((t) => t.id === id)?.of).join(', ')} du capital. Mention portée au rapport (C. com. art. L. 233-6).`
                                : 'Prise de contrôle\u00a0: mention portée au rapport (C. com. art. L. 233-6).'
                              : stakeValues[index]?.seatInFrance === false
                                ? 'Siège hors de France\u00a0: l’article L. 233-6 ne demande pas de mention.'
                                : 'Aucun seuil franchi pendant l’exercice\u00a0: pas de mention à porter au rapport.'}
                          </p>
                        </div>
                      )
                    })}
                    {stakes.fields.length < 50 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => stakes.append({ company: '', seatInFrance: true, openingPercent: 0, closingPercent: 0, controlTaken: false })}
                      >
                        <Plus aria-hidden />
                        Ajouter une participation
                      </Button>
                    ) : null}
                  </fieldset>
                </>
              ) : null}
              {pack.managementReport.paymentDelays ? <PaymentDelaysSummary delays={pack.managementReport.paymentDelays} /> : null}
              <Field label="Évolution prévisible et perspectives" htmlFor="report-outlook">
                <Textarea id="report-outlook" rows={3} {...register('managementReport.outlook')} />
              </Field>
            </>
          ) : null}
        </CardContent>
      </Card>

      {formState.isDirty ? (
        <div className="bg-background sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-sm">
          <span className="text-sm">Modifications non enregistrées</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => reset(defaults)}>
              Annuler les modifications
            </Button>
            <Button type="submit" loading={saving}>
              Enregistrer
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <Button type="submit" variant="outline" loading={saving}>
            Enregistrer
          </Button>
        </div>
      )}
    </form>
  )
}
