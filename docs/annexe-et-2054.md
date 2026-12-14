# Annexe des comptes, méthodes comptables et formulaires 2054, 2055, 2033-C, 2059-A

Le guide d'utilisation (à quoi servent l'annexe et les tableaux, étapes, règles expliquées) est sur le site : [L'annexe et les tableaux 2054, 2055, 2033-C](https://www.kledg.com/fr/docs/cloture/l-annexe-et-les-tableaux-fiscaux). Cette page décrit le fonctionnement technique : code, API, règles de calcul, droits et limites d'implémentation.

Les comptes annuels comprennent le bilan, le compte de résultat et une annexe (PCG art. 811-1). Kledg établit l'annexe à partir des écritures validées, des immobilisations, des provisions, du registre des méthodes comptables et de la composition du capital, selon la catégorie de taille de la société ; il prépare aussi les formulaires d'immobilisations et d'amortissements de la liasse fiscale. Code : `lib/annexe` ; pages États, Annexe (`/reports/annexe`), États, Immobilisations (2054, 2055) (`/reports/fixed-asset-movements`) et Saisie, Méthodes comptables (`/accounting-methods`) ; outils MCP `get_annexe`, `get_fixed_asset_movements` et, avec l'accès brouillons, `manage_accounting_methods`, `manage_accounting_changes` et `update_annexe_notes` (voir [mcp.md](mcp.md)).

Kledg n'invente rien : ce que les comptes ne disent pas (engagements hors bilan, événements postérieurs à la clôture, échéances des dettes, effectif...) est demandé, et l'annexe ne se génère que lorsque rien ne manque. Les montants viennent des écritures validées de l'exercice, à-nouveaux compris, écriture de clôture exclue.

Textes vérifiés le 5 octobre 2026 : règlement ANC n° 2014-03 relatif au plan comptable général, version consolidée au 1er janvier 2026 (recueil publié par l'ANC) ; formulaires DGFiP n° 2054-SD, 2055-SD (liasse 2050, édition 2026) et 2033-C-SD (édition 2026), et la notice 2033-NOT-SD.

## Méthodes comptables, changements et corrections d'erreurs

### Le registre des méthodes

Une société applique ses méthodes de façon permanente (PCG art. 121-5) ; l'annexe donne la liste des principales méthodes retenues quand il existe un choix (art. 831-1, 3°). Le registre tient, par sujet (évaluation des stocks, amortissements, chiffre d'affaires, contrats à long terme, frais de développement, frais d'établissement, frais d'acquisition, coûts d'emprunt, retraites, subventions, devises, autre), la méthode retenue, son application et sa date d'adoption. Une **méthode de référence** (retraites provisionnées, frais de développement à l'actif, frais d'établissement en charges, frais d'acquisition incorporés au coût) est irréversible une fois adoptée (art. 121-5) : Kledg refuse de la redéclasser (409).

### Changements et corrections

| Type | Source | Traitement | Écriture de rattrapage préparée par Kledg |
|---|---|---|---|
| Changement de réglementation | PCG art. 122-1, 122-3 | Comme un changement de méthode | idem |
| Changement de méthode à l'initiative de la société | art. 122-2 (choix entre méthodes admises, meilleure information, justifié), 122-3 | Effet calculé rétrospectivement ; impact à l'ouverture, après impôt, en **report à nouveau** dès l'ouverture ; en **résultat exceptionnel** si des règles fiscales l'imposent ; **prospectif** si l'effet ne peut être calculé objectivement | Report à nouveau : débit ou crédit du compte de bilan ajusté, 444 pour l'effet d'impôt, 110 (impact positif) ou 119 (négatif), au premier jour de l'exercice. Résultat : 778 ou 678, au dernier jour |
| Changement d'estimation | art. 122-5 | Toujours **prospectif** : l'exercice en cours et les suivants (contrainte `CHECK` de la base) | Aucune |
| Correction d'erreur | art. 122-6 | En **résultat** de l'exercice où elle est constatée, hors résultat courant ; en **report à nouveau** quand elle corrige une écriture imputée directement sur les capitaux propres | 678 ou 778 au dernier jour (ou à la date choisie) ; 110 ou 119 |

Chaque changement porte son libellé, sa nature et sa justification, l'impact avant impôt (signé : positif s'il augmente les capitaux propres ou le résultat), l'effet d'impôt et le compte de bilan ajusté. L'annexe les mentionne avec leur impact (art. 831-2). Les comptes 110, 119, 678, 778 et 444 sont ceux du plan de comptes en vigueur (ANC 2022-06). Pour une correction en résultat, l'impôt suit le calcul de l'impôt de l'exercice : Kledg ne passe pas de ligne 444.

- **Préparer l'écriture** (`POST /api/accounting-changes/[id]/entry`, droit `entries:create`) crée l'écriture en **brouillon** au journal OD (référence `CHG-<année>`), sous le verrou de la ligne de l'exercice ; relancée, elle remplace le brouillon. Un exercice clôturé est refusé.
- Modifier le traitement, l'impact, le compte ou la date supprime le brouillon lié (à préparer de nouveau) ; une fois l'écriture **validée**, la modification et la suppression sont refusées (409) : contre-passez d'abord (PCG art. 1031-3).

## Formulaires 2054-SD, 2055-SD et 2033-C-SD

La page lit les mouvements des comptes 20 à 28 dans les écritures validées de l'exercice, ligne par ligne des formulaires, avec le code de chaque case.

| Mouvement d'un compte d'immobilisation (20 à 27) | Colonne |
|---|---|
| Écriture d'à-nouveaux (journal AN, ou RAN, OU d'un FEC importé) | Valeur brute au début |
| Débit dans une écriture qui crédite un écart de réévaluation (105) | Augmentation consécutive à une réévaluation |
| Autre débit | Acquisitions, créations, apports et virements de poste à poste |
| Crédit dans une écriture qui débite une autre immobilisation (une immobilisation en cours mise en service) | Diminution par virement de poste à poste |
| Autre crédit | Cessions à des tiers ou mises hors service |
| Somme algébrique (PCG art. 832-1) | Valeur brute à la fin |

Un amortissement (28) : à-nouveaux au début, crédits en dotations, débits en diminutions (éléments sortis, reprises). Une écriture et sa contre-passation du même exercice s'annulent et ne figurent pas. Les dépréciations (29) ne sont pas des amortissements : elles vont au relevé des provisions (2056, 2033-D) et au tableau des dépréciations de l'annexe.

Correspondance des comptes (le préfixe le plus précis l'emporte, comme pour le bilan) :

| Ligne du 2054 (cases du cadre A) | Comptes |
|---|---|
| Frais d'établissement et de développement (CZ, D8, D9) | 201, 203 |
| Autres postes d'immobilisations incorporelles (KD, KE, KF) | autres 20, 232, 237 |
| Terrains (KG) | 211, 212 |
| Constructions sur sol propre (KJ), sur sol d'autrui (KM) | 213, 214 |
| Installations générales des constructions (KP) | 2135, 2145 |
| Installations techniques, matériel et outillage (KS) | 215 |
| Installations générales, agencements divers (KV) | 2181 |
| Matériel de transport (KY) | 2182 |
| Matériel de bureau et informatique, mobilier (LB) | 2183, 2184 |
| Emballages récupérables et divers (LE) | autres 21, 22 |
| Immobilisations corporelles en cours (LH), avances et acomptes (LK) | 231, 238 |
| Participations mises en équivalence (8G) | aucune (toujours vide) |
| Autres participations (8U) | 26 |
| Autres titres immobilisés (1P) | 271, 272, 273, 277 |
| Prêts et autres immobilisations financières (1T) | autres 27, 267, 268 (sans 269 ni 279) |

Le 2055 (cadre A) suit les mêmes lignes sur les comptes 280 à 2818 (fonds commercial 2806, 2807 à part) ; le 2033-C (cadres I et II) regroupe les lignes de la liasse simplifiée (cases 400 à 496 et 495 à 576), le fonds commercial (206, 207) à part.

### Contrôles

- **Bilan** : la valeur brute à la fin (total du 2054) égale l'actif immobilisé brut du bilan complet (case BJ) ; les amortissements à la fin (2055) plus les dépréciations (29) égalent sa colonne amortissements (BK). Un écart signale un compte de la classe 2 rangé ailleurs dans la présentation du bilan.
- **Registre des immobilisations** : pour chaque ligne qui a des immobilisations au registre, les acquisitions et les sorties de l'exercice, la valeur brute à la fin, les dotations de l'exercice et les amortissements cumulés (plan d'amortissement et montants enregistrés, `lib/fixed-assets/cumulative-depreciation.ts`) sont comparés aux écritures. Kledg signale l'écart, il ne corrige rien.
- **Biens acquis avant le premier exercice suivi** : sans autre indication, Kledg suppose que les exercices précédents ont suivi le plan, au prorata temporis. Quand la tenue antérieure était différente (années pleines, par exemple), saisissez sur l'immobilisation les amortissements déjà comptabilisés et la date à laquelle ils sont arrêtés, en général le premier jour du premier exercice suivi (`openingDepreciation`, `openingDepreciationDate`). Les jours du plan avant cette date totalisent ce montant, et le reste de la base amortissable est réparti sur la durée restante, dans les proportions du plan ; une date en milieu de mois (un exercice ouvert le 15 mars) coupe ce mois au jour près (`withOpeningDepreciation`, `lib/fixed-assets/depreciation-plan.ts` ; changement d'estimation appliqué de façon prospective, PCG art. 214-14). Un bien déjà entièrement amorti n'a plus de dotation ; un bien dont le plan est échu avec un reste le dote dans le mois de cette date. Les cumuls de ce contrôle, les dotations proposées et la quote-part des subventions qui suit l'amortissement (PCG art. 312-1) partent du même plan.
- **Exercices décalés** : le plan est mensuel ; une période qui coupe un mois (un exercice clos le 14 mars) n'en prend que les jours, ceux de la mise en service pour le premier mois et ceux d'avant l'échéance pour le dernier mois d'un plan linéaire, si bien que deux exercices consécutifs ne comptent jamais deux fois le même mois (`sumPlanCentsForPeriod`). Le mode dégressif suit les exercices de la société, non l'année civile : prorata du premier exercice en mois, puis taux appliqué exercice par exercice, l'annuité d'un exercice qui n'est pas de douze mois étant proportionnelle à sa durée (18/12 pour un premier exercice de 18 mois ; BOI-BIC-AMT-20-20-30-20). Les exercices sont ceux de la société (`fiscalYears` du plan), si bien qu'un changement de date de clôture ne recalcule pas les exercices passés ; au-delà du dernier exercice connu, douze mois à la fois jusqu'au mois de clôture (`fiscalYearClosingMonth`). Une clôture en milieu de mois n'est pas représentable en mois pour le dégressif : le mois de clôture est retenu.
- Les écritures en brouillon sur les comptes de la classe 2 sont signalées : elles ne comptent qu'une fois validées.

Exports PDF et CSV (`GET /api/reports/fixed-asset-movements/export?format=pdf|csv`, droit `reports:export`) : une ligne CSV par formulaire, ligne, colonne et case.

Les cadres B (amortissements dérogatoires) et C (charges réparties) du 2055 sont préparés sur la page Liasse fiscale ([liasse-fiscale.md](liasse-fiscale.md)). La colonne « valeur d'origine » des immobilisations réévaluées (cadre B, colonne 4) et les cases « dont composants » (L9, M1, M2, M3) du cadre A viennent des saisies de la liasse (grilles `origin2054` et `components2054` de `lib/liasse/answers.ts`), faites sur la page ; sans saisie, elles restent vides. Chaque ligne saisie est arrondie à l'euro, les totaux additionnent les lignes arrondies (`form2054FixedAssets` de `@kledg/law`).

## Sortie d'une immobilisation et plus ou moins-values (2033-C cadre III, 2059-A)

La sortie d'une immobilisation incorporelle ou corporelle (comptes 20 à 23) s'enregistre sur sa fiche : date, nature (cession, mise au rebut, destruction), prix de cession ou indemnité hors taxes, et si une facture de vente comptabilise déjà le prix (`POST /api/fixed-assets/[id]/disposal`, `lib/fixed-assets/record-disposal.service.ts`, outil MCP `record_fixed_asset_disposal`). Avec `dryRun`, rien n'est écrit.

- **Amortissement jusqu'au jour de la sortie** : le plan s'arrête à `disposalDate` (dotation complémentaire de l'exercice de sortie). Les amortissements repris sont ceux du registre à ce jour : montants enregistrés de chaque exercice, sinon le plan (`cumulativeDepreciationCents`). Kledg signale une dotation de l'exercice non comptabilisée, ou enregistrée pour l'exercice entier.
- **Plus ou moins-value** : prix hors taxes moins la valeur nette comptable (valeur d'origine moins amortissements), `computeDisposal` (`lib/fixed-assets/disposal.ts`). Au 2059-A, la valeur nette réévaluée (colonne 3) remplace la valeur d'origine et les autres amortissements (colonne 5) s'ajoutent aux amortissements quand ils sont saisis (grille `disposals2059A`, une ligne par sortie) : la valeur résiduelle et la plus ou moins-value du tableau en tiennent compte.
- **Écriture de sortie**, en brouillon au journal OD, datée du jour de la sortie, dans l'exercice qui le couvre (refus si aucun exercice ne le couvre ou s'il est clôturé) : débit 28 (amortissements), débit 657 « Valeurs comptables des immobilisations incorporelles et corporelles cédées » (valeur nette), crédit 2x (valeur d'origine) ; pour un prix non encore comptabilisé, débit 462 « Créances sur cessions d'immobilisations » et crédit 757 « Produits des cessions d'immobilisations incorporelles et corporelles » (plan de comptes modifié par le règlement ANC n° 2022-06). Enregistrer de nouveau la sortie remplace le brouillon ; une fois l'écriture validée, la sortie ne change plus qu'après contre-passation (PCG art. 1031-3), et l'immobilisation ne se supprime plus. Supprimer l'immobilisation supprime le brouillon de sortie ; la date de sortie ne se modifie plus depuis la fiche.
- **Court et long terme** : à l'impôt sur les sociétés, le long terme ne vise que les titres de participation (CGI art. 219, I-a ter ; notice 2033-NOT-SD, cadre III) : la plus ou moins-value d'une immobilisation incorporelle ou corporelle est à court terme, déjà dans le résultat comptable et imposée au taux normal, sans retraitement au 2033-B ni au 2058-A. À l'impôt sur le revenu (CGI art. 39 duodecies) : bien détenu moins de deux ans, court terme ; détenu deux ans au moins, un bien amortissable donne du court terme à hauteur des amortissements déduits et du long terme au-delà, une moins-value à court terme ; un bien non amortissable donne du long terme (12,8 %, CGI art. 39 quindecies). Régime inconnu : rien n'est réparti, Kledg le dit. Le régime vient des régimes fiscaux ou de la forme juridique (`lib/companies/profit-taxation.ts`).
- **Avertissements**, jamais de choix à la place de l'utilisateur : TVA sur la vente (l'écriture porte le prix hors taxes), dépréciation (29) ou subvention d'investissement attachées au bien, exonérations possibles à l'IR (CGI art. 151 septies, 151 septies B, 238 quindecies).
- **Tableaux** : la page Immobilisations (2054, 2055) liste les sorties de l'exercice, une ligne par bien (colonnes 2 à 10 du 2059-A-SD, cadre I, les colonnes 3 et 5 d'après les saisies), les lignes 13 à 20 saisies (grille `otherItems2059A`, une moins-value en négatif), les cadres A, B (par taux : 19 %, 15 % ou 12,80 %, 0 %) et C du 2059-A, et, à l'impôt sur le revenu, la plus-value à 15 % ou 12,8 % et la moins-value nette à long terme de l'exercice reportées au cadre I du 2059-C-SD (ligne N, CGI art. 39 quindecies, I, 2), et les totaux du cadre III du 2033-C-SD : 578 (valeur d'actif), 580 (amortissements), 582 (valeur résiduelle), 584 (prix de cession), 586 (court terme), 587 (long terme à 12,8 % à l'IR), 596 (total court terme). Non suivis : 581, 589 et le long terme à l'IS (titres de participation), les régularisations (590, 583, 594, 595) et la case 579. Une date de sortie sans sortie enregistrée (fiche modifiée à la main) est signalée. Cases relevées sur le formulaire n° 2033-SD 2026 ; le 2059-A-SD n'a pas de codes de case, ses colonnes sont celles de l'édition 2025 (l'édition 2026 n'était pas consultable, impots.gouv.fr en maintenance le 19 novembre 2026).
- Migration `20261219090000_fixed_asset_disposal` : colonnes `disposalKind` (`sale`, `scrap`, `destruction`), `disposalPrice` (positive) et `disposalEntryId` (clé étrangère, `ON DELETE SET NULL`) de `fixed_assets`. Droits : `ledger:manage` et `entries:create` pour enregistrer, `ledger:manage` et `entries:delete` pour annuler.

## L'annexe selon la catégorie de la société

La catégorie est celle confirmée sur la page Approbation des comptes (seuils du décret n° 2024-152, voir [approbation](approbation-des-comptes.md#taille-de-la-société)), sinon celle que Kledg propose d'après les comptes ; la page le signale.

| Catégorie | Annexe | Articles appliqués |
|---|---|---|
| Micro-entreprise | Facultative (C. com. L123-16-1, D123-200) : Kledg génère les **informations à la suite du bilan** (règlement appliqué, engagements hors bilan dont crédit-bail et retraites, engagements envers les entités liées, avances aux dirigeants, actions propres), précédées de la mention de la dispense d'annexe | PCG art. 811-7 |
| Micro-entreprise dont l'activité consiste à gérer des titres de participations et des valeurs mobilières | Obligatoire (C. com. L123-16-1) : réponse `securitiesHolding` de l'annexe ; un code APE de holding (64.20Z, 64.30Z) sans réponse est signalé | Liste de son régime : PCG art. 811-8 (réel simplifié) ou 811-9 |
| Société au régime réel simplifié d'imposition, quelle que soit sa taille (option, C. com. L123-25, al. 2) | Annexe abrégée | PCG art. 811-8 (C. com. L123-25) : 831-1, 831-2, 832-1, 832-3, 832-8, 832-9, 832-12, 832-13, 832-15, 834-2, 836-1, 836-3, 836-5, 838-1 et suivants |
| Petite entreprise | Annexe simplifiée | PCG art. 811-9 (C. com. L123-16) : les précédents et 832-2, 832-4 à 832-7, 832-10, 832-11, 832-14, 832-17, 832-19, 832-21, 833-1, 833-2, 835-1, 836-2, 837-1 |
| Moyenne ou grande entreprise | Annexe complète | PCG art. 831-1 à 838-x, dont les rémunérations des dirigeants (835-2) et l'entité consolidante (831-4) |

Les numéros d'articles sont ceux du PCG en vigueur au 1er janvier 2026 (règlement ANC n° 2022-06 et suivants) : le chapitre III du titre VIII y suit l'ordre des postes (831 principes et méthodes, 832 postes du bilan et du compte de résultat, 833 fiscalité, 834 transactions, 835 dirigeants, 836 hors bilan, 837 effectif, 838 autres). Une information sans importance significative n'est pas fournie (art. 811-6) : une note sans rien dans les comptes (pas de réévaluation, pas d'actions propres, pas de résultat exceptionnel) est omise.

| Note | Source | Données |
|---|---|---|
| Règles et méthodes comptables | art. 831-1 | Règlement ANC appliqué, dérogations (demandées), registre des méthodes, modes et durées d'amortissement du registre des immobilisations (art. 832-1), méthodes d'évaluation (immobilisations au coût d'acquisition, C. com. R123-178 ; créances et dettes à leur valeur nominale, R123-179) ; la méthode n'est demandée que s'il y a des stocks ou des immobilisations hors registre |
| Changements de méthode, d'estimation, corrections d'erreurs | art. 122-1 à 122-6, 831-2 | Registre de l'exercice ; « aucun changement enregistré » s'il est vide |
| Immobilisations | art. 832-1, 832-2 | Rapport 2054 : par rubrique, puis détail (réévaluations, entrées, virements, cessions) |
| Amortissements | art. 832-1 | Rapport 2055 |
| Provisions et dépréciations | art. 832-1, 832-8, 832-13 | Comptes 15, 290 à 297, 39, 49, 59 : début, dotations, reprises, fin |
| Réévaluation | art. 832-3 | Compte 105 |
| Filiales et participations | art. 832-5, C. com. L233-15 | Tableau des participations de la [vue groupe](vue-groupe.md) (sociétés suivies dans Kledg et accessibles) ; les titres 261 qu'aucune société de Kledg n'explique demandent les chiffres de la société détenue |
| État des créances | art. 832-9 | Soldes débiteurs par nature ; part à plus d'un an calculée depuis les comptes quand ils la disent (prêts 275 à plus d'un an), demandée sinon (prêts et créances immobilisées 267, 268, 274, 276) |
| Capital et variation des capitaux propres | art. 832-11 | Titres et valeur nominale de la société ; comptes 101 à 14 au début, augmentations, diminutions, résultat de l'exercice, fin |
| Actions propres | art. 832-12 | Comptes 502, 2771, 2772 |
| État des dettes | art. 832-15 | Soldes créditeurs par nature ; parts à plus d'un an et à plus de cinq ans calculées depuis le registre des emprunts (`loanMaturities`, tableau d'amortissement de chaque contrat ; `lib/annexe/maturities.ts`), un compte courant d'associé sans contrat étant remboursable à tout moment (C. civ. art. 1900) ; demandées quand un emprunt des comptes 16 et 17 n'a pas de contrat dans le registre |
| Charges à payer, produits à recevoir, régularisation | art. 832-10, 832-17, 832-19 | charges à payer : 1688, 408, 4198, 428, 438, 4481, 468, 5181 ; produits à recevoir : 2768, 418, 4098, 4482, 467, 5188 (plan en vigueur, PCG art. 1121-1 ; le 4482 est un produit à recevoir, les 4486, 4487, 4287, 4387, 4686, 4687 n'existent plus) ; 486, 487 |
| Résultat exceptionnel | art. 832-21 | Comptes 67, 687, 77, 787 |
| Crédits d'impôt | art. 833-2 | Ceux de la déclaration d'impôt sur les sociétés de l'exercice préparée dans Kledg, sinon demandés |
| Parties liées | art. 834-2 | Demandé (ou « Néant ») |
| Dirigeants | art. 835-1, 835-2 | Avances et crédits (demandés) ; rémunérations globales pour une moyenne ou grande entreprise, ou leur omission quand elles identifieraient un dirigeant |
| Engagements hors bilan | art. 836-1 à 836-5 | Demandés : cautions, sûretés, crédit-bail (redevances restant à payer, prix d'achat résiduel), retraites, entités liées, autres |
| Effectif | art. 837-1 | Réponse de l'annexe, sinon celui de la page Approbation, sinon l'effectif moyen calculé depuis les contrats de travail (`monthlyHeadcountShare`, `annualHeadcount` de @kledg/law, mandataires sociaux exclus ; `lib/annexe/headcount.ts`) ; demandé si des salaires sont comptabilisés sans contrat enregistré |
| Entité consolidante | art. 831-4 | Demandée pour une société d'un groupe (réponse de la page Approbation) |
| Événements postérieurs, autres informations | art. 831-1, 4° et 5° | Demandés (« Néant » possible) |

L'annexe se télécharge en **PDF** et en **Markdown** (`GET /api/annexe/export?format=pdf|md`, droit `reports:export`), avec le moteur de documents de l'approbation (`lib/approval/documents`). Elle figure dans les documents de la page Approbation des comptes (document `annexe`, avec la même liste de ce qui manque), juste avant la liste du dépôt au greffe : obligatoire sauf pour une micro-entreprise.

## Données et droits

- Lecture (`reports:read`) : tous les membres. Réponses de l'annexe (`PUT /api/annexe`, `closing:execute`) : administrateur et comptable. Registre des méthodes et changements (`entries:create`, suppression `entries:delete`) : administrateur et comptable. Exports (`reports:export`), limités comme les autres exports.
- Migration `20261110090000_annexe_and_accounting_methods` : tables `accounting_methods`, `accounting_changes` (clé étrangère composée sur l'exercice, écriture liée unique, un changement d'estimation toujours prospectif, effet d'impôt positif) et `annexe_notes` (une ligne par exercice, réponses en JSON validées par `AnnexeDetailsSchema`, `lib/annexe/schemas.ts`). Pas de verrou des exercices clôturés sur ces tables : l'annexe s'écrit après la clôture ; seules les écritures sont verrouillées.
- Sécurité au niveau des lignes : tables de société, politiques `kledg_rls_*` sur `companyId` ([rls.md](rls.md)). Journal d'audit : `CREATE_ACCOUNTING_METHOD`, `UPDATE_ACCOUNTING_METHOD`, `DELETE_ACCOUNTING_METHOD`, `CREATE_ACCOUNTING_CHANGE`, `UPDATE_ACCOUNTING_CHANGE`, `DELETE_ACCOUNTING_CHANGE`, `PREPARE_ACCOUNTING_CHANGE_ENTRY`, `SAVE_ANNEXE_NOTES`.

## Ce que Kledg ne fait pas

- Le calcul rétrospectif de l'effet d'un changement de méthode et la présentation des exercices antérieurs retraités (art. 831-3) : l'impact se saisit, les postes retraités se rédigent dans le Markdown.
- Les tableaux propres à certaines activités (art. 838-1 et suivants : bons de souscription, contrats à long terme, quotas d'émission, instruments financiers...), la ventilation du chiffre d'affaires (832-18), les honoraires des commissaires aux comptes (832-20) et la fiscalité différée (833-3, 833-4) : à compléter dans le Markdown si la société est concernée.
- La reprise des dérogatoires à la sortie, la TVA sur la cession et sa régularisation, la cession de titres autres que de participation (27), le suivi des moins-values à long terme des exercices antérieurs (2059-C). Les amortissements dérogatoires par ligne (2055 cadre B), la réévaluation légale (2054 bis), l'étalement des plus-values (2059-B) et la réserve spéciale (2059-D) ne sont pas suivis dans les livres : ils se saisissent sur la page Liasse fiscale, qui en calcule les totaux ([liasse-fiscale.md](liasse-fiscale.md)).
