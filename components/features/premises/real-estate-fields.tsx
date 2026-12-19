'use client'

import * as React from 'react'
import { Plus, Trash2 } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field } from '@/components/shared'
import type { Occupancy } from '@/lib/premises/law-missing'
import { PROPERTY_RIGHTS, RENTAL_INCOME_EXEMPTIONS, ROLL_NOTICE_TAXES, type RollNoticeTax } from '@/lib/premises/real-estate-kinds'
import type { IdfPremises, Letting, PropertyChange, RealEstate, RollNotice } from '@/lib/premises/schemas'

const RIGHT_LABELS: Record<(typeof PROPERTY_RIGHTS)[number], string> = {
  owner: 'Pleine propriété',
  bareOwner: 'Nue-propriété (bien grevé d’usufruit)',
  usufructuary: 'Usufruit',
  lessorUnderRealRightLease: 'Propriétaire d’un bien donné en bail réel (emphytéotique, à construction...)',
  lesseeUnderRealRightLease: 'Preneur d’un bail réel (emphytéote, preneur à construction...)',
  coownershipCompanyMember: 'Associé d’une société immobilière de copropriété',
  coownershipCompany: 'Société immobilière de copropriété',
  trustSettlor: 'Constituant d’une fiducie',
  trustee: 'Fiduciaire',
}

export const NOTICE_TAX_LABELS: Record<RollNoticeTax, string> = { propertyTax: 'Taxe foncière', housingTax: 'Taxe d’habitation', vacancyTax: 'Taxe sur les logements vacants' }

const EXEMPTION_LABELS: Record<(typeof RENTAL_INCOME_EXEMPTIONS)[number], string> = {
  'lease-to-state': 'Location à l’État, une collectivité ou un établissement public',
  'social-aid': 'Location à un organisme d’aide sociale ou de santé',
  'life-or-unlimited-lease': 'Bail à vie ou à durée illimitée',
  'public-or-hlm-building': 'Immeuble d’un organisme public ou HLM',
  'agricultural-or-buyback': 'Bail rural ou location-accession',
  'mixed-economy-or-mines': 'Société d’économie mixte ou exploitation minière',
  'holiday-village': 'Village de vacances ou maison familiale',
  'non-profit': 'Organisme sans but lucratif',
  'anah-rehabilitation': 'Logement réhabilité avec l’ANAH',
  'vacancy-and-agreement': 'Logement vacant remis en location sous convention',
}

const IDF_FIELDS: Array<{ key: 'offices' | 'shops' | 'storage' | 'parking'; label: string }> = [
  { key: 'offices', label: 'Bureaux (m²)' },
  { key: 'shops', label: 'Locaux commerciaux (m²)' },
  { key: 'storage', label: 'Locaux de stockage (m²)' },
  { key: 'parking', label: 'Surfaces de stationnement (m²)' },
]

const digits = (v: string) => v.replace(/\D/g, '')
const numberOrUndefined = (v: string) => (v === '' ? undefined : Number(v))

function Check({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  )
}

/**
 * The real-estate facts of a premises (lib/premises/schemas.ts
 * RealEstateSchema): the right and the market value of owned premises, a
 * dwelling and its occupation, vacancy, Île-de-France surfaces, the avis
 * received and the works. A furnished dwelling nobody has as main
 * residence can be any premises the company has at its disposal.
 */
export function RealEstateFields({ id, occupancy, value, onChange }: { id: string; occupancy: Occupancy; value: RealEstate; onChange: (v: RealEstate) => void }) {
  const set = <K extends keyof RealEstate>(key: K, v: RealEstate[K]) => onChange({ ...value, [key]: v })
  const owned = occupancy === 'owned'
  const idf = value.idf ?? null
  const setIdf = (patch: Partial<IdfPremises> | null) => set('idf', patch === null ? null : { ...(idf ?? { district: 1 }), ...patch })
  const notices = value.notices ?? []
  const changes = value.changes ?? []
  const setNotice = (i: number, patch: Partial<RollNotice>) => set('notices', notices.map((n, j) => (j === i ? { ...n, ...patch } : n)))
  const setChange = (i: number, patch: Partial<PropertyChange>) => set('changes', changes.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const year = new Date().getFullYear()

  return (
    <fieldset className="grid gap-3 rounded-md border p-3 sm:col-span-2 sm:grid-cols-2">
      <legend className="px-1 text-sm font-medium">Impôts immobiliers</legend>
      <div className="sm:col-span-2">
        <Check id={`re-furnished-${id}`} label="Logement meublé qui n’est la résidence principale de personne (logement du dirigeant, des invités)" checked={value.furnishedNotMainResidence ?? false} onChange={(v) => set('furnishedNotMainResidence', v)} />
      </div>
      {owned ? (
        <>
          <Field label="Droit de la société sur le local" htmlFor={`re-right-${id}`}>
            <Select value={value.right ?? 'owner'} onValueChange={(v) => set('right', v as RealEstate['right'])}>
              <SelectTrigger id={`re-right-${id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROPERTY_RIGHTS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {RIGHT_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Valeur vénale au 1er janvier (taxe de 3 %)" htmlFor={`re-value-${id}`} optional>
            <AmountInput id={`re-value-${id}`} value={value.marketValueCents ?? null} onValueChange={(v) => set('marketValueCents', v)} />
          </Field>
          <div className="space-y-2 sm:col-span-2">
            <Check id={`re-own-use-${id}`} label="Utilisé pour la propre activité de la société (ni loué ni mis à disposition)" checked={value.ownBusinessUse ?? true} onChange={(v) => set('ownBusinessUse', v)} />
            <Check id={`re-dwelling-${id}`} label="Local d’habitation (déclaration d’occupation, vacance)" checked={value.dwelling ?? false} onChange={(v) => set('dwelling', v)} />
            {value.ownBusinessUse === false ? (
              <Check
                id={`re-let-${id}`}
                label="Donné en location par la société (contribution sur les revenus locatifs)"
                checked={Boolean(value.letting)}
                onChange={(v) => set('letting', v ? { buildingCompletedOn: '', subjectToVat: false, incomeAccountCode: null, annualRentCents: null, exemption: null } : null)}
              />
            ) : null}
          </div>
          {value.ownBusinessUse === false && value.letting ? <LettingFields id={id} value={value.letting} onChange={(v) => set('letting', v)} /> : null}
          {value.dwelling ? (
            <>
              <Field label="Dernier changement d’occupation (nouveau locataire, départ)" htmlFor={`re-changed-${id}`} optional>
                <DateInput id={`re-changed-${id}`} value={value.occupancyChangedOn ?? ''} onValueChange={(v) => set('occupancyChangedOn', v || null)} />
              </Field>
              <Field label="Dernière déclaration d’occupation (Gérer mes biens immobiliers)" htmlFor={`re-declared-${id}`} optional>
                <DateInput id={`re-declared-${id}`} value={value.occupancyDeclaredOn ?? ''} onValueChange={(v) => set('occupancyDeclaredOn', v || null)} />
              </Field>
              <Field label="Vacant depuis le" htmlFor={`re-vacant-${id}`} optional>
                <DateInput id={`re-vacant-${id}`} value={value.vacantSince ?? ''} onValueChange={(v) => set('vacantSince', v || null)} />
              </Field>
              <Field label="Valeur locative (avis de taxe foncière)" htmlFor={`re-rental-${id}`} optional>
                <AmountInput id={`re-rental-${id}`} value={value.rentalValueCents ?? null} onValueChange={(v) => set('rentalValueCents', v)} />
              </Field>
              {value.vacantSince ? (
                <>
                  <Field label="Première année d’imposition à la taxe sur les logements vacants" htmlFor={`re-first-${id}`} optional>
                    <Input id={`re-first-${id}`} value={value.vacancyFirstTaxedYear ? String(value.vacancyFirstTaxedYear) : ''} onChange={(e) => set('vacancyFirstTaxedYear', digits(e.target.value) ? Number(digits(e.target.value)) : null)} inputMode="numeric" maxLength={4} />
                  </Field>
                  <div className="space-y-2">
                    <Check id={`re-instituted-${id}`} label="Commune où la taxe sur les logements vacants s’applique" checked={value.vacancyTaxInstituted ?? false} onChange={(v) => set('vacancyTaxInstituted', v)} />
                    <Check id={`re-involuntary-${id}`} label="Vacance indépendante de la volonté de la société" checked={value.vacancyInvoluntary ?? false} onChange={(v) => set('vacancyInvoluntary', v)} />
                  </div>
                </>
              ) : null}
            </>
          ) : null}
          <div className="sm:col-span-2">
            <Check id={`re-idf-${id}`} label="Bureaux, commerces, stockage ou stationnement en Île-de-France" checked={idf !== null} onChange={(v) => setIdf(v ? {} : null)} />
          </div>
          {idf ? (
            <>
              <Field label="Circonscription tarifaire de la commune" htmlFor={`re-district-${id}`}>
                <Select value={String(idf.district)} onValueChange={(v) => setIdf({ district: Number(v) as IdfPremises['district'] })}>
                  <SelectTrigger id={`re-district-${id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4].map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        Circonscription {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="space-y-2">
                <Check id={`re-dsu-${id}`} label="Commune éligible à la DSU et au FSRIF l’année précédente" checked={idf.dsuAndFsrif ?? false} onChange={(v) => setIdf({ dsuAndFsrif: v })} />
                <Check id={`re-reduced-${id}`} label="Tarif réduit des bureaux (organismes du VI, 1, a)" checked={idf.reducedOfficeRate ?? false} onChange={(v) => setIdf({ reducedOfficeRate: v })} />
              </div>
              {IDF_FIELDS.map(({ key, label }) => (
                <Field key={key} label={label} htmlFor={`re-idf-${key}-${id}`} optional>
                  <Input id={`re-idf-${key}-${id}`} value={idf[key] !== undefined ? String(idf[key]) : ''} onChange={(e) => setIdf({ [key]: numberOrUndefined(digits(e.target.value)) })} inputMode="numeric" maxLength={7} />
                </Field>
              ))}
            </>
          ) : null}
          <div className="space-y-2 sm:col-span-2">
            <p className="text-sm font-medium">Travaux et changements (constructions, agrandissements, changement d’usage)</p>
            {changes.map((c, i) => (
              <div key={i} className="grid items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <Field label="Nature" htmlFor={`re-change-label-${i}-${id}`}>
                  <Input id={`re-change-label-${i}-${id}`} value={c.label} onChange={(e) => setChange(i, { label: e.target.value })} maxLength={200} />
                </Field>
                <Field label="Achevés le" htmlFor={`re-change-done-${i}-${id}`}>
                  <DateInput id={`re-change-done-${i}-${id}`} value={c.completedOn} onValueChange={(v) => setChange(i, { completedOn: v })} />
                </Field>
                <Field label="Déclarés le" htmlFor={`re-change-filed-${i}-${id}`} optional>
                  <DateInput id={`re-change-filed-${i}-${id}`} value={c.filedOn ?? ''} onValueChange={(v) => setChange(i, { filedOn: v || null })} />
                </Field>
                <Button variant="ghost" size="sm" aria-label="Retirer ce changement" onClick={() => set('changes', changes.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => set('changes', [...changes, { label: '', completedOn: '', filedOn: null }])}>
              <Plus aria-hidden />
              Ajouter un changement
            </Button>
          </div>
        </>
      ) : null}
      {owned || value.furnishedNotMainResidence ? (
        <div className="space-y-2 sm:col-span-2">
          <p className="text-sm font-medium">Avis d’imposition reçus</p>
          {notices.map((n, i) => (
            <div key={i} className="grid items-end gap-2 sm:grid-cols-[0.6fr_1.4fr_1fr_1fr_1fr_auto]">
              <Field label="Année" htmlFor={`re-notice-year-${i}-${id}`}>
                <Input id={`re-notice-year-${i}-${id}`} value={String(n.year)} onChange={(e) => setNotice(i, { year: Number(digits(e.target.value)) || year })} inputMode="numeric" maxLength={4} />
              </Field>
              <Field label="Impôt" htmlFor={`re-notice-tax-${i}-${id}`}>
                <Select value={n.tax} onValueChange={(v) => setNotice(i, { tax: v as RollNoticeTax })}>
                  <SelectTrigger id={`re-notice-tax-${i}-${id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLL_NOTICE_TAXES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {NOTICE_TAX_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Montant" htmlFor={`re-notice-amount-${i}-${id}`}>
                <AmountInput id={`re-notice-amount-${i}-${id}`} value={n.amountCents} onValueChange={(v) => setNotice(i, { amountCents: v ?? 0 })} />
              </Field>
              <Field label="Mise en recouvrement" htmlFor={`re-notice-assessed-${i}-${id}`}>
                <DateInput id={`re-notice-assessed-${i}-${id}`} value={n.assessedOn} onValueChange={(v) => setNotice(i, { assessedOn: v })} />
              </Field>
              <Field label="Payé le" htmlFor={`re-notice-paid-${i}-${id}`} optional>
                <DateInput id={`re-notice-paid-${i}-${id}`} value={n.paidOn ?? ''} onValueChange={(v) => setNotice(i, { paidOn: v || null })} />
              </Field>
              <Button variant="ghost" size="sm" aria-label="Retirer cet avis" onClick={() => set('notices', notices.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => set('notices', [...notices, { year, tax: owned ? 'propertyTax' : 'housingTax', amountCents: 0, assessedOn: '', paidOn: null }])}>
            <Plus aria-hidden />
            Ajouter un avis
          </Button>
        </div>
      ) : null}
    </fieldset>
  )
}

/** The letting of owned premises (lib/premises/schemas.ts LettingSchema): what the contribution sur les revenus locatifs needs (CGI art. 234 nonies). */
function LettingFields({ id, value, onChange }: { id: string; value: Letting; onChange: (v: Letting) => void }) {
  const set = <K extends keyof Letting>(key: K, v: Letting[K]) => onChange({ ...value, [key]: v })
  return (
    <>
      <Field label="Achèvement de l’immeuble" htmlFor={`re-completed-${id}`}>
        <DateInput id={`re-completed-${id}`} value={value.buildingCompletedOn} onValueChange={(v) => set('buildingCompletedOn', v)} />
      </Field>
      <Field label="Compte des loyers" htmlFor={`re-income-account-${id}`} optional>
        <Input id={`re-income-account-${id}`} value={value.incomeAccountCode ?? ''} onChange={(e) => set('incomeAccountCode', digits(e.target.value) || null)} inputMode="numeric" maxLength={10} placeholder="752" />
      </Field>
      <Field label="Loyer annuel (si le compte porte d’autres loyers)" htmlFor={`re-rent-${id}`} optional>
        <AmountInput id={`re-rent-${id}`} value={value.annualRentCents ?? null} onValueChange={(v) => set('annualRentCents', v)} />
      </Field>
      <Field label="Autre motif d’exonération" htmlFor={`re-exemption-${id}`} optional>
        <Select value={value.exemption ?? 'none'} onValueChange={(v) => set('exemption', v === 'none' ? null : (v as Letting['exemption']))}>
          <SelectTrigger id={`re-exemption-${id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Aucun</SelectItem>
            {RENTAL_INCOME_EXEMPTIONS.map((e) => (
              <SelectItem key={e} value={e}>
                {EXEMPTION_LABELS[e]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Check id={`re-vat-${id}`} label="Location soumise à la TVA (par option ou de plein droit)" checked={value.subjectToVat} onChange={(v) => set('subjectToVat', v)} />
      </div>
    </>
  )
}
