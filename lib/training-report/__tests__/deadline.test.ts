/**
 * Deadline of the bilan pédagogique et financier (GAPS 68). Code du travail
 * art. R6352-23 (LEGIARTI000043766609, in force since 8 July 2021): "Le
 * prestataire de formation déclaré adresse [...] son bilan pédagogique et
 * financier avant le 30 avril de chaque année. Ce bilan peut être adressé
 * par voie dématérialisée au moyen du téléservice prévu à l'article
 * R. 6351-13." The deadline is in R6352-23, not in L6352-11 or R6352-22, and
 * the téléservice is allowed, not imposed.
 */

import { describe, expect, it } from 'vitest'
import { trainingReportDeadline } from '@kledg/law'
import { bpfDeadlineOf } from '../deadline'
import { TRAINING_REPORT_SOURCES } from '../sources'
import { RULES } from '@/lib/deadlines/rules'

describe('bpfDeadlineOf', () => {
  it('is the last day before 30 April of the year after the closing, as the Catala rule of R6352-23', () => {
    for (const endDate of ['2023-12-31', '2024-06-30', '2025-12-31', '2026-03-31', '2027-12-31']) {
      const filingYear = Number(endDate.slice(0, 4)) + 1
      const law = trainingReportDeadline({ asOf: `${filingYear}-01-01`, filingYear })
      if (!law.applicable) throw new Error('R6352-23 applies')
      expect(bpfDeadlineOf(endDate).date).toBe(law.lastDay)
      expect(law.before).toBe(`${filingYear}-04-30`)
    }
  })

  it('lists only the extension the administration announced, for 2026', () => {
    expect(bpfDeadlineOf('2025-12-31')).toEqual({ date: '2026-04-29', extendedDate: '2026-05-31' })
    expect(bpfDeadlineOf('2026-12-31')).toEqual({ date: '2027-04-29', extendedDate: null })
  })
})

describe('sources of the deadline', () => {
  const article = 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000043766609'

  it('cite R6352-23 in the version in force, the same as the Catala rule', () => {
    const law = trainingReportDeadline({ asOf: '2026-12-13', filingYear: 2027 })
    if (!law.applicable) throw new Error('R6352-23 applies')
    expect(law.sources.map((s) => s.url)).toEqual([article])
    expect(TRAINING_REPORT_SOURCES.r6352_23.url).toBe(article)
    expect(RULES.bpf.sources).toEqual([{ label: 'Code du travail, art. R6352-23 (bilan pédagogique et financier adressé avant le 30 avril)', url: article }])
  })

  it('say the report may be sent online, not that it must', () => {
    expect(TRAINING_REPORT_SOURCES.r6352_23.label).toMatch(/peut être adressé par voie dématérialisée/)
    expect(RULES.bpf.summary).toMatch(/il peut l'adresser par voie dématérialisée/)
    expect(RULES.bpf.summary).toMatch(/par annonce, sans texte/)
  })
})
