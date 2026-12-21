# Registres légaux (titres, bénéficiaires effectifs, décisions)

Cette page décrit le fonctionnement technique : code, API, règles,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Kledg tient les registres d'une société par actions à l'IS (une SASU par
exemple) : le registre des mouvements de titres et les comptes
d'associés, les bénéficiaires effectifs qui en découlent avec leur
historique et le délai de mise à jour, le registre des décisions de
l'associé unique ou des associés. **Kledg prépare et conserve, ne dépose
rien** : la déclaration des bénéficiaires effectifs se fait sur le
guichet unique, l'utilisateur y reporte le document d'information et
note la date de dépôt dans Kledg.

Page : Société, Registres légaux (`/<société>/registres`, sections
`#mouvements`, `#comptes`, `#beneficiaires`, `#decisions` l'une sous
l'autre). Code :
`lib/registers`. L'échéance de mise à jour des bénéficiaires effectifs est
dans le calendrier ([échéances](echeances.md)), catégorie « Juridique ».

## Données

| Table | Contenu |
| --- | --- |
| `share_movements` | Un mouvement inscrit : numéro d'ordre (1, 2, 3...), date d'inscription, nature (report à l'ouverture, souscription, cession, donation, succession, nantissement, mainlevée, annulation), titulaire cédant, bénéficiaire, nombre d'actions, numéros des actions, date de l'ordre de mouvement, prix ou valeur, créancier gagiste, décision liée, note |
| `company_decisions` | Une décision inscrite : numéro d'ordre, date, nature, titre, texte (blocs du modèle des documents d'approbation), exercice ou distribution liés |
| `beneficial_owner_controls` | Ce que le registre ne dit pas : détention indirecte (pourcentage), contrôle par d'autres moyens, représentant légal à défaut, nationalité et identité, avec date de début et de fin |
| `beneficial_owner_declarations` | Le dépôt d'une mise à jour : date du changement, date de dépôt, bénéficiaires figés au dépôt, note |

Contraintes en base : numéro unique par société et positif, parties
requises selon la nature (un transfert a un cédant et un bénéficiaire, un
nantissement un titulaire et pas de bénéficiaire), plage de numéros
cohérente avec le nombre d'actions, associés de la même société
(`shareholders(id, company_id)`), pourcentages entre 0 et 10 000 points de
base, au plus une inscription par approbation et par distribution. RLS
par société comme les autres tables.

## Règles

Les valeurs légales viennent de `@kledg/law` par import nommé : associé
unique (`soleAssociate`), registre des titres (`shareRegister`),
conventions (`sasRegulatedAgreements`), registre des décisions tenu sous
forme électronique (`sasDecisionRegisterForm`), bénéficiaires effectifs
(`beneficialOwnerThreshold`, `beneficialOwnerFallback`,
`beneficialOwnerUpdateDeadline`, `beneficialOwnerDeclarationContents`).
Seule l'interdiction des prêts au président reste dans
`lib/registers/law-missing.ts` (`LAW-MISSING`, voir plus bas).

| Règle | Kledg | Source |
| --- | --- | --- |
| Registre des titres | Tenu pour une société par actions (`shareRegister` : inscription en compte, tenue par la société émettrice) ; Kledg choisit l'ordre chronologique que R228-8 permet (« peuvent ») sur support durable : un mouvement n'est jamais daté avant le dernier inscrit, seul le dernier s'annule ; transfert de propriété à l'inscription | C. com. L228-1, R228-8 ; CMF L211-3, L211-4, L211-17, R211-1, R211-2 |
| Ouverture | Report de la répartition de la fiche société à une date (un mouvement « report à l'ouverture » par associé) ; ensuite le tableau des associés ne se saisit plus à la main : nombre d'actions, pourcentage, capital et total des actions suivent le registre ; un associé qui a un compte ne se supprime pas | CMF L211-3 |
| Actions libres | Un transfert ou un nantissement ne porte que sur les actions non nanties du compte | CMF L211-20 |
| Capital | Souscription et annulation changent le total des actions et le capital (valeur nominale de la fiche société) ; une souscription peut citer la décision d'augmentation, avertissement tant qu'une augmentation n'a pas son mouvement | C. com. L225-127 et suivants, L227-1 |
| Ordre de mouvement | PDF par cession, donation ou succession : parties, nombre et numéros des actions, date de l'ordre, prix | CMF R211-2 ; C. com. R228-10 |
| Bénéficiaires effectifs | Personnes physiques qui détiennent plus de 25 % du capital ou des droits de vote, directement (registre) ou indirectement (saisi), ou qui contrôlent par d'autres moyens (saisi) ; à défaut, le représentant légal ; historique daté par changement | CMF L561-2-2, R561-1 |
| Mise à jour | Dans les 30 jours du changement : échéance `beneficiaires-effectifs:<date>` (date légale, pas de report), statut en retard, à faire ou déposé dans le suivi des déclarations (source `registers`, date de dépôt verrouillée) | CMF R561-55 |
| Déclaration | PDF disposé comme la déclaration du guichet unique : type (initiale ou modificative), société déclarante (dénomination, forme, siège, SIREN, greffe), puis pour chaque bénéficiaire son identité (nom de naissance et d'usage, prénoms, date et lieu de naissance, nationalité, adresse personnelle, depuis la fiche personne), les modalités du contrôle (capital, droits de vote, autres moyens, représentant légal, détention directe et indirecte) et la date à laquelle il l'est devenu, la signature du représentant légal ; les rubriques inconnues portent « à compléter » | CMF R561-56 |
| Contrôle par les droits de vote | `control` de `@kledg/law` : la personne qui détient plus de la moitié des droits de vote contrôle la société (mention dans la déclaration) ; la présomption de 40 % sur deux exercices n'est pas lue | C. com. L233-16, II, 1° (même critère que L233-3, I, 1°) |
| Conventions d'une SASU | Pour un exercice, dans les comptes : compte courant de l'associé unique ou du président (455), ses intérêts (6615), achats auprès d'une société à son nom ; chacune est couverte par une décision « conventions » du registre de l'exercice qui la cite, sinon un projet de mention est proposé et l'approbation des comptes l'avertit ; un compte courant débiteur d'un président personne physique est signalé comme prêt interdit | C. com. L227-10 al. 4, L227-11, L227-12, L225-43 |
| Registre des décisions | Décisions numérotées dans l'ordre, jamais dans le futur, seule la dernière s'annule, jamais une décision qu'un mouvement cite : nomination et révocation du président, approbation des comptes (texte des documents d'approbation, date figée sur la page d'approbation une fois inscrite), distribution de dividendes (figée sur la page Dividendes une fois inscrite), augmentation et réduction du capital, transfert du siège, agrément d'une cession, conventions avec l'associé unique, autre ; « l'associé unique décide » ou « les associés décident collectivement » selon le registre au jour de la décision | C. com. L227-9, L227-10, R227-1-1 ; R221-3 ne vise pas les SAS |
| Modifications de la société | Appel du capital, changement de dénomination, d'objet ou de statuts : décisions inscrites depuis la page Modifications de la société ([modifications](modifications-societe.md)), qui met aussi à jour la société ; une décision liée à une modification ou un appel s'annule depuis cette page ; une nomination de président (`replaces`) met fin aux fonctions du précédent la veille | C. com. L227-6, L227-9 |
| Pages | Exports PDF numérotés « n / N » (`renderDocumentPdf`) ; tenu sur papier, le registre imprimé porte la signature de chaque décision ; si les statuts prévoient un registre électronique sans en fixer les modalités, chaque procès-verbal porte une signature électronique avancée et un horodatage (`sasDecisionRegisterForm`), que Kledg n'appose pas : l'export le dit | C. com. R227-1-1 (pas de cote et paraphe imposés pour une SAS) |

## État individuel IR-PME

Pour chaque souscription en numéraire d'une personne physique inscrite au
registre des mouvements (souscription à une augmentation de capital, ou
ouverture du registre le jour de la création : capital initial), Kledg
prépare l'état individuel que la société remet au souscripteur pour sa
réduction d'impôt sur le revenu (CGI art. 199 terdecies-0 A ; annexe III,
art. 46 AI bis). Ce sont les souscriptions que rappelle l'échéance
`etat-ir-pme`.

- Contenu (`lib/registers/sme-statement.ts`) : société (dénomination,
  forme, SIREN, objet social de la dernière modification d'objet ou de
  l'article « objet » des statuts, siège), souscripteur (nom, naissance,
  adresse de sa fiche), titres, montant (nominal et prime ; à défaut
  nombre × nominal), versements, conditions des A et C du I de l'article,
  signature du président.
- Versements : la part libérée à la souscription et les appels payés de
  l'enregistrement du capital en numéraire (`CapitalSubscription`,
  `CapitalCall`) de l'augmentation (par la décision du mouvement) ou de la
  constitution, répartis au prorata des titres ; sans enregistrement, un
  versement du montant le jour du mouvement.
- Conditions pré-remplies : A, 1°, a oui pour le capital initial ; A, 1°, b
  non si le souscripteur détenait déjà des titres (avertissement :
  investissement de suivi, A, 1°, c) ; C, 7° oui pour une SAS ou SASU ; C, 8°
  oui à l'IS. Les autres se répondent oui ou non dans la fenêtre ; l'export
  refuse (400) tant qu'une condition reste sans réponse.
- Date proposée de remise : le 15 avril de l'année qui suit le premier
  versement (`smeSubscriptionStatement`, LAW-MISSING) ; les textes n'en
  fixent pas.

## LAW-MISSING

Valeur provisoire de `lib/registers/law-missing.ts` :

- `presidentLoanProhibited` : interdiction des prêts, découverts et
  cautions au président personne physique (L227-12, L225-43).

La déclaration des bénéficiaires effectifs suit les rubriques de R561-56
dans sa version en vigueur (pseudonyme depuis le 26 avril 2026) ; Kledg ne
tient pas de pseudonyme : la ligne reste à remplir par la personne qui en
utilise un. Le seuil de 25 % est celui d'aujourd'hui appliqué à tout
l'historique ; un changement antérieur à la première version de R561-55
tenue (2023) n'a pas de date limite.

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/registers` | `reports:read` | Mouvements, comptes, nantissements ouverts, bénéficiaires effectifs (actuels, historique, contrôles), décisions, décisions à inscrire, avertissements, sources |
| `POST /api/companies/[id]/registers/open` | `settings:update` | Ouvre le registre depuis la fiche société (201 ; 409 s'il est ouvert) |
| `POST /api/companies/[id]/registers/movements` | `settings:update` | Inscrit un mouvement (201) et met à jour le tableau des associés |
| `DELETE /api/companies/[id]/registers/movements/[movementId]` | `settings:update` | Annule le dernier mouvement (409 sinon) |
| `PATCH /api/companies/[id]/registers/movements/[movementId]` | `settings:update` | Corrige le cas d'enregistrement d'une cession inscrite (`registration`, CGI, art. 726) ; renvoie le droit dû dans `warnings` |
| `POST /api/companies/[id]/registers/decisions` | `settings:update` | Inscrit une décision (201) |
| `DELETE /api/companies/[id]/registers/decisions/[decisionId]` | `settings:update` | Annule la dernière décision si aucun mouvement ne la cite (409 sinon) |
| `PUT /api/companies/[id]/registers/beneficial-owners/controls` | `settings:update` | Remplace les détentions indirectes et contrôles saisis |
| `PUT /api/companies/[id]/registers/beneficial-owners/declarations` | `settings:update` | Note (ou efface) le dépôt d'une mise à jour, jamais dans le futur |
| `GET /api/companies/[id]/registers/agreements?fiscalYearId=` | `reports:read` | Conventions avec le président et l'associé unique relevées dans les comptes de l'exercice, couverture par le registre, projet de mention, prêt interdit |
| `GET /api/companies/[id]/registers/export?document=movements|accounts|transfer-order&movementId=|beneficial-owners|decisions` | `reports:export` | PDF |
| `GET /api/companies/[id]/registers/sme-statements` | `reports:read` | Souscriptions en numéraire de personnes physiques, versements, conditions pré-remplies, date proposée, avertissements |
| `GET /api/companies/[id]/registers/movements/[movementId]/sme-statement?yes=&no=` | `reports:export` | État individuel IR-PME en PDF ; chaque condition (A1a, A1b, A1c, C1 à C10) dans `yes` ou `no`, sinon 400 |

Le comptable (sans `settings:update`) lit et exporte, le lecteur lit
seulement.

Outils MCP : `get_registers`, `record_share_movement`,
`open_share_register`, `record_company_decision`,
`save_beneficial_owner_controls`, `record_beneficial_owner_declaration`,
`cancel_register_entry`, `get_agreements_review`, `get_sme_statements`,
`export_report` (rapports `registers` et `sme_statement`), voir
[MCP](mcp.md).

## Limites

Non couverts : remontée automatique des chaînes de détention (la
détention indirecte se saisit), signature électronique et horodatage des
registres, dépôt sur le guichet unique, conventions d'une SAS à
plusieurs associés (rapport du commissaire aux comptes ou du président,
L227-10 al. 1 à 3), conventions passées par personne interposée, titres au porteur et valeurs
mobilières autres que des actions, démembrement (usufruit, nue-propriété)
au-delà d'une note, registre des décisions des autres formes (SARL :
R221-3).

## Tests

- `lib/registers/__tests__/share-ledger.test.ts` : comptes, actions
  libres, ordre chronologique, capital.
- `lib/registers/__tests__/beneficial-owners.test.ts` : seuil, indirect,
  contrôle, représentant à défaut, historique.
- `lib/registers/__tests__/registers-rules.test.ts` : textes des
  décisions, délai, documents.
- `lib/registers/__tests__/sme-statement.test.ts` : versements au prorata,
  conditions pré-remplies, document de l'état IR-PME ;
  `sme-statements.db.test.ts` (PostgreSQL) : liste, PDF, condition
  manquante, rôles.
- `lib/registers/__tests__/registers.db.test.ts` (PostgreSQL) : routes par
  rôle, ouverture, tableau des associés, cession et nantissement,
  bénéficiaires effectifs et échéance, décisions liées à l'approbation et
  aux dividendes, exports PDF (déclaration des bénéficiaires effectifs
  disposée comme le guichet unique), annulations, contraintes.
- `lib/registers/__tests__/agreements.test.ts` : comptes courants,
  intérêts, fournisseur lié, couverture par le registre, prêt interdit.
