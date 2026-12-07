'use client'

import * as React from 'react'
import Link from 'next/link'

import { AnalyticTargetFields, offeredAxes, useAnalyticAxes } from '@/components/features/analytics/analytic-target-fields'
import { RuleSection } from './rule-section'
import type { RuleAnalytic } from './rule-form'

/**
 * "Analytique" section of the rule editor (#197 phase 2): per axis, the tag
 * or the allocation key the rule gives to the class 6 and 7 lines of the
 * entries it creates. Hidden while the company has no active axis and the
 * rule no analytics.
 */
export function RuleAnalytics({ companyId, analytics, onChange }: { companyId: string; analytics: RuleAnalytic[]; onChange: (analytics: RuleAnalytic[]) => void }) {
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
    </RuleSection>
  )
}
