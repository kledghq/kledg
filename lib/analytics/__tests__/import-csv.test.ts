/**
 * The CSV file of analytic tags (#197, docs/analytique.md#import-dun-fichier):
 * separators, byte order mark and Windows-1252, French numbers, headers
 * written in several ways, and the French message of each unreadable row or
 * file. Resolving rows against the books is in import-analytics.db.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { MAX_ANALYTIC_IMPORT_ROWS, parseAnalyticImport, parseAnalyticImportText } from '../import-csv'

const utf8 = (text: string) => new TextEncoder().encode(text)

describe('parseAnalyticImportText', () => {
  it('reads the documented format with semicolons and a French decimal comma', () => {
    const parsed = parseAnalyticImportText('Écriture;Compte;Axe;Étiquette;Pourcentage\n42;606400;Projet;Chantier Lyon;33,33\n42;606400;Projet;Chantier Paris;66,67 %\n')
    expect(parsed.delimiter).toBe(';')
    expect(parsed.rows).toEqual([
      { line: 2, entryNumber: '42', accountCode: '606400', axisName: 'Projet', tagName: 'Chantier Lyon', percent: 33.33 },
      { line: 3, entryNumber: '42', accountCode: '606400', axisName: 'Projet', tagName: 'Chantier Paris', percent: 66.67 },
    ])
  })

  it('detects a comma separator, with quoted French amounts', () => {
    const parsed = parseAnalyticImportText('Ecriture,Compte,Axe,Etiquette,Montant\r\n7,706000,Activité,Conseil,"1 234,56"\r\n7,706000,Activité,Formation,15.44\r\n')
    expect(parsed.delimiter).toBe(',')
    expect(parsed.rows.map((r) => [r.line, r.tagName, r.amountCents])).toEqual([
      [2, 'Conseil', 123_456],
      [3, 'Formation', 1_544],
    ])
  })

  it('detects a tab separator and headers written another way', () => {
    const parsed = parseAnalyticImportText('N° écriture\tCOMPTE\tAxe analytique\tÉtiquette\tPourcentage (%)\tCommentaire\n3\t6064\tProjet\tNord\t100\tignorée\n')
    expect(parsed.delimiter).toBe('\t')
    expect(parsed.rows[0]).toMatchObject({ entryNumber: '3', accountCode: '6064', axisName: 'Projet', tagName: 'Nord', percent: 100 })
  })

  it('reads the optional columns that pick a line among several on the account', () => {
    const parsed = parseAnalyticImportText('Écriture;Compte;Libellé;Montant ligne;Axe;Étiquette;Pourcentage\n9;6064;Ramettes;-120,50;Projet;Nord;100\n')
    expect(parsed.rows[0]).toMatchObject({ lineLabel: 'Ramettes', lineAmountCents: 12_050 })
  })

  it('skips empty lines but keeps the line numbers of the file', () => {
    const parsed = parseAnalyticImportText('Écriture;Compte;Axe;Étiquette;Pourcentage\n\n1;6064;Projet;Nord;100\n;;;;\n2;6064;Projet;Sud;100')
    expect(parsed.rows.map((r) => r.line)).toEqual([3, 5])
  })

  it('reports each unreadable row in French, and keeps the others', () => {
    const parsed = parseAnalyticImportText(
      [
        'Écriture;Compte;Axe;Étiquette;Pourcentage;Montant',
        ';6064;Projet;Nord;100;',
        '1;6064;Projet;;100;',
        '1;6064;Projet;Nord;;',
        '1;6064;Projet;Nord;50;10',
        '1;6064;Projet;Nord;12,345;',
        '1;6064;Projet;Nord;150;',
        '1;6064;Projet;Nord;;-10',
        '1;6064;Projet;Nord;;abc',
        `1;6064;Projet;${'x'.repeat(81)};100;`,
        '1;6064;Projet;Nord;100;',
      ].join('\n'),
    )
    expect(parsed.rows.map((r) => [r.line, r.error ?? 'ok'])).toEqual([
      [2, "Numéro d'écriture manquant."],
      [3, 'Étiquette manquante.'],
      [4, 'Part manquante : indiquez le pourcentage ou le montant.'],
      [5, 'Indiquez le pourcentage ou le montant de la part, pas les deux.'],
      [6, 'Pourcentage illisible « 12,345 » (exemple : 33,33).'],
      [7, 'Le pourcentage « 150 » doit être compris entre 0 et 100.'],
      [8, 'Montant « -10 » négatif : une part se donne en positif, quel que soit le sens de la ligne.'],
      [9, 'Montant illisible « abc » (exemple : 1 234,56).'],
      [10, "Nom d'étiquette trop long (80 caractères au plus)."],
      [11, 'ok'],
    ])
  })

  it('refuses a file without its required columns, naming them', () => {
    expect(() => parseAnalyticImportText('Écriture;Compte;Étiquette\n1;6064;Nord')).toThrow(
      /Colonnes manquantes : « Axe », « Pourcentage » ou « Montant »\. La première ligne du fichier est l'en-tête/,
    )
  })

  it('refuses an empty file, a header alone, a duplicated column and an open quote', () => {
    expect(() => parseAnalyticImportText('  \n')).toThrow(/Le fichier est vide/)
    expect(() => parseAnalyticImportText('Écriture;Compte;Axe;Étiquette;Pourcentage\n')).toThrow(/n'a que son en-tête/)
    expect(() => parseAnalyticImportText('Écriture;Compte;Axe;Étiquette;Pourcentage;Pourcentage\n1;6064;P;N;1;2')).toThrow(/« Pourcentage » apparaît deux fois/)
    expect(() => parseAnalyticImportText('Écriture;Compte;Axe;Étiquette;Pourcentage\n1;6064;Projet;"Nord;100\n')).toThrow(/guillemet/)
  })

  it('refuses more rows than the limit before parsing them', () => {
    const text = 'Écriture;Compte;Axe;Étiquette;Pourcentage\n' + '1;6064;Projet;Nord;100\n'.repeat(MAX_ANALYTIC_IMPORT_ROWS + 1)
    expect(() => parseAnalyticImportText(text)).toThrow(/Fichier trop long : 5 000 lignes au plus/)
    const atLimit = 'Écriture;Compte;Axe;Étiquette;Pourcentage\n' + '1;6064;Projet;Nord;100\n'.repeat(MAX_ANALYTIC_IMPORT_ROWS)
    expect(parseAnalyticImportText(atLimit).rows).toHaveLength(MAX_ANALYTIC_IMPORT_ROWS)
  })
})

describe('parseAnalyticImport (bytes)', () => {
  const body = 'Écriture;Compte;Axe;Étiquette;Pourcentage\n1;6064;Activité;Été;100\n'

  it('reads UTF-8 with and without a byte order mark', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(body)])
    for (const bytes of [utf8(body), withBom]) {
      expect(parseAnalyticImport(bytes).rows[0]).toMatchObject({ axisName: 'Activité', tagName: 'Été' })
    }
  })

  it('reads a Windows-1252 file saved by Excel', () => {
    const latin = Uint8Array.from(body, (c) => c.charCodeAt(0))
    expect(parseAnalyticImport(latin).rows[0]).toMatchObject({ axisName: 'Activité', tagName: 'Été' })
  })

  it('refuses a binary file and a file over the size limit', () => {
    expect(() => parseAnalyticImport(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0]))).toThrow(/n'est pas un fichier CSV/)
    expect(() => parseAnalyticImport(new Uint8Array(2 * 1024 * 1024 + 1).fill(0x41))).toThrow(/Fichier trop volumineux \(maximum 2 Mo\)/)
  })
})
