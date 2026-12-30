# Impôts locaux (CFE, CVAE)

Le guide d'utilisation (à quoi sert la fonctionnalité, étapes, règles
expliquées) est sur le site : [Les impôts locaux : CFE et CVAE](https://www.kledg.com/fr/docs/declarations/les-impots-locaux).
Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation.

Kledg prépare les deux impôts de la contribution économique territoriale
(CET) d'une année civile : la CFE d'après l'avis d'imposition saisi, la CVAE
calculée sur la valeur ajoutée des comptes. Kledg ne dépose rien, ne paie
rien et ne transmet rien à l'administration.

Page : États, Impôts locaux (CFE, CVAE) (`/<société>/impots-locaux?annee=2026`,
mode expert). Code : `lib/local-taxes`. Les échéances des deux impôts et leur
suivi (déposée, payée, en retard) sont ceux du calendrier
([échéances](echeances.md)). Règles : la loi en vigueur au 5 octobre 2026.

## CFE

La CFE est due chaque année par qui exerce une activité professionnelle non
salariée au 1er janvier (CGI, art. 1447). Sa base est la valeur locative des
biens passibles de taxe foncière utilisés pour l'activité (CGI, art. 1467),
son taux celui que vote la commune : **Kledg ne peut pas la calculer**. L'utilisateur
saisit l'avis d'imposition (montant total, acompte demandé, base nette
imposée, date, note), une ligne par année (table `local_taxes`), et Kledg
le vérifie (voir « Cas simple : domiciliation ou bureau loué » plus bas).

| Règle | Kledg | Source |
| --- | --- | --- |
| Pas de CFE l'année de la création | L'année de la date de création de la société : « Exonérée », pas d'échéance de paiement, aucune écriture | CGI, art. 1478, II |
| Base réduite de moitié l'année suivante | Indiqué, sans acompte (pas de CFE l'année précédente) | CGI, art. 1478, II |
| Déclaration initiale 1447-C-SD | Échéance au 31 décembre de l'année de création (« avant le 1er janvier » de l'année suivante), et de l'année où un local est pris dans une commune où la société n'avait pas d'établissement (page Locaux) | CGI, art. 1477, II ; formulaire 1447-C-SD |
| Déclaration modificative 1447-M-SD | Échéance le deuxième jour ouvré qui suit le 1er mai de l'année suivante quand un local est pris ou quitté à côté d'un autre dans la même commune (page Locaux) ; pour les autres changements (activité, exonération), le paramètre « Changements de CFE à déclarer » | CGI, art. 1477, I ; BOI-IF-CFE-30 |
| Pas d'activité professionnelle | Paramètre « Cotisation foncière des entreprises (CFE) » des échéances désactivé : aucune échéance de CFE (location de locaux nus d'habitation, ou d'autres locaux nus pour moins de 100 000 € de recettes par an) | CGI, art. 1447, I |
| Acompte du 15 juin | 50 % de la CFE de l'année précédente quand elle atteignait 3 000 €, arrondi à l'euro le plus proche (0,50 compté pour 1) ; l'avis saisi de l'année précédente décide, sinon le paramètre « Acompte de CFE » ; le montant de l'avis d'acompte saisi l'emporte | CGI, art. 1679 quinquies |
| Solde du 15 décembre | Montant de l'avis moins l'acompte ; exigible à partir du 1er décembre, date limite de paiement le 15 décembre ; un samedi, un dimanche ou un jour férié la reporte au premier jour ouvrable suivant (15 décembre 2029 : 17 décembre), l'acompte du 15 juin aussi | CGI, art. 1679 quinquies (exigibilité) ; BOI-IF-CFE-40-10 § 110 (date limite) ; CGI, ann. IV, art. 199-0 (report) |
| Cotisation minimum | Chiffre d'affaires de l'année N-2 ramené à douze mois (en mois, sinon en jours) : exonération à 5 000 € ou moins, sinon tranche du barème et limites entre lesquelles la commune fixe la base minimum (`cfeMinimumBase` de `@kledg/law`, rédaction en vigueur au 31 décembre de l'année, donc le dernier barème publié pour une année à venir) ; la base votée par la commune reste inconnue de Kledg | CGI, art. 1647 D, I, 1 ; BOI-IF-CFE-20-20-40-10 |

Exemples chiffrés (tests) : CFE 2025 de 3 500 €, avis 2026 de 4 000 € :
acompte de 1 750 € au 15 juin, solde de 2 250 € au 15 décembre ; CFE 2025 de
2 999 € : aucun acompte en 2026, même si le paramètre est activé ; CFE 2025
de 3 001 € : acompte de 1 501 € (1 500,50 € arrondi à l'euro) ; société
créée le 1er mars 2026 : rien en 2026 sauf la 1447-C-SD au 31 décembre,
première CFE en 2027 sans acompte.

Une CFE de zéro sur l'avis (exonération) rend l'échéance « Non due » dans le
suivi ; un avis d'acompte de zéro aussi pour l'acompte.

### Cas simple : domiciliation ou bureau loué

Les établissements au 1er janvier viennent des locaux de la page Locaux
(`lib/local-taxes/establishments.ts`), regroupés par commune (code postal
et ville). Kledg en tire la base attendue
(`lib/local-taxes/cfe-check.ts`) :

| Situation | Base attendue | Source |
| --- | --- | --- |
| Année de création | Aucune CFE | CGI, art. 1478, II |
| Domiciliation ou local prêté, chiffre d'affaires de référence de 5 000 € ou moins | Aucune CFE | CGI, art. 1647 D, I, 1 |
| Domiciliation ou local prêté | Base minimum, dans la fourchette de la tranche ; l'année qui suit la création, plancher réduit de moitié | CGI, art. 1647 D, II, 1 ; BOI-IF-CFE-20-20-40-10 § 70 ; art. 1478, II |
| Bureau loué ou à la société | Valeur locative, au moins le plancher de la base minimum | CGI, art. 1467, 1647 D |
| Aucun local enregistré | Inconnue : la page invite à saisir le local | |

Le chiffre d'affaires de référence est celui de l'année N-2, ou de la
première année d'activité quand la société a été créée après (CGI, art.
1467 A, 1647 D). Avec la base de l'avis, Kledg signale une base hors de la
fourchette, un montant supérieur à la base, une CFE l'année de la création,
une CFE réclamée à une société exonérée, un acompte différent de celui de
l'article 1679 quinquies. Sans avis, il donne une fourchette de montant : la
fourchette de la base au taux global de l'avis de l'année précédente (montant
sur base). Le montant de l'avis reste saisi par l'utilisateur.

L'acompte du 15 juin n'est pas proposé quand la CFE de l'année précédente
ne pouvait atteindre 3 000 € : base minimum seule (domiciliation) et plafond
de la tranche sous 3 000 €, ou exonération.

Déclarations : chaque 1447-C-SD ou 1447-M-SD a sa fiche de préparation en
PDF (`GET /api/companies/[id]/local-taxes/cfe-declaration?year=&form=C|M`,
outil MCP `export_report` « cfe_declaration ») : identité de la société,
établissements et locaux (adresse, nature de l'occupation, surface,
identifiant du local), chiffre d'affaires ramené à douze mois du formulaire
(`cfeDeclaration1447`), tranche de la base minimum, cases à remplir et ce qui
manque. Kledg ne dépose jamais la déclaration.

Les cadres du formulaire passent aussi à `cfeDeclaration1447`
(`cadres1447C` ou `cadres1447M`), qui les contrôle : A3 l'origine
(création de l'entreprise, sinon début d'activité d'un établissement), B1
la colonne « entreprise créée » ou « existante », la date de création, les
salariés (paie, hors mandat social) : sur la 1447-C ceux de l'année civile, au
prorata du temps de travail pour ceux qui ne sont pas à temps plein toute
l'année (`cfe1447EmployeeCount`, renvois 2 et 6), sur la 1447-M ceux sous
contrat au 31 décembre,
le chiffre d'affaires ; C chaque local (occupation, entrée et sortie,
surface totale, surfaces par usage des lignes 8 à 15 saisies sur le local,
colonne `areaByUse` de `premises`) ; motifs de la 1447-M (surface en hausse
ou en baisse). Une somme des surfaces qui ne fait pas la surface totale est
signalée. Apprentis, salariés handicapés ou artisans, cadre B2 et
exonérations du cadre D restent à la société : Kledg ne les connaît pas.

Cohérence avec DECLOYER (docs/locaux-decloyer.md) : un bureau loué est
déclaré dans DECLOYER et imposé sur sa valeur locative ; une domiciliation
est « à vérifier » dans DECLOYER et imposée sur la base minimum.

### Charge prévue

Pour le budget et le mode simple, la page donne la charge de l'année au
compte **63511** « Contribution économique territoriale » (PCG), répartie
entre juin (l'acompte) et décembre (le solde) : l'avis de l'année quand il
est saisi, sinon la CFE de l'année précédente, présentée comme une
estimation. L'accueil du mode simple affiche le montant à côté de l'échéance
de CFE de la liste « À faire ».

### Écritures en brouillon

« Préparer l'acompte » et « Préparer le solde » (droit `entries:create`)
créent un **brouillon**, jamais validé
(`lib/local-taxes/prepare-cfe-entry.service.ts`) :

- contrepartie Paiement : débit du 63511, crédit de la banque (le compte
  bancaire par défaut de la société, sinon le 512), journal BQ ;
- contrepartie Charge à payer : débit du 63511, crédit du 447 « Autres
  impôts, taxes et versements assimilés », journal OD ; le rapprochement du
  paiement solde ensuite le 447.

Date : le jour du paiement enregistré dans le suivi des échéances, sinon
l'échéance. Référence `CFE-2026-AC` ou `CFE-2026-SOLDE`, dans l'exercice qui
contient la date (il doit exister et être ouvert). Les comptes prennent le
numéro du plan de l'exercice, créés au besoin. L'opération est
**idempotente** (même rédacteur de brouillons que l'impôt sur les sociétés,
verrou par société et référence et verrou de l'exercice) : un brouillon
identique est gardé, un brouillon périmé (un autre montant ou une autre date)
est remplacé, une écriture validée n'est jamais modifiée, un montant nul ne
crée rien.

## CVAE

### La loi en vigueur

La CVAE est en voie de suppression. Le calendrier de la loi de finances pour
2024 a été décalé de trois ans par la loi n° 2025-127 du 14 février 2025 de
finances pour 2025 (art. 62), et la loi de finances pour 2026 ne l'a pas
avancé (le projet le prévoyait, le texte adopté ne l'a pas retenu) :

| Année | Taux maximal | Dégrèvement sous 2 000 000 € | Plafonnement de la CET | Remarque |
| --- | --- | --- | --- | --- |
| 2013 et avant | | | | Non calculées par Kledg (règles absentes de `@kledg/law`) |
| 2014 à 2023 | 1,5 % jusqu'en 2020, 0,75 % en 2021 et 2022, 0,375 % en 2023 | selon l'année | 3 %, 2 %, puis 1,625 % en 2023 | Avec la cotisation minimum de l'époque (250 €, 125 €, 63 € en 2023) ; taxe additionnelle en 2014 et à partir de 2020 seulement, ce que la page dit |
| 2024 | 0,28 % | 188 € | 1,531 % | |
| 2025 | 0,19 % | 125 € | 1,438 % | Plus une contribution complémentaire de 47,4 % de la CVAE, hors plafonnement |
| 2026 | **0,28 %** | 188 € | 1,531 % | **La CVAE est due en 2026** |
| 2027 | 0,28 % | 188 € | 1,531 % | |
| 2028 | 0,19 % | 125 € | 1,438 % | |
| 2029 | 0,09 % | 63 € | 1,344 % | Dernière année imposée, déclarée en mai 2030 |
| 2030 et après | **supprimée** | | 1,25 % (CFE seule) | Ni déclaration, ni acompte, ni paiement |

Sources : CGI, art. 1586 quater (version en vigueur du 1er janvier 2026 au
1er janvier 2028), BOI-CVAE-LIQ-10 du 19 novembre 2025, CGI, art. 1647 B
sexies. Les taux, le dégrèvement, le plafond de la valeur ajoutée, le seuil
de 152 500 € et le plafonnement viennent des règles Catala de `@kledg/law`
(`cvaeRate`, `cvaeValueAddedCap`, `cvaeLiability`, `cvaeInstalments`,
`cetCap`), pas de constantes de Kledg.

### Calcul

- **Période** (CGI, art. 1586 quinquies) : les exercices clos dans l'année ;
  un exercice qui se termine plus tard dans l'année compte pendant qu'il
  court, comme une estimation sur les écritures passées.
- **Chiffre d'affaires** : comptes 70, crédit moins débit, ramené à douze mois
  pour le taux et les seuils (art. 1586 quinquies, II : « corrigé pour
  correspondre à une année pleine », sans méthode ; en mois comme le BOFiP
  et `cvaeFullYearTurnover`, et en jours sur 365 quand la période ne compte
  pas un nombre entier de mois, lecture de Kledg que la page signale).
- **Valeur ajoutée** (CGI, art. 1586 sexies, I) : la valeur ajoutée des soldes
  intermédiaires de gestion (`lib/reports/financial-indicators/sig.ts`), plus
  les subventions d'exploitation (74), les autres produits de gestion
  courante (75 hors 755) et les transferts de charges d'exploitation (791),
  moins les autres charges de gestion courante (65 hors 655). Les impôts et
  taxes (63) ne sont pas déduits, lecture prudente. Le reste est un
  **ajustement saisi** (libellé, montant signé) : loyers de plus de six mois
  ou de crédit-bail, non déductibles ; production immobilisée ; cessions
  d'immobilisations de l'activité courante ; régimes particuliers.
- **Plafond** (art. 1586 sexies, I, 7) : 80 % du chiffre d'affaires de la
  période, 85 % au-delà de 7 600 000 €. Une valeur ajoutée négative reste
  négative (pas de CVAE).
- **Euros entiers** : comme sur les déclarations 1329-DEF et 1329-AC, la
  valeur ajoutée, son plafond, la CVAE brute, la CVAE, la taxe additionnelle
  et les acomptes sont arrondis à l'euro le plus proche (0,50 compte pour
  1). Pour les années dont `@kledg/law` tient le formulaire, les cases
  viennent de `cvaeLiquidation1329Def` (1329-DEF, millésimes 2024 et 2025)
  et de `cvaeInstalment1329Ac` (1329-AC, millésimes 2025 et 2026) ; les
  autres années, la 1329-DEF de `cvaeSettlement` (cases I1 et L1, au
  centime, que Kledg arrondit) et les relevés des règles des articles. Le chiffre d'affaires ramené à douze mois (art. 1586
  quinquies, II) vient de `cvaeFullYearTurnover`.
- **Seuils** : déclaration 1330-CVAE au-delà de 152 500 € de chiffre
  d'affaires (art. 1586 octies, BOI-CVAE-DECLA-10), CVAE au-delà de
  500 000 € (art. 1586 quater). Les deux seuils diffèrent : la 1330 est due
  dès 152 500 €, même sans CVAE à payer.
- **Ce que la société dépose** (`lib/local-taxes/cvae-obligation.ts`, champ
  `cvae.obligation` de la vue) : rien jusqu'à 152 500 €, avec la raison ;
  au-delà, pour une société à un seul établissement (page Locaux) sans
  salarié employé plus de trois mois ailleurs, le cadre CVAE du tableau
  2033-E ou 2059-E de la liasse tient lieu de 1330-CVAE (BOI-CVAE-DECLA-10
  § 20), sinon la 1330-CVAE ; pas de CVAE à payer jusqu'à 500 000 €.
- **Taux** (art. 1586 quater) : 0 jusqu'à 500 000 €, puis par tranche jusqu'à
  3, 10 et 50 millions d'euros, **arrondi au centième** (exemple du BOFiP :
  2 700 000 € en 2026, 0,094 % x 2 200 000 / 2 500 000 = 0,0827 %, soit
  0,08 %), le taux maximal au-delà.
- **Dégrèvement** sous 2 000 000 € (188 € en 2026), puis **franchise** :
  pas de CVAE de 63 € ou moins (CGI, art. 1586 septies, depuis 2024 ;
  `cvaeDue` de `@kledg/law`).
- **Cotisation minimum jusqu'en 2023** (CGI, art. 1586 septies, versions
  [LEGIARTI000021641654](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000021641654),
  [LEGIARTI000042908052](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042908052)
  et [LEGIARTI000046875474](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046875474)) :
  au-delà de 500 000 € de chiffre d'affaires, la CVAE ne peut pas être
  inférieure à 250 € (jusqu'en 2020), 125 € (2021 et 2022), 63 € (2023),
  même quand le taux arrondi au centième est nul (de 500 000 € à environ
  520 000 €). Kledg porte la CVAE à ce montant, sauf quand la case G couvre toute la
  cotisation (valeur ajoutée « intégralement exonérée », notice de la
  1329-DEF 2025, cadre I1). Le minimum vient de `cvaeDue` de
  `@kledg/law`, qui tient les quatre versions de l'article.
- **Cases que les comptes ne donnent pas**, saisies par l'utilisateur pour
  l'année (colonnes de `local_taxes`), comme sur les formulaires 1329-DEF
  et 1329-AC :
  - **D0**, « certaines entreprises notamment à caractère financier » : pas
    de plafond de la valeur ajoutée, E = C x B ;
  - **G**, exonérations (les exonérations facultatives de l'article
    1586 nonies acquises avant 2024), et **H**, réduction supplémentaire
    « sous la responsabilité » du redevable : I1 = F - G - H sur la
    1329-DEF, I = F - G - H sur chaque relevé 1329-AC (montants propres aux
    relevés). Kledg ne calcule pas ces montants : ni les délibérations ni
    la part exonérée ne sont dans les comptes ;
  - **M0 / J0**, société exonérée de la taxe additionnelle : aucune taxe
    additionnelle. La notice de la 1329-DEF (cadre J0) cite notamment les
    activités exclusivement non commerciales (CGI, art. 92), les loueurs de
    chambres ou d'appartements meublés (art. 1459, 3°), les chefs
    d'institution et maîtres de pension, les sociétés d'assurance
    mutuelles, les artisans inscrits au répertoire des métiers et non
    électeurs de la chambre de commerce et d'industrie, les caisses de
    crédit agricole et de crédit mutuel, les caisses d'épargne, les
    coopératives agricoles et les SICA, les artisans pêcheurs, et les
    entreprises totalement exonérées de CVAE de plein droit ; les
    exonérations facultatives n'en exonèrent pas. La page reprend cette
    liste sous la case.
- **Taxe additionnelle** pour frais de chambres de commerce et d'industrie
  (CGI, art. 1600, III ; BOI-IF-AUT-10 § 380) : une fraction de la CVAE due,
  5,59 % en 2014, 1,73 % en 2020, 3,46 % en 2021 et 2022, 6,92 % en 2023, 9,23 % en 2024,
  13,84 % en 2025, 9,23 % en 2026 et 2027, 13,84 % en 2028, 27,68 % en
  2029, liquidée sur la 1329-DEF (cadre J1 : CVAE due, cadre I1, fois le
  taux) et payée avec chaque acompte. Le taux vient de `cvaeChamberTax` de
  `@kledg/law`. De 2015 à 2019 le taux était calculé chaque année : aucun
  texte ne le donne, Kledg le dit. Affichée à part, avec le total
  de la déclaration ; nulle quand la case M0 / J0 est cochée. Elle ne
  s'applique pas à la contribution complémentaire de 2025 et n'entre pas
  dans le plafonnement.
- **Acomptes 1329-AC** des 15 juin et 15 septembre quand la CVAE de l'année
  précédente dépasse 1 500 € : chacun 50 % de la CVAE calculée aux taux de
  l'année sur la dernière valeur ajoutée déclarée, après le dégrèvement
  (CGI, art. 1679 septies), moins les cases G et H du relevé, plus la taxe
  additionnelle. La « dernière déclaration de résultat » est celle exigée le
  jour du paiement (CGI, art. 1679 septies, 1er alinéa) : Kledg compare la
  date limite de la déclaration des exercices clos dans l'année
  (`corporateTaxReturnDue`) aux dates des relevés (`cvaeInstalmentRules`),
  sinon il prend les exercices clos l'année précédente
  (`cvaeInstalmentReferences`). Un exercice clos le 31 janvier, déclaré au
  plus tard le 30 avril, sert donc dès le relevé de juin ; un exercice clos
  le 31 mars, déclaré au plus tard le 30 juin, sert au relevé de septembre.
- **Ajustement du premier acompte** (cases I, J, K et L du relevé de
  septembre, `cvaeInstalment1329Ac`) : quand une déclaration plus récente
  est exigée entre les deux relevés, le second acompte est calculé sur elle
  (case I) et régularise le premier : case J, complément quand I dépasse le
  premier acompte versé ; case K, excédent dans le cas inverse ; L = I + J -
  K, jamais négatif (notice du 1329-AC-SD). Sans déclaration nouvelle, le
  relevé de septembre reprend celui de juin. Pour une année dont
  `@kledg/law` ne tient pas le relevé, Kledg compose le même calcul
  (`firstInstalmentAdjustment`, LAW-MISSING). Exemple (tests) : 2026,
  premier acompte de 14 000 € sur 10 millions de valeur ajoutée, déclaration
  de 20 millions exigée avant septembre : I = 28 000 €, J = 14 000 €, L =
  42 000 €, plus 3 877 € de taxe additionnelle.
- **Dispense de 750 €** : « Vous êtes dispensé du paiement de l'acompte si
  celui-ci est inférieur ou égal à 750 € » est écrit sur les relevés
  1329-AC-SD 2025 et 2026 (ligne 19), dans aucun article (l'article 1679
  septies ne la contient pas). Kledg la lit sur le relevé de l'année
  (`cvaeInstalment1329Ac` de `@kledg/law`, millésimes 2025 et 2026) ; pour
  une autre année, un relevé de 750 € ou moins est signalé « à vérifier
  sur le relevé de l'année » (`dispenseNotChecked`), sans dispense.
- **Acompte unique de contribution complémentaire de 2025** (loi
  n° 2025-127, art. 62, V, F) : au plus tard le 15 septembre 2025, 100 % de
  la contribution, « calculé d'après la cotisation sur la valeur ajoutée
  retenue pour le paiement du second acompte » : case O du relevé
  1329-AC-SD 2025 de septembre (L x 2 x 47,4 %, `cvaeInstalment1329Ac`).
  Il se reporte case L2 de la 1329-DEF, dont la case L1 (I1 x 47,4 %) donne
  la contribution.
- **Acomptes versés** (cases I2, J2 et L2 de la 1329-DEF,
  `cvaeLiquidation1329Def`) : les paiements de l'année lus dans les
  comptes, débits de 63511 ou de 447 des écritures validées du 1er juin au
  31 janvier suivant, réglées par un compte financier (classe 5), dont le
  libellé nomme la CVAE ou le relevé 1329-AC et non la liquidation (la CFE
  partage le compte 63511) ; à défaut, les montants notés payés sur les
  échéances des acomptes (`cvaeInstalmentsPaidOf`). Un relevé se paie en
  entier : le total se répartit entre CVAE, taxe additionnelle et
  contribution complémentaire dans la proportion des relevés de l'année
  (`splitCvaeInstalmentsPaid`), tout sur la CVAE sans relevé calculé.
  Solde avec la **1329-DEF**, et déclaration **1330-CVAE**, le deuxième jour
  ouvré qui suit le 1er mai de l'année suivante.
- **Liquidation** (cases I3, J3, L3, I4, J4, L4, M, N, O, lignes 27 et 28 de
  la 1329-DEF) : chaque impôt dû moins ses acomptes versés ; le solde se
  paie avec la déclaration (ligne 27), l'excédent est restitué dans les
  soixante jours, déduction faite des autres impôts directs dus (ligne 28 ;
  CGI, art. 1679 septies). `cvaeLiquidation1329Def` les donne pour 2024 et
  2025 ; pour les autres années `cvaeSettlement` donne la CVAE due (I1)
  et la contribution complémentaire (L1) au centime : Kledg les arrondit à
  l'euro, prend la taxe additionnelle sur la case I1 arrondie (J1, comme la
  1329-DEF de `@kledg/law`), puis soustrait et additionne les cases telles
  qu'imprimées. Page, exports (lignes avec leur lettre de case et le libellé
  du formulaire, de `cvae1329DefBoxes` et `cvae1329AcBoxes`) et
  `get_local_taxes` (`settlement`) les montrent.
- **Écritures** (`prepare-cvae-entry.service.ts`, bouton de la page et outil
  MCP `prepare_cvae_entry`, droit `entries:create`) : en brouillon, jamais
  validées. Chaque relevé : 63511 (CVAE, et en 2025 la case O de septembre)
  et 63513 (taxe additionnelle, LAW-MISSING : le plan de comptes ne lui
  donne pas de compte) au débit, 512 au crédit, journal BQ, à la date de
  paiement notée sur l'échéance, sinon à la date limite ; rien pour un
  relevé dispensé. Liquidation : le solde par la banque, ou l'excédent à
  restituer en 447 au débit contre 63511 et 63513 (journal OD). Références
  `CVAE-2026-AC1`, `CVAE-2026-AC2`, `CVAE-2026-DEF` ; un brouillon identique
  est gardé, un brouillon périmé remplacé, une écriture validée jamais
  touchée. Les paiements passés en 63513 comptent dans les acomptes versés.

Exemples chiffrés (tests) : 2026, chiffre d'affaires 2 700 000 €, valeur
ajoutée 1 000 000 € : 800 € ; 1 800 000 € et 1 500 000 € : valeur ajoutée
plafonnée à 1 440 000 €, taux 0,05 %, 720 € moins 188 € = 532 € ; 2028,
1 300 000 € et 940 000 € : 188 € moins 125 € = 63 €, non due ; 60 millions
d'euros et 10 millions de valeur ajoutée : 19 000 € plus 9 006 € de
contribution complémentaire en 2025, 28 000 € en 2026, 9 000 € en 2029, rien
en 2030 ; taxe additionnelle sur ces montants : 2 630 € en 2025 (total de la
1329-DEF : 30 636 €), 2 584 € en 2026, 2 491 € en 2029 ; acomptes 2026 sur
28 000 € : 14 000 € plus 1 292 € chacun ; acompte de 687 € plus 63 € :
750 €, dispensé de paiement.

Le calendrier déduit les échéances de la comptabilité quand elle les tranche
(`cvae-deadline-facts.service.ts`, `CompanyContext.cvaeFacts`) : chiffre
d'affaires des exercices clos dans l'année au-dessus du seuil de la 1330
(`cvaeLiability`), CVAE due après le taux nul (`cvaeRate`, `computeCvae`)
pour la 1329-DEF, CVAE de l'année précédente au-dessus du seuil des acomptes
(`cvaeInstalments`). Une année en cours tranche un « oui » (seuil déjà
dépassé), jamais un « non ». Ce que la comptabilité ne tranche pas suit les
paramètres « Déclaration de valeur ajoutée (1330-CVAE) », « Liquidation de
la CVAE (1329-DEF) », « Acomptes de CVAE ». La 1330 reste au paramètre
au-dessus du seuil : un établissement unique sans salarié hors de
l'entreprise remplit le cadre CVAE de la liasse à la place (BOI-CVAE-DECLA-10,
§ 20) ; elle disparaît sous le seuil. La page signale encore une
déclaration que le calendrier ne montre pas.

Non couverts : le calcul des montants des cases G et H (saisis : aucune
fonction de `@kledg/law` 0.36.0 ne donne les exonérations de l'article 1586
nonies ni la proportion des exonérations de CFE des acomptes), l'échéance du 15 septembre
2025 de l'acompte de contribution complémentaire dans le calendrier, le taux
de la taxe additionnelle de 2015 à 2019, les frais de gestion, les régimes
particuliers de valeur ajoutée (établissements de crédit, holdings,
location ; la case D0 lève seulement le plafond), les groupes (chiffre
d'affaires consolidé), la répartition par établissement et l'effectif, la
mensualisation de la CFE.

## Plafonnement de la CET

CGI, art. 1647 B sexies : la CET (CFE et CVAE) au-delà du taux de l'année de
la valeur ajoutée ouvre droit à un dégrèvement de CFE, demandé avec le
formulaire 1327-CET-SD. La page en donne une **estimation** : CFE de l'avis
plus CVAE (sans la taxe additionnelle ni la contribution complémentaire)
moins le taux de la valeur ajoutée retenue, ramenée à une année pleine
(I de l'article), jamais plus que la CFE (`cetCap` de `@kledg/law`). Le
dégrèvement ne peut pas ramener la contribution sous la cotisation minimum
de l'article 1647 D (IV de l'article). Cette cotisation dépend de la base
minimum votée par la commune : l'utilisateur la saisit pour l'année
(« Cotisation minimum de la commune », colonne `cfeMinimum`), elle passe à
`cetCap` (`minimumCfeCents`) et borne le dégrèvement à la contribution moins
ce montant. Tant qu'elle n'est pas saisie, l'estimation l'ignore et la page,
les exports et l'outil MCP le disent (`floorIgnored`). La CVAE retenue est
celle d'après les cases G et H (II de l'article). Le montant de l'avis
saisi comprend les taxes additionnelles et les frais de gestion, que le
plafonnement ne couvre pas : c'est une estimation haute.
Exemple : valeur ajoutée 1 000 000 € en 2026, plafond 15 310 € ; CFE
20 000 € et CVAE 800 € : 5 490 € de dégrèvement possible ; 2 800 € avec une
cotisation minimum de 18 000 € (20 800 € moins 18 000 €).

Une domiciliation est imposée sur la seule base minimum, un local dont la
société dispose, même mis à disposition gratuitement, sur sa valeur
locative (`cfeBaseKindOf` de `establishments.ts`, CGI, art. 1647 D, II et
1467, `Cgi_1647_d.cotisationMinimumSansLocal`). L'année de référence du
chiffre d'affaires, N-2 ou la première année d'activité après une création,
vient de `cfeReferenceYear` de `cfe.ts` (CGI, art. 1467 A,
`Cgi_1467_a.periodeDeReference`).

## LAW-MISSING

Valeurs provisoires de `lib/local-taxes/law-missing.ts`, que `@kledg/law`
0.17.0 ne donne pas :

- rôle de la CFE mis en recouvrement le 31 octobre, d'où la date limite du
  15 décembre que `cfeRollPaymentDeadline` calcule (BOI-IF-CFE-40-10 § 110,
  CGI, art. 1731 B, 1°), et report d'une date de paiement tombant un
  samedi, un dimanche ou un jour férié (CGI, ann. IV, art. 199-0) ;
- réduction de moitié appliquée au plancher de la base minimum l'année qui
  suit la création (CGI, art. 1478, II) ;
- borne du contrôle : une CFE ne dépasse pas sa base (taux plafonnés, CGI,
  art. 1636 B septies) ;
- local pris dans une nouvelle commune : 1447-C ; pris ou quitté à côté
  d'un autre : 1447-M (CGI, art. 1477 ; BOI-IF-CFE-30) ;
- liste des cases des formulaires 1447-C-SD et 1447-M-SD (notices).

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/local-taxes?year=` | `reports:read` | CFE, CVAE, plafonnement, échéances et leur statut d'une année (l'année en cours par défaut) |
| `PUT /api/companies/[id]/local-taxes { year, cfe?: { totalCents, acompteCents?, baseCents?, noticeOn?, note? } \| null, cvaeAdjustments?, cfeMinimumCents?, cvaeBoxes?: { additionalTaxExempt?, noValueAddedCap?, exemptionsCents?, reductionCents?, acompteExemptionsCents?, acompteReductionCents? } }` | `entries:create` | Avis de CFE, cotisation minimum de la commune (`null` la retire), ajustements de la valeur ajoutée, cases des formulaires de CVAE (D0, G, H, M0 / J0 ; `null` ou 0 retire un montant) ; seules les parties et les clés envoyées changent |
| `POST /api/companies/[id]/local-taxes/entries { year, kind: acompte \| solde, counterpart?: bank \| payable }` | `entries:create` | Brouillon de CFE (201 créé ou remplacé, 200 inchangé, validé ou rien) |
| `GET /api/companies/[id]/local-taxes/export?year=&format=pdf\|csv` | `reports:export` | Le document de travail |
| `GET /api/companies/[id]/local-taxes/cfe-declaration?year=&form=C\|M` | `reports:export` | Fiche de préparation de la 1447-C-SD ou de la 1447-M-SD de l'année, en PDF |

Outils MCP ([mcp.md](mcp.md)) : `get_local_taxes` (lecture), `save_local_taxes`
(mêmes champs que la route, montants en euros : `cfeMinimum`, `cvaeBoxes`
avec `exemptions`, `reduction`, `acompteExemptions`, `acompteReduction`), et pour le suivi
`list_declarations_status` et `mark_declaration` ([échéances](echeances.md)) ;
la fiche de déclaration de CFE par `export_report` (`cfe_declaration`, avec
`year` et `form`).

## Stockage

Table `local_taxes` (migration
`20261105090000_local_taxes_and_declaration_statuses`) : une ligne par
société et année (`companyId`, `year` unique). Contraintes de la base :
années de 2010 à 2100, montants jamais négatifs, acompte jamais supérieur au
total, détails de l'avis seulement avec son montant, ajustements en liste
JSON. La migration `20270122000007_local_and_other_taxes`
ajoute `cfeMinimum`, `cvaeAdditionalTaxExempt`, `cvaeNoValueAddedCap`,
`cvaeExemptions`, `cvaeReduction`, `cvaeAcompteExemptions` et
`cvaeAcompteReduction` (montants jamais négatifs). Une ligne sans avis, sans
ajustement, sans cotisation minimum et sans case est supprimée. Table d'une société : les quatre politiques `kledg_rls_*` sur
`companyId` ([rls.md](rls.md)).

## Tests

- `lib/local-taxes/__tests__/local-taxes.test.ts` : exemples chiffrés de
  chaque règle (acompte de CFE au-dessus et au-dessous de 3 000 €, société
  nouvelle, 1447-C-SD et 1447-M-SD, cotisation minimum, taux de CVAE par
  année et par tranche avec l'exemple du BOFiP, seuils de 152 500 € et
  500 000 €, plafond de valeur ajoutée, dégrèvement, franchise de 63 €,
  contribution complémentaire de 2025, années supprimées et non couvertes,
  acomptes de CVAE, échéances arrêtées en 2030, valeur ajoutée depuis les
  comptes, plafonnement).
- `lib/local-taxes/__tests__/local-taxes-law.test.ts` : comparaison avec les
  règles Catala de `@kledg/law` (tranches et limites de la base minimum,
  chaque case de la 1329-DEF 2025 et de la 1329-AC 2026 sur une grille de
  chiffres d'affaires et de valeurs ajoutées, taxe additionnelle par année,
  euros entiers, dispense de 750 € en 2026 seulement, années 2014 à 2023,
  cotisation minimum d'avant 2024, cases D0, G, H et M0 / J0 comparées aux
  deux formulaires, acompte unique de 2025, valeur ajoutée négative, année
  pleine, plancher du plafonnement, versions citées).
- `lib/local-taxes/__tests__/local-taxes-export.test.ts` : lignes des
  relevés 1329-AC dans le CSV et texte du PDF relu (acompte, taxe
  additionnelle, total, dispense, acompte unique de 2025, exonération).
- `lib/local-taxes/__tests__/local-taxes.db.test.ts` (PostgreSQL, aussi avec
  `KLEDG_RLS=enforce`) : CVAE depuis les écritures et ajustements, avis de
  CFE, acompte depuis l'année précédente, brouillons idempotents datés depuis
  le suivi, société nouvelle, 2030 et 2023, cotisation minimum de la commune
  et plancher du plafonnement, cases des formulaires de CVAE, routes pour
  chaque rôle, exports (lignes du CSV, texte du PDF), contraintes de la base.
- `components/features/local-taxes/__tests__/local-taxes-page.test.tsx` :
  la page, dont la saisie de la cotisation minimum et des cases.
- `lib/mcp/__tests__/local-tax-tools.test.ts`, la matrice des autorisations
  et l'isolation des sociétés (`lib/rls/__tests__`).

## Sources

- [CGI, art. 1447](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053544997), [art. 1467](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048835773), [art. 1477](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000030752139), [art. 1478](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053544711), [art. 1647 D](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373077), [art. 1647 B sexies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048860555), [art. 1679 quinquies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033812199), [art. 1731 B](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000023376534), [annexe IV, art. 199-0](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006301997)
- [CGI, art. 1586 ter à 1586 nonies](https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006069577/LEGISCTA000021576521/) (CVAE), [art. 1586 quater](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048860944), [art. 1586 sexies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000043048297), [art. 1586 octies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042909509), [art. 1586 quinquies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000023380915), [art. 1586 septies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048846991), [art. 1679 septies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042908204), [art. 1600, III](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053562172) (taxe additionnelle)
- [Loi n° 2025-127 du 14 février 2025 de finances pour 2025, art. 62](https://www.legifrance.gouv.fr/jorf/article_jo/JORFARTI000051168728)
- [BOI-CVAE-LIQ-10](https://bofip.impots.gouv.fr/bofip/839-PGP.html/identifiant=BOI-CVAE-LIQ-10-20251119), [BOI-CVAE-DECLA-10](https://bofip.impots.gouv.fr/bofip/1091-PGP.html/identifiant=BOI-CVAE-DECLA-10-20240424), [BOI-IF-CFE-30](https://bofip.impots.gouv.fr/bofip/3957-PGP.html/identifiant=BOI-IF-CFE-30-20211201), [BOI-IF-AUT-10](https://bofip.impots.gouv.fr/bofip/1900-PGP.html/identifiant=BOI-IF-AUT-10-20260715), [BOI-IF-CFE-40-10](https://bofip.impots.gouv.fr/bofip/291-PGP.html/identifiant=BOI-IF-CFE-40-10-20240925), [BOI-IF-CFE-20-20-40-10](https://bofip.impots.gouv.fr/bofip/9617-PGP.html/identifiant=BOI-IF-CFE-20-20-40-10-20230628), [BOI-IF-CFE-40-30-20-30](https://bofip.impots.gouv.fr/bofip/2594-PGP.html/identifiant=BOI-IF-CFE-40-30-20-30-20260429)
- Formulaires [1447-C-SD](https://www.impots.gouv.fr/formulaire/1447-c-sd/declaration-initiale-de-cotisation-fonciere-des-entreprises), [1330-CVAE-SD 2026](https://www.impots.gouv.fr/sites/default/files/formulaires/1330-cvae-sd/2026/1330-cvae-sd_5410.pdf), [1329-AC-SD 2026](https://www.impots.gouv.fr/sites/default/files/formulaires/1329-ac-sd/2026/1329-ac-sd_5492.pdf), [1329-DEF de la CVAE 2025](https://www.impots.gouv.fr/sites/default/files/formulaires/1329-def/2026/1329-def_5225.pdf), 1447-M-SD, 1327-CET-SD ; [impots.gouv.fr, CET, CFE et CVAE](https://www.impots.gouv.fr/professionnel/cet-cfe-et-cvae)
- PCG, liste des comptes (63511, 447, 512) et art. 1031-3 (validation des écritures)
