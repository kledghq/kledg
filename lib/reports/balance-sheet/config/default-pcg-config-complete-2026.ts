/**
 * Default PCG 2026 complete balance sheet configuration
 * Based on official PCG 2026 structure with groups, sums, and lines
 * 
 * Structure:
 * - 'group': Visual organization header (no calculation)
 * - 'sum': Sums its children (balanceType: 'auto')
 * - 'line': Line with account codes
 * 
 * displayType:
 * - 'brut_amort_net': When both brut and amortissements account codes exist
 * - 'net': When only brut account codes exist
 * 
 * Uses nested structure with children arrays instead of linePath
 */

import { lawAccountCodes, type LawLine } from '../../statements/law-placement'

/**
 * Default config entry with nested children structure
 */
export interface DefaultBalanceSheetConfigEntry {
  reportVariant: 'complete' | 'simplified'
  section?: 'actif' | 'passif' // Explicit section for easy sorting
  lineLabel: string
  lineType?: 'group' | 'sum' | 'line'
  formCode?: string | null
  amortissementFormCode?: string | null
  accountCodes?: string[]
  excludedAccountCodes?: string[]
  amortissementAccountCodes?: string[]
  filterType?: string | null
  balanceType?: 'debit' | 'credit' | 'auto'
  displayType?: 'net' | 'brut_amort_net'
  order: number
  notes?: string | null
  children?: DefaultBalanceSheetConfigEntry[] // Nested children
  /** The postes of the PCG model the line shows (kept for the tests; the accounts are in accountCodes). */
  law?: LawLine
}

/**
 * Helper to create a config entry
 */
export function createConfig(
  reportVariant: 'complete' | 'simplified',
  lineLabel: string,
  options: {
    section?: 'actif' | 'passif' // Explicit section for easy sorting
    lineType?: 'group' | 'sum' | 'line'
    formCode?: string | null // Form code for Brut column
    amortissementFormCode?: string | null // Form code for Amortissements column
    accountCodes?: string[]
    excludedAccountCodes?: string[]
    amortissementAccountCodes?: string[] // Comptes pour la colonne Amortissement
    filterType?: string | null
    balanceType?: 'debit' | 'credit' | 'auto'
    displayType?: 'net' | 'brut_amort_net'
    order: number
    notes?: string | null
    children?: DefaultBalanceSheetConfigEntry[] // Nested children
    /**
     * The postes of the PCG model the line shows: its accounts (and its
     * depreciation accounts) come from @kledg/law (balanceSheetPlacement,
     * abridgedBalanceSheetPlacement), `accountCodes` and
     * `amortissementAccountCodes` add the accounts the IR4 table leaves to
     * the preparer (Kledg choices).
     */
    law?: LawLine
  }
): DefaultBalanceSheetConfigEntry {
  const {
    lineType = options.accountCodes && options.accountCodes.length > 0 ? 'line' : 'group',
    formCode = null,
    accountCodes = [],
    excludedAccountCodes = [],
    filterType = 'starts_with',
    balanceType = 'debit',
    displayType = 'net',
    order,
    notes = null,
    children = [],
  } = options

  const law = options.law
  const withLaw = (column: 'main' | 'depreciation', kledg: string[]) =>
    law ? [...new Set([...lawAccountCodes('balance-sheet', reportVariant, law, column), ...kledg])] : kledg

  return {
    reportVariant,
    section: options.section,
    lineLabel,
    lineType: options.lineType ?? (law ? 'line' : lineType),
    formCode,
    amortissementFormCode: options.amortissementFormCode || null,
    accountCodes: withLaw('main', accountCodes),
    excludedAccountCodes,
    amortissementAccountCodes: withLaw('depreciation', options.amortissementAccountCodes || []),
    filterType,
    balanceType,
    displayType,
    order,
    notes,
    children,
    ...(law ? { law } : {}),
  }
}

/**
 * Complete balance sheet configuration based on PCG 2026
 * Structure from official forms with proper grouping
 * Form codes from official tax form 2033-SD
 * Uses nested structure with children arrays instead of linePath
 *
 * Account mapping: the accounts of each line come from @kledg/law
 * (balanceSheetPlacement: PCG art. 821-1 with the table of the ANC
 * commentary IR4, "à titre indicatif"), through `law: { postes }`. Where the
 * table leaves a choice (an account it names on several postes, an account
 * or a two-digit parent it does not name), the line lists the accounts in
 * `accountCodes` with a "Kledg choice" comment. Account codes are prefixes
 * and the most specific prefix wins (lib/reports/statements/allocation.ts).
 * The table marks 44, 45, 51 and 52 "(D)" / "(C)": they are on a line of
 * each side and a balance goes to the line of its sign; any other account
 * stays on its line, a balance of the other sign shown as a negative amount
 * (allocation.ts, balanceSignRule). The coverage is checked by
 * lib/reports/statements/__tests__/default-mapping.test.ts.
 */
export const COMPLETE_BALANCE_SHEET_CONFIG_2026: DefaultBalanceSheetConfigEntry[] = [
  // ========== ACTIF ==========

  // Capital souscrit non appelé
  createConfig('complete', 'Capital souscrit non appelé', {
    section: 'actif',
    formCode: 'AA',
    lineType: 'line',
    law: { postes: ['CapitalSouscritNonAppele'] },
    balanceType: 'debit',
    displayType: 'net',
    order: 2,
  }),

  // Group: Actif immobilisé
  createConfig('complete', 'Actif immobilisé', {
    section: 'actif',
    lineType: 'sum',
    formCode: 'BJ',
    amortissementFormCode: 'BK',
    balanceType: 'auto',
    displayType: 'brut_amort_net',
    order: 3,
    children: [
      // Frais d'établissement
      createConfig('complete', 'Frais d\'établissement', {
        formCode: 'AB',
        amortissementFormCode: 'AC',
        law: { postes: ['FraisDEtablissement'] },
        balanceType: 'debit',
        displayType: 'brut_amort_net',
        order: 4,
      }),

      // Group: Immobilisations incorporelles
      createConfig('complete', 'Immobilisations incorporelles', {
        lineType: 'group',
        accountCodes: [],
        balanceType: 'auto',
        displayType: 'brut_amort_net',
        order: 5,
        children: [


          // Frais de développement
          createConfig('complete', 'Frais de développement', {
            formCode: 'CX',
            amortissementFormCode: 'CQ',
            law: { postes: ['FraisDeDeveloppement'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 6,
          }),

          // Concessions, brevets et droits similaires
          createConfig('complete', 'Concessions, brevets et droits similaires', {
            formCode: 'AF',
            amortissementFormCode: 'AG',
            law: { postes: ['ConcessionsBrevetsLicences'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 7,
          }),

          // Fonds commercial
          // With the droit au bail (206): the PCG list groups 206 with 207, the 2025
          // form had "(1) dont droit au bail" on this line and the 2033 notice says
          // line 010 "comprend notamment le droit au bail" (renvoi dropped in 2026).
          createConfig('complete', 'Fonds commercial', {
            formCode: 'AH',
            amortissementFormCode: 'AI',
            // 207 only: the IR4 table puts the droit au bail (206) with the autres
            // immobilisations incorporelles (the 2050 dropped "dont droit au bail" in 2026)
            law: { postes: ['FondsCommercial'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 8,
          }),

          // Autres immobilisations incorporelles
          createConfig('complete', 'Autres immobilisations incorporelles', {
            formCode: 'AJ',
            amortissementFormCode: 'AK',
            law: { postes: ['AutresImmobilisationsIncorporelles'] },
            // Kledg choice: 20, 280, 290 (parents the IR4 table does not name)
            accountCodes: ['20'],
            amortissementAccountCodes: ['280', '290'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 9,
          }),

          // Immobilisations incorporelles en cours, avances et acomptes
          createConfig('complete', 'Immobilisations incorporelles en cours, avances et acomptes', {
            formCode: 'AL',
            amortissementFormCode: 'AM',
            law: { postes: ['ImmobilisationsIncorporellesEnCours'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 10,
          }),
        ],
      }),

      // Group: Immobilisations corporelles
      createConfig('complete', 'Immobilisations corporelles', {
        lineType: 'group',
        accountCodes: [],
        balanceType: 'auto',
        order: 11,
        children: [
          // Terrains
          createConfig('complete', 'Terrains', {
            formCode: 'AN',
            amortissementFormCode: 'AO',
            law: { postes: ['Terrains'] },
            // Kledg choice: 2811 left the chart with règlement ANC n° 2022-06 (art. 1121-1:
            // 281 starts at 2812); kept for charts of fiscal years opened before 2025
            amortissementAccountCodes: ['2811'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 12,
          }),

          // Constructions
          createConfig('complete', 'Constructions', {
            formCode: 'AP',
            amortissementFormCode: 'AQ',
            law: { postes: ['Constructions'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 13,
          }),

          // Installations techniques, matériel et outillage industriels
          createConfig('complete', 'Installations techniques, matériel et outillage industriels', {
            formCode: 'AR',
            amortissementFormCode: 'AS',
            law: { postes: ['InstallationsTechniques'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 14,
          }),

          // Autres immobilisations corporelles
          createConfig('complete', 'Autres immobilisations corporelles', {
            formCode: 'AT',
            amortissementFormCode: 'AU',
            law: { postes: ['AutresImmobilisationsCorporelles'] },
            // Kledg choice: 21, 22, 28, 281, 282, 29, 291, 292 (parents the IR4 table does not name)
            accountCodes: ['21', '22'],
            amortissementAccountCodes: ['28', '281', '282', '29', '291', '292'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 15,
          }),

          // Immobilisations corporelles en cours, avances et acomptes
          createConfig('complete', 'Immobilisations corporelles en cours, avances et acomptes', {
            formCode: 'AV',
            amortissementFormCode: 'AW',
            law: { postes: ['ImmobilisationsCorporellesEnCours'] },
            // Kledg choice: 23, 293 (parents the IR4 table does not name)
            accountCodes: ['23'],
            amortissementAccountCodes: ['293'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 16,
          }),
        ],
      }),

      // Group: Immobilisations financières (2)
      createConfig('complete', 'Immobilisations financières', {
        lineType: 'group',
        accountCodes: [],
        balanceType: 'auto',
        order: 17,
        children: [
          // Participations
          createConfig('complete', 'Participations', {
            formCode: 'CS',
            amortissementFormCode: 'CT',
            law: { postes: ['Participations'] },
            // Kledg choice: 26, 296 (parents the IR4 table does not name)
            accountCodes: ['26'],
            amortissementAccountCodes: ['296'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 18,
          }),

          // Titres immobilisés de l'activité de portefeuille
          createConfig('complete', 'Titres immobilisés de l\'activité de portefeuille', {
            formCode: 'CU',
            amortissementFormCode: 'CV',
            law: { postes: ['TitresImmobilisesDeLActiviteDePortefeuille'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 19,
          }),

          // Créances rattachées à des participations
          createConfig('complete', 'Créances rattachées à des participations', {
            formCode: 'BB',
            amortissementFormCode: 'BC',
            law: { postes: ['CreancesRattacheesADesParticipations'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 20,
          }),

          // Autres titres immobilisés
          createConfig('complete', 'Autres titres immobilisés', {
            formCode: 'BD',
            amortissementFormCode: 'BE',
            law: { postes: ['AutresTitresImmobilises'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 21,
          }),

          // Prêts
          createConfig('complete', 'Prêts', {
            formCode: 'BF',
            amortissementFormCode: 'BG',
            law: { postes: ['Prets'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 22,
          }),

          // Autres immobilisations financières
          createConfig('complete', 'Autres immobilisations financières', {
            formCode: 'BH',
            amortissementFormCode: 'BI',
            law: { postes: ['AutresImmobilisationsFinancieres'] },
            // Kledg choice: 27 (276, 2768, 278: accounts the IR4 table does not name), 297
            accountCodes: ['27'],
            amortissementAccountCodes: ['297'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 23,
          }),
        ],
      }),
    ],
  }),

  // Group: Actif circulant
  createConfig('complete', 'Actif circulant', {
    section: 'actif',
    lineType: 'group',
    accountCodes: [],
    balanceType: 'auto',
    order: 25,
    children: [
      // Group: Stocks
      createConfig('complete', 'Stocks', {
        lineType: 'group',
        accountCodes: [],
        balanceType: 'auto',
        order: 26,
        children: [
          // Matières premières, approvisionnements
          createConfig('complete', 'Matières premières, approvisionnements', {
            formCode: 'BL',
            amortissementFormCode: 'BM',
            law: { postes: ['MatieresPremieres'] },
            // Kledg choice: 36, 38, 39 (accounts the IR4 table does not name)
            accountCodes: ['36', '38'],
            amortissementAccountCodes: ['39'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 27,
          }),

          // En cours de production de biens
          createConfig('complete', 'En cours de production de biens', {
            formCode: 'BN',
            amortissementFormCode: 'BO',
            // The 2050 splits the poste En-cours de production of the model: biens (33) here
            law: { postes: ['EnCoursDeProduction'], within: ['33', '393'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 28,
          }),

          // En cours de production de services
          createConfig('complete', 'En cours de production de services', {
            formCode: 'BP',
            amortissementFormCode: 'BQ',
            // and services (34) here
            law: { postes: ['EnCoursDeProduction'], within: ['34', '394'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 29,
          }),

          // Produits intermédiaires et finis
          createConfig('complete', 'Produits intermédiaires et finis', {
            formCode: 'BR',
            amortissementFormCode: 'BS',
            law: { postes: ['ProduitsFinis'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 30,
          }),

          // Marchandises
          createConfig('complete', 'Marchandises', {
            formCode: 'BT',
            amortissementFormCode: 'BU',
            law: { postes: ['Marchandises'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 31,
          }),


        ],
      }),

      // Avances et acomptes versés sur commandes
      createConfig('complete', 'Avances et acomptes versés sur commandes', {
        formCode: 'BV',
        amortissementFormCode: 'BW',
        law: { postes: ['AvancesEtAcomptesVersesSurCommandes'] },
        balanceType: 'debit',
        displayType: 'brut_amort_net',
        order: 32,
      }),

      // Group: Créances
      createConfig('complete', 'Créances', {
        lineType: 'group',
        accountCodes: [],
        balanceType: 'auto',
        order: 34,
        children: [
          // Clients et comptes rattachés (3)
          createConfig('complete', 'Clients et comptes rattachés', {
            formCode: 'BX',
            amortissementFormCode: 'BY',
            law: { postes: ['CreancesClients'] },
            // Kledg choice: 41 and 419 (not named by the IR4 table) in debit
            accountCodes: ['41'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 35,
          }),

          // Autres créances (3)
          createConfig('complete', 'Autres créances', {
            formCode: 'BZ',
            amortissementFormCode: 'CA',
            // With the instruments financiers à terme et jetons détenus (52 in debit): a
            // poste of the model the 2050 has no line for
            law: { postes: ['AutresCreances', 'InstrumentsFinanciersATermeEtJetonsDetenus'] },
            // Kledg choice: the debit balances of the accounts the IR4 table does not name
            // (18, 408, 409, 471 to 473, 478, 488, 58 and the two-digit parents)
            accountCodes: ['18', '40', '42', '43', '46', '47', '48', '58'],
            amortissementAccountCodes: ['49'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 36,
          }),

          // Capital souscrit et appelé, non versé
          createConfig('complete', 'Capital souscrit et appelé, non versé', {
            formCode: 'CB',
            amortissementFormCode: 'CC',
            law: { postes: ['CapitalSouscritAppeleNonVerse'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 38,
          }),
        ],
      }),

      // Group: Divers
      createConfig('complete', 'Divers', {
        lineType: 'group',
        accountCodes: [],
        balanceType: 'auto',
        order: 37,
        children: [


          // Valeurs mobilières de placement
          createConfig('complete', 'Valeurs mobilières de placement', {
            formCode: 'CD',
            amortissementFormCode: 'CE',
            law: { postes: ['ActionsPropres', 'AutresTitres'] },
            // Kledg choice: 59 (parent the IR4 table does not name)
            amortissementAccountCodes: ['59'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 39,
          }),

          // Disponibilités
          createConfig('complete', 'Disponibilités', {
            formCode: 'CF',
            amortissementFormCode: 'CG',
            law: { postes: ['Disponibilites'] },
            // Kledg choice: 54 (régies d'avances et accréditifs, left the chart with
            // règlement ANC n° 2022-06: charts of older years)
            accountCodes: ['54'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 40,
          }),

        ],
      }),

    ],
  }),

  // Group: Comptes de régularisation
  createConfig('complete', 'Comptes de régularisation', {
    section: 'actif',
    lineType: 'group',
    accountCodes: [],
    balanceType: 'auto',
    order: 42,
    children: [

      // Charges constatées d'avances (3)
      createConfig('complete', 'Charges constatées d\'avances', {
        formCode: 'CH',
        amortissementFormCode: 'CI',
        law: { postes: ['ChargesConstateesDAvance'] },
        // Kledg choice: 4886 (répartition périodique des charges, not named by the IR4 table)
        accountCodes: ['4886'],
        balanceType: 'debit',
        displayType: 'brut_amort_net',
        order: 41,
      }),

      // Frais d'émission d'emprunt (IV)
      createConfig('complete', 'Frais d\'émission d\'emprunt', {
        formCode: 'CW',
        law: { postes: ['FraisDEmissionDesEmprunts'] },
        balanceType: 'debit',
        displayType: 'net',
        order: 43,
      }),

      // Primes de remboursement des emprunts (V)
      createConfig('complete', 'Primes de remboursement des emprunts', {
        formCode: 'CM',
        law: { postes: ['PrimesDeRemboursementDesEmprunts'] },
        balanceType: 'debit',
        displayType: 'net',
        order: 44,
      }),

      // Écarts de conversion actif et différences d'évaluation (VI)
      createConfig('complete', 'Écarts de conversion actif et différences d\'évaluation (VI)', {
        formCode: 'CN',
        law: { postes: ['EcartsDeConversionActif'] },
        balanceType: 'debit',
        displayType: 'net',
        order: 45,
      }),
    ],
  }),

  // ========== PASSIF ==========

  // Group: Capitaux propres
  createConfig('complete', 'Capitaux propres', {
    section: 'passif',
    lineType: 'group',
    formCode: 'DL',
    balanceType: 'auto',
    order: 47,
    children: [
      // Capital social ou individuel
      createConfig('complete', 'Capital social ou individuel', {
        formCode: 'DA',
        law: { postes: ['Capital'] },
        // Kledg choice: 10 and 102 (fonds fiduciaires), not named by the IR4 table
        accountCodes: ['10'],
        balanceType: 'credit',
        displayType: 'net',
        order: 48,
      }),

      // Primes d'émission, de fusion, d'apport...
      createConfig('complete', 'Primes d\'émission, de fusion, d\'apport', {
        formCode: 'DB',
        law: { postes: ['PrimesDEmissionDeFusionDApport'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 49,
      }),

      // Écarts de réévaluation (DC), "dont écart d'équivalence" (EK) on the
      // 2051: the écart d'équivalence (107) is part of DC, EK details it
      createConfig('complete', 'Écarts de réévaluation', {
        formCode: 'DC',
        lineType: 'sum',
        balanceType: 'auto',
        order: 50,
        children: [
          createConfig('complete', 'Écarts de réévaluation (hors écart d’équivalence)', {
            law: { postes: ['EcartsDeReevaluation'] },
            balanceType: 'credit',
            displayType: 'net',
            order: 1,
          }),
          createConfig('complete', 'dont écart d’équivalence', {
            formCode: 'EK',
            law: { postes: ['EcartDEquivalence'] },
            balanceType: 'credit',
            displayType: 'net',
            order: 2,
          }),
        ],
      }),

      // Réserve légale (3)
      createConfig('complete', 'Réserve légale', {
        formCode: 'DD',
        law: { postes: ['ReserveLegale'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 51,
      }),

      // Réserves statutaires ou contractuelles
      createConfig('complete', 'Réserves statutaires ou contractuelles', {
        formCode: 'DE',
        // With the réserves indisponibles (1062), as the IR4 table does
        law: { postes: ['ReservesStatutairesOuContractuelles'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 52,
      }),

      // Réserves réglementées
      createConfig('complete', 'Réserves réglementées', {
        formCode: 'DF',
        law: { postes: ['ReservesReglementees'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 53,
      }),

      // Autres réserves
      createConfig('complete', 'Autres réserves', {
        formCode: 'DG',
        law: { postes: ['AutresReserves'] },
        // Kledg choice: 106 and 1069 (not named by the IR4 table)
        accountCodes: ['106'],
        balanceType: 'credit',
        displayType: 'net',
        order: 54,
      }),

      // Report à nouveau
      createConfig('complete', 'Report à nouveau', {
        formCode: 'DH',
        law: { postes: ['ReportANouveau'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 55,
      }),

      // Résultat de l'exercice
      createConfig('complete', 'Résultat de l\'exercice', {
        formCode: 'DI',
        law: { postes: ['ResultatDeLExercice'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 56,
      }),

      // Subventions d'investissement
      createConfig('complete', 'Subventions d\'investissement', {
        formCode: 'DJ',
        law: { postes: ['SubventionsDInvestissement'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 57,
      }),

      // Provisions réglementées
      createConfig('complete', 'Provisions réglementées', {
        formCode: 'DK',
        law: { postes: ['ProvisionsReglementees'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 58,
      }),

    ],
  }),

  // Group: Autres fonds propres
  createConfig('complete', 'Autres fonds propres', {
    section: 'passif',
    lineType: 'group',
    formCode: 'DO',
    accountCodes: [],
    balanceType: 'auto',
    order: 60,
    children: [
      // Produit des émissions de titres participatifs
      createConfig('complete', 'Produit des émissions de titres participatifs', {
        formCode: 'DM',
        // The 2051 shows the titres participatifs (16711) of the poste Fonds non
        // remboursables of the model on a line of their own
        law: { postes: ['FondsNonRemboursables'], within: ['16711'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 61,
      }),

      // The other fonds non remboursables (1671 but 16711): the IR4 table puts them
      // with the titres participatifs, not with the avances conditionnées (1673,
      // 1674); the 2051 has no box of their own, they add up into DO
      createConfig('complete', 'Autres fonds non remboursables', {
        law: { postes: ['FondsNonRemboursables'], except: ['16711'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 62,
      }),

      // Avances conditionnées
      createConfig('complete', 'Avances conditionnées', {
        formCode: 'DN',
        law: { postes: ['AvancesConditionnees'] },
        // Kledg choice: 167 (parent the IR4 table does not name)
        accountCodes: ['167'],
        balanceType: 'credit',
        displayType: 'net',
        order: 63,
      }),

      // Droits du concédant (229): "autres fonds propres" in the PCG model
      // (art. 821-1); the 2051 has no box of their own, they add up into DO
      createConfig('complete', 'Droits du concédant', {
        law: { postes: ['DroitsDuConcedant'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 64,
      }),
    ],
  }),

  // Group: Provisions pour risques et charges
  createConfig('complete', 'Provisions pour risques et charges', {
    section: 'passif',
    lineType: 'sum',
    formCode: 'DR',
    balanceType: 'auto',
    order: 64,
    children: [
      // Provisions pour risques
      createConfig('complete', 'Provisions pour risques', {
        formCode: 'DP',
        law: { postes: ['ProvisionsPourRisques'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 65,
      }),

      // Provisions pour charges
      createConfig('complete', 'Provisions pour charges', {
        formCode: 'DQ',
        law: { postes: ['ProvisionsPourCharges'] },
        // Kledg choice: 15 (parent the IR4 table does not name)
        accountCodes: ['15'],
        balanceType: 'credit',
        displayType: 'net',
        order: 66,
      }),

    ],
  }),

  // Group: Dettes (4)
  createConfig('complete', 'Dettes', {
    section: 'passif',
    lineType: 'group',
    formCode: 'EC',
    accountCodes: [],
    balanceType: 'auto',
    order: 68,
    children: [
      // Emprunts obligataires convertibles
      createConfig('complete', 'Emprunts obligataires convertibles', {
        formCode: 'DS',
        law: { postes: ['EmpruntsObligatairesConvertibles'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 69,
      }),

      // Autres emprunts obligataires
      createConfig('complete', 'Autres emprunts obligataires', {
        formCode: 'DT',
        law: { postes: ['AutresEmpruntsObligataires'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 70,
      }),

      // Emprunts et dettes auprès des établissements de crédit (5)
      createConfig('complete', 'Emprunts et dettes auprès des établissements de crédit', {
        formCode: 'DU',
        law: { postes: ['EmpruntsAupresDesEtablissementsDeCredit'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 71,
      }),

      // Emprunts et dettes financières divers
      createConfig('complete', 'Emprunts et dettes financières divers', {
        formCode: 'DV',
        law: { postes: ['EmpruntsEtDettesFinancieresDiverses'] },
        // Kledg choice: 16 and 162 (not named by the IR4 table)
        accountCodes: ['16'],
        balanceType: 'credit',
        displayType: 'net',
        order: 72,
      }),

      // Instruments financiers à terme
      createConfig('complete', 'Instruments financiers à terme', {
        formCode: 'D1',
        law: { postes: ['InstrumentsFinanciersATerme'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 73,
      }),

      // Avances et acomptes reçus sur commandes en cours
      createConfig('complete', 'Avances et acomptes reçus sur commandes en cours', {
        formCode: 'DW',
        law: { postes: ['AvancesEtAcomptesRecusSurCommandes'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 74,
      }),

      // Dettes fournisseurs et comptes rattachés
      createConfig('complete', 'Dettes fournisseurs et comptes rattachés', {
        formCode: 'DX',
        law: { postes: ['DettesFournisseurs'] },
        // Kledg choice: 40 and 408, 409 (not named by the IR4 table) in credit; 4088,
        // which the table names on this line and on the dettes sur immobilisations
        accountCodes: ['40'],
        balanceType: 'credit',
        displayType: 'net',
        order: 75,
      }),

      // Dettes fiscales et sociales
      createConfig('complete', 'Dettes fiscales et sociales', {
        formCode: 'DY',
        law: { postes: ['DettesFiscalesEtSociales'] },
        // Kledg choice: 42, 43 (parents the IR4 table does not name) in credit
        accountCodes: ['42', '43'],
        balanceType: 'credit',
        displayType: 'net',
        order: 76,
      }),

      // Dettes sur immobilisations et comptes rattachés
      createConfig('complete', 'Dettes sur immobilisations et comptes rattachés', {
        formCode: 'DZ',
        // 4088 with the dettes fournisseurs (Kledg choice)
        law: { postes: ['DettesSurImmobilisations'], except: ['4088'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 77,
      }),

      // Autres dettes
      createConfig('complete', 'Autres dettes', {
        formCode: 'EA',
        law: { postes: ['AutresDettes'] },
        // Kledg choice: the credit balances of the accounts the IR4 table does not name
        // (18, 419, 471 to 473, 478, 488, 58 and the two-digit parents)
        accountCodes: ['18', '41', '46', '47', '48', '58'],
        balanceType: 'credit',
        displayType: 'net',
        order: 78,
      }),

      // Compte de régul. Produits constatés d'avance
      createConfig('complete', 'Produits constatés d\'avance', {
        formCode: 'EB',
        law: { postes: ['ProduitsConstatesDAvance'] },
        // Kledg choice: 4887 (répartition périodique des produits, not named by the IR4 table)
        accountCodes: ['4887'],
        balanceType: 'credit',
        displayType: 'net',
        order: 79,
      }),

    ],
  }),

  // Group: Écart de conversion passif et différences d'évaluation
  createConfig('complete', 'Écart de conversion passif et différences d\'évaluation', {
    section: 'passif',
    lineType: 'line',
    formCode: 'ED',
    law: { postes: ['EcartsDeConversionPassif'] },
    balanceType: 'credit',
    order: 81,
    children: [
    ],
  }),

]
