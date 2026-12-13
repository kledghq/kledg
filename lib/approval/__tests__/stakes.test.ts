/**
 * Stakes taken during the year and their mention in the report
 * (lib/approval/stakes.ts; C. com. art. L233-6 al. 1, GAPS 64): the
 * fractions are local (the approval form imports the module), so every
 * outcome is compared with the Catala rule of @kledg/law (`stakeTaken`).
 */

import { describe, expect, it } from 'vitest'
import { stakeTaken } from '@kledg/law'
import { buildDocument } from '../documents/build'
import { renderMarkdown } from '../documents/markdown'
import { buildApprovalPack } from '../pack'
import { basisPointsOf, percentFr, stakeMention, stakeOutcome, STAKE_THRESHOLDS } from '../stakes'
import { complete, contextFor } from './fixtures'

const stake = (openingPercent: number, closingPercent: number, over: Partial<Parameters<typeof stakeMention>[0]> = {}) => ({
  company: 'Atelier Boréal',
  seatInFrance: true,
  openingPercent,
  closingPercent,
  controlTaken: false,
  ...over,
})

describe('stakeOutcome (C. com. L233-6)', () => {
  it('finds the fractions crossed upwards during the year: more than 1/20, 1/10, 1/5, 1/3, 1/2', () => {
    expect(stakeOutcome(stake(0, 12))).toEqual({ crossed: ['twentieth', 'tenth'], exceeded: 'tenth', mentionRequired: true })
    expect(stakeOutcome(stake(4, 5))).toEqual({ crossed: [], exceeded: null, mentionRequired: false })
    // "Plus du vingtième": exactly 5 % does not exceed it, 5,01 % does
    expect(stakeOutcome(stake(5, 5.01)).crossed).toEqual(['twentieth'])
    // The third is exact: 33,33 % is below it, 33,34 % above
    expect(stakeOutcome(stake(25, 33.33)).crossed).toEqual([])
    expect(stakeOutcome(stake(25, 33.34)).crossed).toEqual(['third'])
    expect(stakeOutcome(stake(50, 50.01))).toEqual({ crossed: ['half'], exceeded: 'half', mentionRequired: true })
    // A share that went down, or stayed above the same fractions, is not "taken"
    expect(stakeOutcome(stake(60, 30))).toEqual({ crossed: [], exceeded: 'fifth', mentionRequired: false })
    expect(stakeOutcome(stake(21, 30)).mentionRequired).toBe(false)
  })

  it('mentions a control taken without a fraction crossed, and nothing for a seat outside France', () => {
    expect(stakeOutcome(stake(40, 45, { controlTaken: true }))).toEqual({ crossed: [], exceeded: 'third', mentionRequired: true })
    expect(stakeOutcome(stake(0, 60, { seatInFrance: false }))).toMatchObject({ crossed: ['twentieth', 'tenth', 'fifth', 'third', 'half'], mentionRequired: false })
    expect(stakeOutcome(stake(0, 60, { seatInFrance: false, controlTaken: true })).mentionRequired).toBe(false)
  })

  it('gives the outcome of the Catala rule (stakeTaken) for every pair of shares around the fractions', () => {
    const points = [0, 1, 499, 500, 501, 999, 1000, 1001, 1999, 2000, 2001, 3333, 3334, 4999, 5000, 5001, 9999, 10000]
    let compared = 0
    for (const openingBasisPoints of points) {
      for (const closingBasisPoints of points) {
        for (const seatInFrance of [true, false]) {
          for (const controlTaken of [true, false]) {
            const law = stakeTaken({ asOf: '2026-12-31', openingBasisPoints, closingBasisPoints, seatInFrance, controlTaken })
            if (!law.applicable) throw new Error('no rule')
            const kledg = stakeOutcome({ openingPercent: openingBasisPoints / 100, closingPercent: closingBasisPoints / 100, seatInFrance, controlTaken })
            const label = `${openingBasisPoints} -> ${closingBasisPoints} ${seatInFrance} ${controlTaken}`
            expect(kledg.exceeded ?? 'none', label).toBe(law.thresholdExceeded)
            expect(kledg.crossed.length > 0, label).toBe(law.thresholdCrossed)
            expect(kledg.mentionRequired, label).toBe(law.mentionRequired)
            compared += 1
          }
        }
      }
    }
    expect(compared).toBe(points.length * points.length * 4)
    expect(STAKE_THRESHOLDS.map((t) => t.id)).toEqual(['twentieth', 'tenth', 'fifth', 'third', 'half'])
    // Percentages are read to two decimals
    expect(basisPointsOf(33.34)).toBe(3334)
    expect(basisPointsOf(0.07)).toBe(7)
  })
})

describe('mention in the management report', () => {
  it('writes the company, the shares at the opening and at the closing, and the fractions crossed', () => {
    expect(stakeMention(stake(4, 12.5))).toBe(
      "Au cours de l'exercice, la société a pris une participation dans la société Atelier Boréal, dont le siège social est en France, représentant plus du vingtième et du dixième du capital de cette société : sa part du capital est passée de 4 % à l'ouverture de l'exercice à 12,5 % à la clôture.",
    )
    expect(stakeMention(stake(0, 51, { controlTaken: true }))).toMatch(/plus du vingtième, du dixième, du cinquième, du tiers et de la moitié du capital.*La société s’en est assuré le contrôle au cours de l’exercice\.$/)
    expect(stakeMention(stake(40, 45, { controlTaken: true }))).toMatch(/^Au cours de l'exercice, la société s'est assuré le contrôle de la société Atelier Boréal/)
    expect(stakeMention(stake(4, 5))).toBeNull()
    expect(stakeMention(stake(0, 60, { seatInFrance: false }))).toBeNull()
    expect(percentFr(33.34)).toBe('33,34 %')
  })

  const medium = { size: { category: 'medium' as const, employees: 60 } }
  const report = { ...complete().managementReport, debt: 'Aucun emprunt.', branches: 'Aucune.', risks: 'Dépendance à deux clients.' }

  it('lists in the report the stakes that crossed a fraction, and no longer asks for the text', () => {
    const context = contextFor('SAS')
    const without = buildApprovalPack(context, complete({ ...medium, managementReport: report }))
    expect(without.documents.find((d) => d.id === 'management-report')?.missing.join(' ')).toMatch(/Prises de participation et de contrôle/)

    const details = complete({
      ...medium,
      managementReport: report,
      stakesTaken: [
        { company: 'Atelier Boréal', openingPercent: 4, closingPercent: 12.5 },
        { company: 'Nordlys AS', seatInFrance: false, openingPercent: 0, closingPercent: 80 },
        { company: 'Verrerie du Lac', openingPercent: 21, closingPercent: 30 },
      ],
    })
    const pack = buildApprovalPack(context, details)
    expect(pack.managementReport.stakes.map((s) => s.mentionRequired)).toEqual([true, false, false])
    expect(pack.managementReport.stakes[0].crossed).toEqual(['twentieth', 'tenth'])
    expect(pack.documents.find((d) => d.id === 'management-report')?.missing).toEqual([])
    const markdown = renderMarkdown(buildDocument('management-report', { context, details, pack }))
    expect(markdown).toMatch(/Prises de participation et de contrôle/)
    expect(markdown).toMatch(/article L\. 233-6 du Code de commerce/)
    expect(markdown).toMatch(/Atelier Boréal.*plus du vingtième et du dixième du capital/)
    // No mention for a seat outside France, nor for a share that crossed no fraction
    expect(markdown).not.toMatch(/Nordlys|Verrerie du Lac/)
  })

  it('asks the name of the company, and warns when the text denies a stake entered', () => {
    const context = contextFor('SAS')
    const unnamed = buildApprovalPack(context, complete({ ...medium, managementReport: report, stakesTaken: [{ openingPercent: 0, closingPercent: 10.5 }] }))
    expect(unnamed.documents.find((d) => d.id === 'management-report')?.missing).toEqual(['Nom de la société dans laquelle une participation a été prise (C. com. art. L. 233-6)'])

    const details = complete({ ...medium, managementReport: { ...report, participations: 'Aucune prise de participation.' }, stakesTaken: [{ company: 'Atelier Boréal', openingPercent: 0, closingPercent: 10.5 }] })
    const pack = buildApprovalPack(context, details)
    expect(pack.warnings.join(' ')).toMatch(/une participation saisie franchit un seuil de l'article L\. 233-6/)
    // The report carries the mention, not the text that denies it
    const markdown = renderMarkdown(buildDocument('management-report', { context, details, pack }))
    expect(markdown).toMatch(/Atelier Boréal/)
    expect(markdown).not.toMatch(/Aucune prise de participation/)
    // A text that adds to the mention is printed after it
    const more = complete({ ...medium, managementReport: { ...report, participations: 'Acquisition réglée en numéraire.' }, stakesTaken: [{ company: 'Atelier Boréal', openingPercent: 0, closingPercent: 10.5 }] })
    expect(renderMarkdown(buildDocument('management-report', { context, details: more, pack: buildApprovalPack(context, more) }))).toMatch(/Acquisition réglée en numéraire\./)
  })
})
