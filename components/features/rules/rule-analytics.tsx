'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/shared'

import { AnalyticTargetFields, offeredAxes, useAnalyticAxes } from '@/components/features/analytics/analytic-target-fields'
import { RuleSection } from './rule-section'
import type { RuleAnalytic } from './rule-form'

/**
 * "Analytique" section of the rule editor (#197 phase 2): per axis, the tag
 * or the allocation key the rule gives to the class 6 and 7 lines of the
 * entries it creates. Hidden while the company has no active axis and the
 * rule no analytics. On a saved rule with tags, "Appliquer aux écritures
 * existantes" gives them to the entries already created from the
 * transactions it matches (POST /api/transaction-rules/[id]/apply-analytics).
 */
export function RuleAnalytics({
  companyId,
  analytics,
  onChange,
  ruleId = null,
  saved = false,
}: {
  companyId: string
  analytics: RuleAnalytic[]
  onChange: (analytics: RuleAnalytic[]) => void
  /** The rule, once saved: the button applies what is saved. */
  ruleId?: string | null
  /** No change since the last save. */
  saved?: boolean
}) {
  const axes = useAnalyticAxes(companyId)
  if (axes === null) return null
  const { active, orphans } = offeredAxes(axes, analytics)
  if (active.length === 0 && orphans.length === 0) return null

  return (
    <RuleSection
      id="rule-analytics"
      title="Analytique"
      description={
        <>
          Les lignes de charges et de produits (classes 6 et 7) des écritures créées par la règle reçoivent ces étiquettes. Une clé partage chaque ligne entre plusieurs
          étiquettes. Les axes se gèrent dans{' '}
          <Link href={`/${companyId}/analytique/axes`} className="underline underline-offset-2">
            Axes analytiques
          </Link>
          .
        </>
      }
    >
      <AnalyticTargetFields idPrefix="rule-axis" axes={axes} value={analytics} onChange={onChange} />
      {ruleId && analytics.some((a) => a.tagId || a.keyId) && <ApplyToPastEntries ruleId={ruleId} saved={saved} />}
    </RuleSection>
  )
}

interface ApplyResult {
  entries: number
  lines: number
  remaining: number
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

async function post(ruleId: string, dryRun: boolean): Promise<ApplyResult> {
  const response = await fetch(`/api/transaction-rules/${ruleId}/apply-analytics`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dryRun }),
  })
  const data = (await response.json().catch(() => null)) as (ApplyResult & { error?: string }) | null
  if (!response.ok || !data) throw new Error(data?.error || "Les étiquettes n'ont pas été appliquées. Réessayez.")
  return data
}

/** Counts the lines first, asks, then tags them. */
function ApplyToPastEntries({ ruleId, saved }: { ruleId: string; saved: boolean }) {
  const { confirm, dialog } = useConfirm()
  const [busy, setBusy] = React.useState(false)

  const apply = async () => {
    setBusy(true)
    try {
      const preview = await post(ruleId, true)
      if (preview.lines === 0) {
        toast.info("Aucune ligne à étiqueter\u00a0: les écritures de la règle ont déjà leurs étiquettes, ou elle n'en a pas encore créé.")
        return
      }
      const ok = await confirm({
        title: `Étiqueter ${plural(preview.lines, 'ligne', 'lignes')}\u00a0?`,
        description: `${plural(preview.entries, 'écriture créée', 'écritures créées')} depuis une opération que la règle reconnaît, dans les exercices ouverts, ${preview.entries > 1 ? 'reçoivent' : 'reçoit'} ses étiquettes sur les lignes qui n'en ont pas encore sur l'axe. Les lignes déjà étiquetées ne changent pas.`,
        confirmLabel: 'Étiqueter',
      })
      if (!ok) return
      const done = await post(ruleId, false)
      toast.success(
        `${plural(done.lines, 'ligne étiquetée', 'lignes étiquetées')} dans ${plural(done.entries, 'écriture', 'écritures')}` +
          (done.remaining > 0 ? `. Il en reste ${done.remaining}\u00a0: appliquez à nouveau.` : ''),
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Les étiquettes n'ont pas été appliquées. Réessayez.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" onClick={apply} disabled={busy || !saved}>
        Appliquer aux écritures existantes
      </Button>
      <p className="text-sm text-muted-foreground">
        {saved ? 'Étiquette les écritures déjà créées depuis les opérations que la règle reconnaît.' : "Enregistrez la règle pour appliquer ses étiquettes aux écritures existantes."}
      </p>
      {dialog}
    </div>
  )
}
