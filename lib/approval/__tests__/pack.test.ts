/**
 * The approval pack per legal form (lib/approval/pack.ts) and its
 * documents (documents/build.ts, markdown.ts): officer titles, decision
 * type, quorum and majority wording, deadlines, required documents and
 * missing data, management report exemption, confidentiality options and
 * the filing checklist.
 *
 * Sources: C. com. L223-26, L223-27, L223-29, L223-31, L225-98, L225-100,
 * L227-9, L232-1 IV, L232-10, L232-22, L232-23, L232-25, R223-20, R225-69;
 * C. civ. 1852, 1856; CGI art. 223 quater and 243 bis.
 */

import { describe, expect, it } from 'vitest'
import { buildApprovalPack, type DocumentId } from '../pack'
import { buildDocument } from '../documents/build'
import { renderMarkdown } from '../documents/markdown'
import { eur } from '../documents/model'
import { complete, contextFor, details } from './fixtures'
import { ApprovalDetailsSchema } from '../schemas'

const markdownOf = (legalType: string, id: DocumentId, patch = {}, contextPatch = {}) => {
  const context = contextFor(legalType, contextPatch)
  const d = complete(patch)
  const pack = buildApprovalPack(context, d)
  const doc = pack.documents.find((x) => x.id === id)
  expect(doc, `${id} is part of the ${legalType} pack`).toBeDefined()
  expect(doc?.missing).toEqual([])
  return renderMarkdown(buildDocument(id, { context, details: d, pack }))
}

const ids = (legalType: string, patch = {}) => buildApprovalPack(contextFor(legalType), complete(patch)).documents.map((d) => d.id)

describe('documents of the pack per legal form', () => {
  it('SARL: convocation, minutes of the assembly, attendance sheet, filing; no convocation for a sole partner', () => {
    expect(ids('SARL')).toEqual(['convocation', 'management-report', 'decision', 'attendance', 'confidentiality', 'filing-pack', 'filing-checklist'])
    expect(ids('EURL')).toEqual(['management-report', 'decision', 'confidentiality', 'filing-pack', 'filing-checklist'])
    expect(ids('SASU')).toEqual(['management-report', 'decision', 'confidentiality', 'filing-pack', 'filing-checklist'])
    expect(ids('SAS')).toEqual(['convocation', 'management-report', 'decision', 'attendance', 'confidentiality', 'filing-pack', 'filing-checklist'])
    expect(ids('SA')).toEqual(['convocation', 'management-report', 'decision', 'attendance', 'confidentiality', 'filing-pack', 'filing-checklist'])
  })

  it('SCI: written report of the gérance always, no greffe filing nor confidentiality declaration', () => {
    const pack = buildApprovalPack(contextFor('SCI'), complete({ managementReport: { produce: false, activity: 'Location.', outlook: 'Stable.' } }))
    expect(pack.documents.map((d) => d.id)).toEqual(['convocation', 'management-report', 'decision', 'attendance'])
    expect(pack.managementReport).toMatchObject({ required: true, produced: true })
    expect(pack.documents.find((d) => d.id === 'management-report')?.title).toBe('Rapport écrit de la gérance')
    expect(pack.publication.required).toBe(false)
    expect(pack.publication.notes[0]).toMatch(/ne dépose pas ses comptes au greffe/)
    expect(pack.deadlines).toMatchObject({ approval: null, filing: null })
  })

  it('a written consultation has a consultation letter and no attendance sheet', () => {
    expect(ids('SARL', { decisionMode: 'written' })).toEqual(['convocation', 'management-report', 'decision', 'confidentiality', 'filing-pack', 'filing-checklist'])
    const pack = buildApprovalPack(contextFor('SARL'), complete({ decisionMode: 'written' }))
    expect(pack.documents[0].title).toBe('Lettre de consultation écrite des associés')
    expect(pack.decisionTitle).toBe('Procès-verbal des décisions des associés prises par consultation écrite')
    // An SA decides in a meeting only (L225-100): the written mode is ignored.
    expect(buildApprovalPack(contextFor('SA'), complete({ decisionMode: 'written' })).decisionMode).toBe('meeting')
  })

  it('SARL written consultation: fifteen days from the receipt of the draft resolutions, each answer annexed (R223-22, R223-24)', () => {
    const late = (convocationDate: string) =>
      buildApprovalPack(contextFor('SARL'), complete({ decisionMode: 'written', meeting: { ...complete().meeting, convocationDate } })).warnings.filter((w) => w.includes('R. 223-22'))
    expect(late('2026-05-29')).toEqual([])
    // Sent on the last day: the registered letter arrives after it
    expect(late('2026-05-31')[0]).toContain('doit leur parvenir au plus tard le 31 mai 2026')
    const md = markdownOf('SARL', 'decision', { decisionMode: 'written' })
    expect(md).toContain('La réponse de chaque associé est annexée au présent procès-verbal.')
    expect(markdownOf('SARL', 'decision')).not.toContain('La réponse de chaque associé')
  })
})

describe('written consultation and remote participants of a SARL (GAPS 56, 57; C. com. L223-27)', () => {
  // https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049720548 (from 2024-09-14), LEGIARTI000038799336 (before)
  it('asks for the clause of the statuts before a written consultation', () => {
    const pack = buildApprovalPack(contextFor('SARL'), complete({ decisionMode: 'written', statutesAllowWrittenConsultation: false }))
    expect(pack.decisionMode).toBe('written')
    const clause = 'Clause des statuts prévoyant la consultation écrite (C. com. art. L. 223-27)\u00a0: confirmez-la, ou choisissez l’assemblée'
    expect(pack.documents.find((d) => d.id === 'decision')?.missing).toContain(clause)
    expect(pack.documents.find((d) => d.id === 'convocation')?.missing).toContain(clause)
    const sci = buildApprovalPack(contextFor('SCI'), complete({ decisionMode: 'written', statutesAllowWrittenConsultation: false }))
    expect(sci.documents.find((d) => d.id === 'decision')?.missing.join(' ')).toContain('C. civ. art. 1853')
    // Not asked for an assembly
    expect(buildApprovalPack(contextFor('SARL'), complete({ statutesAllowWrittenConsultation: false })).documents.find((d) => d.id === 'decision')?.missing).toEqual([])
  })

  it('holds an assembly for a SARL decision before 14 September 2024, whatever the statuts say', () => {
    const fy2023 = { id: 'fy23', year: 2023, startDate: '2023-01-01', endDate: '2023-12-31', isClosed: true }
    const at = (date: string) =>
      buildApprovalPack(contextFor('SARL', { fiscalYear: fy2023, today: '2024-10-01' }), complete({ decisionMode: 'written', meeting: { ...complete().meeting, date, convocationDate: '2024-05-20' } }))
    const before = at('2024-09-13')
    expect(before.decisionMode).toBe('meeting')
    expect(before.warnings.join(' ')).toMatch(/Jusqu'au 13 septembre 2024.*consultation écrite \(C\. com\. art\. L\. 223-27/)
    const from = at('2024-09-14')
    expect(from.decisionMode).toBe('written')
    expect(from.warnings.join(' ')).not.toMatch(/Jusqu'au 13 septembre 2024/)
    // Before the first wording Kledg holds (2017), an assembly too
    expect(at('2016-06-15').decisionMode).toBe('meeting')
    // A SAS is not bound by L223-27
    const sas = buildApprovalPack(contextFor('SAS', { fiscalYear: fy2023, today: '2024-10-01' }), complete({ decisionMode: 'written', meeting: { ...complete().meeting, date: '2024-06-15', convocationDate: '2024-05-20' } }))
    expect(sas.decisionMode).toBe('written')
  })

  it('leaves the associés of a SARL taking part remotely out of the votes present', () => {
    const attendance = [
      { shareholderId: 'h1', status: 'present' as const },
      { shareholderId: 'h2', status: 'remote' as const },
    ]
    const sarl = buildApprovalPack(contextFor('SARL'), complete({ attendance }))
    expect(sarl.presentVotes).toBe(600)
    expect(sarl.warnings.join(' ')).toMatch(/ne sont pas réputés présents quand l'assemblée délibère sur les comptes annuels/)
    // An SA or a SAS counts them (statuts)
    expect(buildApprovalPack(contextFor('SAS'), complete({ attendance })).presentVotes).toBe(1000)
  })

  it('SCI without a rule in the statuts: unanimity of the associés by head (C. civ. 1852)', () => {
    const outcome = (attendance: Array<{ shareholderId: string; status: 'present' | 'absent' }>) =>
      buildApprovalPack(contextFor('SCI'), complete({ statutoryRule: null, attendance, votes: { approval: { unanimous: true } } })).resolutions.find((r) => r.id === 'approval')?.outcome.adopted
    expect(outcome([{ shareholderId: 'h1', status: 'present' }, { shareholderId: 'h2', status: 'present' }])).toBe(true)
    // "Unanimous" among those present is not the unanimity of the associés
    expect(outcome([{ shareholderId: 'h1', status: 'present' }, { shareholderId: 'h2', status: 'absent' }])).toBe(false)
  })
})

describe('recall of the dividends of the three previous exercices (GAPS 81, CGI art. 243 bis)', () => {
  // https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006304154
  it('splits each dividend between the income eligible to the 40 % allowance and the rest', () => {
    const md = markdownOf('SARL', 'decision')
    expect(md).toContain(`exercice 2023\u00a0: ${eur(150_000)}, dont ${eur(100_000)} éligibles à l'abattement de 40\u00a0% mentionné au 2° du 3 de l'article 158 du Code général des impôts et ${eur(50_000)} non éligibles`)
    expect(md).toContain('exercice 2024\u00a0: aucun dividende')
    expect(markdownOf('SARL', 'management-report')).toContain(`dont ${eur(100_000)} éligibles`)
    // Above 2^31 cents
    const bigMd = markdownOf('SARL', 'decision', { priorDividends: [{ year: 2024, amountCents: 9_000_000_000, eligibleCents: 2_500_000_001 }, { year: 2023, amountCents: 0 }, { year: 2022, amountCents: 0 }] })
    expect(bigMd).toContain(`dont ${eur(2_500_000_001)} éligibles`)
    expect(bigMd).toContain(`et ${eur(6_499_999_999)} non éligibles`)
  })

  it('asks for the split of a dividend paid, and refuses an eligible part above the dividend', () => {
    const priorDividends = [{ year: 2024, amountCents: 0 }, { year: 2023, amountCents: 150_000 }, { year: 2022, amountCents: 0 }]
    const missing = (patch: object) => buildApprovalPack(contextFor('SARL'), complete({ priorDividends, ...patch })).documents.find((d) => d.id === 'decision')?.missing ?? []
    expect(missing({})).toEqual(['Part des dividendes des exercices précédents éligible à l’abattement de 40\u00a0% (CGI art. 243 bis)'])
    // Minutes already approved keep the wording they were adopted with
    expect(missing({ approvedOn: '2026-06-15' })).toEqual([])
    expect(markdownOf('SARL', 'decision', { priorDividends, approvedOn: '2026-06-15' })).not.toContain('éligibles')
    expect(ApprovalDetailsSchema.safeParse({ priorDividends: [{ year: 2023, amountCents: 100, eligibleCents: 101 }] }).success).toBe(false)
    expect(ApprovalDetailsSchema.safeParse({ priorDividends: [{ year: 2023, amountCents: 100, eligibleCents: 100 }] }).success).toBe(true)
  })
})

describe('recall of prior dividends: every company, split by category of shares (GAPS 81, CGI art. 243 bis)', () => {
  const priorDividends = [{ year: 2024, amountCents: 0 }, { year: 2023, amountCents: 150_000 }, { year: 2022, amountCents: 0 }]
  const sciVotes = { statutoryRule: null, votes: { approval: { unanimous: true }, allocation: { unanimous: true }, powers: { unanimous: true } } }

  it('reads an EURL with no regime recorded as at the income tax when its associé unique is a natural person (CGI art. 8, 4°, GAPS 145)', () => {
    const natural = contextFor('EURL')
    natural.company.corporateTaxRegime = null
    expect(buildApprovalPack(natural, complete()).subjectToCorporateTax).toBe(false)
    const legal = contextFor('EURL')
    legal.company.corporateTaxRegime = null
    legal.holders = [{ ...legal.holders[0], kind: 'LEGAL' }]
    expect(buildApprovalPack(legal, complete()).subjectToCorporateTax).toBe(true)
    // A SARL with several associés is at IS by law (CGI art. 206, 1)
    const sarl = contextFor('SARL')
    sarl.company.corporateTaxRegime = null
    expect(buildApprovalPack(sarl, complete()).subjectToCorporateTax).toBe(true)
  })

  it('asks the recall of a company not subject to corporate tax, without the split its distributions cannot have', () => {
    const sci = buildApprovalPack(contextFor('SCI'), complete({ ...sciVotes, priorDividends: null }))
    expect(sci.priorDividendsRequired).toBe(true)
    expect(sci.subjectToCorporateTax).toBe(false)
    expect(sci.documents.find((d) => d.id === 'decision')?.missing).toEqual(['Dividendes des trois exercices précédents (CGI art. 243 bis)'])
    // The eligible part is not asked: CGI art. 158, 3, 2° covers the companies subject to corporate tax only
    const answered = buildApprovalPack(contextFor('SCI'), complete({ ...sciVotes, priorDividends }))
    expect(answered.documents.find((d) => d.id === 'decision')?.missing).toEqual([])
    expect(markdownOf('SCI', 'decision', { ...sciVotes, priorDividends })).toContain(`exercice 2023\u00a0: ${eur(150_000)}, dont ${eur(0)} éligibles à l'abattement de 40\u00a0% mentionné au 2° du 3 de l'article 158 du Code général des impôts et ${eur(150_000)} non éligibles`)
    // An SCI that opted for corporate tax is asked the split like the others
    const opted = contextFor('SCI')
    opted.company.corporateTaxRegime = 'normal'
    expect(buildApprovalPack(opted, complete({ ...sciVotes, priorDividends })).documents.find((d) => d.id === 'decision')?.missing).toEqual([
      'Part des dividendes des exercices précédents éligible à l’abattement de 40\u00a0% (CGI art. 243 bis)',
    ])
    // Minutes of such a company approved before Kledg asked the recall stay as adopted
    const approved = buildApprovalPack(contextFor('SCI'), complete({ ...sciVotes, priorDividends: null, approvedOn: '2026-06-15' }))
    expect(approved.priorDividendsRequired).toBe(false)
    expect(approved.documents.find((d) => d.id === 'decision')?.missing).toEqual([])
  })

  it('splits the recall by category of shares when the company has several', () => {
    const shareCategories = ['Actions ordinaires', 'Actions de préférence']
    const missing = (patch: object) => buildApprovalPack(contextFor('SAS'), complete({ shareCategories, ...patch })).documents.find((d) => d.id === 'decision')?.missing ?? []
    // The dividend of 2023 is not split yet
    expect(missing({})).toEqual(['Ventilation des dividendes des exercices précédents par catégorie d’actions ou de parts (CGI art. 243 bis)'])
    expect(buildApprovalPack(contextFor('SAS'), complete({ shareCategories })).priorDividendsByCategory).toBe(true)
    // One category only: nothing more is asked
    expect(buildApprovalPack(contextFor('SAS'), complete({ shareCategories: ['Actions ordinaires'] }))).toMatchObject({ priorDividendsByCategory: false })
    expect(buildApprovalPack(contextFor('SAS'), complete({ shareCategories: ['Actions ordinaires'] })).documents.find((d) => d.id === 'decision')?.missing).toEqual([])

    const split = [
      { year: 2024, amountCents: 0 },
      {
        year: 2023,
        amountCents: 0,
        byCategory: [
          { category: 'Actions ordinaires', amountCents: 100_000, eligibleCents: 100_000 },
          { category: 'Actions de préférence', amountCents: 50_000, eligibleCents: 0 },
        ],
      },
      { year: 2022, amountCents: 0 },
    ]
    expect(missing({ priorDividends: split })).toEqual([])
    // The amounts of the year are the sums of its categories
    const parsed = complete({ shareCategories, priorDividends: split }).priorDividends?.find((d) => d.year === 2023)
    expect(parsed).toMatchObject({ amountCents: 150_000, eligibleCents: 100_000 })
    const md = markdownOf('SAS', 'decision', { shareCategories, priorDividends: split })
    expect(md).toContain(
      `exercice 2023\u00a0: ${eur(150_000)}, dont ${eur(100_000)} éligibles à l'abattement de 40\u00a0% mentionné au 2° du 3 de l'article 158 du Code général des impôts et ${eur(50_000)} non éligibles\u00a0; par catégorie de titres, Actions ordinaires\u00a0: ${eur(100_000)}, dont ${eur(100_000)} éligibles et ${eur(0)} non éligibles\u00a0; Actions de préférence\u00a0: ${eur(50_000)}, dont ${eur(0)} éligibles et ${eur(50_000)} non éligibles`,
    )
    expect(markdownOf('SAS', 'management-report', { shareCategories, priorDividends: split })).toContain('par catégorie de titres, Actions ordinaires')
    // A category whose eligible part is not given leaves the split of the year to answer
    const partial = [{ year: 2023, amountCents: 0, byCategory: [{ category: 'Actions ordinaires', amountCents: 100_000 }, { category: 'Actions de préférence', amountCents: 50_000, eligibleCents: 0 }] }]
    expect(missing({ priorDividends: partial })).toEqual(['Part des dividendes des exercices précédents éligible à l’abattement de 40\u00a0% (CGI art. 243 bis)'])
    // A category that is not one of the company's
    const unknown = [{ year: 2023, amountCents: 0, byCategory: [{ category: 'Actions B', amountCents: 100_000, eligibleCents: 0 }] }]
    expect(missing({ priorDividends: unknown })).toEqual(['Ventilation des dividendes des exercices précédents par catégorie d’actions ou de parts (CGI art. 243 bis)'])
    // Above 2^31 cents, and the checks of the schema
    const big = complete({ shareCategories, priorDividends: [{ year: 2023, amountCents: 0, byCategory: [{ category: 'Actions ordinaires', amountCents: 6_000_000_000, eligibleCents: 2_500_000_001 }, { category: 'Actions de préférence', amountCents: 3_000_000_000, eligibleCents: 0 }] }] })
    expect(big.priorDividends?.[0]).toMatchObject({ amountCents: 9_000_000_000, eligibleCents: 2_500_000_001 })
    expect(ApprovalDetailsSchema.safeParse({ priorDividends: [{ year: 2023, amountCents: 0, byCategory: [{ category: 'A', amountCents: 100, eligibleCents: 101 }] }] }).success).toBe(false)
    expect(ApprovalDetailsSchema.safeParse({ shareCategories: ['Actions A', 'actions a'] }).success).toBe(false)
    // Minutes already approved keep the wording they were adopted with
    expect(missing({ approvedOn: '2026-06-15' })).toEqual([])
  })
})

describe('allocation resolution: statutory reserves, distribution from reserves, equity floor (GAPS 61, C. com. L232-11)', () => {
  // Profit 50 000 €, capital 10 000 €: legal reserve 1 000 €; other reserves of 10 000 € at the meeting's disposal
  const balances = { resultCents: 5_000_000, legalReserveCents: 0, capitalCents: 1_000_000, retainedEarningsCents: 0, priorLossesCents: 0, freeReservesCents: 1_000_000, equityCents: 7_000_000 }

  it('names the reserve account a distribution is drawn on, after the distributable profit', () => {
    const allocation = { dividendsCents: 4_400_000, statutoryReservesCents: 500_000, fromReservesCents: 600_000 }
    const md = markdownOf('SARL', 'decision', { allocation }, { balances })
    expect(md).toContain(`aux réserves statutaires\u00a0: ${eur(500_000)}`)
    expect(md).toContain(`à titre de dividendes\u00a0: ${eur(4_400_000)}`)
    expect(md).toContain(`en outre de distribuer aux associés une somme de ${eur(600_000)}, prélevée sur le poste «\u00a0Autres réserves\u00a0» (C. com. art. L. 232-11, al. 2).`)
  })

  it('reports a distribution above the equity floor or taken on reserves before the distributable profit', () => {
    const errors = (allocation: object, patch = {}) => buildApprovalPack(contextFor('SARL', { balances: { ...balances, ...patch } }), complete({ allocation })).plan.errors.join(' ')
    expect(errors({ dividendsCents: 4_900_000, fromReservesCents: 1_000_000 })).toBe('')
    // Equity 55 000 €: 55 000 - (10 000 + 1 000) = 44 000 € at most
    expect(errors({ dividendsCents: 4_900_000 }, { equityCents: 5_500_000 })).toMatch(/44\s000,00\s€ au plus peuvent être distribués \(Code de commerce art\. L\. 232-11, al\. 3\)/)
    expect(errors({ dividendsCents: 1_000_000, fromReservesCents: 100_000 })).toMatch(/par priorité sur le bénéfice distribuable/)
    expect(errors({ dividendsCents: 4_900_000, fromReservesCents: 1_000_001 })).toMatch(/dépasse leur solde/)
  })
})

describe('officer titles and decision type in the documents', () => {
  it('SARL minutes: assembly of the associés, gérance, majority of L223-29, signed by the chair', () => {
    const md = markdownOf('SARL', 'decision')
    expect(md).toContain("# Procès-verbal de l'assemblée générale ordinaire annuelle")
    expect(md).toContain('les associés de la société se sont réunis en assemblée générale ordinaire annuelle, au siège social, sur convocation de la gérance adressée le 29 mai 2026')
    expect(md).toContain('plus de la moitié des parts sociales (Code de commerce, art. L223-29)')
    expect(md).toContain('Société à responsabilité limitée au capital de 10 000,00 €')
    expect(md).toContain('123 456 789 RCS Lyon')
    expect(md).toContain('Cette résolution, mise aux voix, est adoptée par 600 voix pour, 400 voix contre et 0 abstention.')
    expect(md).toContain('Jeanne Martin, président de séance')
  })

  it("EURL decision: the associé unique, the gérance prepared the accounts, recorded in the register", () => {
    const md = markdownOf('EURL', 'decision')
    expect(md).toContain("# Décision de l'associé unique du 15 juin 2026")
    expect(md).toContain('Jeanne Martin, associé unique de la société, détenant la totalité des 1 000 parts sociales')
    expect(md).toContain('arrêtés par la gérance')
    expect(md).toContain("consignée au registre des décisions de l'associé unique")
    expect(md).toContain("à l'associé unique, à titre de dividendes : 20 000,00 €")
    expect(md).not.toMatch(/mise aux voix|assemblée/)
  })

  it('SASU decision: the président prepared the accounts, never a gérant', () => {
    const md = markdownOf('SASU', 'decision')
    expect(md).toContain("# Décision de l'associé unique")
    expect(md).toContain('arrêtés par le président')
    expect(md).toContain('1 000 actions')
    expect(md).not.toMatch(/gérant|gérance/)
    const report = markdownOf('SASU', 'management-report', { officers: [{ name: 'Jeanne Martin' }] })
    expect(report).toContain('# Rapport de gestion du président')
    expect(report).toContain('Jeanne Martin, président')
    expect(report).not.toMatch(/gérant/)
  })

  it('SAS minutes: collective decision of the associés under the statuts', () => {
    const md = markdownOf('SAS', 'decision')
    expect(md).toContain('# Procès-verbal des décisions collectives des associés')
    expect(md).toContain('sur convocation du président')
    expect(md).toContain("Les décisions sont prises à la majorité des voix exprimées, conformément à l'article 18 des statuts.")
    expect(md).toContain('La collectivité des associés, après avoir pris connaissance')
  })

  it("SA minutes: actionnaires, conseil d'administration, quorum of one fifth reached", () => {
    const md = markdownOf('SA', 'decision')
    expect(md).toContain("sur convocation du conseil d'administration")
    expect(md).toContain('les actionnaires de la société se sont réunis')
    expect(md).toContain("Les actionnaires présents ou représentés possèdent 1 000 actions sur les 1 000 actions ayant le droit de vote : le quorum est atteint")
    expect(md).toContain('aux actionnaires, à titre de dividendes')
    expect(md).toContain("arrêtés par le conseil d'administration")
  })

  it('SA bureau: chair, two scrutateurs and a secretary, named in the minutes, signing them and the attendance sheet (R225-101, R225-106, R225-95)', () => {
    const md = markdownOf('SA', 'decision')
    expect(md).toContain('Jeanne Martin et Holding Beta, représentée par Paul Durand, les deux actionnaires présents disposant du plus grand nombre de voix et acceptant cette fonction, sont appelés comme scrutateurs')
    expect(md).toContain('Le bureau désigne Claire Petit comme secrétaire.')
    expect(md).toMatch(/Le bureau de l'assemblée est ainsi composé\u00a0: Jeanne Martin, président de séance\u00a0; Jeanne Martin et Holding Beta, représentée par Paul Durand, scrutateurs\u00a0; Claire Petit, secrétaire\./)
    expect(md).toContain('scrutateur')
    const sheet = markdownOf('SA', 'attendance')
    expect(sheet).toContain('Certifiée exacte par le bureau de l’assemblée.')
    for (const role of ['président de séance', 'scrutateur', 'secrétaire']) expect(sheet).toContain(role)
    // The scrutateurs are suggested: the shareholders present with the most votes
    const pack = buildApprovalPack(contextFor('SA'), complete())
    expect(pack.tellers).toEqual({ needed: 2, suggested: ['Jeanne Martin', 'Holding Beta'] })
    // Another form has no scrutateurs, even when typed
    expect(markdownOf('SARL', 'decision')).not.toContain('scrutateur')
  })

  it('SA tellers: a shareholder who declined the office is not suggested, nor kept without a warning (C. com. R225-101, GAPS 167)', () => {
    const declined = buildApprovalPack(contextFor('SA'), complete({ tellers: { first: 'Jeanne Martin', second: 'Holding Beta', declined: ['Jeanne Martin'] } }))
    expect(declined.tellers).toEqual({ needed: 2, suggested: ['Holding Beta'] })
    expect(declined.warnings.join(' ')).toMatch(/Jeanne Martin a refusé la fonction de scrutateur/)
  })

  it('SARL convocation: the inventory is at the head office from fifteen days before the meeting (C. com. R223-18)', () => {
    expect(markdownOf('SARL', 'convocation')).toContain("L'inventaire est tenu à votre disposition au siège social à compter du")
  })

  it('SA bureau: lists missing scrutateurs and secretary for the minutes and the attendance sheet', () => {
    const pack = buildApprovalPack(contextFor('SA'), complete({ tellers: { first: 'Jeanne Martin' }, secretary: null }))
    for (const id of ['decision', 'attendance'] as const) {
      const missing = pack.documents.find((d) => d.id === id)?.missing.join(' | ') ?? ''
      expect(missing, id).toContain('Scrutateurs\u00a0: les deux actionnaires présents disposant du plus grand nombre de voix')
      expect(missing, id).toContain('Secrétaire de l’assemblée')
    }
    expect(buildApprovalPack(contextFor('SARL'), complete({ tellers: {}, secretary: null })).documents.find((d) => d.id === 'decision')?.missing).toEqual([])
  })

  it('SCI minutes: gérance, no legal reserve, unanimity by default when the statuts are silent', () => {
    const md = markdownOf('SCI', 'decision', { statutoryRule: null, votes: { approval: { unanimous: true }, allocation: { unanimous: true }, powers: { unanimous: true } } })
    expect(md).toContain("à l'unanimité des associés à défaut (C. civ. art. 1852)")
    expect(md).toContain('rapport écrit de la gérance')
    expect(md).not.toContain('réserve légale')
    // CGI art. 243 bis sets no condition on the tax regime: a société civile recalls its distributions too (GAPS 81)
    expect(md).toContain("Conformément à l'article 243 bis du Code général des impôts")
    // CGI art. 223 quater only binds the companies subject to corporate tax
    expect(md).not.toContain('39, 4')
  })

  it('never offers a quitus resolution (L223-22, L225-253) and uses no em or en dash', () => {
    for (const form of ['SARL', 'EURL', 'SAS', 'SASU', 'SA']) {
      for (const id of ['convocation', 'decision', 'management-report', 'confidentiality', 'filing-checklist'] as const) {
        if (!ids(form).includes(id)) continue
        const md = markdownOf(form, id)
        expect(md).not.toMatch(/quitus/i)
        expect(md).not.toMatch(/[\u2013\u2014]/)
      }
    }
  })
})

describe('result and allocation (L232-10, CGI 243 bis and 223 quater)', () => {
  it('sets aside the legal reserve computed by Kledg and recalls the dividends of the three previous years', () => {
    const md = markdownOf('SARL', 'decision')
    expect(md).toContain('à la réserve légale : 1 000,00 €')
    expect(md).toContain('au compte report à nouveau : 29 000,00 €')
    expect(md).toContain("Conformément à l'article 243 bis du Code général des impôts, l'assemblée générale prend acte que les dividendes distribués")
    expect(md).toContain('exercice 2023 : 1 500,00 €')
    expect(md).toContain("aucune dépense ni charge visée à l'article 39, 4 du Code général des impôts")
  })

  it('says the allocation brings the reserve to a tenth of the capital when the twentieth would exceed it (L232-10, GAPS 146)', () => {
    // 50 000 € of profit: a twentieth is 2 500 €, capped at 1 000 €, the tenth of a 10 000 € capital
    const capped = markdownOf('SARL', 'decision')
    expect(capped).toContain('La dotation à la réserve légale la porte au dixième du capital social (C. com. art. L. 232-10).')
    expect(capped).not.toContain('le vingtième du bénéfice')
    // 10 000 € of profit, 100 000 € of capital: the twentieth, 500 €
    const twentieth = markdownOf('SARL', 'decision', { allocation: { dividendsCents: 0 } }, { balances: { resultCents: 1_000_000, legalReserveCents: 0, capitalCents: 10_000_000, retainedEarningsCents: 0, priorLossesCents: 0 } })
    expect(twentieth).toMatch(/à la réserve légale\s:\s500,00\s€/)
    expect(twentieth).toContain('La dotation à la réserve légale représente le vingtième du bénéfice diminué, le cas échéant, des pertes antérieures (C. com. art. L. 232-10).')
  })

  it('dates the payment of the dividends nine months after the closing (L232-13)', () => {
    expect(markdownOf('SARL', 'decision')).toContain("Les dividendes sont mis en paiement au plus tard le 30 septembre 2026, neuf mois après la clôture de l'exercice, sauf prolongation par décision de justice (C. com. art. L. 232-13).")
  })

  it('says when the legal reserve has reached a tenth of the capital', () => {
    const md = markdownOf('SARL', 'decision', {}, { balances: { resultCents: 5_000_000, legalReserveCents: 100_000, capitalCents: 1_000_000, retainedEarningsCents: 0, priorLossesCents: 0 } })
    expect(md).toContain('La réserve légale ayant atteint le dixième du capital social')
    expect(md).not.toContain('à la réserve légale :')
  })

  it('allocates a loss to the report à nouveau', () => {
    const md = markdownOf('SARL', 'decision', { allocation: { dividendsCents: 0 } }, { balances: { resultCents: -1_234_500, legalReserveCents: 0, capitalCents: 1_000_000, retainedEarningsCents: 200_000, priorLossesCents: 0 } })
    expect(md).toContain("décide d'affecter la perte de l'exercice, qui s'élève à 12 345,00 €, au compte report à nouveau, dont le solde débiteur est ainsi porté à 10 345,00 €.")
  })

  it('refuses dividends above the distributable profit (L232-11) until fixed', () => {
    const pack = buildApprovalPack(contextFor('SARL'), complete({ allocation: { dividendsCents: 6_000_000 } }))
    expect(pack.documents.find((d) => d.id === 'decision')?.missing.join(' ')).toMatch(/bénéfice distribuable/)
  })
})

describe('deadlines', () => {
  it('six months after the closing, then one month after approval or two online (L223-26, L232-22)', () => {
    const pack = buildApprovalPack(contextFor('SARL'), complete())
    expect(pack.deadlines).toMatchObject({ approval: '2026-06-30', filing: '2026-07-30', filingBasis: 'deadline', convocation: '2026-05-31' })
    const approved = buildApprovalPack(contextFor('SARL'), complete({ approvedOn: '2026-06-15', filedOnline: true }))
    expect(approved.deadlines).toMatchObject({ filing: '2026-08-15', filingBasis: 'approval' })
  })

  it('no legal six-month deadline for a multi-partner SAS, six months for a SASU and an SA', () => {
    expect(buildApprovalPack(contextFor('SAS'), complete()).deadlines.approval).toBeNull()
    expect(buildApprovalPack(contextFor('SAS'), complete()).deadlines.approvalNote).toMatch(/statuts/)
    expect(buildApprovalPack(contextFor('SASU'), complete()).deadlines.approval).toBe('2026-06-30')
    expect(buildApprovalPack(contextFor('SA'), complete()).deadlines.approval).toBe('2026-06-30')
    // SAS: filing counted from the usual six months until the approval day is recorded.
    expect(buildApprovalPack(contextFor('SAS'), complete()).deadlines.filing).toBe('2026-07-30')
  })

  it('SA: fifteen days before a meeting on first call, ten days on a later call (C. com. R225-69, GAPS 143)', () => {
    const meeting = { date: '2026-06-20', convocationDate: '2026-06-08', place: 'au siège', time: '10 h' }
    const first = buildApprovalPack(contextFor('SA'), complete({ meeting: { ...meeting, secondCall: false } }))
    expect(first.deadlines.convocation).toBe('2026-06-05')
    expect(first.warnings.join(' ')).toMatch(/moins de 15 jours avant l'assemblée/)
    const second = buildApprovalPack(contextFor('SA'), complete({ meeting: { ...meeting, secondCall: true } }))
    expect(second.deadlines.convocation).toBe('2026-06-10')
    expect(second.warnings.join(' ')).not.toMatch(/jours avant l'assemblée/)
  })

  it('no court extension for an EURL or a SASU: the note and the warning do not offer one (L223-31, L227-9)', () => {
    expect(buildApprovalPack(contextFor('EURL'), complete()).deadlines.approvalNote).toBe('Au plus tard le 30 juin 2026.')
    expect(buildApprovalPack(contextFor('SARL'), complete()).deadlines.approvalNote).toMatch(/prolongation accordée par ordonnance/)
  })

  it('warns about a late decision, a late convocation and missed deadlines', () => {
    const late = buildApprovalPack(contextFor('SARL', { today: '2026-09-15' }), complete({ meeting: { date: '2026-07-10', convocationDate: '2026-07-01', place: 'au siège', time: '10 h' } }))
    expect(late.warnings.join(' ')).toMatch(/dépasse le délai d'approbation \(30 juin 2026\)/)
    expect(late.warnings.join(' ')).toMatch(/moins de 15 jours avant l'assemblée\u00a0: envoyez-la au plus tard le 25 juin 2026/)
    expect(late.warnings.join(' ')).toMatch(/délai de dépôt au greffe est dépassé depuis le 30 juillet 2026/)
  })

  it('warns about draft entries in correct French, singular and plural', () => {
    const one = buildApprovalPack(contextFor('SARL', { draftEntries: 1 }), complete())
    expect(one.warnings).toContain("1 écriture en brouillon sur l'exercice n'est pas comptée dans le résultat.")
    const three = buildApprovalPack(contextFor('SARL', { draftEntries: 3 }), complete())
    expect(three.warnings).toContain("3 écritures en brouillon sur l'exercice ne sont pas comptées dans le résultat.")
    expect([...one.warnings, ...three.warnings].join(' ')).not.toMatch(/\bne est\b/)
  })
})

describe('missing data is listed, never invented', () => {
  it('lists what each document needs from an empty form', () => {
    const pack = buildApprovalPack(contextFor('SARL', { company: { ...contextFor('SARL').company, address: null } }), details())
    const decision = pack.documents.find((d) => d.id === 'decision')?.missing ?? []
    expect(decision).toEqual(
      expect.arrayContaining([
        'Adresse du siège (informations de la société)',
        'Ville du greffe (RCS) où la société est immatriculée',
        'Nom du gérant',
        "Date de l'assemblée",
        "Lieu de l'assemblée",
        'Président de séance',
        'Présence de chaque associé',
        'Dividendes des trois exercices précédents (CGI art. 243 bis)',
        'Conventions réglementées conclues ou non au cours de l’exercice',
      ]),
    )
    expect(pack.documents.find((d) => d.id === 'convocation')?.missing).toEqual(expect.arrayContaining(["Heure de l'assemblée", 'Date d’envoi de la convocation']))
    // The management report depends on the size category, which is asked.
    expect(pack.managementReport).toMatchObject({ required: null, produced: false })
  })

  it('asks the officer title of the form: président for a SAS', () => {
    const pack = buildApprovalPack(contextFor('SAS'), details())
    expect(pack.documents.find((d) => d.id === 'decision')?.missing).toEqual(expect.arrayContaining(['Nom du président', 'Règle de majorité des statuts']))
  })

  it('asks the representative of a legal person sole partner', () => {
    const context = contextFor('SASU', { holders: [{ id: 'h1', name: 'Holding Beta', kind: 'LEGAL', shares: 1000 }] })
    const pack = buildApprovalPack(context, complete({ attendance: [] }))
    expect(pack.documents.find((d) => d.id === 'decision')?.missing).toContain('Représentant de l’associé unique (personne morale)')
  })

  it('needs the shares of every associé to count the votes', () => {
    const context = contextFor('SARL', { holders: [{ id: 'h1', name: 'Jeanne Martin', kind: 'PHYSICAL', shares: null }, { id: 'h2', name: 'Holding Beta', kind: 'LEGAL', shares: 400 }] })
    expect(buildApprovalPack(context, complete()).documents.find((d) => d.id === 'decision')?.missing).toContain('Nombre de titres de chaque associé (informations de la société)')
  })
})

describe('management report and confidentiality (L232-1 IV, L232-25)', () => {
  it('exempts micro and small commercial companies, not holdings nor medium ones', () => {
    expect(buildApprovalPack(contextFor('SARL'), complete({ size: { category: 'small', employees: 20 } })).managementReport.required).toBe(false)
    expect(buildApprovalPack(contextFor('SARL'), complete({ size: { category: 'medium', employees: 60 } })).managementReport.required).toBe(true)
    const holding = contextFor('SAS', { company: { ...contextFor('SAS').company, isHolding: true } })
    expect(buildApprovalPack(holding, complete()).managementReport.required).toBe(true)
    expect(buildApprovalPack(contextFor('SARL'), complete({ excludedEntity: true })).managementReport.required).toBe(true)
  })

  it('offers each confidentiality option to its category and to the smaller ones, which meet its definition too (GAPS 64)', () => {
    const available = (patch: object, contextPatch = {}) =>
      buildApprovalPack(contextFor('SARL', contextPatch), complete(patch))
        .confidentiality.choices.filter((c) => c.available)
        .map((c) => c.value)
    // Group membership not said yet: only the option of al. 1, which has no group condition
    expect(available({ size: { category: 'micro', employees: 2 }, groupMember: null })).toEqual(['none', 'full'])
    expect(available({ size: { category: 'micro', employees: 2 }, groupMember: false })).toEqual(['none', 'full', 'income_statement', 'simplified'])
    expect(available({ size: { category: 'micro', employees: 2 }, groupMember: true })).toEqual(['none', 'full'])
    expect(available({ size: { category: 'small', employees: 20 }, groupMember: false })).toEqual(['none', 'income_statement', 'simplified'])
    expect(available({ size: { category: 'small', employees: 20 }, groupMember: true })).toEqual(['none'])
    // L232-25: a group within L233-16 (control), whether or not it consolidates
    const groupNote = buildApprovalPack(contextFor('SARL'), complete({ size: { category: 'small', employees: 20 }, groupMember: true })).confidentiality.choices.find((c) => c.value === 'income_statement')
    expect(JSON.stringify(groupNote)).toContain('groupe au sens de l’article L. 233-16')
    expect(JSON.stringify(groupNote)).not.toContain('consolide')
    expect(available({ size: { category: 'medium', employees: 100 }, groupMember: false })).toEqual(['none', 'simplified'])
    expect(available({ size: { category: 'large', employees: 400 } })).toEqual(['none'])
    // A micro company managing securities loses the option of al. 1 only: al. 2 and 3 do not exclude it
    expect(available({ size: { category: 'micro', employees: 2 } }, { company: { ...contextFor('SARL').company, isHolding: true } })).toEqual(['none', 'income_statement', 'simplified'])
  })

  it('gives the options of L232-25 for every category, group and exclusion', () => {
    // C. com. L232-25: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038611013
    for (const category of ['micro', 'small', 'medium', 'large'] as const) {
      for (const groupMember of [false, true]) {
        for (const excludedEntity of [false, true]) {
          for (const isHolding of [false, true]) {
            // Al. 1: micro, not excluded, not managing securities; al. 2: small (micro included), not excluded, not in a group;
            // al. 3: medium (smaller ones included), not excluded, not in a group
            const law = {
              annualAccounts: category === 'micro' && !excludedEntity && !isHolding,
              incomeStatement: (category === 'micro' || category === 'small') && !excludedEntity && !groupMember,
              simplifiedPresentation: category !== 'large' && !excludedEntity && !groupMember,
            }
            const choices = buildApprovalPack(
              contextFor('SARL', { company: { ...contextFor('SARL').company, isHolding } }),
              complete({ size: { category, employees: 10 }, groupMember, excludedEntity }),
            ).confidentiality.choices
            const open = (value: string) => choices.find((c) => c.value === value)?.available
            const label = `${category} group=${groupMember} excluded=${excludedEntity} holding=${isHolding}`
            expect(open('full'), label).toBe(law.annualAccounts)
            expect(open('income_statement'), label).toBe(law.incomeStatement)
            expect(open('simplified'), label).toBe(law.simplifiedPresentation)
          }
        }
      }
    }
  })

  it('does not exempt a micro company whose report is drawn up between 1 January and 2 May 2025 (GAPS 64, L232-1 IV to the letter)', () => {
    // https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048535240 (2025-01-01 to 2025-05-02), LEGIARTI000051559593 (from 2025-05-03)
    const fy2024 = { id: 'fy24', year: 2024, startDate: '2024-01-01', endDate: '2024-12-31', isClosed: true }
    const report = (category: 'micro' | 'small', convocationDate: string, date: string) =>
      buildApprovalPack(contextFor('SARL', { fiscalYear: fy2024, today: '2025-06-30' }), complete({ size: { category, employees: 2 }, meeting: { ...complete().meeting, convocationDate, date } })).managementReport
    const inWindow = report('micro', '2025-05-02', '2025-05-20')
    expect(inWindow.required).toBe(true)
    expect(inWindow.reason).toMatch(/entre le 1er janvier et le 2 mai 2025.*petites entreprises au sens de l’article L\. 230-1/)
    expect(report('micro', '2025-05-03', '2025-05-20').required).toBe(false)
    expect(report('small', '2025-03-01', '2025-03-20').required).toBe(false)
    for (const [asOf, category, required] of [
      ['2024-12-31', 'micro', false],
      ['2025-01-01', 'micro', true],
      ['2025-05-02', 'micro', true],
      ['2025-05-03', 'micro', false],
      ['2025-03-01', 'small', false],
      ['2026-06-15', 'micro', false],
    ] as const) {
      const ours = buildApprovalPack(contextFor('SARL', { fiscalYear: fy2024, today: '2026-12-01' }), complete({ size: { category, employees: 2 }, meeting: { ...complete().meeting, convocationDate: asOf, date: asOf } })).managementReport.required
      expect(ours, `${asOf} ${category}`).toBe(required)
    }
  })

  it('blocks a declaration whose option the company cannot take', () => {
    const pack = buildApprovalPack(contextFor('SARL'), complete({ size: { category: 'small', employees: 20 }, confidentiality: 'full' }))
    expect(pack.documents.find((d) => d.id === 'confidentiality')?.missing.join(' ')).toMatch(/micro-entreprise/)
  })

  it('writes the declaration of a small company: income statement not public', () => {
    const md = markdownOf('SARL', 'confidentiality', { size: { category: 'small', employees: 20 }, confidentiality: 'income_statement', filedOn: '2026-07-20', approvedOn: '2026-06-15' })
    expect(md).toContain("définition de petite entreprise au sens de l'article L. 123-16 du Code de commerce")
    expect(md).toContain("qu'elle n'appartient pas à un groupe au sens de l'article L. 233-16")
    expect(md).toContain('je demande que le compte de résultat déposé ne soit pas rendu public')
    expect(md).toContain('Fait à Lyon, le 20 juillet 2026')
  })
})

describe('items of the management report (C. com. L232-1 II, L233-6)', () => {
  // Fiscal year 2026, report drawn up in 2027: L232-1 II 5° bis (LEGIARTI000054140365) applies.
  const fy2026 = { fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: true }, today: '2027-03-01' }
  const meeting2027 = { date: '2027-06-15', time: '10 h 00', place: 'au siège social', convocationDate: '2027-05-29' }
  const reportOf = (pack: ReturnType<typeof buildApprovalPack>) => pack.documents.find((d) => d.id === 'management-report')
  const fullReport = {
    produce: false,
    activity: 'Une année de croissance.',
    outlook: 'Stabilité.',
    postClosingEvents: 'Aucun.',
    research: 'Aucune.',
    debt: 'Emprunt bancaire de 200 000 €, remboursé selon l’échéancier.',
    branches: 'Aucune.',
    keyIndicators: 'Chiffre d’affaires en hausse de 12 %, marge brute de 40 %.',
    risks: 'Dépendance à un client important.',
    financialInstruments: 'Aucun instrument financier de couverture ; trésorerie placée sur un compte à terme.',
    patronage: 'Don de 5 000 € à une association reconnue d’utilité publique, sans contrepartie.',
    participations: 'Acquisition de 30 % du capital de Lumen Services SAS.',
  }

  it('asks debt, branches, risks, mécénat and stakes of a medium company reporting in 2027 (L232-1 II 1°, 3°, 5°, 5° bis; L233-6)', () => {
    const pack = buildApprovalPack(contextFor('SARL', fy2026), complete({ size: { category: 'medium', employees: 60 }, meeting: meeting2027, managementReport: { activity: 'A.', outlook: 'B.', postClosingEvents: 'Aucun.', research: 'Aucune.' } }))
    expect(pack.managementReport).toMatchObject({ required: true, patronage: true, intangibleResources: false, keyIndicators: true, financialInstruments: true })
    const missing = reportOf(pack)?.missing.join(' | ') ?? ''
    expect(missing).toContain('Situation d’endettement')
    expect(missing).toContain('Succursales existantes')
    expect(missing).toContain('Principaux risques et incertitudes')
    expect(missing).toContain('Indicateurs clés de performance')
    expect(missing).toContain('Utilisation des instruments financiers')
    expect(missing).toContain('Mécénat\u00a0: dons ouvrant droit à la réduction d’impôt (CGI art. 238 bis)')
    expect(missing).toContain('L. 233-6')
    expect(missing).not.toContain('Ressources incorporelles')
    expect(pack.managementReport.sources.map((s) => s.label)).toContain('C. com., art. L233-6')
  })

  it('asks the intangible resources of a large company (L232-1 II 7°)', () => {
    const pack = buildApprovalPack(contextFor('SA', fy2026), complete({ size: { category: 'large', employees: 400 }, meeting: meeting2027, managementReport: fullReport }))
    expect(reportOf(pack)?.missing).toEqual(['Ressources incorporelles essentielles et modèle commercial (grande entreprise, C. com. art. L. 232-1, II, 7°)'])
  })

  it('does not ask mécénat in a report drawn up before 2027-01-01 (no transitional rule, in force 2027-01-01)', () => {
    const pack = buildApprovalPack(contextFor('SARL'), complete({ size: { category: 'medium', employees: 60 }, managementReport: { ...fullReport, patronage: null } }))
    expect(pack.managementReport.patronage).toBe(false)
    expect(reportOf(pack)?.missing).toEqual([])
    // Nothing known yet: a report on 2026 is drawn up after the closing, so in 2027
    const undated = buildApprovalPack(contextFor('SARL', { ...fy2026, today: '2026-12-10' }), complete({ size: { category: 'medium', employees: 60 }, meeting: {} }))
    expect(undated.managementReport.patronage).toBe(true)
  })

  it('asks nothing more of a small company exempt from the report (L232-1 IV), even when it writes one', () => {
    const pack = buildApprovalPack(contextFor('SARL', fy2026), complete({ size: { category: 'small', employees: 20 }, meeting: meeting2027 }))
    expect(pack.managementReport.required).toBe(false)
    expect(reportOf(pack)?.missing).toEqual([])
  })

  it('writes the items in the report and warns when the books show gifts or stakes the report denies', () => {
    const context = contextFor('SAS', { ...fy2026, figures: { ...contextFor('SAS').figures, donationsCents: 500_000, participationsAcquiredCents: 3_000_000 } })
    const d = complete({ size: { category: 'medium', employees: 60 }, meeting: meeting2027, managementReport: fullReport })
    const pack = buildApprovalPack(context, d)
    const md = renderMarkdown(buildDocument('management-report', { context, details: d, pack }))
    for (const heading of ['Situation d’endettement', 'Succursales existantes', 'Principaux risques et incertitudes', 'Mécénat', 'Prises de participation et de contrôle']) expect(md).toContain(heading)
    expect(md).toContain('Acquisition de 30 % du capital de Lumen Services SAS.')
    expect(pack.warnings.join(' ')).not.toMatch(/mécénat|participation/)
    const denied = buildApprovalPack(context, complete({ size: { category: 'medium', employees: 60 }, meeting: meeting2027, managementReport: { ...fullReport, patronage: 'Aucun.', participations: 'Aucune.' } }))
    expect(denied.warnings.join(' ')).toContain(`aucun mécénat alors que ${eur(500_000)} de dons`)
    expect(denied.warnings.join(' ')).toContain('C. com. art. L. 233-6')
  })
})

describe('filing checklist (L232-22, L232-23)', () => {
  it('lists the accounts, the allocation, the refusal case, the online channel and the sanction', () => {
    const md = markdownOf('SARL', 'filing-checklist', { approvedOn: '2026-06-15', filedOnline: true, hasAuditor: true })
    expect(md).toContain('Date limite de dépôt : 15 août 2026.')
    expect(md).toContain('- [ ] Rapport du commissaire aux comptes sur les comptes annuels.')
    expect(md).toContain("- [ ] Proposition d'affectation du résultat et décision d'affectation votée")
    expect(md).toContain("- [ ] En cas de refus d'approbation : une copie de la délibération, dans le même délai.")
    expect(md).toContain('formalites.entreprises.gouv.fr')
    expect(md).toContain(`cinquième classe (${eur(150_000)} au plus, ${eur(300_000)} en cas de récidive)`)
    expect(md).toContain('Code de commerce, art. R247-3')
    expect(md).toContain('C. com., art. L232-22')
  })

  it('says when filing the signed accounts is worth approval (EURL, SASU)', () => {
    // Jeanne Martin, the associé unique of the register, is the only dirigeant written: Ccom_l223_31.depotVautApprobation, Ccom_l227_9.depotVautApprobation of @kledg/law says yes
    expect(buildApprovalPack(contextFor('EURL'), complete()).publication.notes.join(' ')).toMatch(/Jeanne Martin, associé unique, est le seul gérant\u00a0: le dépôt au greffe .* vaut approbation/)
    // L232-23 I: no filing of the management report, except listed companies and those under L232-6-3 or L233-28-4
    expect(buildApprovalPack(contextFor('SARL'), complete()).publication.notes.join(' ')).toContain("soumise à la publication d'informations en matière de durabilité (C. com. art. L. 232-6-3 ou L. 233-28-4)")
    expect(buildApprovalPack(contextFor('SASU'), complete()).publication.notes.join(' ')).toMatch(/Jeanne Martin, associé unique personne physique, est le président\u00a0: le dépôt au greffe .* vaut approbation.* Délai de ce dépôt\u00a0: le 30 juin 2026/)
    // Another président: the associé unique decides in the register
    expect(buildApprovalPack(contextFor('SASU'), complete({ officers: [{ name: 'Paul Durand', title: 'Président' }] })).publication.notes.join(' ')).toMatch(/l'associé unique n'est pas le président\u00a0: le dépôt des comptes ne vaut pas approbation/)
    // A legal person as associé unique
    const held = contextFor('SASU')
    const legal = { ...held, holders: [{ ...held.holders[0], kind: 'LEGAL' as const }] }
    expect(buildApprovalPack(legal, complete()).publication.notes.join(' ')).toMatch(/n'est pas une personne physique/)
    // No dirigeant written yet: the condition stays to check
    expect(buildApprovalPack(contextFor('SASU'), complete({ officers: [] })).publication.notes.join(' ')).toMatch(/Quand l'associé unique, personne physique, est le président, le dépôt au greffe/)
  })
})

describe('Markdown rendering', () => {
  it('escapes Markdown characters typed by the user and formats amounts in French', () => {
    const md = markdownOf('SARL', 'management-report', { managementReport: { produce: true, activity: '# Titre *gras* | pipe', outlook: '- tiret', postClosingEvents: 'Aucun.', research: 'Aucune.' } })
    expect(md).toContain('\\# Titre \\*gras\\* \\| pipe')
    expect(md).toContain('\\- tiret')
    expect(eur(123_456_789)).toBe('1 234 567,89 €')
    expect(eur(-5)).toBe('-0,05 €')
  })
})

describe('medium category before 31 May 2019 (GAPS 128; C. com. L123-16, D123-200 of 2014)', () => {
  it('warns that the medium category did not exist for a fiscal year opened earlier', () => {
    const fy2018 = { id: 'fy18', year: 2018, startDate: '2018-01-01', endDate: '2018-12-31', isClosed: true }
    const old = buildApprovalPack(contextFor('SAS', { today: '2019-05-20', fiscalYear: fy2018 }), complete({ size: { category: 'medium', employees: 60 } }))
    expect(old.warnings.join(' ')).toMatch(/ne connaît pas de moyenne entreprise/)
    const recent = buildApprovalPack(contextFor('SAS'), complete({ size: { category: 'medium', employees: 60 } }))
    expect(recent.warnings.join(' ')).not.toMatch(/ne connaît pas de moyenne entreprise/)
  })
})
