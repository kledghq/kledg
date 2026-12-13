/**
 * Default PCG 2026 complete income statement configuration
 * Based on official PCG 2026 structure with groups, sums, and lines
 * 
 * Structure conforms to official tax forms:
 * - DGFIP N° 2052-SD 2026 (Compte de résultat principal)
 * - DGFIP N° 2053-SD 2026 (Compte de résultat suite)
 * 
 * Structure:
 * - 'group': Visual organization header (no calculation)
 * - 'sum': Sums its children (balanceType: 'auto')
 * - 'line': Line with account codes
 * 
 * Uses nested structure with children arrays instead of linePath
 *
 * Account mapping: the accounts of each line come from @kledg/law
 * (incomeStatementPlacement: PCG art. 821-2 with the table of the ANC
 * commentary IR4, "à titre indicatif"), through `law: { postes }`. Where the
 * table leaves a choice, the line lists the accounts in `accountCodes` with
 * a "Kledg choice" comment: the subdivisions of 608, 609, 708 and 7098 that
 * the table puts on several postes ("à rattacher aux postes auxquels elles
 * se rapportent": 6087 / 6097 with goods (FS), 6081 / 6082 / 6091 / 6092
 * with raw materials (FU), the other 608 / 609 subdivisions with other
 * external charges (FW), 708 and 7098 with services (FG)), 648 and 649
 * (FY), and the accounts it does not name: 644 (rémunération du travail de
 * l'exploitant) a salary (FY), 646 (cotisations sociales personnelles de
 * l'exploitant) a social contribution (FZ), 668, 768, 698 and the two-digit
 * parents. Account codes are prefixes and the most specific prefix wins
 * (lib/reports/statements/allocation.ts). The coverage is checked by
 * lib/reports/statements/__tests__/default-mapping.test.ts.
 */

import { lawAccountCodes, type LawLine } from '../../statements/law-placement'

/**
 * Section for first-level entries (like actif/passif for balance sheet)
 */
export type IncomeStatementSection = 'produits' | 'charges'

/**
 * Default config entry with nested children structure
 */
export interface DefaultIncomeStatementConfigEntry {
  reportVariant: 'complete' | 'simplified'
  section?: IncomeStatementSection | null
  lineLabel: string
  lineType?: 'group' | 'sum' | 'line'
  formCode?: string | null
  accountCodes?: string[]
  excludedAccountCodes?: string[]
  filterType?: string | null
  balanceType?: 'debit' | 'credit' | 'auto'
  order: number
  notes?: string | null
  children?: DefaultIncomeStatementConfigEntry[]
  /** The postes of the PCG model the line shows (kept for the tests; the accounts are in accountCodes). */
  law?: LawLine
}

/**
 * First-level entry for Produits section (root level, section required)
 */
export type ProduitsRootEntry = DefaultIncomeStatementConfigEntry & {
  section: 'produits'
}

/**
 * First-level entry for Charges section (root level, section required)
 */
export type ChargesRootEntry = DefaultIncomeStatementConfigEntry & {
  section: 'charges'
}

/**
 * First-level config entry (root level - must have explicit section like balance sheet)
 */
export type IncomeStatementRootEntry = ProduitsRootEntry | ChargesRootEntry

/**
 * Helper to create a config entry
 */
export function createConfig(
  reportVariant: 'complete' | 'simplified',
  lineLabel: string,
  options: {
    section?: IncomeStatementSection | null
    lineType?: 'group' | 'sum' | 'line'
    formCode?: string | null
    accountCodes?: string[]
    excludedAccountCodes?: string[]
    filterType?: string | null
    balanceType?: 'debit' | 'credit' | 'auto'
    order: number
    notes?: string | null
    children?: DefaultIncomeStatementConfigEntry[]
    /**
     * The postes of the PCG model the line shows: its accounts come from
     * @kledg/law (incomeStatementPlacement, abridgedIncomeStatementPlacement);
     * `accountCodes` adds the accounts the IR4 table leaves to the preparer
     * (Kledg choices).
     */
    law?: LawLine
  }
): DefaultIncomeStatementConfigEntry {
  const {
    lineType = options.accountCodes && options.accountCodes.length > 0 ? 'line' : 'group',
    formCode = null,
    accountCodes = [],
    excludedAccountCodes = [],
    filterType = 'starts_with',
    balanceType = 'credit',
    order,
    notes = null,
    children = [],
  } = options

  const law = options.law
  return {
    reportVariant,
    section: options.section,
    lineLabel,
    lineType: options.lineType ?? (law ? 'line' : lineType),
    formCode,
    accountCodes: law ? [...new Set([...lawAccountCodes('income-statement', reportVariant, law), ...accountCodes])] : accountCodes,
    excludedAccountCodes,
    filterType,
    balanceType,
    order,
    notes,
    children,
    ...(law ? { law } : {}),
  }
}

/**
 * Complete income statement configuration based on PCG 2026
 * Structure from official forms DGFIP N° 2052-SD 2026 and 2053-SD 2026
 * Form codes from official tax forms
 * First-level entries have explicit section (produits | charges) like actif/passif for balance sheet
 */
export const COMPLETE_INCOME_STATEMENT_CONFIG_2026: IncomeStatementRootEntry[] = ([
  // ========== PRODUITS ==========
  
  // Group: Produits d'exploitation
  createConfig('complete', 'Produits d\'exploitation', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'FR',
    balanceType: 'auto',
    order: 1,
    children: [
      createConfig('complete', 'Ventes de marchandises', {
        formCode: 'FA',
        // 708 and 7098, which the IR4 table names here and in the production vendue, go
        // with the services (Kledg choice)
        law: { postes: ['VentesDeMarchandises'], except: ['708', '7098'] },
        balanceType: 'credit',
        order: 1,
        notes: 'Comptes 708 et 7098 subdivisions à rattacher aux postes auxquels elles se rapportent',
      }),
      
      // Group: Production vendue
      createConfig('complete', 'Production vendue', {
        lineType: 'sum',
        formCode: 'FJ',
        balanceType: 'auto',
        order: 2,
        children: [
          createConfig('complete', 'Production vendue - Biens', {
            formCode: 'FD',
            // The 2052 splits the poste Production vendue of the model: biens produits ou
            // transformés (701 to 703, notice 2032-NOT-SD 2026, FF) here; travaux (704)
            // depend on the activity (works-as-goods.ts)
            law: { postes: ['ProductionVendue'], within: ['701', '702', '703', '7091', '7092'] },
            balanceType: 'credit',
            order: 1,
            notes: 'Comptes 708 et 7098 subdivisions à rattacher aux postes auxquels elles se rapportent',
          }),
          
          createConfig('complete', 'Production vendue - Services', {
            formCode: 'FG',
            // Services, études (705) and, by default, travaux (704, 7094: notice FI, "travaux,
            // études et prestations"); with the goods for a construction company
            // (works-as-goods.ts). With 708 and 7098 (Kledg choice, see FA)
            law: { postes: ['ProductionVendue'], except: ['701', '702', '703', '7091', '7092'] },
            // Kledg choice: 70 and 709 (not named by the IR4 table)
            accountCodes: ['70'],
            balanceType: 'credit',
            order: 2,
            notes: 'Comptes 708 et 7098 subdivisions à rattacher aux postes auxquels elles se rapportent',
          }),
        ],
      }),
      
      createConfig('complete', 'Production stockée', {
        formCode: 'FM',
        // Compte 71: credit or debit (variation globale)
        law: { postes: ['ProductionStockee'] },
        balanceType: 'credit',
        order: 3,
        notes: 'Solde du compte 71 représente la variation globale de la valeur de la production stockée. Peut être créditeur ou débiteur.',
      }),
      
      createConfig('complete', 'Production immobilisée', {
        formCode: 'FN',
        law: { postes: ['ProductionImmobilisee'] },
        balanceType: 'credit',
        order: 4,
      }),
      
      createConfig('complete', 'Subventions d\'exploitation', {
        formCode: 'FO',
        law: { postes: ['SubventionsDExploitation'] },
        balanceType: 'credit',
        order: 5,
      }),
      
      createConfig('complete', 'Reprises sur amortissements et provisions', {
        formCode: 'FP',
        law: { postes: ['ReprisesSurAmortissementsDepreciationsEtProvisions'] },
        // Kledg choice: 78 (parent the IR4 table does not name) and 79 (transferts de
        // charges, left the chart with règlement ANC n° 2022-06: charts of older years)
        accountCodes: ['78', '79'],
        balanceType: 'credit',
        order: 6,
      }),
      
      createConfig('complete', 'Produits des cessions d\'immobilisations incorporelles et corporelles', {
        formCode: 'F1',
        law: { postes: ['ProduitsDesCessionsDImmobilisations'] },
        balanceType: 'credit',
        order: 7,
      }),
      
      createConfig('complete', 'Autres produits', {
        formCode: 'FQ',
        law: { postes: ['AutresProduits'] },
        balanceType: 'credit',
        order: 8,
      }),
    ],
  }),
  
  // Group: Résultat d'exploitation
  createConfig('complete', 'RÉSULTAT D\'EXPLOITATION (I, II)', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'GG',
    balanceType: 'auto',
    order: 2,
  }),
  
  createConfig('complete', 'Bénéfice attribué ou perte transférée', {
    section: 'produits',
    formCode: 'GH',
    law: { postes: ['BeneficeAttribueOuPerteTransferee'] },
    balanceType: 'credit',
    order: 3,
  }),
  
  // Group: Produits financiers
  createConfig('complete', 'Produits financiers', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'GP',
    balanceType: 'auto',
    order: 5,
    children: [
      createConfig('complete', 'Produits financiers de participations', {
        formCode: 'GJ',
        law: { postes: ['ProduitsFinanciersDeParticipation'] },
        balanceType: 'credit',
        order: 1,
      }),
      
      createConfig('complete', 'Produits des autres valeurs mobilières et créances de l\'actif immobilisé', {
        formCode: 'GK',
        law: { postes: ['ProduitsDAutresValeursMobilieresEtCreances'] },
        balanceType: 'credit',
        order: 2,
      }),
      
      createConfig('complete', 'Autres intérêts et produits assimilés', {
        formCode: 'GL',
        law: { postes: ['AutresInteretsEtProduitsAssimiles'] },
        // Kledg choice: 76 and 768 (not named by the IR4 table)
        accountCodes: ['76'],
        balanceType: 'credit',
        order: 3,
      }),
      
      createConfig('complete', 'Reprises sur dépréciations et provisions', {
        formCode: 'GM',
        law: { postes: ['ReprisesSurDepreciationsEtProvisions'] },
        balanceType: 'credit',
        order: 4,
      }),
      
      createConfig('complete', 'Différences positives de change', {
        formCode: 'GN',
        law: { postes: ['DifferencesPositivesDeChange'] },
        balanceType: 'credit',
        order: 5,
      }),
      
      createConfig('complete', 'Produits des cessions d\'immobilisations financières', {
        formCode: 'G2',
        law: { postes: ['ProduitsDesCessionsDImmobilisationsFinancieres'] },
        balanceType: 'credit',
        order: 6,
      }),
      
      createConfig('complete', 'Produits nets sur cessions de valeurs mobilières de placement et d\'instruments de trésorerie', {
        formCode: 'GO',
        law: { postes: ['ProduitsNetsSurCessionsDeValeursMobilieres'] },
        // Kledg choice: 767 (parent the IR4 table does not name)
        accountCodes: ['767'],
        balanceType: 'credit',
        order: 7,
      }),
    ],
  }),
  
  // Group: Résultat financier
  createConfig('complete', 'RÉSULTAT FINANCIER (V, VI)', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'GV',
    balanceType: 'auto',
    order: 7,
  }),
  
  // Group: Résultat courant avant impôts
  createConfig('complete', 'RÉSULTAT COURANT AVANT IMPÔTS (I, II + III, IV + V, VI)', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'GW',
    balanceType: 'auto',
    order: 8,
  }),
  
  // Group: Produits exceptionnels
  createConfig('complete', 'Produits exceptionnels', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'HD',
    balanceType: 'auto',
    order: 9,
    children: [
      createConfig('complete', 'Produits exceptionnels', {
        formCode: 'HD',
        law: { postes: ['ProduitsExceptionnels'] },
        balanceType: 'credit',
        order: 1,
      }),
    ],
  }),
  
  // Group: Résultat exceptionnel
  createConfig('complete', 'RÉSULTAT EXCEPTIONNEL (VII, VIII)', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'HI',
    balanceType: 'auto',
    order: 11,
  }),
  
  // Total des produits
  createConfig('complete', 'TOTAL DES PRODUITS (I + III + V + VII)', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'HL',
    balanceType: 'auto',
    order: 14,
  }),
  
  // ========== CHARGES ==========
  
  // Group: Charges d'exploitation
  createConfig('complete', 'Charges d\'exploitation', {
    section: 'charges',
    lineType: 'sum',
    formCode: 'GF',
    balanceType: 'auto',
    // First of the charges, as on form 2052 (it used to come after the total).
    order: 2,
    children: [
      createConfig('complete', 'Achats de marchandises (y compris droits de douane)', {
        formCode: 'FS',
        // 608 and 609, which the IR4 table names on the three purchase lines ("à
        // rattacher aux postes auxquels elles se rapportent"): 6087 and 6097 here, 6081,
        // 6082, 6091, 6092 with the matières, the others with the autres achats (Kledg choice)
        law: { postes: ['AchatsDeMarchandises'], except: ['608', '609'] },
        accountCodes: ['6087', '6097'],
        balanceType: 'debit',
        order: 1,
        notes: 'Comptes 608 et 609 subdivisions à rattacher aux postes auxquels elles se rapportent',
      }),
      
      createConfig('complete', 'Variation de stocks (marchandises)', {
        formCode: 'FT',
        // Compte 6037: credit or debit
        law: { postes: ['VariationDeStocksDeMarchandises'] },
        balanceType: 'debit',
        order: 2,
        notes: 'Le solde du compte 6037 peut être créditeur ou débiteur',
      }),
      
      createConfig('complete', 'Achats de matières premières et autres approvisionnements (y compris droits de douane)', {
        formCode: 'FU',
        law: { postes: ['AchatsDeMatieresPremieres'], except: ['608', '609'] },
        // Kledg choice (see the achats de marchandises)
        accountCodes: ['6081', '6082', '6091', '6092'],
        balanceType: 'debit',
        order: 3,
        notes: 'Comptes 608 et 609 subdivisions à rattacher aux postes auxquels elles se rapportent',
      }),
      
      createConfig('complete', 'Variation de stocks (matières premières et approvisionnements)', {
        formCode: 'FV',
        // Comptes 6031, 6032: credit or debit
        law: { postes: ['VariationDeStocksDeMatieres'] },
        // Kledg choice: 603 (parent the IR4 table does not name)
        accountCodes: ['603'],
        balanceType: 'debit',
        order: 4,
        notes: 'Les soldes des comptes 6031 et 6032 peuvent être créditeurs ou débiteurs',
      }),
      
      createConfig('complete', 'Autres achats et charges externes', {
        formCode: 'FW',
        // With 608 and 609 but their subdivisions of the purchase lines (Kledg choice)
        law: { postes: ['AutresAchatsEtChargesExternes'] },
        // Kledg choice: 60 (parent the IR4 table does not name)
        accountCodes: ['60'],
        balanceType: 'debit',
        order: 5,
        notes: 'Y compris redevances de crédit-bail mobilier (6122) et immobilier (6125). Comptes 608, 609, 619, 629 subdivisions à rattacher aux postes auxquels elles se rapportent',
      }),
      
      createConfig('complete', 'Impôts, taxes et versements assimilés', {
        formCode: 'FX',
        law: { postes: ['ImpotsTaxesEtVersementsAssimiles'] },
        balanceType: 'debit',
        order: 6,
      }),
      
      createConfig('complete', 'Salaires et traitements', {
        formCode: 'FY',
        // 648 and 649, which the IR4 table names here and in the cotisations sociales,
        // stay here (Kledg choice): the user can attach subdivisions (6481, 6488...) to
        // the other line in the layout editor
        law: { postes: ['Salaires'] },
        // Kledg choice: 64 and 644 (rémunération du travail de l'exploitant), not named by
        // the IR4 table
        accountCodes: ['64', '644'],
        balanceType: 'debit',
        order: 7,
        notes: '648 et 649: rattacher les subdivisions aux postes appropriés',
      }),

      createConfig('complete', 'Cotisations sociales', {
        formCode: 'FZ',
        law: { postes: ['CotisationsSociales'], except: ['648', '649'] },
        // Kledg choice: 646 (cotisations sociales personnelles de l'exploitant), not named
        // by the IR4 table
        accountCodes: ['646'],
        balanceType: 'debit',
        order: 8,
        notes: '646 : cotisations sociales personnelles de l\'exploitant',
      }),
      
      // Group: Dotations d'exploitation
      createConfig('complete', 'DOTATIONS D\'EXPLOITATION', {
        lineType: 'sum',
        formCode: 'GD',
        balanceType: 'auto',
        order: 9,
        children: [
          createConfig('complete', 'Sur immobilisations : dotations aux amortissements', {
            formCode: 'GA',
            law: { postes: ['DotationsAuxAmortissementsSurImmobilisations'] },
            // Kledg choice: 68 and 681 (parents the IR4 table does not name)
            accountCodes: ['68', '681'],
            balanceType: 'debit',
            order: 1,
          }),
          
          createConfig('complete', 'Sur immobilisations : dotations aux dépréciations', {
            formCode: 'GB',
            law: { postes: ['DotationsAuxDepreciationsSurImmobilisations'] },
            balanceType: 'debit',
            order: 2,
          }),
          
          createConfig('complete', 'Sur actif circulant : dotations aux dépréciations', {
            formCode: 'GC',
            law: { postes: ['DotationsAuxDepreciationsSurActifCirculant'] },
            balanceType: 'debit',
            order: 3,
          }),
          
          createConfig('complete', 'Pour risques et charges : dotations aux provisions', {
            formCode: 'GD',
            law: { postes: ['DotationsAuxProvisions'] },
            balanceType: 'debit',
            order: 4,
          }),
        ],
      }),
      
      createConfig('complete', 'Valeurs comptables des immobilisations incorporelles et corporelles cédées', {
        formCode: 'G1',
        law: { postes: ['ValeursComptablesDesImmobilisationsCedees'] },
        balanceType: 'debit',
        order: 10,
      }),
      
      createConfig('complete', 'Autres charges', {
        formCode: 'GE',
        law: { postes: ['AutresCharges'] },
        balanceType: 'debit',
        order: 11,
      }),
    ],
  }),
  
  createConfig('complete', 'Perte supportée ou bénéfice transféré', {
    section: 'charges',
    formCode: 'GI',
    law: { postes: ['PerteSupporteeOuBeneficeTransfere'] },
    balanceType: 'debit',
    order: 4,
  }),
  
  // Group: Charges financières
  createConfig('complete', 'Charges financières', {
    section: 'charges',
    lineType: 'sum',
    formCode: 'GU',
    balanceType: 'auto',
    order: 6,
    children: [
      createConfig('complete', 'Dotations financières aux amortissements et provisions', {
        formCode: 'GQ',
        law: { postes: ['DotationsFinancieres'] },
        balanceType: 'debit',
        order: 1,
      }),
      createConfig('complete', 'Intérêts et charges assimilées', {
        formCode: 'GR',
        law: { postes: ['InteretsEtChargesAssimilees'] },
        // Kledg choice: 66 and 668 (not named by the IR4 table)
        accountCodes: ['66', '668'],
        balanceType: 'debit',
        order: 2,
      }),
      createConfig('complete', 'Différences négatives de change', {
        formCode: 'GS',
        law: { postes: ['DifferencesNegativesDeChange'] },
        balanceType: 'debit',
        order: 3,
      }),
      createConfig('complete', 'Valeurs comptables des immobilisations financières cédées', {
        formCode: 'G3',
        law: { postes: ['ValeursComptablesDesImmobilisationsFinancieresCedees'] },
        balanceType: 'debit',
        order: 4,
      }),
      createConfig('complete', 'Charges nettes sur cessions de valeurs mobilières de placement et d\'instruments de trésorerie', {
        formCode: 'GT',
        law: { postes: ['ChargesNettesSurCessionsDeValeursMobilieres'] },
        // Kledg choice: 667 (parent the IR4 table does not name)
        accountCodes: ['667'],
        balanceType: 'debit',
        order: 5,
      }),
    ],
  }),
  
  // Group: Charges exceptionnelles
  createConfig('complete', 'Charges exceptionnelles', {
    section: 'charges',
    lineType: 'sum',
    formCode: 'HH',
    balanceType: 'auto',
    order: 10,
    children: [
      createConfig('complete', 'Charges exceptionnelles', {
        formCode: 'HH',
        law: { postes: ['ChargesExceptionnelles'] },
        balanceType: 'debit',
        order: 1,
      }),
    ],
  }),
  
  createConfig('complete', 'Participation des salariés aux résultats de l\'entreprise', {
    section: 'charges',
    formCode: 'HJ',
    law: { postes: ['ParticipationDesSalaries'] },
    balanceType: 'debit',
    order: 12,
  }),
  
  createConfig('complete', 'Impôts sur les bénéfices', {
    section: 'charges',
    formCode: 'HK',
    law: { postes: ['ImpotsSurLesBenefices'] },
    // Kledg choice: 69 and 698 (intégration fiscale), not named by the IR4 table
    accountCodes: ['69', '698'],
    balanceType: 'debit',
    order: 13,
    notes: 'Les comptes 6989 et 699 indiqués entre parenthèses ont des soldes créditeurs',
  }),
  
  // Total des charges
  createConfig('complete', 'TOTAL DES CHARGES (II + IV + VI + VIII + IX + X)', {
    section: 'charges',
    lineType: 'sum',
    formCode: 'HM',
    balanceType: 'auto',
    order: 15,
  }),
  
  // Bénéfice ou perte
  createConfig('complete', 'BÉNÉFICE OU PERTE (Total des produits, Total des charges)', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'HN',
    balanceType: 'auto',
    order: 17,
  }),
] as IncomeStatementRootEntry[])
