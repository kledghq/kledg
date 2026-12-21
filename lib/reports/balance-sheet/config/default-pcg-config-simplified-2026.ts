/**
 * Default PCG 2026 simplified balance sheet configuration
 * Based on complete balance sheet config pattern and official Bilan Simplifié structure
 *
 * Structure (same as complete):
 * - 'group': Visual organization header (no calculation)
 * - 'sum': Sums its children (balanceType: 'auto')
 * - 'line': Line with account codes
 *
 * displayType:
 * - 'brut_amort_net': ACTIF lines with Brut / Amortissements, Provisions / Net columns
 * - 'net': PASSIF and lines without amortissement
 *
 * Form codes from official Bilan Simplifié (e.g. 010, 014, 028, 044/048, 050, 060, etc.)
 *
 * Account mapping: the accounts of each line come from @kledg/law
 * (abridgedBalanceSheetPlacement: PCG art. 822-1, the système abrégé, with
 * the table of the ANC commentary IR4, "à titre indicatif"), through
 * `law: { postes }`. The lines follow form 2033-A, not the abridged model:
 * where the form splits a poste (fonds commercial / autres incorporelles,
 * marchandises, the three réserves, the dettes fiscales et sociales, the
 * comptes courants d'associés) or has no line for it (capital souscrit non
 * appelé, primes, autres fonds propres, comptes de régularisation), the
 * line says so and takes the accounts with `within` / `except`. Where the
 * table leaves a choice (an account it names on several postes, an account
 * or a two-digit parent it does not name), the line lists the accounts in
 * `accountCodes` with a "Kledg choice" comment. The table marks 44, 45 and
 * 51 "(D)" / "(C)": they are on a line of each side and a balance goes to
 * the line of its sign; any other account stays on its line, a balance of
 * the other sign shown as a negative amount (allocation.ts,
 * balanceSignRule). The coverage is checked by
 * lib/reports/statements/__tests__/default-mapping.test.ts.
 */

import type { DefaultBalanceSheetConfigEntry } from './default-pcg-config-complete-2026'
import { createConfig } from './default-pcg-config-complete-2026'

/**
 * Simplified balance sheet configuration based on PCG 2026 Bilan Simplifié
 * Grouped lines per official form; account codes aligned with complete config
 */
export const SIMPLIFIED_BALANCE_SHEET_CONFIG_2026: DefaultBalanceSheetConfigEntry[] = [
  // ========== ACTIF ==========
  // Pas de wrapper : racines = Capital souscrit, Actif immobilisé, Actif circulant, Comptes de régularisation

  createConfig('simplified', 'Actif immobilisé', {
    section: 'actif',
    lineType: 'sum',
    formCode: '044',
    amortissementFormCode: '048',
    accountCodes: [],
    balanceType: 'auto',
    displayType: 'brut_amort_net',
    order: 2,
    notes: '(5) Coût de revient / Prix de vente hors TVA (renvois 182, 184)',
    children: [
      createConfig('simplified', 'Immobilisations incorporelles', {
        lineType: 'sum',
        accountCodes: [],
        balanceType: 'auto',
        displayType: 'brut_amort_net',
        order: 3,
        children: [
          createConfig('simplified', 'Fonds commercial', {
            formCode: '010',
            amortissementFormCode: '012',
            // Form line 010 takes the droit au bail (206) with the fonds commercial (207):
            // notice 2033-NOT-SD 2026, line 010, "Il comprend notamment le droit au bail"; the
            // abridged model has one poste Immobilisations incorporelles
            law: { postes: ['ImmobilisationsIncorporelles'], within: ['206', '207', '2806', '2807', '2906', '2907'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 4,
          }),
          createConfig('simplified', 'Autres', {
            formCode: '014',
            amortissementFormCode: '016',
            // The other immobilisations incorporelles and the frais d'établissement (201):
            // the 2033-A has no line for them (notice, line 014)
            law: { postes: ['ImmobilisationsIncorporelles', 'FraisDEtablissement'], except: ['206', '207', '2806', '2807', '2906', '2907'] },
            // Kledg choice: 20, 280, 290 (parents the IR4 table does not name)
            accountCodes: ['20'],
            amortissementAccountCodes: ['280', '290'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 5,
          }),
        ],
      }),

      createConfig('simplified', 'Immobilisations corporelles', {
        formCode: '028',
        amortissementFormCode: '030',
        law: { postes: ['ImmobilisationsCorporelles'] },
        // Kledg choice: 21, 22, 23 and 28, 29 with their subdivisions the IR4 table does not name
        accountCodes: ['21', '22', '23'],
        amortissementAccountCodes: ['28', '281', '282', '29', '291', '292', '293'],
        balanceType: 'debit',
        displayType: 'brut_amort_net',
        order: 6,
      }),
      createConfig('simplified', 'Immobilisations financières', {
        formCode: '040',
        amortissementFormCode: '042',
        law: { postes: ['ImmobilisationsFinancieres'] },
        // Kledg choice: 26, 27 (276, 2768, 278: not named by the IR4 table), 296, 297
        accountCodes: ['26', '27'],
        amortissementAccountCodes: ['296', '297'],
        balanceType: 'debit',
        displayType: 'brut_amort_net',
        order: 7,
        notes: '(1) Dont immobilisations financières à moins d\'un an',
      }),
    ],
  }),

  createConfig('simplified', 'Actif circulant', {
    section: 'actif',
    lineType: 'sum',
    formCode: '096',
    amortissementFormCode: '098',
    accountCodes: [],
    balanceType: 'auto',
    displayType: 'brut_amort_net',
    order: 3,
    children: [
      createConfig('simplified', 'Stocks', {
        lineType: 'sum',
        accountCodes: [],
        balanceType: 'auto',
        displayType: 'brut_amort_net',
        order: 9,
        children: [
          createConfig('simplified', 'Matières premières, approvisionnements, en cours de production', {
            formCode: '050',
            amortissementFormCode: '052',
            law: { postes: ['StocksEtEnCours'], except: ['37', '397'] },
            // Kledg choice: 36, 38, 39 (not named by the IR4 table)
            accountCodes: ['36', '38'],
            amortissementAccountCodes: ['39'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 10,
          }),
          createConfig('simplified', 'Marchandises', {
            formCode: '060',
            amortissementFormCode: '062',
            // The 2033-A shows the marchandises (37) of the poste Stocks et en-cours on a line of their own
            law: { postes: ['StocksEtEnCours'], within: ['37', '397'] },
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 11,
          }),
        ],
      }),
      createConfig('simplified', 'Avances et acomptes versés sur commandes', {
        formCode: '064',
        amortissementFormCode: '066',
        law: { postes: ['AvancesEtAcomptesVersesSurCommandes'] },
        balanceType: 'debit',
        displayType: 'net',
        order: 12,
      }),
      createConfig('simplified', 'Créances', {
        lineType: 'sum',
        accountCodes: [],
        balanceType: 'auto',
        displayType: 'brut_amort_net',
        order: 13,
        children: [
          createConfig('simplified', 'Clients et comptes rattachés', {
            formCode: '068',
            amortissementFormCode: '070',
            law: { postes: ['CreancesClients'] },
            // Kledg choice: 41 and 419 (not named by the IR4 table) in debit
            accountCodes: ['41'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 14,
          }),
          createConfig('simplified', 'Autres', {
            formCode: '072',
            amortissementFormCode: '074',
            // Notice, line 072: "personnel, organismes sociaux, État, associés, débiteurs
            // divers". The 2033-A has no line for the capital souscrit non appelé (109) nor
            // for the écarts de conversion actif (474, 476): form lines, with this one
            law: { postes: ['AutresCreances', 'CapitalSouscritNonAppele', 'ComptesDeRegularisationActif'], within: ['4', '109'], except: ['481', '486'] },
            // Kledg choice: the debit balances of the accounts the IR4 table does not name
            // (18, 408, 471 to 473, 478, 488, 52, 58 and the two-digit parents)
            accountCodes: ['18', '40', '46', '47', '48', '52', '58'],
            amortissementAccountCodes: ['49'],
            balanceType: 'debit',
            displayType: 'brut_amort_net',
            order: 15,
            notes: '(3) Dont compte courant d\'associés débiteurs',
          }),
        ],
      }),
      createConfig('simplified', 'Valeurs mobilières de placement', {
        formCode: '080',
        amortissementFormCode: '082',
        law: { postes: ['ValeursMobilieresDePlacement'] },
        // Kledg choice: 59 (parent the IR4 table does not name)
        amortissementAccountCodes: ['59'],
        balanceType: 'debit',
        displayType: 'brut_amort_net',
        order: 16,
      }),
      createConfig('simplified', 'Disponibilités', {
        formCode: '084',
        amortissementFormCode: '086',
        law: { postes: ['Disponibilites'] },
        // Kledg choice: 54 (régies d'avances et accréditifs, left the chart with
        // règlement ANC n° 2022-06: charts of older years)
        accountCodes: ['54'],
        balanceType: 'debit',
        displayType: 'net',
        order: 17,
      }),
      createConfig('simplified', 'Charges constatées d\'avance *', {
        formCode: '092',
        amortissementFormCode: '094',
        // With the comptes de régularisation actif other than the écarts de conversion
        // (frais d'émission 481, primes de remboursement 169): no line of their own on
        // the 2033-A
        law: { postes: ['ChargesConstateesDAvance', 'ComptesDeRegularisationActif'], except: ['474', '476'] },
        // Kledg choice: 4886 (répartition périodique des charges, not named by the IR4 table)
        accountCodes: ['4886'],
        balanceType: 'debit',
        displayType: 'net',
        order: 18,
      }),
    ],
  }),

  // ========== PASSIF ==========
  // Pas de wrapper : racines = Capitaux propres, Provisions, Dettes, Comptes de régularisation

  createConfig('simplified', 'Capitaux propres', {
    section: 'passif',
    lineType: 'sum',
    formCode: '142',
    accountCodes: [],
    balanceType: 'auto',
    displayType: 'net',
    order: 5,
    children: [
      createConfig('simplified', 'Capital social ou individuel', {
        formCode: '120',
        // With the primes (104): the 2033-A has no line for them
        law: { postes: ['Capital', 'PrimesDEmissionDeFusionDApport'] },
        // Kledg choice: 10 and 102 (fonds fiduciaires), not named by the IR4 table
        accountCodes: ['10'],
        balanceType: 'credit',
        displayType: 'net',
        order: 21,
      }),
      createConfig('simplified', 'Écarts de réévaluation et d\'équivalence', {
        formCode: '124',
        law: { postes: ['EcartsDeReevaluationEtDEquivalence'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 22,
      }),
      createConfig('simplified', 'Réserve légale', {
        formCode: '126',
        // The abridged model has one poste Réserves, the 2033-A three lines
        law: { postes: ['Reserves'], within: ['1061'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 23,
      }),
      createConfig('simplified', 'Réserves réglementées', {
        formCode: '130',
        // Kledg choice: 1062 réserves indisponibles here, the 2033-A having no line for
        // the réserves statutaires the IR4 table of the 2050 puts them with
        law: { postes: ['Reserves'], within: ['1062', '1064'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 24,
      }),
      createConfig('simplified', 'Autres réserves', {
        formCode: '132',
        law: { postes: ['Reserves'], except: ['1061', '1062', '1064'] },
        // Kledg choice: 106 (parent the IR4 table does not name)
        accountCodes: ['106'],
        balanceType: 'credit',
        displayType: 'net',
        order: 25,
      }),
      createConfig('simplified', 'Report à nouveau', {
        formCode: '134',
        // 110 (C), 119 (D): a debit balance is shown as a negative amount
        law: { postes: ['ReportANouveau'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 26,
      }),
      createConfig('simplified', 'Résultat de l\'exercice', {
        formCode: '136',
        // 120 (C), 129 (D), 1209 (D) plus the result of the year (classes 6 and 7)
        law: { postes: ['ResultatDeLExercice'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 27,
      }),
      createConfig('simplified', 'Subventions d\'investissement', {
        formCode: '137',
        law: { postes: ['SubventionsDInvestissement'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 28,
      }),
      createConfig('simplified', 'Provisions réglementées', {
        formCode: '140',
        law: { postes: ['ProvisionsReglementees'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 29,
      }),
    ],
  }),

  createConfig('simplified', 'Provisions', {
    section: 'passif',
    lineType: 'sum',
    formCode: '154',
    accountCodes: [],
    balanceType: 'auto',
    displayType: 'net',
    order: 6,
    children: [
      createConfig('simplified', 'Provisions pour risques', {
        law: { postes: ['Provisions'], within: ['151'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 31,
      }),
      createConfig('simplified', 'Provisions pour charges', {
        law: { postes: ['Provisions'], except: ['151'] },
        // Kledg choice: 15 (parent the IR4 table does not name)
        accountCodes: ['15'],
        balanceType: 'credit',
        displayType: 'net',
        order: 32,
      }),
    ],
  }),

  createConfig('simplified', 'Dettes', {
    section: 'passif',
    lineType: 'sum',
    formCode: '176',
    accountCodes: [],
    balanceType: 'auto',
    displayType: 'net',
    order: 7,
    notes: '(4) Dont dettes à plus d\'un an',
    children: [
      createConfig('simplified', 'Emprunts et dettes assimilées', {
        formCode: '156',
        // With the fonds non remboursables and avances conditionnées (167): no
        // "autres fonds propres" on the 2033-A
        law: { postes: ['EmpruntsEtDettesAssimilees', 'AutresFondsPropres'], except: ['229'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 34,
      }),
      createConfig('simplified', 'Avances et acomptes reçus sur commandes en cours', {
        formCode: '164',
        law: { postes: ['AvancesEtAcomptesRecusSurCommandes'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 35,
      }),
      createConfig('simplified', 'Fournisseurs et comptes rattachés', {
        formCode: '166',
        law: { postes: ['FournisseursEtComptesRattaches'] },
        // Kledg choice: 40, 408 and 409 (not named by the IR4 table) in credit; 4088,
        // which the table names here and in the autres dettes
        accountCodes: ['40'],
        balanceType: 'credit',
        displayType: 'net',
        order: 36,
      }),
      createConfig('simplified', 'Dettes fiscales et sociales', {
        formCode: '172',
        // The 2033-A splits the poste Autres dettes of the abridged model: 42, 43, 44 here
        // (the dépôts du personnel 426 included, as on the 2051 DY)
        law: { postes: ['AutresDettes'], within: ['42', '43', '44'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 37,
      }),
      createConfig('simplified', 'Comptes courants d\'associés', {
        formCode: '173',
        law: { postes: ['AutresDettes'], within: ['455'] },
        balanceType: 'credit',
        displayType: 'net',
        order: 38,
      }),
      createConfig('simplified', 'Autres dettes', {
        formCode: '175',
        // The other autres dettes, with the droits du concédant (229) and the
        // comptes de régularisation passif (475, 477): no line of their own on the 2033-A
        law: { postes: ['AutresDettes', 'AutresFondsPropres', 'ComptesDeRegularisationPassif'], except: ['167', '42', '43', '44', '455', '4088'] },
        // Kledg choice: the credit balances of the accounts the IR4 table does not name
        // (18, 419, 471 to 473, 478, 488, 52, 58 and the two-digit parents)
        accountCodes: ['18', '41', '46', '47', '48', '52', '58'],
        balanceType: 'credit',
        displayType: 'net',
        order: 39,
      }),
      createConfig('simplified', 'Produits constatés d\'avance', {
        formCode: '174',
        law: { postes: ['ProduitsConstatesDAvance'] },
        // Kledg choice: 4887 (répartition périodique des produits, not named by the IR4 table)
        accountCodes: ['4887'],
        balanceType: 'credit',
        displayType: 'net',
        order: 40,
      }),
    ],
  }),
]
