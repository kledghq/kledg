'use client'

import * as React from 'react'
import { Download, FileText, Info } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Amount, DateDisplay } from '@/components/shared'
import { euros, useJson } from '@/components/features/year-end/shared'
import type { SmeStatementView } from '@/lib/registers/sme-statement'
import type { SmeStatementsView } from '@/lib/registers/sme-statements.service'

const LOAD_ERROR = 'Les états IR-PME ne se sont pas chargés. Réessayez dans un instant.'

type Answers = Record<string, boolean | null>

/** The answers pre-filled by Kledg (null: to answer). */
const prefilled = (statement: SmeStatementView): Answers => Object.fromEntries(statement.conditions.map((c) => [c.id, c.met]))

/**
 * The état individuel IR-PME of one cash subscription (docs/registres.md):
 * the conditions of CGI art. 199 terdecies-0 A, I, A and C answered yes or
 * no (Kledg pre-fills what it knows), the payments and the day proposed to
 * deliver it; the PDF once every condition is answered.
 */
function SmeStatementDialog({ base, statement, onClose }: { base: string; statement: SmeStatementView; onClose: () => void }) {
  const [answers, setAnswers] = React.useState<Answers>(() => prefilled(statement))
  const missing = statement.conditions.filter((c) => answers[c.id] === null || answers[c.id] === undefined)
  const ids = (met: boolean) => statement.conditions.filter((c) => answers[c.id] === met).map((c) => c.id)
  const href = `${base}/movements/${encodeURIComponent(statement.movementId)}/sme-statement?yes=${ids(true).join(',')}&no=${ids(false).join(',')}`
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>État individuel IR-PME, {statement.subscriber.name}</DialogTitle>
          <DialogDescription>
            Souscription n°&nbsp;{statement.number} du <DateDisplay value={statement.date} />, {statement.shares} actions
            {statement.amountCents !== null ? (
              <>
                {' '}pour <Amount value={euros(statement.amountCents)} />
              </>
            ) : null}
            . La société remet cet état au souscripteur pour sa réduction d’impôt sur le revenu (CGI, art. 199 terdecies-0 A&nbsp;; annexe III, art. 46 AI bis).
          </DialogDescription>
        </DialogHeader>

        {statement.warnings.map((w) => (
          <Alert key={w}>
            <Info aria-hidden />
            <AlertDescription>{w}</AlertDescription>
          </Alert>
        ))}

        <section aria-labelledby="sme-payments" className="space-y-1 text-sm">
          <h3 id="sme-payments" className="font-medium">Versements</h3>
          {statement.payments.length === 0 ? (
            <p className="text-muted-foreground">Aucun versement connu.</p>
          ) : (
            <ul className="space-y-0.5">
              {statement.payments.map((p) => (
                <li key={p.date} className="tabular-nums">
                  <DateDisplay value={p.date} />&nbsp;: <Amount value={euros(p.amountCents)} />
                </li>
              ))}
            </ul>
          )}
          {statement.unpaidCents > 0 ? (
            <p className="text-muted-foreground">
              Reste à libérer&nbsp;: <Amount value={euros(statement.unpaidCents)} />
            </p>
          ) : null}
          <p className="text-muted-foreground">
            {statement.deliverByIsLegal ? (
              <>
                Date de remise&nbsp;: avant le <DateDisplay value={statement.deliverBy} />.
              </>
            ) : (
              <>
                Date proposée par Kledg&nbsp;: avant le <DateDisplay value={statement.deliverBy} />, pour la déclaration de revenus de l’année du versement. Ce n’est pas une date légale&nbsp;: les textes ne fixent pas de date de remise.
              </>
            )}
          </p>
        </section>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Conditions (CGI, art. 199 terdecies-0 A, I, A et C)</legend>
          {statement.conditions.map((c) => {
            const value = answers[c.id]
            return (
              <div key={c.id} className="space-y-1 border-b pb-2 last:border-b-0">
                <p className="text-sm">{c.label}</p>
                {c.reason ? <p className="text-muted-foreground text-xs">{c.reason}</p> : null}
                <RadioGroup
                  value={value === true ? 'yes' : value === false ? 'no' : ''}
                  onValueChange={(next) => setAnswers((a) => ({ ...a, [c.id]: next === 'yes' }))}
                  className="flex gap-4"
                  aria-label={c.label}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="yes" id={`sme-${c.id}-yes`} />
                    <Label htmlFor={`sme-${c.id}-yes`} className="font-normal">Oui</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="no" id={`sme-${c.id}-no`} />
                    <Label htmlFor={`sme-${c.id}-no`} className="font-normal">Non</Label>
                  </div>
                </RadioGroup>
              </div>
            )
          })}
        </fieldset>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-muted-foreground text-xs">{missing.length > 0 ? `${missing.length} condition${missing.length > 1 ? 's' : ''} à renseigner` : 'Toutes les conditions sont renseignées.'}</p>
          {missing.length > 0 ? (
            <Button size="sm" disabled>
              <Download aria-hidden />
              Télécharger l’état (PDF)
            </Button>
          ) : (
            <Button size="sm" asChild>
              <a href={href}>
                <Download aria-hidden />
                Télécharger l’état (PDF)
              </a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The cash subscriptions of natural persons, by movement id, and the button opening the état IR-PME of one; registerKey changes with the register of movements. */
export function useSmeStatements(base: string, enabled: boolean, registerKey: string) {
  const { data, reload } = useJson<SmeStatementsView>(enabled ? `${base}/sme-statements` : null, LOAD_ERROR)
  const [open, setOpen] = React.useState<SmeStatementView | null>(null)
  // Reload when the register of movements changes (a movement recorded or cancelled)
  const seen = React.useRef(registerKey)
  React.useEffect(() => {
    if (seen.current === registerKey) return
    seen.current = registerKey
    reload()
  }, [registerKey, reload])
  const byMovement = React.useMemo(() => new Map((data?.statements ?? []).map((s) => [s.movementId, s])), [data])
  const button = (movementId: string) => {
    const statement = byMovement.get(movementId)
    if (!statement) return null
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(statement)}>
        <FileText aria-hidden />
        État IR-PME
      </Button>
    )
  }
  const dialog = open ? <SmeStatementDialog key={open.movementId} base={base} statement={open} onClose={() => setOpen(null)} /> : null
  return { button, dialog }
}
