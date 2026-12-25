/**
 * The lines of a table of the liasse with their boxes and accounts, as the
 * scopes `lignesDuTableau` and `lignesDuCompte` of the 2033-D, 2055, 2056,
 * 2057 and 2058-C modules give them, read for Kledg: box codes without
 * "Case", the role, the balance, and the label of the line on the form
 * (pure, client-safe). Each caller holds the map of the millésimes of its
 * table and calls the scope.
 */

/** A table whose lines the modules give with their accounts. */
export type LinesTable = '2033-D' | '2055' | '2056' | '2057' | '2058-C'

// LAW-IN-KLEDG: the label of each line of the 2033-D-SD (cadre I), 2055-SD (cadre C), 2056-SD, 2057-SD and 2058-C-SD (renseignements divers) as the forms of 2025 and 2026 print it; the modules name the lines only
const LINE_LABELS: Record<LinesTable, Record<string, string>> = {
  "2033-D": {
    "AmortissementsDerogatoires": "Amortissements dérogatoires",
    "MajorationsExceptionnelles": "Dont majorations exceptionnelles de 30 %",
    "AutresProvisionsReglementees": "Autres provisions réglementées",
    "ProvisionsPourRisquesEtCharges": "Provisions pour risques et charges",
    "DepreciationSurImmobilisations": "Provisions pour dépréciation sur immobilisations",
    "DepreciationSurStocks": "Provisions pour dépréciation sur stocks et en cours",
    "DepreciationSurComptesClients": "Provisions pour dépréciation sur comptes clients",
    "AutresProvisionsPourDepreciation": "Autres provisions pour dépréciation",
    "TotalDuReleve": "TOTAL",
    "FondsCommercial": "Fonds commercial",
    "AutresImmobilisationsIncorporelles": "Autres immobilisations incorporelles",
    "Terrains": "Terrains",
    "Constructions": "Constructions",
    "InstallationsTechniques": "Installations techniques, matériel et outillage",
    "InstallationsGenerales": "Inst. générales, agencements et aménagements divers",
    "MaterielDeTransport": "Matériel de transport",
    "AutresImmobilisationsCorporelles": "Autres immobilisations corporelles",
    "TotalDesAmortissementsDerogatoires": "TOTAL"
  },
  "2055": {
    "FraisDEmissionDEmprunt": "Frais d'émission d'emprunt à étaler",
    "PrimesDeRemboursement": "Primes de remboursement des obligations"
  },
  "2056": {
    "ReconstitutionDesGisements": "Provisions pour reconstitution des gisements miniers et pétroliers",
    "ProvisionsPourInvestissement": "Provisions pour investissement (art. 237 bis A-II du CGI)",
    "HausseDesPrix": "Provisions pour hausse des prix",
    "AmortissementsDerogatoires": "Amortissements dérogatoires",
    "MajorationsExceptionnelles": "Dont majorations exceptionnelles de 30 %",
    "PretsDInstallation": "Provisions pour prêts d'installation (art. 39 quinquies H du CGI)",
    "AutresProvisionsReglementees": "Autres provisions réglementées",
    "TotalI": "TOTAL I",
    "Litiges": "Provisions pour litiges",
    "GarantiesDonneesAuxClients": "Provisions pour garanties données aux clients",
    "PertesSurMarchesATerme": "Provisions pour pertes sur marchés à terme",
    "AmendesEtPenalites": "Provisions pour amendes et pénalités",
    "PertesDeChange": "Provisions pour pertes de change",
    "Pensions": "Provisions pour pensions et obligations similaires",
    "Impots": "Provisions pour impôts",
    "RenouvellementDesImmobilisations": "Provisions pour renouvellement des immobilisations",
    "GrosEntretien": "Provisions pour gros entretien et grandes révisions",
    "CongesAPayer": "Provisions pour charges sociales et fiscales sur congés à payer",
    "AutresRisquesEtCharges": "Autres provisions pour risques et charges",
    "TotalII": "TOTAL II",
    "DepreciationIncorporelles": "Dépréciation sur immobilisations incorporelles",
    "DepreciationCorporelles": "Dépréciation sur immobilisations corporelles",
    "TitresMisEnEquivalence": "Dépréciation des titres mis en équivalence",
    "TitresDeParticipation": "Dépréciation des titres de participations",
    "AutresImmobilisationsFinancieres": "Dépréciation des autres immobilisations financières",
    "DepreciationSurStocks": "Dépréciation sur stocks et en cours",
    "DepreciationSurComptesClients": "Dépréciation sur comptes clients",
    "AutresProvisionsPourDepreciation": "Autres provisions pour dépréciation",
    "TotalIII": "TOTAL III",
    "TotalGeneral": "TOTAL GÉNÉRAL (I + II + III)",
    "DontDExploitation": "Dont dotations et reprises - d'exploitation",
    "DontFinancieres": "Dont dotations et reprises - financières",
    "DontExceptionnelles": "Dont dotations et reprises - exceptionnelles"
  },
  "2057": {
    "CreancesRattacheesADesParticipations": "Créances rattachées à des participations",
    "Prets": "Prêts",
    "AutresImmobilisationsFinancieres": "Autres immobilisations financières",
    "ClientsDouteux": "Clients douteux ou litigieux",
    "AutresCreancesClients": "Autres créances clients",
    "CreanceRepresentativeDeTitresPretes": "Créance représentative de titres prêtés ou remis en garantie",
    "ProvisionsSurTitresPretes": "Provisions pour dépréciation antérieurement constituée",
    "Personnel": "Personnel et comptes rattachés",
    "SecuriteSociale": "Sécurité sociale et autres organismes sociaux",
    "ImpotsSurLesBenefices": "État et autres collectivités publiques : Impôts sur les bénéfices",
    "TaxeSurLaValeurAjoutee": "État et autres collectivités publiques : Taxe sur la valeur ajoutée",
    "AutresImpots": "État et autres collectivités publiques : Autres impôts, taxes et versements assimilés",
    "EtatDivers": "État et autres collectivités publiques : Divers",
    "GroupeEtAssocies": "Groupe et associés",
    "DebiteursDivers": "Débiteurs divers",
    "ChargesConstateesDAvance": "Charges constatées d'avance",
    "TotalDesCreances": "TOTAUX",
    "EmpruntsObligatairesConvertibles": "Emprunts obligataires convertibles",
    "AutresEmpruntsObligataires": "Autres emprunts obligataires",
    "EmpruntsAUnAnAuPlusALOrigine": "Emprunts et dettes auprès des établissements de crédit à 1 an maximum à l'origine",
    "EmpruntsAPlusDUnAnALOrigine": "Emprunts et dettes auprès des établissements de crédit à plus d'1 an à l'origine",
    "EmpruntsEtDettesFinancieresDivers": "Emprunts et dettes financières divers",
    "Fournisseurs": "Fournisseurs et comptes rattachés",
    "PersonnelDettes": "Personnel et comptes rattachés",
    "SecuriteSocialeDettes": "Sécurité sociale et autres organismes sociaux",
    "ImpotsSurLesBeneficesDettes": "Impôts sur les bénéfices",
    "TaxeSurLaValeurAjouteeDettes": "Taxe sur la valeur ajoutée",
    "ObligationsCautionnees": "Obligations cautionnées",
    "AutresImpotsDettes": "Autres impôts, taxes et assimilés",
    "DettesSurImmobilisations": "Dettes sur immobilisations et comptes rattachés",
    "GroupeEtAssociesDettes": "Groupe et associés",
    "AutresDettes": "Autres dettes",
    "DetteRepresentativeDeTitresEmpruntes": "Dette représentative de titres empruntés ou remis en garantie",
    "ProduitsConstatesDAvance": "Produits constatés d'avance",
    "TotalDesDettes": "TOTAUX"
  },
  "2058-C": {
    "CreditBailMobilier": "Engagements de crédit-bail mobilier",
    "PrixDeRevientDesBiensEnCreditBail": "Précisez le prix de revient des biens pris en crédit-bail",
    "CreditBailImmobilier": "Engagements de crédit-bail immobilier",
    "EffetsEscomptesNonEchus": "Effets portés à l'escompte et non échus",
    "SousTraitance": "Sous-traitance",
    "Locations": "Locations, charges locatives et de copropriété",
    "LoyersDePlusDeSixMois": "dont montant des loyers des biens pris en location pour une durée > 6 mois",
    "PersonnelExterieur": "Personnel extérieur à l'entreprise",
    "Honoraires": "Rémunérations d'intermédiaires et honoraires (hors rétrocessions)",
    "Retrocessions": "Rétrocessions d'honoraires, commissions et courtage",
    "AutresComptes": "Autres comptes",
    "CotisationsSyndicales": "dont cotisations versées aux organisations syndicales et professionnelles",
    "TotalDesChargesExternes": "Total du poste correspondant à la ligne FW du tableau n° 2052-SD",
    "CfeEtCvae": "CFE et CVAE",
    "AutresImpots": "Autres impôts, taxes et versements assimilés",
    "TaxeInterieureDeConsommation": "dont taxe intérieure de consommation sur les produits énergétiques",
    "TotalDesImpots": "Total du poste correspondant à la ligne FX du tableau n° 2052-SD"
  }
}

export interface LiasseLine {
  /** The line, as the module names it ('AmortissementsDerogatoires'; in the 2057-SD a line of cadre B named like one of cadre A ends with 'Dettes'). */
  line: string
  /** Its label on the form. */
  label: string
  /** Cadre A or B (2057-SD: A the receivables, B the debts; 2033-D-SD: A cadre I A, B cadre I B), C (2055-SD cadre C, 2058-C-SD renseignements divers), else A. */
  section: 'A' | 'B' | 'C'
  /** The boxes of the line in the order of the columns (2033-D cadre I A, 2056: opening, allowances, reversals, closing; 2033-D cadre I B and the three "Dont dotations et reprises" lines of the 2056 (UE to UK): allowances, reversals; 2057: gross, within one year, over one year; 2055 cadre C: allowances, closing). */
  boxes: string[]
  /** An amount, a total, or a "dont" part of the amount of another line (`of`). */
  role: 'amount' | 'total' | 'of'
  of: string | null
  /** The accounts of the list of PCG art. 1121-1 whose balance goes to the line (with their subdivisions), and those excluded. */
  accounts: string[]
  excluded: string[]
  /** The sense of the balance the line takes. */
  balance: 'any' | 'debit' | 'credit'
  /** The line depends on a fact the account does not tell (2057: the term of a bank loan at its origin; 2033-D cadre I B: the asset a derogatory depreciation relates to; 2058-C ES: the part of 6281 paid to trade unions and professional bodies). */
  conditional: boolean
  /**
   * 2057-SD: the accounts this line cites with another one, each subdivision
   * going to the line of the poste it relates to (PCG art. 821-1, note (c):
   * 4088 on "Fournisseurs" and "Dettes sur immobilisations"); empty elsewhere.
   */
  byWhatItRelatesTo: string[]
}

/** A line as the scopes give it. */
export interface ModuleLine {
  ligne: { tag: string }
  cadre: { tag: string }
  cases: readonly { tag: string }[]
  role: { tag: string; value?: unknown }
  comptes: readonly bigint[]
  sauf: readonly bigint[]
  solde: { tag: string }
  sousCondition: boolean
  selonCeQuIlsConcernent?: readonly bigint[]
}

const LINE_BALANCES: Record<string, LiasseLine['balance']> = { TousSoldes: 'any', SoldeDebiteur: 'debit', SoldeCrediteur: 'credit' }
const boxCode = (c: { tag: string }) => c.tag.replace(/^Case/, '')

/** A line of `lignesDuTableau` or `lignesDuCompte` of the module of `table`, read for Kledg. */
export function liasseLineOf(table: LinesTable, l: ModuleLine): LiasseLine {
  return {
    line: l.ligne.tag,
    label: LINE_LABELS[table][l.ligne.tag] ?? '',
    section: l.cadre.tag === 'CadreB' ? 'B' : l.cadre.tag === 'CadreC' ? 'C' : 'A',
    boxes: l.cases.map(boxCode),
    role: l.role.tag === 'Total' ? 'total' : l.role.tag === 'Dont' ? 'of' : 'amount',
    of: l.role.tag === 'Dont' ? (l.role.value as { tag: string }).tag : null,
    accounts: l.comptes.map(String),
    excluded: l.sauf.map(String),
    balance: LINE_BALANCES[l.solde.tag],
    conditional: l.sousCondition,
    byWhatItRelatesTo: (l.selonCeQuIlsConcernent ?? []).map(String),
  }
}
