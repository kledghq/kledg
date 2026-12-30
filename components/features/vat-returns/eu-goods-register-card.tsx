'use client'

import * as React from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { AmountInput } from '@/components/ui/amount-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, Field, formatDisplayDate } from '@/components/shared'
import { euros, useJson } from '@/components/features/year-end/shared'
import { responseError } from '@/hooks/use-cursor-list'
import { foreignVatCountriesOn } from '@/lib/invoices/foreign-vat'
import { memberStateLabel } from '@/lib/invoices/oss'
import { localDateToIso } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { EU_REGISTER_LABELS, EU_REGISTER_SITUATIONS } from '@/lib/vat-returns/eu-goods-register'
import type { EuGoodsRegisterView } from '@/lib/vat-returns/eu-goods-register.service'

interface Draft {
  situation: (typeof EU_REGISTER_SITUATIONS)[number]
  memberState: string
  movedOn: string
  description: string
  quantity: string
  valueCents: number | null
  counterparty: string
  closedOn: string
}

const EMPTY: Draft = { situation: 'sentForTemporaryUseOrWorks', memberState: 'DE', movedOn: '', description: '', quantity: '', valueCents: null, counterparty: '', closedOn: '' }

/**
 * The register of the company's own goods moved with another member state
 * without a sale (CGI art. 286 quater; CIBS art. L216-42 and L216-43 from
 * 2027), which no invoice shows: the user records each movement, Kledg says
 * from the Catala modules of @kledg/law (Cgi_286_quater, Cibs_l216_42,
 * Cibs_l216_43) whether the register is due and gives the fines of
 * Cgi_1788_a (lib/vat-returns/eu-goods-register.ts).
 * Shown once a movement is recorded, or when the period trades goods with
 * other member states.
 */
export function EuGoodsRegisterCard({ companyId, canWrite, suggested }: { companyId: string; canWrite: boolean; /** The period trades goods with other member states (the eu-registers check): shown even when empty. */ suggested: boolean }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}/vat-returns/eu-goods-register`
  const { data, error, reload } = useJson<EuGoodsRegisterView>(base, 'Le registre des biens déplacés ne s’est pas chargé.')
  const [draft, setDraft] = React.useState<Draft | null>(null)
  const [saving, setSaving] = React.useState(false)
  if (error || !Array.isArray(data?.entries) || (!suggested && data.entries.length === 0)) return null
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d))

  const save = async () => {
    if (!draft) return
    setSaving(true)
    try {
      const response = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, quantity: draft.quantity || null, counterparty: draft.counterparty || null, closedOn: draft.closedOn || null }),
      })
      if (!response.ok) throw new Error(await responseError(response, 'Le mouvement n’a pas été enregistré. Réessayez.'))
      toast.success('Mouvement enregistré dans le registre.')
      setDraft(null)
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Le mouvement n’a pas été enregistré. Réessayez.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    const response = await fetch(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) {
      toast.error(await responseError(response, 'Le mouvement n’a pas été supprimé. Réessayez.'))
      return
    }
    toast.success('Mouvement supprimé du registre.')
    reload()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Registre des biens déplacés entre États membres</h2>
        </CardTitle>
        <CardDescription>
          Les biens de la société envoyés dans un autre État membre ou reçus de lui sans être vendus (utilisation temporaire, travaux, travail à façon, stock sous contrat d’appel) ne passent par aucune facture&nbsp;: enregistrez chaque mouvement ici.
          {data.fines
            ? ` Un registre non tenu ou non présenté coûte ${formatCentsFr(data.fines.notKeptCents)}, chaque omission ou inexactitude ${formatCentsFr(data.fines.perOmissionCents)} (${data.fines.sources.map((s) => s.label).join(', ')}).`
            : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.entries.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun mouvement enregistré.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Situation</TableHead>
                <TableHead>État</TableHead>
                <TableHead>Biens</TableHead>
                <TableHead className="text-right">Valeur</TableHead>
                <TableHead>Fin</TableHead>
                <TableHead>Registre</TableHead>
                {canWrite ? <TableHead className="sr-only">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell>{formatDisplayDate(entry.movedOn)}</TableCell>
                  <TableCell>{EU_REGISTER_LABELS[entry.situation]}</TableCell>
                  <TableCell>{entry.memberState}</TableCell>
                  <TableCell>
                    {entry.description}
                    {entry.quantity ? `, ${entry.quantity}` : ''}
                    {entry.counterparty ? ` (${entry.counterparty})` : ''}
                  </TableCell>
                  <TableCell className="text-right">{entry.valueCents === null ? '' : <Amount value={euros(entry.valueCents)} />}</TableCell>
                  <TableCell>{entry.closedOn ? formatDisplayDate(entry.closedOn) : 'En cours'}</TableCell>
                  <TableCell>{entry.required === null ? 'Règle inconnue à cette date' : entry.required ? `Obligatoire (${entry.sources.map((s) => s.label).join(', ')})` : 'Non obligatoire'}</TableCell>
                  {canWrite ? (
                    <TableCell>
                      <Button size="icon-sm" variant="ghost" aria-label={`Supprimer le mouvement du ${formatDisplayDate(entry.movedOn)}`} onClick={() => void remove(entry.id)}>
                        <Trash2 aria-hidden />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {canWrite && draft === null ? (
          <Button size="sm" variant="outline" onClick={() => setDraft(EMPTY)}>
            <Plus aria-hidden />
            Ajouter un mouvement
          </Button>
        ) : null}
        {canWrite && draft ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Situation" htmlFor="eu-register-situation">
              <Select value={draft.situation} onValueChange={(value) => set('situation', value as Draft['situation'])}>
                <SelectTrigger id="eu-register-situation" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EU_REGISTER_SITUATIONS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {EU_REGISTER_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="État membre" htmlFor="eu-register-state">
              <Select value={draft.memberState} onValueChange={(value) => set('memberState', value)}>
                <SelectTrigger id="eu-register-state" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Goods: Northern Ireland included from 2021-01-01 (lib/invoices/oss.ts) */}
                  {foreignVatCountriesOn(draft.movedOn || localDateToIso(new Date()), 'GOODS').map((c) => (
                    <SelectItem key={c} value={c}>
                      {memberStateLabel(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Date d’envoi ou de réception" htmlFor="eu-register-date">
              <DateInput id="eu-register-date" value={draft.movedOn} onValueChange={(day) => set('movedOn', day)} />
            </Field>
            <Field label="Date de fin" htmlFor="eu-register-closed" optional hint="Retour des biens, vente depuis le stock ou départ après les travaux.">
              <DateInput id="eu-register-closed" value={draft.closedOn} onValueChange={(day) => set('closedOn', day)} />
            </Field>
            <Field label="Biens" htmlFor="eu-register-description">
              <Input id="eu-register-description" value={draft.description} onChange={(e) => set('description', e.target.value)} maxLength={500} />
            </Field>
            <Field label="Quantité" htmlFor="eu-register-quantity" optional>
              <Input id="eu-register-quantity" value={draft.quantity} onChange={(e) => set('quantity', e.target.value)} maxLength={100} />
            </Field>
            <Field label="Valeur hors taxe" htmlFor="eu-register-value" optional>
              <AmountInput id="eu-register-value" value={draft.valueCents} onValueChange={(value) => set('valueCents', value)} placeholder="0,00" />
            </Field>
            <Field label="Client, façonnier ou propriétaire" htmlFor="eu-register-counterparty" optional hint="Nom et numéro de TVA.">
              <Input id="eu-register-counterparty" value={draft.counterparty} onChange={(e) => set('counterparty', e.target.value)} maxLength={200} />
            </Field>
            <div className="flex gap-2 sm:col-span-2">
              <Button size="sm" onClick={() => void save()} loading={saving} disabled={!draft.movedOn || !draft.description.trim()}>
                Enregistrer le mouvement
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDraft(null)} disabled={saving}>
                Annuler
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
