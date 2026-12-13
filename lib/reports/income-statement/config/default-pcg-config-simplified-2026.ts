/**
 * Default PCG 2026 simplified income statement configuration
 * Based on official form "A - RÉSULTAT COMPTABLE" (IR 018)
 * and simplified Compte de Résultat table mapping (PCG)
 *
 * Structure: same nested pattern as complete config (section, children, order).
 * Form codes from official tax form (232, 264, 270, 280, 294, 290, 300, 306, 310).
 * Account codes from simplified table: Produits (701-709, 71, 72, 74, 75 sauf 755, 781),
 * Charges (601-629, 61, 62, 63, 641, 648, 649, 645, 647, 6811, 6816, 6817, 6815, 65 sauf 655).
 *
 * Account mapping: the accounts of each line come from @kledg/law
 * (abridgedIncomeStatementPlacement: PCG art. 822-2, the système abrégé,
 * with the table of the ANC commentary IR4, "à titre indicatif"), through
 * `law: { postes }`. The lines follow form 2033-B, not the abridged model:
 * where the form splits a poste (chiffre d'affaires, autres produits,
 * achats et autres charges externes, dotations) or has no line for it
 * (quotes-parts de résultat sur opérations faites en commun, participation
 * des salariés), the line says so and takes the accounts with `within` /
 * `except`. The accounts the table leaves to the preparer are listed in
 * `accountCodes` with a "Kledg choice" comment: 644 (rémunération du
 * travail de l'exploitant) is a salary, 646 (cotisations sociales
 * personnelles de l'exploitant) a social contribution (2033-B lines 250 and
 * 252). Account codes are prefixes and the most specific prefix wins
 * (lib/reports/statements/allocation.ts). The coverage is checked by
 * lib/reports/statements/__tests__/default-mapping.test.ts.
 */

import type { IncomeStatementRootEntry } from './default-pcg-config-complete-2026'
import { createConfig } from './default-pcg-config-complete-2026'

/**
 * Simplified income statement configuration based on PCG 2026
 * Two root blocks: PRODUITS then CHARGES (like complete config)
 */
export const SIMPLIFIED_INCOME_STATEMENT_CONFIG_2026: IncomeStatementRootEntry[] = ([
  // ========== PRODUITS ==========

  // I - Produits d'exploitation (form 232)
  createConfig('simplified', 'Total des produits d\'exploitation hors TVA (I)', {
    section: 'produits',
    lineType: 'sum',
    formCode: '232',
    balanceType: 'auto',
    order: 1,
    children: [
      createConfig('simplified', 'Ventes de marchandises', {
        formCode: '210',
        // The 2033-B splits the chiffre d'affaires of the abridged model (notice
        // 2033-NOT-SD 2026: 210 reventes en l'état; 214 biens produits ou transformés; 218
        // travaux, études, prestations et produits des activités annexes)
        law: { postes: ['MontantNetDuChiffreDAffaires'], within: ['707', '7097'] },
        balanceType: 'credit',
        order: 1,
      }),
      createConfig('simplified', 'Production vendue - Biens', {
        formCode: '214',
        law: { postes: ['MontantNetDuChiffreDAffaires'], within: ['701', '702', '703', '7091', '7092'] },
        balanceType: 'credit',
        order: 2,
      }),
      createConfig('simplified', 'Production vendue - Services', {
        formCode: '218',
        // 704 travaux and 7094 with the services by default (notice: "travaux, études et
        // prestations"); with the goods for a construction company (works-as-goods.ts:
        // works supplying the materials). 708 and 7098 here too (Kledg choice)
        law: { postes: ['MontantNetDuChiffreDAffaires'], except: ['707', '7097', '701', '702', '703', '7091', '7092'] },
        // Kledg choice: 70 (parent the IR4 table does not name)
        accountCodes: ['70'],
        balanceType: 'credit',
        order: 3,
      }),
      createConfig('simplified', 'Production stockée', {
        formCode: '222',
        // The 2033-B splits the autres produits of the abridged model: 71, 72, 74 on lines
        // of their own
        law: { postes: ['AutresProduits'], within: ['71'] },
        balanceType: 'credit',
        order: 4,
      }),
      createConfig('simplified', 'Production immobilisée', {
        formCode: '224',
        law: { postes: ['AutresProduits'], within: ['72'] },
        balanceType: 'credit',
        order: 5,
      }),
      createConfig('simplified', "Subventions d'exploitation reçues", {
        formCode: '226',
        // 747 (quote-part des subventions d'investissement virée au résultat, ANC
        // 2022-06) is a subsidy of class 74
        law: { postes: ['AutresProduits'], within: ['74'] },
        balanceType: 'credit',
        order: 6,
      }),
      createConfig('simplified', 'Autres produits', {
        formCode: '230',
        // The other autres produits of the abridged model (75, 757 cessions, reprises
        // 781), and the quotes-parts de résultat sur opérations faites en commun (755): the
        // 2033-B has no line for them
        law: { postes: ['AutresProduits', 'QuotePartDeResultatSurOperationsFaitesEnCommun'], except: ['71', '72', '74', '655'] },
        // Kledg choice: 78 (parent the IR4 table does not name) and 79 (transferts de
        // charges, left the chart with règlement ANC n° 2022-06: charts of older years)
        accountCodes: ['78', '79'],
        balanceType: 'credit',
        order: 7,
      }),
    ],
  }),

  // 1 - Résultat d'exploitation (I - II) (form 270)
  createConfig('simplified', '1 - RÉSULTAT D\'EXPLOITATION (I - II)', {
    section: 'produits',
    lineType: 'sum',
    formCode: '270',
    balanceType: 'auto',
    order: 2,
  }),

  // III - Produits financiers (form 280)
  createConfig('simplified', 'Produits financiers (III)', {
    section: 'produits',
    lineType: 'sum',
    formCode: '280',
    balanceType: 'auto',
    order: 4,
    children: [
      createConfig('simplified', 'De participation', {
        law: { postes: ['ProduitsFinanciersDeParticipation'] },
        balanceType: 'credit',
        order: 1,
      }),
      createConfig('simplified', 'D\'autres valeurs mobilières et créances de l\'actif immobilisé', {
        law: { postes: ['ProduitsDAutresValeursMobilieresEtCreances'] },
        balanceType: 'credit',
        order: 2,
      }),
      createConfig('simplified', 'Autres intérêts et produits assimilés', {
        law: { postes: ['AutresInteretsEtProduitsAssimiles'] },
        // Kledg choice: 76 and 768 (not named by the IR4 table)
        accountCodes: ['76'],
        balanceType: 'credit',
        order: 3,
      }),
      createConfig('simplified', 'Reprises sur dépréciations et provisions', {
        law: { postes: ['ReprisesSurDepreciationsEtProvisions'] },
        balanceType: 'credit',
        order: 4,
      }),
      createConfig('simplified', 'Différences positives de change', {
        law: { postes: ['DifferencesPositivesDeChange'] },
        balanceType: 'credit',
        order: 5,
      }),
      createConfig('simplified', 'Produits des cessions d\'immobilisations financières', {
        law: { postes: ['ProduitsDesCessionsDImmobilisationsFinancieres'] },
        balanceType: 'credit',
        order: 6,
      }),
      createConfig('simplified', 'Produits nets sur cessions de VMP et d\'instruments de trésorerie', {
        law: { postes: ['ProduitsNetsSurCessionsDeValeursMobilieres'] },
        // Kledg choice: 767 (parent the IR4 table does not name)
        accountCodes: ['767'],
        balanceType: 'credit',
        order: 7,
      }),
    ],
  }),

  // Subtotals the 2033-B does not print, kept for reading (2052 GV, GW, HI)
  createConfig('simplified', 'Résultat financier (III - V), hors formulaire', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'GV',
    balanceType: 'auto',
    order: 5,
  }),

  // 3 - Résultat courant avant impôts
  createConfig('simplified', 'Résultat courant avant impôts, hors formulaire', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'GW',
    balanceType: 'auto',
    order: 6,
  }),

  createConfig('simplified', 'Produits exceptionnels (IV)', {
    section: 'produits',
    formCode: '290',
    law: { postes: ['ProduitsExceptionnels'] },
    balanceType: 'credit',
    order: 7,
  }),

  // 4 - Résultat exceptionnel
  createConfig('simplified', 'Résultat exceptionnel (IV - VI), hors formulaire', {
    section: 'produits',
    lineType: 'sum',
    formCode: 'HI',
    balanceType: 'auto',
    order: 8,
  }),

  // ========== CHARGES ==========

  // II - Charges d'exploitation (form 264)
  createConfig('simplified', 'Total des charges d\'exploitation (II)', {
    section: 'charges',
    lineType: 'sum',
    formCode: '264',
    balanceType: 'auto',
    order: 9,
    children: [
      createConfig('simplified', 'Achats de marchandises (y compris droits de douane)', {
        formCode: '234',
        // The 2033-B splits the achats et autres charges externes of the abridged model
        // (lines 234 to 242); 608 and 609 subdivisions follow the line they relate to
        // (Kledg choice, as on the 2052)
        law: { postes: ['AchatsEtAutresChargesExternes'], within: ['607', '6087', '6097'] },
        balanceType: 'debit',
        order: 1,
      }),
      createConfig('simplified', 'Variation de stock (marchandises)', {
        formCode: '236',
        law: { postes: ['AchatsEtAutresChargesExternes'], within: ['6037'] },
        balanceType: 'debit',
        order: 2,
      }),
      createConfig('simplified', 'Achats de matières premières et autres approvisionnements', {
        formCode: '238',
        law: { postes: ['AchatsEtAutresChargesExternes'], within: ['601', '602', '6081', '6082', '6091', '6092'] },
        balanceType: 'debit',
        order: 3,
      }),
      createConfig('simplified', 'Variation de stock (matières premières et approvisionnements)', {
        formCode: '240',
        law: { postes: ['AchatsEtAutresChargesExternes'], within: ['603'], except: ['6037'] },
        balanceType: 'debit',
        order: 4,
      }),
      createConfig('simplified', 'Autres charges externes', {
        formCode: '242',
        law: { postes: ['AchatsEtAutresChargesExternes'], except: ['607', '6087', '6097', '603', '601', '602', '6081', '6082', '6091', '6092'] },
        // Kledg choice: 60 (parent the IR4 table does not name)
        accountCodes: ['60'],
        balanceType: 'debit',
        order: 5,
      }),
      createConfig('simplified', 'Impôts, taxes et versements assimilés', {
        formCode: '244',
        law: { postes: ['ImpotsTaxesEtVersementsAssimiles'] },
        balanceType: 'debit',
        order: 6,
      }),
      createConfig('simplified', 'Rémunérations du personnel', {
        formCode: '250',
        // 648 and 649, which the IR4 table names here and in the cotisations sociales,
        // stay here (Kledg choice)
        law: { postes: ['Salaires'] },
        // Kledg choice: 64 and 644 (rémunération du travail de l'exploitant), not named by
        // the IR4 table
        accountCodes: ['64', '644'],
        balanceType: 'debit',
        order: 7,
      }),
      createConfig('simplified', 'Cotisations sociales', {
        formCode: '252',
        law: { postes: ['CotisationsSociales'], except: ['648', '649'] },
        // Kledg choice: 646 (cotisations personnelles de l'exploitant), not named by the
        // IR4 table
        accountCodes: ['646'],
        balanceType: 'debit',
        order: 8,
      }),
      createConfig('simplified', 'Dotations aux amortissements', {
        formCode: '254',
        // 254 holds the depreciation only (dérogatoire excluded: line 300); 256 was
        // renamed "Dotations aux dépréciations" in 2026 and keeps the operating
        // provisions it held as "Dotations aux provisions": the 2033-B splits the
        // dotations aux amortissements et aux dépréciations of the abridged model
        law: { postes: ['DotationsAuxAmortissementsEtAuxDepreciations'], within: ['6811'] },
        // Kledg choice: 68 and 681 (parents the IR4 table does not name)
        accountCodes: ['68', '681'],
        balanceType: 'debit',
        order: 9,
      }),
      createConfig('simplified', 'Dotations aux dépréciations et aux provisions', {
        formCode: '256',
        law: { postes: ['DotationsAuxAmortissementsEtAuxDepreciations', 'DotationsAuxProvisions'], except: ['6811'] },
        balanceType: 'debit',
        order: 10,
      }),
      createConfig('simplified', 'Autres charges', {
        formCode: '262',
        // 65 (657 cessions included) and the quotes-parts de résultat sur opérations
        // faites en commun (655): the 2033-B has no line for them
        law: { postes: ['AutresCharges', 'QuotePartDeResultatSurOperationsFaitesEnCommun'], except: ['755'] },
        balanceType: 'debit',
        order: 11,
      }),
    ],
  }),

  // V - Charges financières (form 294)
  createConfig('simplified', 'Charges financières (V)', {
    section: 'charges',
    lineType: 'sum',
    formCode: '294',
    balanceType: 'auto',
    order: 11,
    children: [
      createConfig('simplified', 'Dotations aux amortissements, aux dépréciations et aux provisions', {
        law: { postes: ['DotationsFinancieres'] },
        balanceType: 'debit',
        order: 1,
      }),
      createConfig('simplified', 'Intérêts et charges assimilées', {
        law: { postes: ['InteretsEtChargesAssimilees'] },
        // Kledg choice: 66 and 668 (not named by the IR4 table)
        accountCodes: ['66', '668'],
        balanceType: 'debit',
        order: 2,
      }),
      createConfig('simplified', 'Différences négatives de change', {
        law: { postes: ['DifferencesNegativesDeChange'] },
        balanceType: 'debit',
        order: 3,
      }),
      createConfig('simplified', 'Valeurs comptables des immobilisations financières cédées', {
        law: { postes: ['ValeursComptablesDesImmobilisationsFinancieresCedees'] },
        balanceType: 'debit',
        order: 4,
      }),
      createConfig('simplified', 'Charges nettes sur cessions de VMP et d\'instruments de trésorerie', {
        law: { postes: ['ChargesNettesSurCessionsDeValeursMobilieres'] },
        // Kledg choice: 667 (parent the IR4 table does not name)
        accountCodes: ['667'],
        balanceType: 'debit',
        order: 5,
      }),
    ],
  }),

  createConfig('simplified', 'Charges exceptionnelles (VI)', {
    section: 'charges',
    formCode: '300',
    law: { postes: ['ChargesExceptionnelles'] },
    balanceType: 'debit',
    order: 12,
  }),

  createConfig('simplified', 'Impôt sur les bénéfices (VII)', {
    section: 'charges',
    formCode: '306',
    // The 2033-B has no participation line (no equivalent of 2053 HJ): 691 goes with
    // the impôt sur les bénéfices (the result stays exact)
    law: { postes: ['ImpotsSurLesBenefices', 'ParticipationDesSalaries'] },
    // Kledg choice: 69 and 698 (intégration fiscale), not named by the IR4 table
    accountCodes: ['69', '698'],
    balanceType: 'debit',
    order: 14,
    notes: 'Comptes 6989 et 699 peuvent avoir des soldes créditeurs',
  }),

  // 2 - Bénéfice ou perte (form 310)
  createConfig('simplified', '2 - BÉNÉFICES OU PERTES : Produits (I + III + IV) - Charges (II + V + VI + VII)', {
    section: 'produits',
    lineType: 'sum',
    formCode: '310',
    balanceType: 'auto',
    order: 15,
  }),
] as IncomeStatementRootEntry[])
