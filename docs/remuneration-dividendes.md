# Rémunération et dividendes

Le guide d'utilisation (à quoi sert le simulateur, étapes, règles expliquées) est sur le site : [Rémunération ou dividendes : la simulation](https://www.kledg.com/fr/docs/pilotage/remuneration-ou-dividendes). Cette page décrit le fonctionnement technique : code, API, règles de calcul, droits et limites d'implémentation.

Le simulateur compare, pour le dirigeant associé d'une société à l'impôt sur
les sociétés, ce qu'il garde du résultat de l'exercice selon qu'il se le verse
en **rémunération**, en **dividendes** ou en **mélange des deux**, et cherche
la répartition qui lui laisse le plus. C'est une **simulation indicative,
jamais un conseil** : les cotisations sont approchées, la situation du foyer
est simplifiée, et le choix se fait avec l'expert-comptable. Chaque écran,
export et réponse de l'outil MCP le rappelle.

Page : États, Rémunération et dividendes (`/<société>/remuneration`, mode
expert). Carte « Combien puis-je me verser ? » sur l'accueil du mode simple.
Code : `lib/remuneration`.

Règles vérifiées le 5 octobre 2026 sur la loi de finances pour 2026 (loi
n° 2026-103 du 19 février 2026) et la loi de financement de la sécurité
sociale pour 2026 (loi n° 2025-1403 du 30 décembre 2025). Chaque scénario
enregistré garde l'année des règles qui l'ont calculé (`rulesYear`).

## Ce que Kledg lit dans les comptes

| Donnée | D'où elle vient |
| --- | --- |
| Résultat avant rémunération du dirigeant et avant impôt | Compte de résultat de l'exercice (écritures validées, écriture de clôture exclue), comptes 69 réintégrés, plus la rémunération du dirigeant déjà comptabilisée en 644 et 646. Trois bases au choix : l'exercice à ce jour, l'exercice projeté sur l'année (au prorata des jours écoulés), le dernier exercice clos. Par défaut : l'exercice lui-même s'il est terminé, sinon le dernier exercice clos, sinon la projection |
| Statut du dirigeant | Forme juridique : président de SAS, SASU, SA, SELAS assimilé salarié (CSS, art. L311-3) ; gérant de SARL, EURL, SELARL non salarié s'il détient plus de la moitié du capital (avec son conjoint, ses enfants mineurs et les cogérants), assimilé salarié sinon. Les autres formes ne sont pas couvertes |
| Taux réduit de 15 % et son plafond | La feuille d'impôt sur les sociétés de l'exercice ([impôt sur les sociétés](impot-societes.md)) : réponse « oui » aux conditions, plafond de 42 500 € proratisé. Une condition sans réponse simule à 25 % |
| Capital, réserve légale, pertes antérieures | Soldes des comptes 101, 1061 et 119 de l'exercice (comme l'[affectation du résultat](approbation-des-comptes.md)) ; à défaut de 101, le capital des informations de la société |
| Part du capital du dirigeant | L'associé personne physique qui détient le plus de parts ; 100 % s'il n'y en a pas |
| Comptes courants | Solde créditeur des comptes 455, tous associés, en aide pour le seuil des 10 % d'un non salarié |
| Dividendes proposés | L'affectation proposée dans l'approbation des comptes de l'exercice |

Hypothèses saisies (`RemunerationInputsSchema`) : la situation du foyer
(situation de famille, enfants à charge, enfants en résidence alternée,
parent vivant seul, autres revenus imposables ; les parts en découlent par
`familyQuotientParts` de `@kledg/law`, CGI, art. 194 ; un scénario enregistré
avec des parts seulement est relu comme un couple à partir de deux parts, et
la page le dit), l'imposition des dividendes (prélèvement
forfaitaire, barème, ou le plus favorable), la part du bénéfice distribuable
versée, la part du mixte ; pour un non salarié les primes d'émission, le
compte courant moyen, la part du capital du conjoint, du partenaire de PACS
et des enfants mineurs et la contribution à la formation (commerçant, avec
conjoint collaborateur, artisan) ; pour un assimilé salarié l'effectif de la
société et ceux des cinq années précédentes, le taux d'accidents du travail notifié, le taux local du
versement mobilité et les mois de rémunération sur l'exercice (par défaut ceux
de l'exercice, douze pour un exercice d'un an) ; pour les hauts revenus, les
autres montants du revenu fiscal de référence, le nombre de personnes à
charge (les enfants sinon) et les revenus fiscaux de référence
des deux années précédentes (lissage). Elles surchargent les chiffres des comptes sans rien
enregistrer. Une rémunération du dirigeant comptabilisée en 641 et 645 avec
celle des salariés n'est pas reconnue : elle s'ajoute au résultat à la main.

## Le calcul d'un scénario

Pour un budget R (le résultat avant rémunération et avant impôt) et une part
C de ce budget consacrée à la rémunération (rémunération et cotisations) :

1. **Rémunération** : les cotisations de l'assimilé salarié ou du non salarié
   (plus bas) ; la société dépense C.
2. **Impôt sur les sociétés** sur R moins C : 15 % jusqu'au plafond si la
   société y a droit, 25 % au-delà (CGI, art. 219, I ; fonctions de
   `lib/corporate-tax/rules.ts`). Pas de contribution sociale de 3,3 %
   (réservée aux sociétés dont l'impôt dépasse 763 000 €).
3. **Réserve légale** : un vingtième du bénéfice après impôt diminué des
   pertes antérieures, jusqu'au dixième du capital (C. com., art. L232-10),
   pour les SARL et sociétés par actions, avec la fonction de l'affectation
   du résultat (`legalReserveFor`).
4. **Dividendes** : le bénéfice distribuable de l'exercice, bénéfice après
   impôt moins les pertes antérieures et la réserve (L232-11, sans le report à
   nouveau des exercices précédents), multiplié par la part distribuée ; le
   dirigeant reçoit sa part du capital.
5. **Prélèvements sur les dividendes** : prélèvements sociaux de 18,6 %, ou,
   pour un non salarié, cotisations sociales sur la part au-delà du seuil de
   10 % (plus bas).
6. **Impôt sur le revenu** du foyer avec et sans cette rémunération et ces
   dividendes ; la différence est celle du dirigeant.
7. **Net pour le dirigeant** : rémunération nette, plus dividendes reçus,
   moins les prélèvements sur les dividendes et l'impôt sur le revenu.

Les quatre scénarios : tout en rémunération (C = R), tout en dividendes
(C = 0), mixte (C = la part du curseur) et l'**optimum** : Kledg parcourt C
de 0 à R sur une grille de cent pas, puis des grilles plus fines autour du
meilleur point jusqu'à l'euro ; à revenu égal, le coût le plus bas l'emporte
(plus d'argent reste dans la société). L'optimum ne regarde que le revenu du
dirigeant : les dividendes des autres associés sortent aussi de la société,
la page le rappelle.

Chaque scénario donne : coût de la rémunération pour la société, bénéfice et
impôt sur les sociétés, réserve légale, dividendes distribués, reste dans la
société, rémunération brute, cotisations de la société et du dirigeant,
rémunération nette, dividendes reçus, prélèvements sociaux ou cotisations
sur dividendes, impôt sur le revenu, net, total des impôts et cotisations.
La courbe montre le net pour chaque part de 0 à 100 % en rémunération.

## Dividendes

| Règle | Valeur 2026 | Source |
| --- | --- | --- |
| Prélèvement forfaitaire unique, part impôt sur le revenu | 12,8 % | CGI, art. 200 A, 1, A |
| Prélèvements sociaux sur les dividendes versés depuis le 1er janvier 2026 | 18,6 % : CSG 10,6 % (au lieu de 9,2 %), CRDS 0,5 %, prélèvement de solidarité 7,5 % ; d'où un PFU de 31,4 % | CSS, art. L136-8, I, 2° modifié par la LFSS 2026, art. 12 |
| Option pour le barème | Globale et annuelle, pour tous les revenus du foyer entrant dans le champ du PFU | CGI, art. 200 A, 2 |
| Abattement au barème | 40 % | CGI, art. 158, 3, 2° |
| CSG déductible au barème | 6,8 % des dividendes soumis aux prélèvements sociaux, déduite du revenu de l'année de paiement ; la hausse de 1,4 point n'est pas déductible | CGI, art. 154 quinquies, II |
| Non salarié : dividendes soumis aux cotisations | La part des dividendes du gérant, de son conjoint ou partenaire de PACS et de ses enfants mineurs qui dépasse 10 % du capital et des primes d'émission qu'ils détiennent et du solde moyen de leurs comptes courants : cotisations des indépendants, dues par le gérant, au lieu des prélèvements sociaux ; elle reste un dividende pour l'impôt sur le revenu. Saisissez la part du capital du conjoint et des enfants : leur capital et leurs dividendes entrent dans le calcul du seuil. Leurs dividendes (leur part de la distribution simulée) sont ajoutés au revenu du foyer, à son impôt et à son net ; leurs prélèvements sociaux portent sur leur part sous le seuil | CSS, art. L136-3, II, 2° (depuis le 28 décembre 2023 ; avant, art. L131-6) |

« Le plus favorable » calcule chaque scénario avec les deux impositions et
garde la plus basse ; le tableau indique laquelle, et l'autre montant.

## Cotisations

Plafond annuel de la sécurité sociale 2026 : **48 060 €** (arrêté du
22 décembre 2025). T1 : jusqu'à un plafond ; T2 : d'un à huit plafonds.

Kledg applique le plafond et le SMIC de l'année civile où l'exercice se
termine, lus dans `@kledg/law` (`socialSecurityCeiling`, `minimumWage`) :
43 992 € en 2023, 46 368 € en 2024, 47 100 € en 2025, 48 060 € en 2026,
48 900 € en 2027 (CSS, art. D242-17 et arrêtés annuels). Une année que la
bibliothèque ne tient pas est refusée avec un message, sans valeur de
remplacement ; un plafond reporté faute d'arrêté de l'année est signalé.
Les seuils d'effectif, les taux du FNAL, de la formation, du forfait social
et de l'Agirc-Arrco sont ceux de l'année ; les autres taux restent ceux de
2026.

Assimilé salarié : le plafond est celui des mois de rémunération de
l'exercice (`payMonths`, de 1 à 24 ; par défaut les mois de l'exercice) :
valeur mensuelle (le plafond annuel sur douze) fois ces mois, et les
multiples (4 et 8 plafonds) suivent. La paie est plafonnée chaque mois à la
valeur mensuelle, réduite pour une période non couverte (CSS, art. R242-2,
I), puis régularisée chaque mois sur le cumul depuis le 1er janvier (II) :
pour une paie répartie sur ces mois, l'assiette plafonnée de l'année est
la paie dans la limite de la somme des plafonds de ces mois, ce que le
simulateur calcule. Reste approché : un mois entamé (le texte compte en jours),
une paie concentrée sur quelques mois d'un exercice à cheval sur deux années
civiles (chaque année est régularisée à part) et un exercice sur deux années
dont les plafonds diffèrent (la valeur de l'année de clôture sert pour tous
les mois). Les cotisations d'un non salarié gardent le plafond annuel.

### Assimilé salarié (approximation)

Cadre, aux taux pleins (un mandataire sans contrat de travail ne bénéficie
pas de la réduction générale), sans assurance chômage ni AGS (il n'y est pas
assujetti) :

| Cotisation | Société | Dirigeant | Base |
| --- | --- | --- | --- |
| Maladie | 13 % | | Totalité |
| Vieillesse plafonnée | 8,55 % | 6,90 % | T1 |
| Vieillesse déplafonnée | 2,11 % | 0,40 % | Totalité |
| Allocations familiales | 5,25 % | | Totalité |
| Contribution solidarité autonomie | 0,30 % | | Totalité |
| FNAL (CCH, art. L813-5) | 0,10 % sous 50 salariés ; 0,50 % à partir de 50 | | T1 sous 50 salariés ; totalité à partir de 50 |
| Accidents du travail | Le taux notifié à la société, à saisir. Aucun texte ne fixe un taux commun : sans saisie, Kledg retient 0,75 % (`PRODUCT_DEFAULTS`), un choix de produit et non une valeur légale, et la page le dit | | Totalité |
| Agirc-Arrco | 4,72 % T1, 12,95 % T2 | 3,15 % T1, 8,64 % T2 | |
| Contribution d'équilibre général | 1,29 % T1, 1,62 % T2 | 0,86 % T1, 1,08 % T2 | |
| Contribution d'équilibre technique | 0,21 % | 0,14 % | Totalité jusqu'à 8 plafonds, au-delà d'un plafond |
| APEC | 0,036 % | 0,024 % | Jusqu'à 4 plafonds |
| Prévoyance des cadres | 1,50 % | | T1 |
| Formation professionnelle (Code du travail, art. L6331-1 et L6331-3), taxe d'apprentissage | 0,55 % sous 11 salariés, 1 % à partir de 11 ; 0,68 % | | Totalité |
| Forfait social sur la prévoyance (CSS, art. L137-15 et L137-16), à partir de 11 salariés | 8 % | | Contribution patronale de prévoyance |
| Versement mobilité (CGCT, art. L2333-64), à partir de 11 salariés | Le taux local, à saisir | | Totalité |
| CSG déductible, CSG non déductible et CRDS (CSS, art. L136-2, I) | | 6,8 %, 2,9 % | 98,25 % du brut jusqu'à 4 plafonds, plus la contribution patronale de prévoyance sans abattement |

Les taux du FNAL, de la formation, du forfait social et de l'Agirc-Arrco
(Agirc-Arrco, CEG, CET, APEC) viennent de `@kledg/law` pour l'année
(`fnalContribution`, `trainingContribution`, `forfaitSocial`,
`complementaryPensionRates`), les seuils d'effectif de `employerThresholds` :
un seuil ne s'applique qu'atteint cinq années civiles consécutives (CSS,
art. L130-1, II). Sans effectifs des années précédentes, Kledg suppose le
même effectif ces cinq années et le dit ; sans effectif saisi, aucun
salarié. `generalReductionSplit` ne sert pas : un mandataire sans contrat de
travail n'a pas de réduction générale.

La société dépense le brut et ses cotisations ; Kledg cherche le plus grand
brut dont le coût tient dans le budget. Le revenu imposable est le net plus la
CSG non déductible et la CRDS. Vers un plafond, la société paie environ 39 %
du brut en plus et le dirigeant environ 21 % du brut : un coût d'environ
175 % du net. Sources : taux de cotisations du secteur privé de l'URSSAF,
Agirc-Arrco 2026, BOSS (assiette de la CSG).

### Non salarié (approximation)

Assiette unique de la réforme des indépendants (LFSS 2024, art. 18 ; décret
n° 2024-688 du 5 juillet 2024), appliquée aux revenus depuis 2025 : le revenu
avant cotisations, ici tout ce que la société dépense pour le gérant
(rémunération et cotisations qu'elle paie pour lui), moins un abattement de
26 % (au moins 1,76 % et au plus 130 % du plafond). Une seule base pour
toutes les cotisations et la CSG-CRDS. Chaque cotisation vient de `@kledg/law`
(`selfEmployedCsgBase`, `selfEmployedContributionBase`,
`selfEmployedHealthContribution`, `selfEmployedDailyAllowanceContribution`,
`selfEmployedBasicPension`, `selfEmployedSupplementaryPension`,
`selfEmployedDisabilityDeath`, `selfEmployedFamilyAllowance`, `csgRate`,
`crdsContribution`, `deductibleCsg`, `selfEmployedTrainingContribution`) au
1er janvier de l'année ; pour une année antérieure à 2025, le simulateur
applique les règles de 2025 sur le plafond de l'année, et la page le dit :

| Cotisation | Taux |
| --- | --- |
| Maladie-maternité (CSS, art. D621-1) | 8,5 % jusqu'à 3 plafonds et 6,5 % au-delà ; réduit sous 3 plafonds : 0 % sous 20 % du plafond, puis 1,5 % à 40 %, 4 % à 60 %, 6,5 % à 110 %, 7,7 % à 200 %, 8,5 % à 300 %, en ligne droite entre ces points, appliqué à toute l'assiette |
| Indemnités journalières | 0,5 % jusqu'à 5 plafonds, assiette minimale de 40 % du plafond |
| Retraite de base (CSS, art. D633-2 et D633-3) | 17,15 % jusqu'à un plafond et 0,72 % sur toute l'assiette, assiette minimale de 450 fois le SMIC horaire du 1er janvier (5 409 € en 2026 ; 11,5 % du plafond jusqu'en 2023) |
| Retraite complémentaire | 8,1 % jusqu'à un plafond, 9,1 % d'un à quatre plafonds |
| Invalidité-décès | 1,3 % jusqu'à un plafond, assiette minimale de 11,5 % du plafond |
| Allocations familiales | 0 % jusqu'à 110 % du plafond, puis jusqu'à 3,1 % à 140 %, appliqué à toute l'assiette |
| CSG-CRDS | 9,7 %, dont 6,8 % déductible |
| Formation professionnelle (Code du travail, art. L6331-48) | 0,25 % du plafond ; 0,34 % avec un conjoint collaborateur ; 0,29 % pour un artisan (à choisir) |

La rémunération nette est le budget moins les cotisations ; sous les
cotisations minimales, elle est négative (le gérant les doit même sans
rémunération). Le revenu imposable (CGI, art. 62) est la rémunération plus la
CSG non déductible et la CRDS. Les cotisations sur la part des dividendes
au-delà du seuil sont la différence entre les cotisations avec et sans cette
part. Kledg simule l'année régularisée, pas les acomptes provisionnels.
Sources : CSS, livre VI ; décret n° 2024-688 ; page de la réforme sur
urssaf.fr.

## Impôt sur le revenu

L'impôt est lu dans `@kledg/law` (`incomeTaxByScale`, `familyQuotientParts`,
`flatRateExpenseDeduction`, `directTaxRounding`, `highIncomeContribution`),
dans les versions en vigueur à la fin de l'année qui suit celle des revenus.
Le barème des revenus de 2026 viendra avec la loi de finances pour 2027 :
Kledg utilise le dernier voté, celui des revenus de 2025 (LFI 2026, art. 4,
indexé de 0,9 %), et la page le dit. La contribution différentielle (CGI,
art. 224) reste calculée par Kledg : la bibliothèque n'en tient pas la
règle.

| Tranche par part | Taux |
| --- | --- |
| Jusqu'à 11 600 € | 0 % |
| De 11 600 € à 29 579 € | 11 % |
| De 29 579 € à 84 577 € | 30 % |
| De 84 577 € à 181 917 € | 41 % |
| Au-delà de 181 917 € | 45 % |

- Quotient familial (CGI, art. 194 et 197, I, 2) : les parts viennent de
  la situation de famille et des enfants ; l'avantage de chaque demi-part
  au-delà d'une part (personne seule) ou de deux (couple marié ou pacsé,
  imposé en commun) est plafonné à 1 807 €. Le plafond particulier d'un parent isolé n'est pas simulé.
- Décote (CGI, art. 197, I, 4) : 897 € (1 483 € pour un couple) moins
  45,25 % de l'impôt.
- Déduction de 10 % pour frais professionnels sur les salaires et la
  rémunération d'un gérant majoritaire (CGI, art. 83, 3° et 62), entre 509 €
  et 14 555 € (BOI-BAREME-000035).
- Le revenu est arrondi à l'euro le plus proche avant le barème, 0,50 €
  comptant pour 1 (CGI, art. 1657, 1).
- Contribution exceptionnelle sur les hauts revenus (CGI, art. 223 sexies) :
  3 % du revenu fiscal de référence entre 250 000 € et 500 000 € et 4 %
  au-delà pour une personne seule ; entre 500 000 € et 1 000 000 € et au-delà
  pour un couple marié ou pacsé (imposition commune). Le revenu fiscal
  de référence est celui de l'article 1417, IV, 1° du CGI pour ce que le
  simulateur connaît : le revenu net imposable du foyer (arrondi à l'euro),
  plus les dividendes au PFU, plus l'abattement de 40 % au barème (a bis),
  plus les autres montants saisis (a à e : versements PER déduits, revenus
  exonérés, revenus soumis à un prélèvement libératoire...). Kledg ajoute à
  l'impôt la différence avec et sans ces revenus. Le lissage d'un revenu
  exceptionnel (II, 1) s'applique quand les revenus fiscaux de référence des
  deux années précédentes sont saisis : revenu au moins égal à une fois et
  demie leur moyenne, chacun au plus 250 000 € (500 000 € pour un couple),
  foyer imposable ces deux années ; le barème porte alors sur la moyenne plus
  la moitié de l'excédent, et le montant est doublé (comparé à
  `highIncomeContribution` de `@kledg/law`).
- Contribution différentielle sur les hauts revenus (CGI, art. 224), à
  partir des revenus de 2025 (loi n° 2025-127, art. 10, IV, A, modifié par la
  LFI 2026 : jusqu'à l'année où le déficit public passe sous 3 % du PIB,
  BOI-IR-CDHR §10) : revenu de référence = revenu fiscal de référence moins
  l'abattement de 40 % (II, 1°) ; au-delà de 250 000 € (500 000 € pour un
  couple), 20 % de ce revenu (plafonnés à 82,5 % de la part au-delà du seuil
  jusqu'à 330 000 € ou 660 000 €, V), moins l'impôt sur le revenu (barème et
  12,8 %), la contribution exceptionnelle sans lissage et diminuée de sa part
  se rapportant à l'abattement (IV, B ; au prorata, BOI-IR-CDHR-10 §380),
  1 500 € par personne à charge et 12 500 € pour un couple. `@kledg/law` n'a
  pas de règle pour l'article 224 : le calcul est vérifié sur l'exemple du
  BOFiP (31 074 €). Non simulés : les revenus exceptionnels retenus pour le
  quart (II, neuvième alinéa), les réductions et crédits ajoutés à l'impôt
  (IV, A, 2°), les autres exclusions du II (2° à 7° : les montants saisis
  restent dans le revenu de référence), l'acompte de décembre.

## Impôt sur les sociétés

15 % jusqu'à 42 500 € de bénéfice (proratisé pour un exercice qui ne dure pas
douze mois), 25 % au-delà (CGI, art. 219, I) : inchangé par la LFI 2026.
Kledg reprend les fonctions du module de l'impôt sur les sociétés
(`lib/corporate-tax/rules.ts`), pas de seuils propres au simulateur.
Les déficits reportables ne sont pas imputés dans la simulation.

## Ce qui n'est pas simulé

- Changement de situation de famille (CGI, art. 223 sexies, II, 2 ; art.
  224, II), revenus exceptionnels de l'article 224 retenus pour le quart.
- Plafond de la sécurité sociale au jour près et régularisation d'une paie
  inégale d'un mois à l'autre ; plafond prorata d'un non salarié.
- Conjoint du gérant imposé à part (déclaration séparée) : ses dividendes
  sont comptés dans le foyer.
- Réductions et crédits d'impôt, pensions alimentaires, autres revenus de
  capitaux du foyer (l'option pour le barème vaut pour tous).
- Mutuelle, avantages en nature, frais professionnels réels, épargne
  salariale, retraite supplémentaire, exonérations de début d'activité (ACRE).
- Droits sociaux : un assimilé salarié sans rémunération ne valide pas de
  trimestres de retraite ; la page le rappelle.
- Report à nouveau des exercices antérieurs, réserves statutaires,
  acomptes sur dividendes, régime mère-fille d'une holding associée.


## Scénarios enregistrés et approbation des comptes

Un scénario garde un nom, ses hypothèses (`RemunerationInputsSchema`),
l'année des règles et ses chiffres (coût de la rémunération, dividendes, net)
pour l'exercice. Enregistrer un nom qui existe le remplace. « Proposer à
l'approbation » reporte ses dividendes dans l'affectation proposée de
l'[approbation des comptes](approbation-des-comptes.md) de l'exercice, par le
service de l'approbation : le reste de l'approbation ne change pas, les
associés votent, puis l'affectation du résultat comptabilise les dividendes
(457). Un scénario dont les hypothèses ne se lisent plus avec les règles
actuelles doit être simulé de nouveau avant d'être proposé.

Table `remuneration_scenarios` (migration
`20261109090000_remuneration_scenarios`) : une ligne par nom et exercice
(clé unique exercice, société, nom ; clé étrangère composite vers l'exercice
de la même société). Contraintes de la base : nom de 1 à 80 caractères,
coût et dividendes jamais négatifs, hypothèses en objet JSON. Sécurité au
niveau des lignes : table de société, politiques `kledg_rls_*` sur
`companyId` ([rls.md](rls.md)).

## Exports

PDF et CSV (séparateur « ; », virgule décimale, BOM UTF-8, cellules
protégées contre les formules), droit `reports:export`, limite `export` :
mêmes hypothèses, scénarios, lignes, remarques et sources que la page, avec
l'avertissement.

## Mode simple

L'accueil du mode simple affiche « Combien puis-je me verser ? » : avec le
bénéfice prévu avant rémunération, ce que le dirigeant garderait à
l'optimum, et comment (un salaire qui coûte tant à la société, puis tant de
dividendes), avec « Estimation indicative, pas un conseil » et un lien vers
le détail. Mêmes chiffres que la page experte (même route, même calcul).
Rien pour une société à l'impôt sur le revenu ou d'une forme non couverte
([mode simple](mode-simple.md)).

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/remuneration?fiscalYearId=&scenarioId=&basis=&inputs=` | `reports:read` | Les chiffres des comptes, les hypothèses (celles par défaut, d'un scénario, puis les changements en JSON), la simulation, les scénarios enregistrés, les dividendes proposés |
| `GET /api/companies/[id]/remuneration/export?...&format=pdf\|csv` | `reports:export` | La simulation en fichier |
| `PUT /api/companies/[id]/remuneration/scenarios { fiscalYearId, name, inputs, pick }` | `closing:execute` | Enregistre ou remplace un scénario |
| `DELETE /api/companies/[id]/remuneration/scenarios?scenarioId=` | `closing:execute` | Supprime un scénario |
| `POST /api/companies/[id]/remuneration/propose-dividends { scenarioId }` | `closing:execute` | Propose ses dividendes dans l'approbation des comptes |

Outils MCP ([mcp.md](mcp.md)) : `simulate_remuneration` (lecture, montants en
euros, parts en pourcentage, avec l'avertissement) et
`save_remuneration_scenario` (brouillons, `kledg:write` : enregistrer,
supprimer, proposer les dividendes). Aucun ne conseille, ne vote ni ne
comptabilise.

## Tests

- `lib/remuneration/__tests__/simulate.test.ts` : barème, décote, plafond du
  quotient familial, déduction de 10 % ; cotisations d'un assimilé salarié
  (40 000 € et 100 000 € bruts) et d'un non salarié (budget de 50 000 €,
  minimum sans rémunération, maladie au-delà de 3 plafonds) ; exemples
  chiffrés d'une SASU et d'une EURL ; dividendes au-delà de 10 % du capital ;
  PFU contre barème ; seuils de l'impôt sur les sociétés ; réserve légale ;
  optimum au moins égal à chaque scénario et croissant avec le résultat ;
  formulation du mode simple sans jargon.
- `lib/remuneration/__tests__/law.test.ts` : des cas connus, chiffrés
  d'après les textes (plafond par année, assiette minimale
  de la retraite de base, seuil de 10 % des dividendes, assiette de la CSG,
  formation, APEC, FNAL, forfait social, versement mobilité, contribution
  sur les hauts revenus et son lissage, plafond des mois payés et
  régularisation progressive, dividendes du conjoint et des enfants, barème,
  liens des articles) ; la contribution différentielle sur l'exemple de
  BOI-IR-CDHR-10 §380 ; le revenu fiscal de référence ; les mois d'un
  exercice.
- `lib/remuneration/__tests__/remuneration.db.test.ts` (PostgreSQL, aussi
  avec `KLEDG_RLS=enforce`) : préremplissage depuis les comptes, gérant
  majoritaire, SCI, routes pour chaque rôle, scénarios enregistrés, remplacés
  et supprimés, dividendes proposés à l'approbation, exports, contraintes.
- `lib/mcp/__tests__/remuneration-tools.test.ts`, la matrice des
  autorisations, l'isolation des sociétés (`lib/rls/__tests__`), la
  couverture des routes par le serveur MCP.

## Sources

- [Loi n° 2026-103 du 19 février 2026 de finances pour 2026](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053508155) (art. 4 : barème)
- [Loi n° 2025-1403 du 30 décembre 2025 de financement de la sécurité sociale pour 2026, art. 12](https://www.legifrance.gouv.fr/jorf/article_jo/JORFARTI000053226452) (CSG de 10,6 % sur les revenus de capitaux)
- CGI : [art. 62](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000019288260), [83](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373766), [154 quinquies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054336634), [158](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373673), [197](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542636), [200 A](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053546896), [219](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939), [223 sexies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000036427364), [224](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053561826), [1417](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373249), [1657](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051219510)
- [BOI-IR-CDHR](https://bofip.impots.gouv.fr/bofip/15093-PGP.html/identifiant=BOI-IR-CDHR-20260630) et [BOI-IR-CDHR-10](https://bofip.impots.gouv.fr/bofip/15095-PGP.html/identifiant=BOI-IR-CDHR-10-20260630) (contribution différentielle : années, calcul, exemple)
- [Barème de l'impôt sur le revenu](https://www.service-public.gouv.fr/particuliers/vosdroits/F1419) et [BOI-BAREME-000035](https://bofip.impots.gouv.fr/bofip/10855-PGP.html/identifiant=BOI-BAREME-000035-20260217) (déduction de 10 %)
- Code de commerce : [art. L232-10](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051322888), [L232-11](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006229026)
- Code de la sécurité sociale : [art. L131-6](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048683707), [L136-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042683568), [L136-3](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051284498), [L136-8](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054336623), [L137-15](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000047452686), [L137-16](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044626637), [L311-3](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051284232), [R242-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000039222466), [D621-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049904610), [D633-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048838330), [D633-3](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049904636)
- Code du travail : [art. L6331-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044981927), [L6331-3](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044981918), [L6331-48](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044056633) ; CCH : [art. L813-5](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038839912) ; CGCT : [art. L2333-64](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042913444)
- [Décret n° 2024-688 du 5 juillet 2024](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000049888566) (assiette unique des indépendants)
- [Arrêté du 22 décembre 2025](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053143451) (plafond de la sécurité sociale 2026)
- URSSAF : [taux du secteur privé](https://www.urssaf.fr/accueil/outils-documentation/taux-baremes/taux-cotisations-secteur-prive.html), [réforme des indépendants](https://www.urssaf.fr/accueil/independant/comprendre-payer-cotisations/reforme-cotisations-independants.html) ; [Agirc-Arrco](https://www.agirc-arrco.fr) ; [BOSS](https://boss.gouv.fr)
