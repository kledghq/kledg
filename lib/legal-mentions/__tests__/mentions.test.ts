/**
 * The legal identity mentions of a company (C. com. R123-237, R123-238;
 * CGI ann. II art. 242 nonies A, I, 2°): the line printed on its documents,
 * the texts to copy and what is missing. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { legalMentions, legalMentionsInputOf, liquidationMention, type LegalMentionsInput } from '../mentions'

const NB = ' '
const SEAT = { street: '12 rue de la Paix', street2: null, postalCode: '75002', city: 'Paris', country: 'FR' }
const SASU: LegalMentionsInput = { name: 'Atelier Martin', legalType: 'SASU', shareCapitalCents: 100_000, siren: '930000120', rcsCity: 'Paris', seat: SEAT, vatNumber: 'FR42930000120', franchise: false, asOf: '2026-12-14' }

describe('legalMentions', () => {
  it('gives the identity of a complete SASU: form SAS (L227-1), capital, SIREN then RCS and the city of the greffe (R123-237, 1° and 2°)', () => {
    const m = legalMentions(SASU)
    expect(m.complete).toBe(true)
    expect(m.warning).toBeNull()
    expect(m.legalForm).toBe('SAS')
    expect(m.legalInfo).toBe(`SAS au capital de 1${NB}000${NB}€, 930 000 120 RCS Paris`)
    expect(m.texts.documents.split('\n')).toEqual([`Atelier Martin, SAS au capital de 1${NB}000${NB}€`, '930 000 120 RCS Paris', `Siège social${NB}: 12 rue de la Paix, 75002 Paris`])
    expect(m.texts.invoices).toBe(`N° de TVA intracommunautaire${NB}: FR42930000120`)
    expect(m.sources.map((s) => s.label)).toEqual(['C. com., art. R123-237', 'C. com., art. R123-238', 'C. com., art. D123-235', 'CGI, annexe II, art. 242 nonies A', 'Loi n° 2004-575 du 21 juin 2004 (LCEN), art. 1-1'])
  })

  it('rounds the capital of a société par actions down to the euro (R123-238, 4°, b), not the one of a SARL (3°)', () => {
    expect(legalMentions({ ...SASU, shareCapitalCents: 123_456_789 }).capital).toBe(`au capital de 1${NB}234${NB}567${NB}€`)
    expect(legalMentions({ ...SASU, legalType: 'SARL', shareCapitalCents: 750_050 }).capital).toBe(`au capital de 7${NB}500,50${NB}€`)
    expect(legalMentions({ ...SASU, legalType: 'EURL' }).legalForm).toBe('SARL')
  })

  it('lists what is missing with the article that requires it, and leaves placeholders in the texts', () => {
    const m = legalMentions({ ...SASU, shareCapitalCents: null, rcsCity: '  ', seat: null, vatNumber: null })
    expect(m.complete).toBe(false)
    expect(m.missing.map((x) => [x.field, x.usedOn, x.source.label])).toEqual([
      ['shareCapital', 'all', 'C. com., art. R123-238'],
      ['rcsCity', 'all', 'C. com., art. R123-237'],
      ['seat', 'all', 'C. com., art. R123-237'],
      ['vatNumber', 'invoices', 'CGI, annexe II, art. 242 nonies A'],
    ])
    expect(m.warning).toBe(`Mentions légales incomplètes${NB}: renseignez le montant du capital social, la ville du greffe d’immatriculation (RCS), l’adresse du siège social et le numéro de TVA intracommunautaire.`)
    expect(m.legalInfo).toBe('SAS, SIREN 930 000 120')
    expect(m.texts.documents).toContain('[capital social]')
    expect(m.texts.documents).toContain('930 000 120 [RCS et ville du greffe]')
    expect(m.texts.documents).toContain('[adresse du siège social]')
    expect(m.texts.invoices).toContain('[numéro de TVA]')
  })

  it('needs no VAT number under the franchise en base, no capital for an SNC (R123-238, 1°), and the form when unknown', () => {
    const franchise = legalMentions({ ...SASU, vatNumber: null, franchise: true })
    expect(franchise.complete).toBe(true)
    expect(franchise.texts.invoices).toMatch(/franchise en base/)
    const snc = legalMentions({ ...SASU, legalType: 'SNC', shareCapitalCents: null })
    expect(snc.complete).toBe(true)
    expect(snc.legalInfo).toBe('SNC, 930 000 120 RCS Paris')
    const unknown = legalMentions({ ...SASU, legalType: null, siren: '123' })
    expect(unknown.missing.map((x) => x.field)).toEqual(['legalType', 'siren'])
    expect(unknown.legalInfo).toBeNull()
  })

  it('reads a company row: the Decimal capital in cents, the headquarters before the company address', () => {
    const other = { ...SEAT, street: '1 avenue Foch' }
    const input = legalMentionsInputOf({ name: 'Atelier Martin', legalType: 'SASU', shareCapital: { toString: () => '1500.00' }, siren: '930000120', rcsCity: 'Paris', vatNumber: null, headquartersAddress: SEAT, address: other }, true)
    expect(input).toMatchObject({ shareCapitalCents: 150_000, seat: SEAT, franchise: true })
    expect(legalMentionsInputOf({ ...input, liquidationStartedOn: null, shareCapital: null, headquartersAddress: null, address: other }, false)).toMatchObject({ shareCapitalCents: null, seat: other })
  })
})

describe('liquidation (C. com. R123-237, 4°)', () => {
  it('adds the mention from the day the company is in liquidation, to the line and the documents', () => {
    const m = legalMentions({ ...SASU, liquidationStartedOn: '2026-11-02' })
    expect(m.liquidation).toBe('société en liquidation')
    expect(m.legalInfo).toBe(`SAS au capital de 1${NB}000${NB}€, 930 000 120 RCS Paris, société en liquidation`)
    expect(m.texts.documents.split('\n')).toContain('Société en liquidation')
    expect(legalMentions({ ...SASU, liquidationStartedOn: '2027-01-15' }).liquidation).toBeNull()
    expect(legalMentions(SASU).liquidation).toBeNull()
  })

  it('reads the day from the company row and gives the mention of another document on its own day', () => {
    expect(legalMentionsInputOf({ name: 'Atelier Martin', legalType: 'SASU', shareCapital: null, siren: null, rcsCity: null, vatNumber: null, liquidationStartedOn: new Date('2026-11-02T00:00:00Z'), headquartersAddress: SEAT, address: null }, false).liquidationStartedOn).toBe('2026-11-02')
    expect(liquidationMention(new Date('2026-11-02T00:00:00Z'), '2026-12-14')).toBe('société en liquidation')
    expect(liquidationMention('2026-11-02', '2026-10-01')).toBeNull()
    expect(liquidationMention(null, '2026-12-14')).toBeNull()
  })
})

describe('Ccom_r123_237.mentions and Ccom_r123_238.mentionDeLaForme of @kledg/law, through legalMentions', () => {
  it('takes the words of R123-238 for the form, the initials for the line', () => {
    const m = legalMentions(SASU)
    expect(m.legalFormWords).toBe('société par actions simplifiées')
    expect(legalMentions({ ...SASU, legalType: 'SA' })).toMatchObject({ legalForm: 'SA', legalFormWords: 'société anonyme' })
    expect(legalMentions({ ...SASU, legalType: 'SCS', shareCapitalCents: null })).toMatchObject({ legalForm: 'SCS', capital: null, complete: true })
  })

  it('keeps the tag of a form the article does not name: the capital rules of the commercial model for a société d’exercice libéral, none for an SCI', () => {
    expect(legalMentions({ ...SASU, legalType: 'SELAS', shareCapitalCents: 100_050 })).toMatchObject({ legalForm: 'SELAS', capital: `au capital de 1${NB}000${NB}€` })
    expect(legalMentions({ ...SASU, legalType: 'SELARL', shareCapitalCents: 100_050 })).toMatchObject({ legalForm: 'SELARL', capital: `au capital de 1${NB}000,50${NB}€` })
    expect(legalMentions({ ...SASU, legalType: 'SCI', shareCapitalCents: null })).toMatchObject({ legalForm: 'SCI', capital: null, complete: true })
  })

  it('gives the website its own mentions: SIREN with RCS and the city, and the seat (R123-237, last but one paragraph)', () => {
    expect(legalMentions(SASU).texts.website.split('\n')).toEqual(['Atelier Martin', '930 000 120 RCS Paris', `Siège social${NB}: 12 rue de la Paix, 75002 Paris`])
    expect(legalMentions({ ...SASU, rcsCity: null }).texts.website).toContain('930 000 120 [RCS et ville du greffe]')
  })

  it('writes the publisher notice of the website (LCEN art. 1-1, websitePublisherNotice): what Kledg holds, the rest between brackets', () => {
    expect(legalMentions({ ...SASU, phone: '01 23 45 67 89' }).texts.publisher?.split('\n')).toEqual([
      `Éditeur${NB}: Atelier Martin`,
      `Siège social${NB}: 12 rue de la Paix, 75002 Paris`,
      `Téléphone${NB}: 01 23 45 67 89`,
      `Immatriculation${NB}: 930 000 120 RCS Paris`,
      `Capital social${NB}: 1${NB}000${NB}€`,
      `Directeur de la publication${NB}: [nom du directeur de la publication]`,
      `Hébergeur${NB}: [nom ou dénomination de l’hébergeur]`,
      `Adresse de l’hébergeur${NB}: [adresse de l’hébergeur]`,
      `Téléphone de l’hébergeur${NB}: [numéro de téléphone de l’hébergeur]`,
    ])
    expect(legalMentions({ ...SASU, phone: null, shareCapitalCents: null }).texts.publisher).toContain(`Téléphone${NB}: [numéro de téléphone]\nImmatriculation${NB}: 930 000 120 RCS Paris\nCapital social${NB}: [montant du capital social]`)
    // LCEN art. 1-1 from 2024-05-23 (art. 6, III before, not held)
    expect(legalMentions({ ...SASU, asOf: '2024-01-15' }).texts.publisher).toBeNull()
  })
})
