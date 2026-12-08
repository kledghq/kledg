'use client'

import Link from 'next/link'
import { FolderKanban } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Amount, EmptyState, StatusBadge, formatDisplayDate } from '@/components/shared'
import { useWidgetSource } from '../dashboard-data'
import { ListSkeleton, WidgetError, WidgetFrame } from '../widget-frame'
import { FooterLink, Row, Rows } from './list-widgets'
import type { WidgetProps } from './types'

/**
 * "Projets suivis" (#197 phase 4): each analytic tag with a budget for the
 * fiscal year, its resultat to the current month against its budget. A row
 * opens the tag's budget.
 */
export function ProjetsList({ widget }: WidgetProps) {
  const { state, retry, companyId } = useWidgetSource('projects')
  const data = state.status === 'ready' ? state.data : null
  const projects = data?.projects ?? []
  return (
    <WidgetFrame title={widget.title} busy={state.status === 'loading'}>
      {state.status === 'loading' ? (
        <ListSkeleton rows={3} />
      ) : state.status === 'error' ? (
        <WidgetError message={state.message} onRetry={retry} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="Aucun projet suivi"
          description="Donnez un budget à une étiquette analytique (un projet, un établissement) dans Budget pour suivre ici son résultat."
          action={
            <Button asChild size="sm">
              <Link href={`/${companyId}/budget`}>Ouvrir le budget</Link>
            </Button>
          }
        />
      ) : (
        <>
          {data?.throughMonth ? (
            <p className="text-muted-foreground mb-1 text-xs">Résultat à fin {formatDisplayDate(`${data.throughMonth}-01`, 'month')}, comparé au budget des mêmes mois.</p>
          ) : null}
          <Rows label="Projets suivis">
            {projects.map((p) => (
              <Row
                key={p.budgetId}
                href={`/${companyId}/budget?tagId=${encodeURIComponent(p.tagId)}`}
                primary={
                  <>
                    {p.tagName}
                    {p.archived ? <span className="text-muted-foreground"> (archivée)</span> : null}
                  </>
                }
                secondary={
                  <>
                    {p.axisName}, prévu <Amount value={p.budgetResultatCents / 100} />
                  </>
                }
                end={
                  <span className="flex flex-col items-end gap-1">
                    <Amount value={p.resultatCents / 100} className={p.resultatCents < 0 ? 'text-destructive' : undefined} />
                    {p.empty ? (
                      // An empty budget is not a target met: nothing is planned yet
                      <StatusBadge tone="neutral">Budget à compléter</StatusBadge>
                    ) : (
                      <StatusBadge tone={p.favorable ? 'success' : 'warning'}>{p.favorable ? 'Prévu atteint' : 'En dessous du prévu'}</StatusBadge>
                    )}
                  </span>
                }
              />
            ))}
          </Rows>
          {data?.total && data.total > projects.length ? (
            <p className="text-muted-foreground mt-2 text-xs">
              {data.total - projects.length} autre{data.total - projects.length > 1 ? 's' : ''} projet{data.total - projects.length > 1 ? 's' : ''} dans Budget.
            </p>
          ) : null}
          <FooterLink href={`/${companyId}/budget`}>Ouvrir le budget</FooterLink>
        </>
      )}
    </WidgetFrame>
  )
}
