# Modifications de la société et capital non libéré

Cette page décrit le fonctionnement technique : code, API, règles,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Kledg suit les modifications d'une société par actions simple (une SASU
par exemple) : changement de président, transfert du siège, augmentation
du capital en numéraire, réduction du capital, changement de dénomination,
d'objet ou d'une autre clause des statuts. Pour chacune, la décision est
inscrite au registre des décisions ([registres](registres.md)), les
données de la société suivent à la date d'effet, l'annonce légale et la
liste des pièces sont préparées, le dépôt sur le guichet unique a son
échéance dans le calendrier. Kledg suit aussi le capital souscrit en
numéraire et non entièrement libéré, ses appels par le président et leurs
écritures. **Kledg prépare, ne publie et ne dépose rien** : l'annonce se
publie dans un support habilité, le dossier se dépose sur le guichet
unique, l'utilisateur note les dates dans Kledg.

Page : Société, Modifications de la société (`/<société>/modifications`,
section `#capital` pour le capital non libéré). Code :
`lib/company-changes`. Échéances `modification-societe` et
`liberation-capital` dans le calendrier ([échéances](echeances.md)),
catégorie « Juridique ».

## Données

| Table | Contenu |
| --- | --- |
| `company_changes` | Une modification : nature (`president`, `seat`, `capital-increase`, `capital-reduction`, `name`, `purpose`, `statutes`), date de la décision et d'effet, saisie (`details`), mentions remplacées au jour de la décision (`previous` : dénomination, adresse du siège, capital, nombre d'actions, valeur nominale, président), décision liée (`decision_id`, unique), date de mise à jour des données, de parution de l'annonce (et support), de dépôt |
| `capital_subscriptions` | Capital souscrit en numéraire non entièrement libéré : origine (constitution, ou augmentation liée à sa modification), point de départ des cinq ans, nominal souscrit, montant libéré à la souscription |
| `company_statutes` | Texte des statuts de la société (un par société) : date de la version (`as_of`), articles en ordre (`articles` JSON : numéro, titre, texte, clause fixée parmi `form`, `name`, `purpose`, `seat`, `contributions`, `capital`, `president`, ou aucune) |
| `capital_calls` | Un appel du président : capital appelé, date de la décision, montant, date limite de versement, décision liée, date du versement |

Contraintes en base : date d'effet au plus tôt le jour de la décision,
`details` et `previous` objets JSON, une souscription d'augmentation a sa
modification et une souscription de constitution n'en a pas, nominal
positif et libéré entre 0 et le nominal, appel positif, versement et
échéance au plus tôt le jour de l'appel. Les natures de décision
`capital-call`, `name-change`, `purpose-change` et `statutes-amendment`
s'ajoutent au registre des décisions ; elles ne s'inscrivent que depuis
cette page (`CHANGE_FLOW_KINDS`). RLS par société comme les autres tables.

## Règles

Les valeurs légales viennent de `@kledg/law` par import nommé (associé
unique : `soleAssociate` par le registre ; comptes : `pcgAccount`,
`bankBalances` ; délais, annonce, transfert du siège, libération,
opposition : `changeFilingDeadline`, `changeNoticeContents`,
`seatTransferByPresident`, `seatTransferRegistration`, `cashSharesPayUp`,
`cashIncreaseAllowed`, `capitalReductionOpposition`, appelées par
`lib/company-changes/rules.ts`, `load-company-changes.service.ts`,
`lib/registers/decision-text.ts` et le moteur d'échéances ; les pièces du
dépôt par `Ccom_a123_45.documentsDeLInscriptionModificative`), sauf les
pièces d'un transfert du siège vers un autre greffe
(`lib/company-changes/law-missing.ts`, `LAW-MISSING`, voir plus bas). Les règles de la SA qui atteignent une SAS (L227-1, al. 3) sont
lues pour la forme SAS. Une date que `@kledg/law` ne couvre pas (avant la
première version qu'il tient) est refusée à l'enregistrement, ou laisse
l'échéance sans date : Kledg ne devine pas un texte ancien.

| Règle | Kledg | Source |
| --- | --- | --- |
| Décision | Inscrite au registre des décisions au numéro suivant, dans la même transaction que la modification ; décidée par l'associé unique (ou les associés), par le président pour un appel de fonds et, si les statuts lui en donnent le pouvoir, pour un transfert du siège en France ; L225-36 (ratification par l'assemblée suivante) n'atteint pas une SAS : la ratification ne vient que des statuts, la décision le dit | C. com. L227-9, L227-1 al. 3 |
| Président | Une personne de la fiche société, ou créée avec la modification ; le président en fonction cesse la veille (une SAS a un président), le registre en déduit les représentants | C. com. L227-6 |
| Siège | Nouvelle adresse du siège à la date d'effet, reportée sur l'adresse de la société et l'établissement principal qui avaient l'ancienne ; nouveau greffe : immatriculation dans le mois du transfert, annonce dans le département du nouveau siège seulement (aucun texte ne demande celle de l'ancien) | C. com. R123-72, R210-3 |
| Augmentation en numéraire | Refusée tant que du capital reste à libérer ; actions libérées d'un quart au moins et de toute la prime ; souscriptions inscrites au registre des mouvements (ouvert depuis la fiche société s'il est vide) et liées à la décision, capital et tableau des associés suivent ; le reste à libérer devient une souscription suivie | C. com. L225-131, L225-144, L227-1 |
| Réduction | Annulations au registre des mouvements ; pour cause de pertes (1013 / 119) ou par remboursement (1013 / 4567) ; par remboursement, réalisée au plus tôt le lendemain du dernier des 20 jours d'opposition des créanciers (dépôt + 21 jours, le jour du dépôt non compté) | C. com. L225-204, L225-205, R225-152 |
| Données de la société | Mises à jour à l'enregistrement si la date d'effet est atteinte, sinon par le bouton (ou `apply_company_change`) une fois atteinte | |
| Annonce légale | Dénomination, forme, capital, siège, SIREN et RCS, modification avec l'ancienne mention à côté de la nouvelle, signée par le représentant légal ; support habilité du département du siège | C. com. R210-9, R210-3 |
| Dépôt | Pièces de `Ccom_a123_45.documentsDeLInscriptionModificative` (`filing-documents.ts`, libellés dans Kledg) : acte ou décision modificative, statuts mis à jour certifiés par le représentant légal quand la modification les touche, attestation de parution, récépissé si les actes sont déposés avant la déclaration, pièces d'identité du nouveau président selon sa situation (annexe III), justificatif des locaux, du domicile du représentant légal ou contrat de domiciliation et extrait du domiciliataire (annexe IV, 2.1.1), certificat du dépositaire pour une augmentation en numéraire (L225-146, R123-103 par R123-105) ; au plus tard un mois après la décision, le dernier jour du mois quand le quantième manque (échéance `modification-societe:<id>`, date légale, pas de report ; aucune avant 2023, première version de R123-66 tenue) ; statut déposé dans le suivi des déclarations (source `company-changes`, date verrouillée) | C. com. R123-66, R123-105, A123-45 et annexe 1-1 (annexes III et IV), L225-146 |
| Libération à la constitution | La moitié au moins à la souscription (arrondie au centime supérieur), le solde sur appel du président dans les cinq ans de l'immatriculation | C. com. L225-3, L227-1 |
| Libération d'une augmentation | Le quart au moins et toute la prime, le solde dans les cinq ans du jour où l'augmentation est définitive ; échéance `liberation-capital:<id>`, payée au dernier versement quand plus rien n'est dû | C. com. L225-144 |
| Statuts mis à jour | Le texte enregistré est repris et, pour chaque modification prenant effet après sa version, dans l'ordre des dates d'effet : dénomination, objet et siège remplacés dans l'article de la clause (l'ancienne mention remplacée sur place si le texte la contient, sinon l'article réécrit), président remplacé dans l'article qui le nomme (rien si les statuts ne le nomment pas), article du capital réécrit (capital, nombre et valeur nominale des actions, libération partielle) et historique de l'opération ajouté à l'article des apports (ou à celui du capital) ; une autre modification des statuts est signalée à compléter avec les articles qu'elle cite, Kledg n'en écrit pas le texte ; une clause non rattachée à un article est signalée. Export PDF ou Markdown « certifiés conformes par le président », à signer | C. com. R123-105, A123-45 (annexe 1-1) |
| Écritures | En brouillon, à la demande, idempotentes par référence : augmentation (512 pour le versé, 109 pour le non appelé / 1013, 1011, 1041), appel (4562 / 109 et 1011 / 1012), versement (512 / 4562 et 1012 / 1013), réduction (1013 / 119 ou 4567) ; les comptes 109 et 4562 sont comparés au suivi et lus par le taux réduit d'IS (`reducedRateCapitalConditions`) | PCG art. 1121-1 (liste des comptes), 941-10 |

## LAW-MISSING

Valeur provisoire de `lib/company-changes/law-missing.ts` :

- `otherGreffeSeatChange` : les pièces d'un transfert du siège dans le
  ressort d'un autre greffe (annexe 1-1, annexe V) ne sont pas encore écrites
  dans `@kledg/law` ; Kledg lit provisoirement celles de l'annexe IV, 2.1.1
  pour les locaux du nouveau siège.

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/company-changes` | `reports:read` | Modifications avec étape, annonce, pièces, échéance, blocage éventuel ; société, président, associé unique |
| `POST /api/companies/[id]/company-changes` | `settings:update` | Enregistre une modification et inscrit sa décision (201) ; données mises à jour si la date d'effet est atteinte |
| `GET /api/companies/[id]/company-changes/[changeId]` | `reports:read` | Une modification |
| `PATCH /api/companies/[id]/company-changes/[changeId]` | `settings:update` | Note (ou efface) la parution de l'annonce et le dépôt, jamais dans le futur, le dépôt après l'annonce |
| `DELETE /api/companies/[id]/company-changes/[changeId]` | `settings:update` | Annule une modification et sa décision (la dernière du registre ; 409 une fois les données d'un siège, d'une dénomination ou du capital mises à jour) |
| `POST /api/companies/[id]/company-changes/[changeId]/apply` | `settings:update` | Met à jour les données de la société (409 avant la date d'effet) |
| `GET /api/companies/[id]/company-changes/[changeId]/export` | `reports:export` | Dossier PDF : décision, annonce, pièces, suivi |
| `GET /api/companies/[id]/statutes` | `reports:read` | Texte enregistré (`null` sans texte) et statuts mis à jour : articles réécrits, modifications prises en compte, points à compléter |
| `PUT /api/companies/[id]/statutes` | `settings:update` | Enregistre le texte (une nouvelle version remplace la précédente ; 400 si deux articles ont le même numéro ou une clause deux articles) |
| `GET /api/companies/[id]/statutes/export?format=pdf\|md` | `reports:export` | Statuts mis à jour (404 sans texte enregistré) |
| `GET /api/companies/[id]/capital-payup` | `reports:read` | Capital non libéré, appels, échéance, soldes de 109 et 4562, avertissements |
| `POST /api/companies/[id]/capital-payup` | `settings:update` | Capital non libéré de la constitution (201 ; 409 s'il existe) |
| `DELETE /api/companies/[id]/capital-payup/subscriptions/[subscriptionId]` | `settings:update` | Retire celui de la constitution, sans appel |
| `POST /api/companies/[id]/capital-payup/calls` | `settings:update` | Appel du président, décision inscrite (201) |
| `PATCH /api/companies/[id]/capital-payup/calls/[callId]` | `settings:update` | Note (ou efface, avec son brouillon) le versement |
| `DELETE /api/companies/[id]/capital-payup/calls/[callId]` | `settings:update` | Annule un appel non versé et sa décision (la dernière du registre) |
| `POST /api/companies/[id]/capital-payup/entries` | `settings:update` | Prépare l'écriture d'une augmentation, d'une réduction, d'un appel ou d'un versement en brouillon |

Le comptable (sans `settings:update`) lit et exporte, le lecteur lit
seulement. La dernière décision liée à une modification ou un appel ne
s'annule pas depuis le registre des décisions, mais depuis cette page.

Outils MCP : `get_company_changes`, `record_company_change`,
`apply_company_change`, `record_company_change_formalities`,
`record_unpaid_capital`, `record_capital_call`,
`record_capital_call_payment`, `prepare_capital_entry`,
`cancel_company_change`, `get_statutes`, `save_statutes`,
`export_report` (rapports `company_change` et `statutes`), voir
[MCP](mcp.md).

## Limites

Non couverts : apports en nature, augmentation par incorporation de
réserves ou par compensation de créances (registre des décisions
seulement), transformation, fusion, dissolution, transfert du siège à
l'étranger, plusieurs catégories d'actions, commissaire aux apports ou aux
comptes, rapport du président à l'assemblée, sociétés autres que par
actions, texte d'une autre modification des statuts (l'utilisateur le
reprend dans l'article), saisie du texte des statuts depuis un PDF,
publication de l'annonce et dépôt sur le guichet unique.

## Tests

- `lib/company-changes/__tests__/rules.test.ts` : décisions écrites,
  contrôles, annonce, pièces, délais, libération, écritures équilibrées.
- `lib/company-changes/__tests__/company-changes.db.test.ts` (PostgreSQL) :
  routes par rôle, président, siège, dénomination, augmentation
  partiellement libérée avec registre et appels, réduction, formalités,
  annulations, échéances et suivi, écritures, export PDF, statuts mis à
  jour (articles réécrits, export).
- `lib/company-changes/__tests__/statutes.test.ts` : président remplacé,
  deux opérations sur le capital à la suite, versions antérieures, points
  à compléter, contrôle du texte saisi.
