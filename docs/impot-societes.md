# Impôt sur les sociétés

Le guide d'utilisation (à quoi sert la fonctionnalité, étapes, règles
expliquées) est sur le site : [L'impôt sur les sociétés](https://www.kledg.com/fr/docs/declarations/l-impot-sur-les-societes).
Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation.

Kledg calcule l'IS d'un exercice depuis les écritures validées (résultat
fiscal, déficits, taux, contribution sociale, solde, acomptes suivants,
contrôles, lignes à la main). Formulaires visés : 2065-SD et sa liasse,
2571-SD, 2572-SD. Kledg ne dépose rien, ne paie rien et ne transmet rien à
l'administration.

Page : États, Impôt sur les sociétés (`/<société>/impot-societes`, mode
expert). Code : `lib/corporate-tax`. Barèmes et règles en vigueur pour les
exercices clos en 2026, avec leurs sources ci-dessous.

## Quelle société, quels formulaires

Le régime d'imposition des bénéfices vient du champ `corporateTaxRegime` de
la société ou de l'historique des régimes, comme pour le calendrier des
échéances (`corporateTaxRegimeAt`, `lib/deadlines/engine.ts`) :

| Régime | Formulaires | Tableau du résultat fiscal |
| --- | --- | --- |
| Réel simplifié | 2065-SD et liasse 2033-SD | 2033-B-SD, lignes 312 à 372 |
| Réel normal | 2065-SD et liasse 2050 | 2058-A-SD, lignes WA à XO |
| Micro, ou forme à l'impôt sur le revenu sans régime d'IS (EI, SCI, SNC) | Aucun | La page dit qu'il n'y a rien à calculer |
| Non renseigné (une autre forme, dont la SCS) | Aucun | La page demande de renseigner le régime |

**SCS.** La part des bénéfices des commanditaires est soumise à l'IS de
plein droit (CGI, art. 206, 4), celle des commandités à l'impôt sur le
revenu (art. 8) : sans régime renseigné, Kledg ne présume rien. Avec un
régime d'IS, un contrôle rappelle de déduire à la main la part des
commandités, sauf option de toute la société (art. 206, 3).

**Micro.** Le régime micro-entreprise (CGI, art. 50-0 et 102 ter) n'est
accepté que pour une EI, ou une EURL ou SELARL dont l'associé unique
enregistré est une personne physique (ou sans associé enregistré) : il
exclut les sociétés de personnes et les sociétés soumises à l'IS (art.
50-0, 2, c et d). L'historique des régimes et la fiche de la société
refusent les autres formes (`microRegimeRefusal`,
`lib/companies/profit-taxation.ts`).

Par défaut, la page ouvre le dernier exercice clos dont le solde n'est pas
encore dû (dans les quatre mois qui suivent la clôture), sinon l'exercice en
cours. Chaque échéance d'IS de la page Échéances porte un lien : le solde et
la liasse ouvrent leur exercice, un acompte ouvre l'exercice précédent, sur
lequel il est calculé (`lib/corporate-tax/deadline-links.ts`).

## Du résultat comptable au résultat fiscal

Le point de départ est le résultat du compte de résultat de l'exercice,
écritures validées, écriture de clôture (journal CL) exclue
(`loadStatementAccounts`, `computeSig`). Kledg n'ajoute que ce qu'un compte
dit avec certitude :

| Ligne | Compte | Règle | 2033-B | 2058-A |
| --- | --- | --- | --- | --- |
| Réintégration | 695 (sauf 6954) et 696, débit net | L'impôt sur les sociétés et la contribution sociale ne sont pas déductibles (CGI, art. 213 ; art. 235 ter ZC) | 324 | I7 |
| Déduction | 695 et 696, crédit net | Un impôt repris n'est pas un produit imposable | 350 | XG |
| Réintégration | 63514 | Taxes annuelles sur les véhicules (CIBS, art. L. 421-94), non déductibles (CGI, art. 213) | 324 | WG |
| Réintégration | 6582 (PCG 2025), 6712 (anciens plans) | Sanctions pécuniaires et pénalités (CGI, art. 39, 2). Les pénalités contractuelles (6581, ancien 6711) restent déductibles | 330 | WJ |
| Réintégration | 63516 | Taxe sur les actifs non professionnels, non déductible (CGI, art. 235 ter C, IX). Sous-compte retenu par Kledg ; case à confirmer sur les formulaires de l'année | 324 | WQ |
| Réintégration | 6615 | Intérêts des comptes courants d'associés au-delà du taux limite de l'exercice, ou en entier si le capital n'est pas entièrement libéré (CGI, art. 39, 1, 3° ; `partnerInterestLimit`) : au taux limite de l'exercice de `partnerInterestLimitRate` (`@kledg/law` : taux effectifs moyens trimestriels des avis sur l'usure depuis 2019, pondérés par mois d'exercice, arrondis au centième ; saisi par l'utilisateur seulement pour un exercice antérieur à 2019), sur la durée de l'exercice (`partner-interest.ts`) ; la moyenne des sommes laissées est celle saisie, sinon la moyenne jour par jour des soldes créditeurs du compte 455 (`currentAccountAccounts`), écritures validées hors clôture (`averageSumsLeftCents`) | 330 (dont 247) | XZ |
| Réintégration | 2818 (véhicules du registre) | Amortissement d'un véhicule de tourisme pour la part de son prix d'acquisition TTC au-delà du plafond de 9 900 €, 18 300 €, 20 300 € ou 30 000 € selon ses émissions de CO2, leur méthode de mesure et sa date d'acquisition (CGI, art. 39, 4 ; `vehicleDepreciationCap`) : véhicules possédés du registre rattachés à une immobilisation, amortissement de l'exercice du registre des immobilisations (`vehicle-depreciation.ts`) | 318 | WE |
| Réintégration | 2807 (immobilisations en 207) | Amortissement d'un fonds commercial acquis avant le 1er janvier 2022 ou après le 31 décembre 2029 (CGI, art. 39, 1, 2°) : celui de l'exercice selon le registre des immobilisations, au plus ce que l'exercice a crédité au 2807 | 318 | WE |
| Réintégration | 68 des provisions non déductibles | Dotations des provisions marquées « non déductible » dans les provisions (CGI, art. 39, 1, 5°), lues sur les écritures validées de leurs évaluations | 322 | WI |
| Déduction | 78 des provisions non déductibles | Leurs reprises, déjà taxées à la dotation | 350 | WU |
| Déduction | 699 | Créance de report en arrière des déficits, non imposable (CGI, art. 220 quinquies) | 350 (dont 346) | XG (dont ZI) |
| Déduction | 761 | Dividendes d'une filiale détenue à 5 % au moins (régime des sociétés mères, CGI art. 145) | 350 | XA, net de la quote-part |
| Réintégration | | Quote-part de frais et charges de 5 % de ces dividendes (CGI, art. 216) | 330 | case 2A de la ligne XA |

Au régime simplifié, les dividendes se déduisent en entier ligne 350 et la
quote-part se réintègre ligne 330. Au régime normal, la notice n° 2032 fait
porter ligne XA le montant net de la quote-part, et la quote-part dans la
case 2A : la feuille n'a alors qu'une ligne, avec sa case.

**Arrondis et totaux.** Chaque ligne est arrondie à l'euro et le résultat
fiscal est la somme des lignes arrondies, comme sur le formulaire (et non
l'arrondi de la somme des centimes). Au régime normal, la feuille montre les
sous-totaux XE (WD, WE, WF, WG, RA), XW (WI, WJ, XX, XZ) et K7 (WL, L7), le
total I (WR) et le total II (XH). `__tests__/forms.test.ts` compare ces
cases à `form2058ATaxResult` et `form2033BTaxResult` de `@kledg/law`.

**Régime des sociétés mères.** Kledg lit les dividendes (761) reçus de chaque
société du groupe et la participation que les associés de la filiale
enregistrent (`lib/group`, [vue groupe](vue-groupe.md)), avec les droits de
l'utilisateur dans chaque filiale : une filiale hors de son accès n'est pas
lue et le contrôle le signale. La ligne rappelle ce que Kledg ne peut pas
vérifier : titres nominatifs, conservés deux ans, option sur la déclaration.
Les autres dividendes restent imposables, avec un contrôle « Produits de
participations à examiner ». Le taux de 1 % des groupes intégrés n'est pas
couvert. L'accueil du mode simple calcule sans les filiales (estimation).

**Lignes à la main.** Tout le reste s'ajoute à la main, avec un libellé et
un montant. Certaines natures portent une règle (`manualAdjustments`,
`MANUAL_KINDS`) :

| Nature | Règle | 2033-B | 2058-A |
| --- | --- | --- | --- |
| Plus-value brute, moins-value sur titres de participation | Taux de 0 % : la plus-value nette à long terme se déduit, la moins-value nette se réintègre ; une quote-part de frais et charges de 12 % des plus-values brutes se réintègre (CGI, art. 219, I, a quinquies ; `longTermGainTax`). Kledg ne qualifie pas les titres (détention de deux ans, titres de sociétés à prépondérance immobilière exclus) : c'est l'utilisateur qui saisit | 350, 330 | WH, ZN, WQ (dont M8) |
| Dons ouvrant droit à la réduction mécénat | Dons réintégrés ; réduction de 60 % (40 % au-delà de 2 M€) des dons retenus dans la limite de 20 000 € ou 5 ‰ du chiffre d'affaires (CGI, art. 238 bis ; `patronageReduction`), imputée sur l'impôt, jamais remboursée | 330 | WQ |
| Abandon de créance reçu en conciliation ou procédure collective | Relève d'autant la limite de 1 000 000 € des déficits (CGI, art. 209, I, al. 4) | | |
| Abandon de créance de l'article 39, 1, 9° | Relève la même limite pour un exercice clos du 31 décembre 2020 au 30 décembre 2023 seulement, rédaction de l'article 209, I qui le prévoyait (LEGIARTI000042909650 ; `deficitCarryForward`) ; hors de cette période, un contrôle dit qu'il n'est pas compté | | |
| Déficits transférés | S'ajoutent aux déficits imputables (fusion sur agrément) | 982 bis (2033-D) | K4 bis (2058-B) |
| Report en arrière du déficit | Montant demandé, voir plus bas | 356 | ZL |
| Report en arrière : part distribuée ; part exonérée ou payée par des crédits | Retirées du plafond du report en arrière (CGI, art. 220 quinquies, I) | | |
| Loyers soumis à la contribution sur les revenus locatifs | 2,5 % sur le relevé de solde 2572 et acompte unique (ligne B01) avec le dernier acompte de l'exercice suivant (CGI, art. 234 nonies ; `rentalContributionAcompte`) | | |
| Contribution sur les revenus locatifs déjà versée | Ligne IV-A03 du relevé de solde 2572 : l'acompte payé pour l'exercice, moins les remboursements obtenus (notice 2572-NOT-SD). Kledg ne la distingue pas dans les paiements au 444 | | |
| Crédits d'impôt étrangers imputés sur la contribution sociale | Ligne III-A02 (code 19) du relevé de solde 2572 (notice 2572-NOT-SD) ; les comptes portent l'impôt étranger (6954), pas le crédit que donne la convention | | |
| Acomptes, lignes A07 à A16 | Créances et réductions imputées sur les relevés d'acompte 2571 de l'exercice suivant, une nature par ligne, voir plus bas | | |
| Réintégration, déduction, crédit d'impôt | Ligne libre | 330, 350 | WQ, XG |

Restent en lignes libres :

- dépenses somptuaires et charges de l'article 39, 4 du CGI, dont le
  montant est soumis à l'approbation des associés (art. 223 quater) : une
  ligne de nature « dépense somptuaire » va en 330 (2033-B) ou WF (2058-A)
  (`liasseAdjustmentLine`, `sumptuaryExpenses`) ; avec l'amortissement des
  véhicules au-delà du plafond, elle forme le montant global (`sumptuaryCents`)
  que la page Approbation des comptes reprend tant qu'aucun montant n'est
  enregistré ;
- amortissements excédentaires des véhicules hors du registre, et la part
  du loyer d'un véhicule loué ou en crédit-bail que le bailleur indique (un
  contrôle liste ces véhicules) ;
- avantages personnels, rémunérations excessives, cadeaux au-delà des
  limites ;
- provisions non déductibles qui ne sont pas suivies dans les provisions de
  Kledg (et la neutralisation d'une reprise dont la dotation n'avait pas été
  réintégrée) ;
- amortissement d'un fonds commercial acquis auprès d'une entreprise liée
  ou contrôlée par la même personne physique (CGI, art. 39, 1, 2°, exclusion
  que Kledg ne peut pas juger : un contrôle la rappelle) ;
- intérêts versés à une société liée au-delà de la limite de l'article
  212, I, et plafonnement des charges financières nettes (art. 212 bis) ;
- plus-values à long terme imposées à 10 %, 15 % ou 19 % ;
- dividendes que les associés enregistrés ne montrent pas ;
- réductions et crédits d'impôt (recherche, famille, outre-mer...) ;
- exonérations, intégration fiscale.

Les réceptions (6257) et les impôts étrangers (6954) sont signalés par les
contrôles, jamais ajustés d'office.

### Informations de l'exercice et lignes calculées par @kledg/law

Les lignes sans case propre se placent avec `liasseAdjustmentLine`
(`otherAddBack` : 330 / WQ ; `otherDeduction` : 350 / XG). Le bénéfice d'une
entité étrangère imposable selon l'article 209 B du CGI est réintégré d'office
(`controlledForeignCompanyProfit` : ligne L7 de la 2058-A-SD, 330 de la
2033-B-SD), sans ligne à ajouter.

Les informations de l'exercice (colonne `facts` de `corporate_tax_returns`,
`lib/corporate-tax/facts.ts`) portent ce que les comptes ne disent pas :

- la taille de l'entreprise au sens du règlement (UE) n° 651/2014, pour le
  crédit d'impôt innovation (`researchTaxCredit`) ; sans réponse, Kledg
  retient une moyenne entreprise et le dit ;
- un changement d'activité réelle (activité ajoutée, abandonnée ou
  transférée, CGI, art. 221, 5, b ; `activityChange`) : seul le test de
  l'opération indiquée est fait ;
- l'estimation de la contribution exceptionnelle retenue pour le versement
  anticipé (`exceptionalContributionPayment`) : remboursement de l'excédent,
  insuffisance, intérêt et majoration ;
- les dépenses payées à l'étranger (CGI, art. 238 A ;
  `foreignExpenseDeductibility`) : une dépense non déductible est réintégrée
  sur la ligne des divers, celles qui vont sur le second relevé de l'article
  54 quater (`returnStatements`) sont signalées ici et sur la page des frais
  généraux.

Le crédit d'impôt famille (CGI, art. 244 quater F) est calculé par
`familyTaxCredit` sur les dépenses et subventions saisies par catégorie ; un
montant de crédit saisi avec l'ancienne nature n'est plus compté et un
contrôle demande de le ressaisir. La 2069-A-SD est remplie par
`form2069ALines` (millésime 2026) à partir des dépenses de recherche et
d'innovation saisies. La taxe sur les actifs non professionnels se déclare
sur une annexe à la déclaration de résultat et se paie à la date du solde
(`nonProfessionalAssetsTaxFiling`) : l'échéance `taxe-actifs-non-professionnels`
apparaît quand une base est saisie.

## Déficits reportables

CGI, art. 209, I ; BOI-IS-DEF-10-30. Les déficits antérieurs s'imputent sur
le bénéfice dans la limite de 1 000 000 €, majorée de 50 % du bénéfice qui
dépasse ce montant ; le reste se reporte sans limite de durée. La limite vaut
par exercice, sans prorata. Une perte s'ajoute aux déficits. La limite de
1 000 000 € est majorée des abandons de créances consentis à la société
dans une conciliation, une sauvegarde, un redressement ou une liquidation
judiciaires (art. 209, I, al. 4 ; ligne à la main), et, pour un exercice
clos du 31 décembre 2020 au 30 décembre 2023, des abandons de l'article 39,
1, 9° (ligne à la main à part). Le plafond est arrondi à
l'euro, comme la ligne XL de la 2058-A.

**Report en arrière** (CGI, art. 220 quinquies). Sur option, le déficit de
l'exercice s'impute sur le bénéfice de l'exercice précédent, dans la limite
de la fraction non distribuée de ce bénéfice et de 1 000 000 €.
L'utilisateur saisit le montant demandé, et en lignes à la main la part du
bénéfice précédent distribuée, et celle exonérée, imposée au taux de
l'article 219, I, f ou dont l'impôt a été payé par des crédits ou
réductions ; Kledg retient au plus le déficit, le bénéfice du dépôt
enregistré de l'exercice précédent (après déficits imputés) moins ces deux
parts, et 1 000 000 €, remplit la ligne ZL (356), ne reporte en avant que
le reste, et estime la créance : l'impôt que l'exercice précédent a payé sur
cette tranche, à ses taux. Sans dépôt enregistré de l'exercice précédent,
rien n'est reporté en arrière. La page montre les montants du formulaire
2039-SD (`carryBackForm2039`) : déficit, bénéfice précédent, parts
retirées, bénéfice d'imputation, plafond légal, déficit reporté en arrière
et en avant, créance, et la fin de la cinquième année après la clôture, au
terme de laquelle la créance non utilisée est remboursée. `@kledg/law` tient
l'article, pas le formulaire : les montants sont nommés, pas rattachés aux
cases du cerfa. L'historique des déficits tient compte du report en
arrière et des déficits transférés saisis sur les exercices déposés.
`deficitCap` est comparé à `deficitCarryForward` de `@kledg/law`.

Les déficits au début d'un exercice viennent, dans l'ordre :

1. du montant saisi pour cet exercice (le premier exercice tenu dans Kledg,
   ou une correction) ;
2. du report de l'exercice précédent, calculé depuis son dépôt enregistré :
   déficits au début, moins imputés, plus déficit de l'exercice ;
3. de zéro pour le premier exercice d'une société nouvelle.

Sinon ils sont inconnus : le calcul les compte à zéro et un contrôle demande
de les renseigner. La page montre l'historique par exercice.

## Taux

CGI, art. 219, I ; BOI-IS-LIQ-20-10.

- Taux normal : 25 %.
- Taux réduit : 15 % jusqu'à 42 500 € de bénéfice par période de douze mois,
  pour une société dont le chiffre d'affaires de l'exercice, ramené à douze
  mois, n'excède pas 10 000 000 € (« n'excédant pas » : 10 000 000 € pile
  reste éligible), dont le capital est entièrement libéré et détenu de
  manière continue pour 75 % au moins par des personnes physiques,
  directement ou par des sociétés qui remplissent les mêmes conditions.

Ce que Kledg sait de chaque condition :

| Condition | Source |
| --- | --- |
| Chiffre d'affaires | Calculé : comptes 70, crédit moins débit, ramené à douze mois |
| Capital entièrement libéré | La réponse de l'utilisateur ; sinon « non » quand les comptes le montrent (109 ou 4562 débiteur, 1011 ou 1012 créditeur), sinon à répondre |
| 75 % de personnes physiques | La réponse de l'utilisateur ; sinon « oui » quand les associés enregistrés totalisent 100 % et que les personnes physiques en détiennent 75 % au moins, sinon à répondre (une détention par des sociétés peut compter) |

Une question sans réponse fait calculer tout le bénéfice à 25 %, jamais
moins que l'impôt réel, et la page indique ce que donnerait le taux réduit.

**Exercice de plus ou de moins de douze mois.** Le plafond de 42 500 € et
l'abattement de la contribution sociale sont proratisés : en mois quand
l'exercice va d'un 1er à une fin de mois (six mois : 21 250 €, dix-huit
mois : 63 750 €), sinon en jours sur 365. Le chiffre d'affaires est ramené à
douze mois de la même façon. Le plafond est arrondi à l'euro.

**Arrondi.** L'impôt à chaque taux et la contribution sociale sont arrondis à
l'euro le plus proche, 0,50 € comptant pour un (CGI, art. 1657, 1 bis), comme
sur la 2065 et le relevé de solde 2572 : 3 086,25 € devient 3 086 €.

**Contribution sociale** (CGI, art. 235 ter ZC) : 3,3 % de l'impôt sur les
sociétés diminué d'un abattement de 763 000 € par période de douze mois.
Exonérées : les sociétés dont le chiffre d'affaires, ramené à douze mois, est
inférieur à 7 630 000 € et qui remplissent les conditions de capital du taux
réduit. Ses versements anticipés (art. 1668 D) sont calculés avec les
acomptes.

**Crédits d'impôt** : lignes saisies, déduites de ce qui se paie avec le
relevé de solde, jamais de l'impôt qui sert de référence aux acomptes. La
réduction mécénat ne s'impute que dans la limite de l'impôt : l'excédent
n'est pas remboursé (reportable cinq exercices), un contrôle le dit.

## Solde (2572-SD)

L'impôt de l'exercice (IS et contribution sociale, moins les crédits), moins
les acomptes versés pour cet exercice, se paie avec le relevé de solde au
plus tard le 15 du quatrième mois qui suit la clôture, le 15 mai pour une
clôture au 31 décembre (CGI, art. 1668 ; la date et son report au jour
ouvrable suivant viennent du calendrier). Un montant négatif est un excédent
à demander en remboursement sur le relevé.

La page détaille les lignes du relevé (`form-2572.ts`, `isBalance2572` de
`@kledg/law`) : impôt brut par taux (I-A01, I-A02, I-A05), créances
reportables (II-B, la réduction mécénat) puis restituables (II-C, les
crédits saisis, que Kledg ne sait pas classer), chacune dans la limite de
l'impôt dû et dans l'ordre du formulaire, acomptes (II-D01), impôt exclu
du calcul des acomptes suivants (II-E01 : l'impôt séparé de la plus-value
nette à long terme sur titres de participation, nul au taux de 0 %),
contribution sociale (III, avec les crédits d'impôt étrangers saisis en
III-A02), contribution sur les revenus locatifs (IV, avec le versement saisi
en IV-A03), cases 01, 03, 04, 06, 09, 11 et 12, chaque ligne arrondie à
l'euro. Les cadres V et VI (contribution exceptionnelle des entreprises de
1 Md€ de chiffre d'affaires et plus, contribution des entreprises de
transport maritime) restent vides : Kledg ne couvre pas ces sociétés.
Tant que le formulaire de l'année de dépôt n'est pas dans `@kledg/law`,
celui de la dernière année connue sert et la page le dit. Un crédit
restituable supérieur à l'impôt se demande sur le formulaire 2573-SD.

Les acomptes versés se saisissent sur la page (numéro, date, montant). Sans
saisie, ce sont les débits du compte 444 de l'exercice (hors à-nouveaux,
clôture et écriture de charge d'impôt), moins le solde créditeur d'ouverture
du 444 (le solde de l'exercice précédent payé en cours d'exercice) et le
report en arrière comptabilisé au 699 (`paidFrom: 'books'`). Un contrôle
compare les acomptes saisis à ce montant.

## Remboursements (2573-SD)

`form-2573.ts` (`refundClaims`) prépare, sans rien déposer :

- l'excédent d'acomptes sur l'impôt de l'exercice après crédits
  (`corporateTaxSettlement`) : remboursé d'office dans les 30 jours du
  dépôt du relevé de solde, sinon à demander sur la 2573-SD ;
- la créance de report en arrière de l'exercice (`carryBackClaimRefund`,
  `carryBackClaimUse`) : imputable sur l'IS des cinq exercices suivants,
  remboursable à leur terme sur 2573-SD. Le remboursement anticipé (procédure
  collective) et les crédits d'impôt (kledghq/kledg#266) ne sont pas traités.

## Acomptes de l'exercice suivant (2571-SD)

Chaque acompte porte son relevé 2571-SD (`releve`, `releveLines` dans
`acomptes.ts`, `isInstalment2571`) : le premier sur l'impôt de l'exercice
N-2 (le relevé de solde de N-1 n'est pas encore dû), le deuxième régularise
le premier sur l'impôt de N-1 (ligne A05), contribution sociale B03 à B05
sur la même référence, B01 sur le dernier ; A17 et A18 après les créances.
Le total de chaque relevé est le montant à payer.

CGI, art. 1668 ; BOI-IS-DECLA-20-10 ; BOI-IS-DECLA-20-30.

- Chaque acompte est le quart de l'impôt calculé sur le bénéfice de
  référence, ramené à douze mois (CGI, annexe III, art. 359) et arrondi à
  l'euro avant les taux (art. 219, I), aux taux de l'article 219 (15 %
  jusqu'à 42 500 € si la société a eu le taux réduit, 25 % au-delà), arrondi
  à l'euro (§ 60 et 110). Le montant retenu est celui du relevé 2571-SD :
  ligne A01, bénéfice au taux normal x 6,25 % ; ligne A02, bénéfice au taux
  réduit x 3,75 % ; ligne A04, leur somme, chaque ligne arrondie à l'euro
  (`acompteFormLines`, comparé à `isInstalment2571`). Il peut différer d'un
  euro du quart de l'impôt annuel.
- Contribution sociale (CGI, art. 1668 D, ligne B03) : à chaque échéance,
  0,825 % de l'impôt de référence au-delà de 763 000 € ; rien si la société
  en est exonérée ou si la contribution ne dépasse pas 3 000 €
  (`socialContributionAcompte`).
- Chiffre d'affaires du dernier exercice clos de 250 M€ ou plus : le dernier
  acompte ne peut être inférieur à 95 % (98 % au-delà de 1 Md€) de l'impôt
  estimé de l'exercice, moins les acomptes versés (art. 1668, 1, a et b ;
  `lastAcompteFloor`). L'estimation est celle de la société : Kledg le
  signale sur la dernière échéance et par un contrôle, sans la calculer.
- Une société peut cesser de verser quand les acomptes atteignent l'impôt
  de l'exercice (art. 1668, 4 bis) : un contrôle le dit pendant l'exercice. La référence est le dépôt enregistré de l'exercice
  quand il existe, la feuille de calcul sinon.
- Le premier acompte tombe avant que la déclaration de l'exercice soit due :
  il se calcule sur l'exercice précédent et le deuxième le régularise, pour
  que les deux premiers fassent la moitié de l'impôt de référence (§ 120 à
  130). Ce qu'il a versé en trop s'impute sur les suivants. Pour une société
  nouvelle, ce premier acompte n'est pas dû et le deuxième régularise
  (BOI-IS-DECLA-20-30). Si l'exercice précédent n'a pas de dépôt enregistré,
  les deux premiers montants restent à calculer.
- Aucun acompte quand l'impôt de référence ne dépasse pas 3 000 €, jugé à
  chaque échéance (§ 360 et 370). L'échéancier ([échéances](echeances.md))
  marque « Non due » les acomptes dont le dépôt enregistré de l'exercice de
  référence le montre (`acomptesNotDue`) ; une feuille de calcul non déposée
  ne décide rien.
- Les dates sont celles du calendrier (`isAcompteDates`) : 15 mars, 15 juin,
  15 septembre, 15 décembre pour un exercice civil, dans l'ordre que fixe la
  date de clôture, autant d'acomptes que l'exercice compte d'échéances
  trimestrielles. Pas d'acompte pendant le premier exercice, ni pendant le
  premier exercice d'une société nouvellement soumise à l'IS, de plein droit
  ou sur option, après l'impôt sur le revenu ou le régime micro (CGI, art.
  1668, 1 ; `newlySubjectToCorporateTax`). L'exercice suivant, le premier
  acompte n'a pas d'impôt de référence : il est nul et le deuxième
  régularise.

Calculés sans écran (`lib/corporate-tax/acomptes.ts`) : la dispense des
organismes de l'article 206, 1 bis dont le chiffre d'affaires est inférieur
à 84 000 € et de ceux imposés au taux de l'article 219 bis
(`bodyExemptFromAcomptes`, paramètre `body` de `acomptesNotDue` : Kledg n'a
pas de forme juridique associative, l'ajouter toucherait toutes les règles
qui lisent la forme juridique).

- Contribution sur les revenus locatifs (ligne B01) : 2,5 % des loyers de
  l'exercice que l'utilisateur indique comme soumis (ligne à la main),
  rien à 100 € ou moins, un acompte unique avec le dernier acompte d'IS
  (`rentalContributionAcompte`, notice n° 2571).
- Imputations (lignes A07 à A16, une nature de ligne à la main par ligne du
  relevé) : imputées sur les acomptes dans l'ordre des échéances, ce qu'un
  acompte n'absorbe pas passant au suivant ; ligne A17 leur total, ligne
  A18 le reste à payer, que l'écriture de paiement prépare. La ligne A16
  (excédent de l'exercice précédent) ne concerne que le premier acompte :
  elle s'y impute en premier, et ce qu'il n'absorbe pas n'est pas reporté.
  Un contrôle signale les imputations qu'aucun acompte n'absorbe.

Non couverts : l'estimation de l'impôt de l'exercice en cours, les
régularisations du premier acompte des lignes A05 et B04 (Kledg régularise
sur le deuxième), les contributions exceptionnelles.

## Taxes annuelles sur les véhicules

Le registre des véhicules de tourisme (`company_vehicles`,
`vehicle-register.service.ts`, page « Véhicules de tourisme » sous l'impôt
sur les sociétés) tient pour chaque véhicule : immatriculation, première
immatriculation, barème de la taxe CO2 (WLTP, NEDC ou puissance
administrative, CIBS art. L. 421-119-1) avec les émissions ou la puissance,
superéthanol E85, catégorie de polluants (E, 1, les plus polluants), une
exonération valable pour toute la période, période d'utilisation, prix
d'acquisition TTC, possédé, loué ou remboursé, immobilisation rattachée.

L'état récapitulatif annuel (art. L. 421-164) de chaque année se télécharge
en PDF ou CSV (`GET /api/companies/[id]/corporate-tax/vehicles/statement?year=&format=pdf|csv`,
`export_report` report `vehicles`, droit reports:export ;
`vehicle-statement.ts`, `export-vehicle-statement.service.tsx`) : par
véhicule, immatriculation, première immatriculation, affectation, période
et jours d'utilisation, barème et émissions ou puissance, catégorie de
polluants, exonération, kilomètres et part d'un véhicule remboursé, les deux
taxes ; les véhicules exonérés des deux taxes à part, par motif ; la
minoration des véhicules remboursés ; les totaux. Depuis le 1er mars 2025
l'article renvoie le contenu au décret (CIBS, art. D. 421-49-1) : les
éléments de l'état viennent de `Cibs_l421_164.elementsDeLEtat`
(`vehicleStatementElements`), et la date de première immatriculation en France reprend la
première immatriculation.

Véhicules dont la société rembourse les frais (art. L. 421-95, 2°,
détention « reimbursed ») : le véhicule personnel du président ou d'un
salarié payé par indemnités kilométriques. Il ne se rattache à aucune
immobilisation ; il nomme la personne des notes de frais
(`claimantId`) et peut porter des kilomètres par année (`reimbursedKm`).
Kilomètres de l'année, ceux de la personne (art. L. 421-110, BOI-AIS-MOB-10-30-10
§ 260 à 280) : ceux saisis sur ses véhicules remboursés pour l'année,
additionnés ; sinon la somme des `distanceKm` des lignes d'indemnités
kilométriques en voiture (MILEAGE, CAR) de ses notes de frais validées
datées de l'année ; sinon inconnus et les taxes du véhicule ne sont pas
calculées. Les taxes du véhicule (art. L. 421-107) sont multipliées par le
pourcentage de `companyBorneVehicleShare` (0 % jusqu'à 15 000 km, puis 25,
50, 75 et 100 % au-delà de 45 000 km). Le cumul des taxes des véhicules
remboursés est diminué de la minoration de 15 000 € de l'art. L. 421-111
(`companyBorneVehicleMinoration`), jamais celui des véhicules détenus ; la
répartition de la minoration entre taxe CO2 et taxe polluants (CO2
d'abord) est provisoire (`companyBorneMinorationSplit`, LAW-MISSING) et le
plafond de minimis est supposé respecté (`reimbursed-vehicles.ts`). Un
véhicule remboursé n'entre pas dans le plafond d'amortissement.

`lib/corporate-tax/vehicle-taxes.ts` calcule, pour un véhicule et une année
civile, la taxe sur les émissions de CO2 et la taxe sur les émissions de
polluants : tarif annuel au prorata des jours d'affectation (art.
L. 421-107) ; quand plusieurs tarifs se succèdent dans l'année (polluants,
1er mars 2026), moyenne des tarifs pondérée par les jours (art. L. 421-108).

- Barèmes : WLTP (art. L. 421-120), NEDC (L. 421-121), puissance
  administrative (L. 421-122) ; `vehicleCo2TariffWltp`, `...Nedc`,
  `...Power`.
- E85 (L. 421-125, depuis 2025) : émissions moins 40 % sauf au-delà de
  250 g/km, puissance moins 2 CV sauf au-delà de 12 CV
  (`vehicleE85Allowance`).
- Exonérations des deux taxes : véhicule accessible en fauteuil roulant,
  activités exonérées de TVA (CGI, art. 261, 4, 9° et 7), location ou
  véhicule de remplacement, location d'un mois au plus, transport public de
  personnes, activités agricoles ou forestières, enseignement de la
  conduite ou compétitions (L. 421-123, L. 421-126 à L. 421-132 et
  L. 421-136 à L. 421-144), entrepreneur individuel (forme juridique EI,
  L. 421-127 et L. 421-139). Taxe CO2 seule : électricité, hydrogène
  (L. 421-124, catégorie E, tarif de polluants nul).

La page montre, pour les quatre dernières années civiles, les taxes par
véhicule, les montants à déclarer arrondis à l'euro et la déclaration :
annexe 3310-A (lignes 117 et 118) en janvier de l'année suivante au régime
réel normal de TVA ou sans TVA, déclaration annuelle 3517-S (lignes 70B et
70C) au régime simplifié (CIBS, art. D. 421-48 ; D. 161-26, D. 161-27).
Non couverts, listés sur la page : exonération pour une partie de la
période seulement, plafonds de minimis (supposés respectés), kilomètres
remboursés hors de France (saisir les kilomètres de l'année), exonération des véhicules hybrides de 2022 à 2024 (ancienne
rédaction de L. 421-125), véhicules immobilisés par les pouvoirs publics,
taxe incitative des flottes de 100 véhicules et plus, véhicules lourds.

La feuille de l'impôt sur les sociétés lit le registre pour le plafond
d'amortissement (art. 39, 4, ci-dessus). Un véhicule loué ou en crédit-bail
n'est pas calculé : le preneur réintègre la part du loyer que le bailleur
indique (art. 39, 4, 2°). Du matériel de transport (2182) sans véhicule au
registre est signalé par un contrôle.

## État des véhicules de tourisme (CGI, art. 54 bis)

La société joint à la déclaration de résultat de chaque exercice un état
de l'affectation de chacun des véhicules de tourisme qui a figuré à son
actif ou dont elle a supporté les frais (CGI, art. 54 bis, rendu applicable
à l'impôt sur les sociétés par l'art. 223, 3 ; `vehicleStatementRequired`
de `law-missing.ts`, en attendant `@kledg/law`).
`lib/corporate-tax/vehicle-allocation-statement.ts` le construit du registre
(champs `allocation` et `rents` de `company_vehicles`) : une ligne par
véhicule utilisé pendant l'exercice (possédé, loué ou remboursé), avec son
affectation, sa période d'utilisation dans l'exercice, son coût (prix saisi,
sinon valeur d'acquisition de l'immobilisation), l'amortissement de
l'exercice et sa part au-delà du plafond de l'art. 39, 4 (les mêmes chiffres
que la feuille d'impôt, `depreciatedVehiclesOf`), les loyers de l'exercice
d'un véhicule loué. Une affectation ou un loyer manquant est une omission :
15 € chacune, 150 € pour un état non déposé (CGI, art. 1729 B,
`lateDocumentFine`). La liasse liste l'état parmi les documents joints et
avertit quand il est dû et incomplet, ou quand du matériel de transport
(2182) ou des indemnités kilométriques de voiture existent sans véhicule au
registre. Les avantages en nature de l'al. 2 relèvent de la paie.

| Route | Droit | Rôle |
| --- | --- | --- |
| `GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement?fiscalYearId=` | `reports:read` | Exercices et état de l'exercice demandé (par défaut le dernier clos) |
| `GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement/export?fiscalYearId=&format=pdf\|csv` | `reports:export` | PDF ou CSV à joindre ; Kledg ne l'envoie pas |

## Contrôles

`lib/corporate-tax/checks.ts`. Un contrôle « à corriger » rend les chiffres
incomplets.

| Contrôle | Gravité | Règle |
| --- | --- | --- |
| Écritures en brouillon de l'exercice | À corriger | Seules les écritures validées font le résultat (PCG art. 1031-3). Les brouillons d'IS préparés par Kledg (références `IS-`) ne comptent pas |
| Opérations bancaires non rapprochées de l'exercice | À corriger | Leurs charges ou produits manquent peut-être |
| Exercice en cours | Information | L'impôt est une estimation sur les écritures passées |
| Conditions du taux réduit | À vérifier | Une question sans réponse |
| Déficits reportables | À vérifier | Ni saisis ni connus par l'historique |
| Produits de participations | À vérifier | 761 hors filiales détenues à 5 % |
| Filiales hors accès | Information | Leur participation et leurs dividendes ne sont pas lus |
| Réceptions, impôts étrangers | Information | 6257, 6954 : déductibilité à juger |
| Intégration fiscale | À vérifier | Le compte 698 a bougé ; non couvert |
| Acomptes | À vérifier | Acomptes saisis différents des débits du 444 |
| Taxe sur les actifs non professionnels | À vérifier | Exercice clos à compter du 31 décembre 2026, actif de 5 M€ ou plus en valeur nette comptable (le seuil légal porte sur la valeur vénale) et revenus passifs (751, 752, 7083, 761 à 764, 767, 768, et 706 d'une SCI) de plus de la moitié des produits 70 à 76 (CGI, art. 235 ter C, I, A). Le contrôle par une personne physique et la valeur des biens taxés restent à vérifier : Kledg ne calcule pas la taxe |
| Fonds commercial | Information | Amortissement déduit d'un fonds acquis de 2022 à 2029 : à réintégrer s'il vient d'une entreprise liée (CGI, art. 39, 1, 2°) |
| Fonds commercial hors registre | À vérifier | Crédits au 2807 sans fonds dans les immobilisations |
| Société en commandite simple | À vérifier | Part des commandités à déduire à la main (CGI, art. 206, 4 et art. 8) |
| Acomptes versés au moins égaux à l'impôt estimé | Information | Exercice en cours : dispense des acomptes restants (CGI, art. 1668, 4 bis) |
| Report en arrière du déficit | Information ou à vérifier | Pas de déficit, dépôt précédent absent, montant ramené au plafond, créance différente du compte 699 |
| Réduction mécénat | Information | Plafond, dons reportables, réduction non imputée, déclaration au-delà de 10 000 € de dons |
| Véhicules à inscrire au registre | Information | 2182 et aucun véhicule au registre |
| Amortissement de véhicules à plafonner à la main | À vérifier | Véhicule loué ou en crédit-bail, possédé sans immobilisation rattachée, ou sans émissions de CO2 |
| Intérêts des comptes courants d'associés | Information | 6615 sans la moyenne des sommes laissées, ou sans taux limite (exercice que `@kledg/law` ne couvre pas) |
| Abandons de l'article 39, 1, 9° non retenus | À vérifier | Saisis pour un exercice clos hors du 31 décembre 2020 au 30 décembre 2023 |
| Crédits non imputés sur les acomptes | Information | Imputations A07 à A16 au-delà des acomptes dus |
| Dernier acompte des grandes entreprises | À vérifier | Chiffre d'affaires de 250 M€ ou plus |

## Écritures préparées

En **brouillon** seulement, jamais validées
(`lib/corporate-tax/prepare-corporate-tax-entries.service.ts`), droit
`entries:create` :

- **Charge d'impôt** : au dernier jour de l'exercice, journal OD, référence
  `IS-<année>`, débit du 695 « Impôts sur les bénéfices » et crédit du 444
  « État, impôts sur les bénéfices » de l'impôt et de la contribution sociale.
  Les crédits d'impôt se comptabilisent à part. Une fois validée, la charge
  est réintégrée par la ligne du 695 : l'impôt calculé ne change pas.
- **Paiement d'un acompte** de l'exercice suivant : à sa date, journal BQ,
  référence `IS-AC-<année>-<n>`, débit du 444 et crédit de la banque (le
  compte bancaire par défaut de la société, sinon le 512), dans l'exercice
  qui le paie (il doit exister).

Les comptes prennent le numéro du plan de l'exercice (695, 444000...),
créés au besoin. L'opération est **idempotente**, sous un verrou par société
et référence et le verrou de l'exercice : un brouillon identique est gardé,
un brouillon périmé est supprimé et préparé de nouveau, une écriture validée
n'est jamais modifiée (elle se corrige par contre-passation), un montant nul
ne crée rien.

## Dépôt enregistré

Une fois la déclaration déposée, « Enregistrer le dépôt » garde la date, le
résultat fiscal avant déficits, les déficits imputés, l'impôt aux taux de
l'article 219 et le taux réduit appliqué. L'exercice suivant s'en sert pour
ses déficits et ses acomptes.

Table `corporate_tax_returns` (migration
`20261104090000_corporate_tax_returns`) : une ligne par exercice
(`fiscalYearId` unique avec `companyId`, clé étrangère composite vers
l'exercice de la même société). Elle garde aussi les réponses du taux réduit,
les déficits saisis, les lignes à la main et les acomptes versés. Contraintes
de la base : déficits jamais négatifs, dépôt enregistré en entier ou pas du
tout, impôt et déficits imputés jamais négatifs, listes JSON. Table d'une
société : les quatre politiques `kledg_rls_*` sur `companyId`
([rls.md](rls.md)).

## Export

PDF (document de travail, jamais le formulaire officiel) et CSV (séparateur
« ; », virgule décimale, BOM UTF-8, cellules protégées contre les formules),
droit `reports:export`, limite `export`. Mêmes lignes, montants, acomptes,
contrôles, lignes à la main et sources que la page.

## Mode simple

L'accueil du mode simple affiche, à côté du bénéfice « Bénéfice depuis
janvier, avant impôt », la carte « Impôt sur les sociétés estimé » : l'impôt
de l'exercice en cours calculé comme ici sur les écritures passées, sans les
dividendes de filiales, avec la mention « Estimation sur le bénéfice depuis
janvier, à confirmer à la clôture ». Rien pour une société à l'impôt sur le
revenu ou sans régime ([mode simple](mode-simple.md)).

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/corporate-tax?fiscalYearId=&deadline=` | `reports:read` | La feuille de calcul d'un exercice (celui dont le solde est dû par défaut, ou celui d'une échéance du calendrier) |
| `GET /api/companies/[id]/corporate-tax/export?fiscalYearId=&format=pdf\|csv` | `reports:export` | Le document de travail |
| `PUT /api/companies/[id]/corporate-tax/inputs { fiscalYearId, capitalPaidUp?, naturalPersons75?, deficitsOpeningCents?, manualLines?, acomptesPaid?, partnerLoansAverageCents?, partnerRateBp? }` | `entries:create` | Réponses, déficits, lignes à la main, acomptes versés, sommes moyennes laissées par les associés et taux limite (en centièmes de pour cent, retenu seulement quand `@kledg/law` n'en donne pas) ; seuls les champs envoyés changent |
| `GET /api/companies/[id]/corporate-tax/vehicles` | `reports:read` | Registre des véhicules et taxes des dernières années civiles |
| `POST /api/companies/[id]/corporate-tax/vehicles`, `PUT` et `DELETE /api/companies/[id]/corporate-tax/vehicles/[vehicleId]` | `entries:create` | Ajoute, remplace (le véhicule entier) ou retire un véhicule |
| `PUT /api/companies/[id]/corporate-tax/filing { fiscalYearId, filedOn, resultBeforeDeficitsCents, deficitsImputedCents, corporateTaxCents, reducedRate }` | `entries:create` | Enregistre le dépôt |
| `DELETE /api/companies/[id]/corporate-tax/filing?fiscalYearId=` | `entries:create` | Retire l'enregistrement |
| `POST /api/companies/[id]/corporate-tax/entries { fiscalYearId, kind: charge }` ou `{ fiscalYearId, kind: acompte, number }` | `entries:create` | Brouillon de charge ou de paiement d'acompte (201 créé ou remplacé, 200 inchangé, validé ou nul) |

Outils MCP ([mcp.md](mcp.md)) : `get_corporate_tax` et
`list_company_vehicles` et `get_vehicle_allocation_statement` (lecture), `prepare_corporate_tax_entry`,
`save_corporate_tax_inputs` et `save_company_vehicle` (`kledg:write`). Aucun ne dépose ni
ne paie.

## Tests

- `lib/corporate-tax/__tests__/compute.test.ts` : exemples chiffrés, taux
  réduit et non éligible, question sans réponse, exercices de six et de
  dix-huit mois et en jours, arrondis, déficits avec le plafond de
  1 000 000 € et 50 %, contribution sociale et son seuil, réintégrations
  lues dans les comptes, régime des sociétés mères, acomptes (régularisation,
  exemption sous 3 000 €, société nouvelle, exercice court), solde, contrôles,
  liens avec le calendrier.
- `lib/corporate-tax/__tests__/corporate-tax.db.test.ts` (PostgreSQL, aussi
  avec `KLEDG_RLS=enforce`) : feuille de calcul d'une SAS, réponses, acomptes
  de l'exercice suivant, acomptes versés et compte 444, brouillons
  idempotents, dépôt et historique, déficits qui absorbent un bénéfice, SCI à
  l'impôt sur le revenu, régime manquant, dividendes d'une filiale à 60 %,
  accueil du mode simple, routes pour chaque rôle, contraintes de la base,
  fonds commercial, provision non déductible et société patrimoniale, SNC
  passée à l'IS sans acompte de référence, registre des véhicules (routes
  par rôle, contrôles, contraintes) avec le plafond d'amortissement et la
  limite des intérêts des comptes courants.
- `lib/corporate-tax/__tests__/vehicles-and-inputs.test.ts` : barèmes WLTP,
  NEDC et puissance, E85, exonérations, plafond d'amortissement des
  véhicules, intérêts des comptes courants, plafond du report en arrière et
  montants du 2039-SD, abandons de l'article 39, 1, 9°, imputations A07 à
  A16 et contribution sur les revenus locatifs, comparés à `@kledg/law`.
- `lib/corporate-tax/__tests__/law-rules.test.ts` : les règles gardées en
  local comparées à `@kledg/law` (plafond des déficits et abandons de
  créances, report en arrière, taux, contribution sociale, acomptes et
  lignes du 2571, plancher du dernier acompte, dispenses), titres de
  participation, mécénat, fenêtre du fonds commercial selon la clôture.
- `lib/corporate-tax/__tests__/forms.test.ts` : cases de la 2058-A et de la
  2033-B, 2058-B et 2033-D, régime des sociétés mères par régime, relevé
  2572 ligne à ligne, taxes sur les véhicules, nouveaux contrôles.
- `lib/corporate-tax/__tests__/profit-rules.test.ts` : taxe sur les actifs
  non professionnels (seuils, revenus passifs, contrôle, réintégration),
  fonds commercial, provisions non déductibles, SCS.
- `lib/mcp/__tests__/corporate-tax-tools.test.ts`,
  `components/features/corporate-tax/__tests__/corporate-tax-page.test.tsx`,
  `components/features/corporate-tax/__tests__/vehicles-page.test.tsx`,
  la matrice des autorisations et l'isolation des sociétés
  (`lib/rls/__tests__`).

## Sources

- [CGI, art. 219](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939) (taux ; I, a quinquies : titres de participation) et [BOI-IS-LIQ-20-10](https://bofip.impots.gouv.fr/bofip/2062-PGP.html/identifiant=BOI-IS-LIQ-20-10-20230621) (taux réduit des PME)
- [CGI, art. 209](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048847486) (déficits), [art. 220 quinquies](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738) (report en arrière) et [BOI-IS-DEF-10-30](https://bofip.impots.gouv.fr/bofip/2103-PGP.html/identifiant=BOI-IS-DEF-10-30-20130410)
- [CGI, art. 213](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373444) (impôt et taxes sur les véhicules non déductibles), [art. 39](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680) (2 : sanctions et pénalités ; 4 : dépenses somptuaires), art. 223 quater (approbation des dépenses somptuaires)
- [CGI, art. 145](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051203497) et [art. 216](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048831340) (régime des sociétés mères), [BOI-IS-BASE-10-10](https://bofip.impots.gouv.fr/bofip/4516-PGP.html/identifiant=BOI-IS-BASE-10-10-20200415)
- [CGI, art. 235 ter ZC](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031011715) (contribution sociale) et [BOI-IS-AUT-10-30](https://bofip.impots.gouv.fr/bofip/3493-PGP.html/identifiant=BOI-IS-AUT-10-30-20130318)
- [CGI, art. 1668](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033836779/) (acomptes et solde), [annexe III, art. 359](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006299811), [art. 1668 D](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000022178453) (versements de la contribution sociale), [art. 238 bis](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054402913) (mécénat), [BOI-IS-DECLA-20-10](https://bofip.impots.gouv.fr/bofip/3558-PGP.html) et [BOI-IS-DECLA-20-30](https://bofip.impots.gouv.fr/bofip/3564-PGP.html/identifiant=BOI-IS-DECLA-20-30-20200610) (sociétés nouvelles)
- [Liasse 2033-SD 2026](https://www.impots.gouv.fr/sites/default/files/formulaires/2033-sd/2026/2033-sd_5394.pdf) (tableau 2033-B-SD) et sa [notice n° 2033-NOT-SD](https://www.impots.gouv.fr/sites/default/files/formulaires/2033-sd/2026/2033-sd_5395.pdf) ; [liasse 2050 2026](https://www.impots.gouv.fr/sites/default/files/formulaires/2050-liasse/2026/2050-liasse_5320.pdf) (tableau 2058-A-SD) et sa [notice n° 2032-NOT-SD](https://www.impots.gouv.fr/sites/default/files/formulaires/2032-not-sd/2026/2032-not-sd_5323.pdf)
- Relevés [2571-SD](https://www.impots.gouv.fr/sites/default/files/formulaires/2571-sd/2026/2571-sd_5288.pdf) ([notice](https://www.impots.gouv.fr/sites/default/files/formulaires/2571-sd/2026/2571-sd_5289.pdf)) et [2572-SD](https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5285.pdf) ([notice](https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5286.pdf))
- [CIBS, art. L. 421-107](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603019) et L. 421-108 (taxes annuelles sur les véhicules)
- Formulaires [2065-SD](https://www.impots.gouv.fr/formulaire/2065-sd/impot-sur-les-societes), [2571-SD](https://www.impots.gouv.fr/formulaire/2571-sd/releve-dacompte-dis) et [2572-SD](https://www.impots.gouv.fr/formulaire/2572-sd/releve-de-solde)
- [CGI, art. 235 ter C](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542687) (taxe sur les actifs non professionnels, version en vigueur depuis le 21 février 2026 ; exercices clos à compter du 31 décembre 2026)
- CGI, art. 8, 206, 2, 3 et 4 (sociétés de personnes, sociétés civiles à activité commerciale, SCS) et [art. 50-0](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373853) (exclusions du régime micro, 2, c et d)
- PCG, liste des comptes (444, 695, 6582, 63514, 761) et art. 1031-3 (validation des écritures)

Les autres tableaux de la liasse (2033-D à 2033-G, 2065-SD) se préparent sur la page Liasse fiscale : voir [liasse-fiscale.md](liasse-fiscale.md).
