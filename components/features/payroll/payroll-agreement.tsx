'use client'

import * as React from 'react'
import { ExternalLink } from 'lucide-react'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field } from '@/components/shared'
import {
  AGREEMENT_CATEGORIES,
  AGREEMENT_CATEGORY_LABELS,
  agreementTitle,
  agreementUrl,
  heldAgreement,
  heldAgreements,
  NO_AGREEMENT,
  WORKING_TIME_ARRANGEMENT_LABELS,
  WORKING_TIME_ARRANGEMENTS,
  type AgreementCategory,
  type WorkingTimeArrangement,
} from '@/lib/payroll/collective-agreement'

const OTHER = 'other'
const COMPANY = 'company'

/**
 * The IDCC of the collective agreement: one of the agreements Kledg checks, another one typed (four characters), or
 * none (9999). On a contract, `companyDefault` offers the agreement of the company's main activity (the value '').
 */
export function AgreementSelect({ id, value, onChange, companyDefault = false }: { id: string; value: string; onChange: (idcc: string) => void; companyDefault?: boolean }) {
  const held = heldAgreements()
  const choice = value === '' ? (companyDefault ? COMPANY : '') : value === NO_AGREEMENT || held.some((a) => a.idcc === value) ? value : OTHER
  const [other, setOther] = React.useState(choice === OTHER)
  const shown = other ? OTHER : choice
  return (
    <div className="space-y-2">
      <Select
        value={shown}
        onValueChange={(v) => {
          setOther(v === OTHER)
          onChange(v === OTHER ? (held.some((a) => a.idcc === value) || value === NO_AGREEMENT ? '' : value) : v === COMPANY ? '' : v)
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="Choisir" />
        </SelectTrigger>
        <SelectContent>
          {companyDefault ? <SelectItem value={COMPANY}>Celle de l’activité principale de la société</SelectItem> : null}
          {held.map((a) => (
            <SelectItem key={a.idcc} value={a.idcc}>
              {a.name} (IDCC {a.idcc})
            </SelectItem>
          ))}
          <SelectItem value={OTHER}>Autre convention (IDCC à saisir)</SelectItem>
          <SelectItem value={NO_AGREEMENT}>Aucune convention collective (9999)</SelectItem>
        </SelectContent>
      </Select>
      {shown === OTHER ? <Input aria-label="IDCC de la convention" placeholder="IDCC, 1517 par exemple" value={value} onChange={(e) => onChange(e.target.value.trim().toUpperCase())} maxLength={4} /> : null}
    </div>
  )
}

/** The classification of a contract, as typed. */
export interface ClassificationForm {
  category: string
  coefficient: string
  level: string
  echelon: string
  welcomePeriod: boolean
  arrangement: string
}

export function classificationForm(c: { agreementCategory: AgreementCategory | null; agreementCoefficient: number | null; agreementLevel: number | null; agreementEchelon: number | null; agreementWelcomePeriod: boolean; workingTimeArrangement: WorkingTimeArrangement | null } | undefined): ClassificationForm {
  return {
    category: c?.agreementCategory ?? '',
    coefficient: c?.agreementCoefficient === null || c?.agreementCoefficient === undefined ? '' : String(c.agreementCoefficient),
    level: c?.agreementLevel === null || c?.agreementLevel === undefined ? '' : String(c.agreementLevel),
    echelon: c?.agreementEchelon === null || c?.agreementEchelon === undefined ? '' : String(c.agreementEchelon),
    welcomePeriod: c?.agreementWelcomePeriod ?? false,
    arrangement: c?.workingTimeArrangement ?? '',
  }
}

const whole = (v: string) => (v.trim() === '' ? null : Number.isInteger(Number(v)) ? Number(v) : NaN)

/** The body of the classification; a field the agreement does not take is cleared. */
export function classificationBody(idcc: string, f: ClassificationForm) {
  const fields = heldAgreement(idcc)?.fields ?? []
  return {
    agreementCategory: fields.includes('category') && f.category ? f.category : null,
    agreementCoefficient: fields.includes('coefficient') ? whole(f.coefficient) : null,
    agreementLevel: fields.includes('level') ? whole(f.level) : null,
    agreementEchelon: fields.includes('echelon') ? whole(f.echelon) : null,
    agreementWelcomePeriod: fields.includes('welcomePeriod') && f.welcomePeriod,
    workingTimeArrangement: fields.includes('arrangement') && f.arrangement ? f.arrangement : null,
  }
}

/** The fields of the classification the agreement `idcc` takes (none for an agreement Kledg does not check). */
export function ClassificationFields({ idcc, form, set, prefix }: { idcc: string; form: ClassificationForm; set: (patch: Partial<ClassificationForm>) => void; prefix: string }) {
  const held = heldAgreement(idcc)
  if (!held) return null
  const has = (f: string) => held.fields.includes(f as never)
  return (
    <>
      {has('category') ? (
        <Field label="Catégorie" htmlFor={`${prefix}-category`} hint="Dans la grille de la convention.">
          <Select value={form.category} onValueChange={(category) => set({ category })}>
            <SelectTrigger id={`${prefix}-category`} className="w-full">
              <SelectValue placeholder="Choisir" />
            </SelectTrigger>
            <SelectContent>
              {AGREEMENT_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {AGREEMENT_CATEGORY_LABELS[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
      {has('coefficient') ? (
        <Field label="Coefficient" htmlFor={`${prefix}-coefficient`} hint="Celui du poste, 240 ou 130 par exemple.">
          <Input id={`${prefix}-coefficient`} inputMode="numeric" value={form.coefficient} onChange={(e) => set({ coefficient: e.target.value })} />
        </Field>
      ) : null}
      {has('level') ? (
        <Field label="Niveau" htmlFor={`${prefix}-level`} hint={held.idcc === '1979' ? 'De 1 à 5 (niveaux I à V).' : 'De 1 à 9.'}>
          <Input id={`${prefix}-level`} inputMode="numeric" value={form.level} onChange={(e) => set({ level: e.target.value })} />
        </Field>
      ) : null}
      {has('echelon') ? (
        <Field label="Échelon" htmlFor={`${prefix}-echelon`} hint="De 1 à 3.">
          <Input id={`${prefix}-echelon`} inputMode="numeric" value={form.echelon} onChange={(e) => set({ echelon: e.target.value })} />
        </Field>
      ) : null}
      {has('welcomePeriod') ? (
        <div className="flex items-center gap-2 self-end pb-2">
          <Checkbox id={`${prefix}-welcome`} checked={form.welcomePeriod} onCheckedChange={(c) => set({ welcomePeriod: c === true })} />
          <Label htmlFor={`${prefix}-welcome`} className="font-normal">
            En période d’accueil (niveaux 1 à 4)
          </Label>
        </div>
      ) : null}
      {has('arrangement') ? (
        <Field label="Modalité de temps de travail" htmlFor={`${prefix}-arrangement`} hint="Accord du 22 juin 1999 sur la durée du travail.">
          <Select value={form.arrangement || 'standard'} onValueChange={(arrangement) => set({ arrangement })}>
            <SelectTrigger id={`${prefix}-arrangement`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WORKING_TIME_ARRANGEMENTS.map((a) => (
                <SelectItem key={a} value={a}>
                  {WORKING_TIME_ARRANGEMENT_LABELS[a][0].toUpperCase() + WORKING_TIME_ARRANGEMENT_LABELS[a].slice(1)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
    </>
  )
}

/** The agreement that applies, with its text on KALI and whether Kledg checks its minimum wages. */
export function AgreementLink({ idcc, classification }: { idcc: string | null; classification?: string | null }) {
  if (!idcc || idcc === NO_AGREEMENT) return <span>Aucune convention collective</span>
  const held = heldAgreement(idcc) !== null
  return (
    <span>
      <a href={agreementUrl(idcc)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
        {agreementTitle(idcc)}
        <ExternalLink aria-hidden className="size-3" />
      </a>
      {classification ? `, ${classification}` : ''}
      {held ? null : <span className="text-warning ml-2 text-xs">Salaires minima non vérifiés par Kledg</span>}
    </span>
  )
}
