# Déclarations de TVA

Le guide d'utilisation (à quoi sert la fonctionnalité, étapes, règles
expliquées) est sur le site : [Les déclarations de TVA](https://www.kledg.com/fr/docs/declarations/les-declarations-de-tva).
Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation.

Kledg prépare la CA3 ou la CA12 d'une période depuis les écritures validées
(lignes, cases, contrôles, lignes à remplir à la main). Kledg ne dépose rien,
ne paie rien et ne transmet rien à l'administration.

Page : États, Déclarations de TVA (`/<société>/declarations-tva`, mode
expert). Code : `lib/vat-returns`. L'IS, la CFE et la CVAE ont leurs
propres modules ([impôt sur les sociétés](impot-societes.md),
[impôts locaux](impots-locaux.md)).

## Quelle déclaration

Le formulaire et la période suivent le régime de TVA de la société (champ
`vatRegime` ou historique des régimes, qui l'emporte sur la période qu'il
couvre) et les paramètres des échéances, par la même règle que le
calendrier (`vatFilingAt`, `lib/deadlines/engine.ts`) :

| Régime | Déclaration | Période | Source |
| --- | --- | --- | --- |
| Réel normal (et mini réel), jusqu'en 2026 | 3310-CA3-SD | Le mois ; le trimestre quand la TVA annuelle est inférieure à 4 000 € (option « trimestrielle » des paramètres des échéances) | CGI art. 287, 2 ; BOI-TVA-DECLA-20-20-10-10 |
| Réel normal, à partir de 2027 | 3310-CA3-SD | Le trimestre par défaut quand le chiffre d'affaires (comptes 70 des écritures validées) ne dépasse pas 1 000 000 € l'année civile précédente et 1 100 000 € l'année en cours ; le mois au-delà de 1 000 000 € l'année précédente, ou sur option (« Mensuelle » dans les paramètres des échéances). Au-delà de 1 100 000 € dans l'année, l'échéance l'indique (mois d'office dès le dépassement). La condition de 4 000 € de TVA disparaît | CGI art. 287, 3 et 3 bis (LEGIARTI000051190827) |
| Réel simplifié, jusqu'en 2026 | 3517-S-SD CA12 | L'année civile, avec deux acomptes en juillet (55 %) et en décembre (40 %). Pour un exercice qui ne finit pas le 31 décembre, l'exercice : déclaration dans les trois mois de la clôture, régime gardé jusqu'à la fin de l'exercice qui comprend le 31 décembre 2026. Kledg la prépare sur les jours de l'exercice, ainsi que les périodes de début et de fin du régime simplifié (du 1er janvier à la première clôture, de l'ouverture de l'exercice au 31 décembre quand le régime s'arrête, l'année civile sans clôture) | CGI art. 287, 3 (et NOTA de la version 2027) ; CIBS art. A161-28 et [D162-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049803740) ; BOI-TVA-DECLA-20-20-30-10 |
| Réel simplifié, à partir de 2027 | 3310-CA3-SD | Le trimestre par défaut, le mois sur demande : le régime simplifié de TVA est supprimé au 1er janvier 2027. Le trimestre suppose un chiffre d'affaires (comptes 70 des écritures validées) d'au plus 1 000 000 € l'année civile précédente et 1 100 000 € l'année en cours : au-delà de 1 000 000 € l'année précédente, Kledg passe au mois ; au-delà de 1 100 000 € dans l'année, l'échéance l'indique (mois d'office dès le dépassement) | loi n° 2025-127, art. 38 ; impots.gouv.fr |
| Franchise en base ; exonération sans opération taxable | Aucune | La page indique qu'il n'y a rien à déposer et, en franchise, compare le chiffre d'affaires aux plafonds (voir [Franchise en base](#franchise-en-base)). Une société exonérée qui a collecté de la TVA dans l'année ou l'année précédente, ou qui est partiellement redevable, dépose ses déclarations selon son régime | CGI art. 293 B ; BOI-TVA-DECLA-40 |
| Inconnu | Aucune | La page demande de renseigner le régime | |

Les périodes sont nommées comme les échéances du calendrier : `2026-09`
(CA3 de septembre), `2026-T3` (CA3 du 3e trimestre), `2026` (CA12 de
l'année). Une CA12 qui ne couvre pas l'année civile (exercice décalé, périodes
de début et de fin du régime simplifié, CIBS art. D162-2) porte la clé de son
échéance : `exercice-2026-06-30` (exercice clos le 30 juin 2026),
`periode-2025-07-01-2025-12-31` (période allant au 31 décembre). Ses jours
viennent du calendrier des échéances (`period` des échéances `tva-ca12`,
`rangePeriodsOf` dans `lib/vat-returns/periods.ts`) ; la dernière d'entre
elles n'annonce aucun acompte. Par défaut, la page ouvre la dernière période terminée dont la
déclaration n'est pas encore échue ; sinon la période en cours. Chaque
échéance de TVA de la page Échéances porte un lien « Préparer la
déclaration » vers sa période ; un acompte de juillet ou de décembre ouvre
la CA12 de l'année précédente, sur laquelle il est calculé.

En 2026, au réel simplifié, les échéances signalent les cas où la TVA se
déclare chaque mois sur CA3 : TVA due de l'année précédente supérieure à
15 000 € (CGI art. 287, 3 bis, version 2026 ; BOI-TVA-DECLA-20-20-30-10,
§ 250) et acquisitions intracommunautaires de biens (art. 287, 3 ter ;
§ 425), lues sur 4452 (hors 44528) avec une charge de classe 6 ou 2, ou sur
44527 pour une importation. Un avertissement seulement : Kledg ne change pas
le régime.

Non couvert : un changement de régime au milieu d'un
trimestre ou d'une année (la période reste celle du premier mois), les
déclarations des DOM.

À partir de 2027, aucun texte transitoire ne règle le cas d'une société
déposant déjà des CA3 mensuelles : Kledg applique le trimestre par défaut,
la société choisit « Mensuelle » si elle garde le mois.

## Franchise en base

La franchise se lit au régime de TVA en vigueur à la date de l'opération
(historique des régimes, sinon le champ `vatRegime` à `franchise`,
`lib/companies/vat-regime-on.ts`). Le champ `isVatExempt` désigne une
exonération (formation, santé), appliquée opération par opération : une
société exonérée peut facturer de la TVA.

- Ventes : une facture de vente avec TVA est refusée seulement si la société
  est en franchise à la date de la facture ; une franchise qui prend fin en
  cours d'année laisse facturer la TVA dès la date de changement.
- Achats : aucune TVA déductible en franchise (CGI art. 293 B ; CIBS
  art. L233-21 et L221-4, 1° à partir de 2027) ; la déduction reprend après
  la fin de la franchise.
- Plafonds (`lib/vat-returns/franchise.ts`), paramètres datés : CGI
  art. 293 B jusqu'au 31 décembre 2026, CIBS art. L233-9 et L233-10 à partir
  de 2027. 85 000 € (année précédente) et 93 500 € (année en cours), dont
  37 500 € et 41 250 € pour les prestations de services (comptes 704 à
  706) ; avocats, auteurs et artistes-interprètes 50 000 € / 55 000 € et
  35 000 € / 38 500 € (paramètre « Plafonds de la franchise en base » des
  échéances). Plafond de l'année de création proratisé (CGI art. 293 D, III ;
  CIBS art. L233-13).
- Contrôle (`franchise-check.service.ts`) : chiffre d'affaires des comptes 70
  des écritures validées, par jour, sans les lignes exonérées et les ventes
  taxées dans un autre État membre que disent les factures de vente de
  Kledg (CGI art. 293 D, I ; CIBS art. L233-14 et L233-15). Une vente
  comptabilisée sans facture ne se distingue que par le traitement de son
  compte 70 sur la page Coefficient de déduction de TVA : un compte
  « exclu » (débours, produits immobiliers ou financiers accessoires,
  subventions non imposables) est retiré ; un compte « exonéré » reste
  compté, car il peut porter des opérations immobilières, financières ou
  d'assurance qui comptent quand elles sont l'activité habituelle (293 D,
  I, B, 5° ; CIBS art. L233-16). Les lignes d'écriture ne portent aucun
  code de TVA. Dépassement l'année précédente : la
  franchise prend fin le 1er janvier ; dépassement dans l'année : le jour du
  dépassement (CIBS art. L233-3). Un avertissement sur la page des
  déclarations, la page Échéances et le widget du tableau de bord : Kledg ne
  change pas le régime.

## Ce que Kledg lit dans les comptes

Seules les **écritures validées** datées dans la période sont lues : la
validation rend l'écriture définitive (PCG art. 1031-3). Les écritures
d'à-nouveaux (journal AN), de clôture (journal CL) et de liquidation de la
TVA (référence `TVA-...`, ou toute écriture qui touche 4455, ou qui solde
44567 avec la TVA collectée ou déductible) ne sont pas des opérations de la
période et sont laissées de côté.

| Compte (PCG art. 1214-44 ; une subdivision compte comme sa racine, 445710 comme 44571) | Lecture |
| --- | --- |
| 4457 TVA collectée (44571), sauf 44574, 44578 et 44579 | TVA due sur les ventes de la période |
| 44579 TVA collectée due dans un autre État membre (guichet unique) | TVA des ventes à des particuliers taxées dans un autre État membre (CGI art. 258 A, 259 D et 259 B ; déclarée au guichet unique OSS, CGI art. 298 sexdecies G). Jamais sur la CA3 ni la CA12 : leur base va en E3 (biens) ou E2 (services) de la CA3, en 3A ou 03 de la CA12. Sous-compte de 44571 ouvert par Kledg (PCG art. 1131-1). Voir [guichet unique OSS](#guichet-unique-oss) |
| 44574 TVA collectée en attente d'encaissement | Pas encore due : les prestations de services sont taxées à l'encaissement (CGI art. 269, 2, c). Elle est déclarée quand le règlement de la facture la vire au 44571 ([factures et tiers](factures-et-tiers.md)) ; la page affiche le montant en attente |
| 4452 TVA due intracommunautaire | TVA autoliquidée : acquisitions intracommunautaires de biens (CGI art. 256 bis) et services d'un prestataire non établi en France (CGI art. 283, 2). La TVA déductible correspondante est au 4456 de la même écriture ; son sous-compte 44528 porte la TVA due au titre de l'article 283, 1, second alinéa (lignes B4 et AB), son sous-compte 44527 la TVA des importations (CGI art. 1695, II ; lignes A4, I1 à I6 et 24) |
| 44562 TVA sur immobilisations | TVA déductible, ligne 19 de la CA3, ligne 23 de la CA12 |
| 44566 TVA sur autres biens et services | TVA déductible, ligne 20 de la CA3 et de la CA12 |
| 44563 TVA transférée par d'autres entités | Autre TVA à déduire, ligne 21 de la CA3, ligne 25 de la CA12 |
| 44588 TVA déductible en attente de paiement | Pas encore déductible : TVA des prestations achetées, déductible une fois payées (CGI art. 271, I, 2). Elle est déduite quand le règlement de la facture la vire au 44566 ([factures et tiers](factures-et-tiers.md)) ; la page affiche le montant en attente |
| 44567 Crédit de TVA à reporter | Son solde débiteur au début de la période est le crédit reporté : ligne 22 de la CA3, ligne 24 de la CA12. Il se lit sur les écritures validées de l'exercice datées avant la période et ses à-nouveaux, plus les exercices précédents pas encore clôturés (le crédit de décembre se déclare en janvier, avant la clôture), plus la liquidation d'une période antérieure datée dans la période parce que la sienne était clôturée (date de pièce avant la période) |
| 44581 Acomptes, régime simplifié | Acomptes payés dans l'année : ligne 30 de la CA12 |
| 4455 Taxes à décaisser | Liquidation et paiement des déclarations, jamais une opération |
| 44586, 44587 | TVA sur factures non parvenues ou à établir : écritures d'inventaire, pas encore exigibles, laissées de côté |
| 44583 Remboursement de taxes sur le chiffre d'affaires demandé | Remboursement d'un crédit demandé sur le formulaire 3519 (ligne 26 de la CA3) : la liquidation le débite, le remboursement reçu le solde. Jamais une opération de la déclaration, laissé de côté |
| Tout autre compte 445 (44568, 44578 taxes assimilées, 44584, 445 seul...) | Signalé par les contrôles : Kledg ne sait pas sur quelle ligne le porter |

### Taux

Le grand livre porte des montants, pas des taux. Le taux de la TVA collectée
d'une écriture vient, dans l'ordre :

1. d'une **facture de vente** comptabilisée par Kledg : son détail de TVA par
   taux et ses lignes (biens ou services), réparties entre 44571 et 44574
   exactement comme l'écriture de la facture les a réparties
   (`lib/invoices/posting-plan.ts`) ;
2. du **virement de 44574 vers 44571** créé par un règlement : la TVA en
   attente de la facture, par taux, au prorata ;
3. sinon du **rapport entre la TVA et la base** de l'écriture (comptes 7
   pour les ventes, comptes 6 et 2 pour l'autoliquidation) : le seul taux
   français (20 %, 10 %, 5,5 % ou 2,1 %, CGI art. 278 à 281 nonies) dont la
   TVA sur cette base tombe juste à un centime près par ligne. Pour une
   société dont le siège est en Guadeloupe, en Martinique ou à La Réunion
   (code postal), 1,05 % s'y ajoute : le taux de la presse dans ces
   départements (CGI art. 298 septies ; CIBS art. L213-212 à partir de
   2027), ligne T2 de la CA3 et ligne 09 de la CA12.

Quand aucun taux ne convient (plusieurs taux dans une écriture sans
facture), le montant reste « à répartir » : il est compris dans le total de
la TVA brute, listé avec les écritures concernées, et les chiffres sont
marqués à corriger.

### Signes et régularisations

Le formulaire n'accepte jamais de montant négatif (notices des deux
formulaires). Kledg lit chaque écriture séparément :

- une écriture qui **diminue** la TVA collectée (avoir client, rabais) est
  une régularisation : sa base sur la ligne B5 de la CA3, sa TVA sur la
  ligne 21 de la CA3 ou 25 de la CA12 (« taxe acquittée sur des opérations
  pour lesquelles une réduction de prix a été consentie ») ;
- une écriture qui **diminue** la TVA déductible (avoir fournisseur) est de
  la TVA antérieurement déduite à reverser : ligne 15 de la CA3, ligne 18 de
  la CA12 ;
- une TVA autoliquidée annulée (avoir d'une acquisition) va en ligne 21 de
  la CA3 ou 25 de la CA12, en face de la TVA déductible reversée.

### Biens ou services pour l'autoliquidation

Une acquisition de **biens** (contrepartie en achats 60, sauf 604, ou en
immobilisations 2) va en B2 sur la CA3, et sa TVA en ligne 17 ; des
**services** (toute autre contrepartie) vont en A3 sur la CA3 et en AC sur la
CA12. La TVA des deux est taxée sur les lignes de taux (08, 9B, 09, T6 ;
5A, 6C, 06, 09 sur la CA12, sauf AC qui porte sa propre taxe) et déduite en
ligne 20 par le 44566 de la même écriture. Un service d'un prestataire établi
hors de l'Union européenne (Notion, GitHub) va aussi en A3 et en AC : la ligne
couvre tout prestataire non établi en France (CGI art. 259, 1° et 283, 2 ;
notices 3310-CA3-SD et 3517-S-SD 2026).

Un achat auprès d'un assujetti non établi en France dont la société est
redevable au titre du second alinéa de l'article 283, 1 (par exemple un bien
situé en France vendu par un fournisseur étranger) se comptabilise avec sa TVA
due au sous-compte **44528** du 4452 : Kledg le porte en B4 sur la CA3 et en AB
sur la CA12, taxé sur les lignes de taux, jamais en B2 ni en ligne 17.

Une importation, dont la TVA est autoliquidée sur la déclaration (CGI art.
1695, II, obligatoire depuis 2022), se comptabilise avec sa TVA due au
sous-compte **44527** du 4452 et sa TVA déductible au 44566 (ou 44562 pour
une immobilisation), dans l'écriture qui porte la base en charges (6) ou en
immobilisations (2). Kledg porte la base en A4, la taxe sur les lignes
d'importation I1, I2, I4 et I5 (20, 10, 5,5 et 2,1 %), et la TVA déduite de
ces écritures en ligne 24 (« dont TVA déductible sur importations »), comprise
dans les lignes 19 et 20 (notice 3310-CA3-SD 2026). Sans base dans l'écriture,
ou aux taux de 8,5 et 1,05 % (I3, I6), la TVA reste à répartir à la main. La
CA12 n'a pas de ligne d'importation : une société qui importe déclare au réel
normal (CGI art. 287, notice 3517-S-SD), et Kledg laisse cette TVA à répartir.

## Correspondance avec les formulaires

Formulaires et notices 2026 : 3310-CA3-SD (cerfa n° 10963*31, notice
n° 50449#29) et 3517-S-SD (cerfa n° 11417*27, notice n° 51306#18), règles
de BOI-TVA-DECLA-20-20 et BOI-TVA-DECLA-20-20-20-10. Les codes à quatre
chiffres sont ceux des cases du formulaire. « Calculé » : depuis les
comptes ; « Saisi » : montant saisi pour la période dans « Montants hors
comptabilité » ; « À remplir » : Kledg ne peut pas le savoir ; « Total » :
calculé depuis d'autres lignes, comme le formulaire.

### CA3 (3310-CA3-SD)

| Ligne | Case | Libellé | Kledg |
| --- | --- | --- | --- |
| A1 | 0979 | Ventes, prestations de services | Calculé : bases des ventes dont la TVA est au 44571 dans la période |
| A2 | 0981 | Autres opérations imposables | Calculé : cessions d'immobilisations (757, 775) et livraisons à soi-même d'immobilisations (72) seules dans leur écriture, achats en France autoliquidés au sous-compte 44526 ; les autres restent en A1, à déplacer |
| A3 | 0044 | Achats de prestations de services d'un assujetti non établi en France (283-2) | Calculé : autoliquidation 4452, contrepartie de services |
| A4 | 0056 | Importations (hors produits pétroliers) | Calculé : autoliquidation au sous-compte 44527, base |
| A5, B1, B3, E4 à E6, F1, F3 à F7, F9 | | Régimes suspensifs, produits pétroliers, énergie achetée ou vendue hors de France, importations sans TVA, acquisitions non taxées, achats en franchise (CGI art. 275), ventes d'un assujetti non établi, assujetti unique | Saisi (base), sinon à remplir : ni les comptes ni les factures ne distinguent ces opérations |
| B2 | 0031 | Acquisitions intracommunautaires | Calculé : autoliquidation 4452, contrepartie de biens |
| B4 | 0040 | Achats auprès d'un assujetti non établi en France (283-1) | Calculé : autoliquidation au sous-compte 44528 |
| B5 | 0036 | Régularisations | Calculé : base des avoirs clients |
| E1 | 0032 | Exportations hors UE | À remplir, depuis E2 |
| E2 | 0033 | Autres opérations non imposables | Calculé : ventes (comptes 70) sans aucune TVA, à répartir entre E1, E2 et F2, plus les prestations de services déclarées au guichet unique (notice : « ventes de services ... déclarées dans l'État membre de consommation via le mini-guichet unique ») |
| E3 | 0047 | Ventes à distance taxables dans un autre État membre au profit des personnes non assujetties, ventes B to C | Calculé : ventes de biens dont la TVA est au compte 44579 (biens selon les lignes de la facture, sinon comptes 701 à 703 et 707) |
| F2 | 0034 | Livraisons intracommunautaires (B to B) | À remplir, depuis E2 |
| 08 | 0207 | Taux normal 20 % | Calculé : base et taxe (ventes et autoliquidation) |
| 09 | 0105 | Taux réduit 5,5 % | Calculé |
| 9B | 0151 | Taux réduit 10 % | Calculé |
| T2 | 1110 | DOM au taux de 1,05 % | Calculé, pour une société de Guadeloupe, de Martinique ou de La Réunion |
| T6 | 1010 | France continentale au taux de 2,1 % | Calculé |
| I1, I2, I4, I5 | 0210, 0211, 0213, 0214 | Importations aux taux de 20, 10, 5,5 et 2,1 % | Calculé : base et taxe du sous-compte 44527 (I3 et I6, 8,5 et 1,05 % : à remplir) |
| 15 | 0600 | TVA antérieurement déduite à reverser | Calculé : avoirs fournisseurs |
| 5B | 0602 | Sommes à ajouter | À remplir |
| 16 | | Total de la TVA brute due (08 à 5B) | Total |
| 17 | 0035 | Dont TVA sur acquisitions intracommunautaires | Calculé : TVA des opérations de B2 |
| 19 | 0703 | Biens constituant des immobilisations | Calculé : 44562 |
| 20 | 0702 | Autres biens et services | Calculé : 44566 |
| 21 | 0059 | Autre TVA à déduire | Calculé : avoirs clients, autoliquidation annulée, 44563 |
| 22 | 8001 | Report du crédit de la ligne 27 précédente | Calculé : solde débiteur de 44567 au début de la période |
| 2C | 0603 | Sommes à imputer | À remplir |
| 23 | | Total TVA déductible (19 à 2C) | Total |
| 24 | 0710 | Dont TVA déductible sur importations | Calculé : 44562 et 44566 des écritures d'importation |
| 25 | 0705 | Crédit de TVA (23 - 16) | Total |
| TD | 8900 | TVA due (16 - 23) | Total |
| 26 | 8002 | Remboursement demandé (3519) | Le montant enregistré avec le dépôt, au plus la ligne 25 ; à remplir sinon |
| 27 | 8003 | Crédit à reporter (25 - 26) | Total |
| AA | | Crédit transféré à la société tête de groupe (CGI art. 1693 ter) | Total pour un membre de groupe saisi : la ligne 25, rien en ligne 27 |
| X5 | | Crédit d'accise sur les énergies imputé | Calculé depuis le crédit saisi (X4), au plus la ligne TD |
| 28 | 8901 | TVA nette due (TD - X5) | Total |
| 29 | 9979 | Taxes assimilées (annexe 3310 A) | Calculé sur la déclaration de décembre ou du 4e trimestre quand le registre des véhicules compte un véhicule utilisé dans l'année (lignes 117 et 118 de l'annexe, plus les autres taxes saisies) ; saisi, sinon à remplir |
| Z5 | | Accise sur les énergies due (Z4) | Saisi, sinon à remplir |
| AB | | Total acquitté par la société tête de groupe (28 + 29 + Z5) | Total pour un membre de groupe saisi |
| 32 | 9992 | Total à payer (28 + 29 + Z5 - AB) | Total |

### CA12 (3517-S-SD)

| Ligne | Case | Libellé | Kledg |
| --- | --- | --- | --- |
| 01, 3B, 4B, 4D | | Achats en franchise, produits pétroliers, ventes d'un assujetti non établi, énergie vendue hors de France | Saisi (base), sinon à remplir |
| 02 | 0032 | Exportations hors UE | À remplir, depuis 03 |
| 03 | 0033 | Autres opérations non imposables | Calculé : ventes sans TVA, à répartir entre 02, 03 et 04, plus les prestations de services déclarées au guichet unique |
| 3A | 0047 | Ventes à distance taxables dans un autre État membre au profit de personnes non assujetties | Calculé : ventes de biens dont la TVA est au compte 44579 |
| 04 | 0034 | Livraisons intracommunautaires | À remplir, depuis 03 |
| 5A | 0207 | Taux normal 20 % | Calculé : base et taxe (ventes et acquisitions intracommunautaires) |
| 06 | 0105 | Taux réduit 5,5 % | Calculé |
| 6C | 0151 | Taux réduit 10 % | Calculé |
| 09 | 0950 | Opérations imposables à un taux particulier | Calculé : 2,1 % en métropole, et 1,05 % pour une société des DOM (notice, ligne 09) |
| AB | 0040 | Achats auprès d'un assujetti non établi en France (283-1) | Calculé : autoliquidation au sous-compte 44528, base et taxe |
| AC | 0044 | Achats de prestations d'un assujetti non établi en France (283-2) | Calculé : autoliquidation de services, base et taxe |
| 11 | 0970 | Cessions d'immobilisations | Calculé quand la cession (757, 775) est seule dans son écriture ; à remplir sinon |
| 12 | 0980 | Livraisons à soi-même | Calculé quand la livraison d'immobilisation (72) est seule dans son écriture ; à remplir sinon |
| 13 | | Autres opérations imposables | Calculé : achats en France autoliquidés au sous-compte 44526 ; droits d'auteur à remplir |
| 16 | | Total de la taxe due (5A à 13) | Total |
| 17 | 0983 | Remboursements provisionnels obtenus | À remplir |
| 18 | 0600 | TVA antérieurement déduite à reverser | Calculé : avoirs fournisseurs |
| AD | 0602 | Sommes à ajouter | À remplir |
| 19 | | Total de la TVA brute due (16 + 17 + 18 + AD) | Total |
| 20 | 0702 | Déductions sur factures | Calculé : 44566 |
| 21 | 0704 | Déductions forfaitaires | À remplir (option) |
| 22 | | Total (20 + 21) | Total |
| 23 | 0703 | TVA déductible sur immobilisations | Calculé : 44562 |
| 24 | 0058 | Crédit antérieur non imputé et non remboursé | Calculé : solde débiteur de 44567 au début de l'année |
| 25 | 0059 | Omissions ou compléments de déductions | Calculé : avoirs clients, autoliquidation annulée, 44563 |
| AE | 0603 | Sommes à imputer | À remplir |
| 26 | | Total TVA déductible (22 + 23 + 24 + 25 + AE) | Total |
| 28 | 8900 | TVA due (19 - 26) | Total |
| 29 | 0705 | Crédit (26 - 19) | Total |
| 30 | 0018 | Acomptes payés et / ou restant dus | Calculé : débit net de 44581 dans l'année (colonne 1) ; les acomptes restant dus (colonne 2) sont à ajouter |
| 33 | | Solde dû (28 - 30) | Total |
| 34 | | Excédent de versement (30 - 28) | Total |
| 35 | 0020 | Solde excédentaire (29 + 34) | Total |
| X5 | 8103 | Crédit d'accise sur les énergies imputé | Calculé depuis le crédit saisi (X4), au plus la ligne 33 |
| 54 | 8901 | TVA nette due (33 - X5) | Total |
| 55 | | Taxes assimilées (36 à 94) | Calculé sur la CA12 d'un exercice civil quand le registre des véhicules compte un véhicule utilisé dans l'année (lignes 70B et 70C, plus les autres taxes saisies) ; saisi, sinon à remplir |
| Z5 | | Accise sur les énergies due (Z4) | Saisi, sinon à remplir |
| 56 | 9992 | Total à payer (54 + 55 + Z5) | Total |
| 57 | | Base des acomptes de l'année suivante : 16 - (11 + 12 + 22) | Total ; acompte de juillet 55 %, de décembre 40 %, aucun sous 1 000 € (BOI-TVA-DECLA-20-20-30-10) |

La CA12 n'a pas de ligne propre aux acquisitions intracommunautaires de
biens : Kledg les porte sur les lignes de taux avec les ventes. Les achats de
l'article 283-1 (ligne AB) sont lus sur le sous-compte 44528.

### Arrondis

Chaque base et chaque taxe est arrondie à l'euro le plus proche, 0,50 € et
plus comptant pour un (notices, « arrondis fiscaux ») ; les totaux
additionnent les lignes arrondies, comme le formulaire. La page affiche le
montant à saisir en euros et, quand il diffère, le montant exact des comptes
dessous. L'écart d'arrondi est passé par l'écriture de liquidation.

## Ce que Kledg ne peut pas savoir

Listé avec chaque déclaration (page, PDF, CSV, outil MCP) : les opérations
non comptabilisées ou comptabilisées après la préparation ; la ventilation
des ventes sans TVA (export, livraison intracommunautaire, exonération) ;
les autres opérations imposables (A2, lignes 11 et 12 de la CA12) ; les
importations sans base dans l'écriture ou aux taux des DOM ; les régimes particuliers
(TVA sur la marge des biens d'occasion, des agences de voyage et des
terrains à bâtir, DOM, Corse, produits pétroliers, droits d'auteur, anciens
taux) ; le coefficient de déduction des assujettis partiels et les
déductions limitées (véhicules de tourisme, logement) : Kledg reprend la TVA
comptabilisée en 4456 ; les taxes assimilées, l'accise sur les énergies et
les lignes du cadre A que les comptes ne distinguent pas, à saisir (voir
ci-dessous) ; les régularisations de déclarations antérieures (5B, 2C, AD,
AE) et la demande de remboursement.

### Montants hors comptabilité

Ce que la déclaration demande et que ni les comptes ni les factures ne
contiennent se saisit pour la période (table `vat_return_adjustments`,
`lib/vat-returns/adjustments.ts` et `adjustments.service.ts`, route
`PUT /api/companies/[id]/vat-returns/adjustments`, droit `entries:create`,
outil MCP `set_vat_return_adjustments`) : le crédit d'accise sur les
énergies constaté (X4), l'accise due (Z4), les taxes assimilées (ligne 29 de
la CA3, 55 de la CA12), l'appartenance à un groupe en paiement consolidé
(CGI art. 1693 ter, CA3 seulement : lignes AA et AB) et les bases des lignes
A5, B1, B3, E4 à E6, F1, F3 à F7, F9 (CA3) ou 01, 3B, 4B, 4D (CA12). Un
champ vide n'est pas répondu, sa ligne reste à remplir ; 0 est une réponse.
Une saisie remplace celles de la période ; rien de saisi supprime la ligne.
Les totaux (CA3 lignes 28 et 32, CA12 lignes 54 et 56) les reprennent,
vérifiés contre `ca3Totals` et `ca12Totals` de @kledg/law. Le formulaire
n'additionne rien au cadre A (`ca3CadreA`) : une base saisie ne change
aucune autre ligne ; une base de B3 ou F3 est à retirer de la ligne où
Kledg compte ces opérations (A3 ou B2, E2). L'écriture de liquidation
reste celle de la TVA (ligne TD, ligne 33) : le crédit d'accise imputé, les
taxes assimilées et l'accise ne sont pas dans les comptes de TVA, et le
crédit transféré à la tête de groupe reste au 44567.

Restent à la main : les lignes 5B, 2C, AD et AE (régularisations), la ligne
17 de la CA12, Y5 (reliquat du crédit d'accise), la ventilation de E2 ou 03.
La ligne 52 de la CA12 (crédit imputé sur les prochains acomptes, imprimé
3516) se saisit avec les acomptes de l'année suivante (voir Acomptes du
régime simplifié) ; sans saisie, elle reste à la main.

## Guichet unique OSS

Une vente à un particulier d'un autre État membre est taxée dans cet État
quand la société dépasse le seuil de 10 000 € de ventes à distance et de
services électroniques dans l'Union, ou a opté (CGI art. 258 A, 259 B et
259 D). Sa TVA se déclare et se paie en France sur la déclaration trimestrielle
du guichet unique (OSS, CGI art. 298 sexdecies G ; directive 2006/112/CE
art. 369a à 369k), pas sur la CA3 ni la CA12 (#190).

- **D'où viennent ces ventes** : les factures Stripe taxées dans un autre
  État membre ([factures et tiers](factures-et-tiers.md#import-stripe)) ;
  la facture garde l'État (`Invoice.vatCountry`, ISO 3166-1, un seul par
  facture). Kledg ne crée pas lui-même de facture au taux d'un autre État.
- **Comptabilisation** (`lib/invoices/posting-plan.ts`) : la TVA de chaque
  taux au crédit de 44579, ouvert dans l'exercice s'il manque, à la date de
  la facture. Jamais par 44574 : l'exigibilité à l'encaissement des
  services est une règle française ; l'OSS déclare la TVA du trimestre de
  l'opération. Un achat ne porte jamais la TVA d'un autre État.
- **Déclaration OSS du trimestre** (`lib/vat-returns/oss-return.ts`,
  `oss-return.service.ts`) : les factures de vente de l'État dont
  l'écriture est validée, datées dans le trimestre, par État membre, taux,
  biens ou services (art. 369g) : base et TVA. Les ventes du trimestre ne
  sont jamais négatives : un avoir (ou un remboursement) d'une vente du
  même trimestre vient en moins ; celui d'une vente d'un trimestre
  précédent est une **correction** de ce trimestre, déclarée dans la
  déclaration du trimestre de l'avoir, par État et trimestre corrigé, en
  montant de TVA (art. 369g, 4 ; règlement d'exécution 282/2011 art. 61 ;
  Commission, *Guide to the VAT One Stop Shop*, juillet 2026, questions 11
  à 13 : « a correction to the One Stop Shop VAT return for the period in
  which the supply was declared », la partie des ventes « cannot be
  negative » ; impots.gouv.fr : dans les 3 ans suivant la date limite de
  dépôt). Le trimestre corrigé est celui de la facture créditée
  (`creditedInvoiceId`) ou du paiement Stripe remboursé (sa ligne, ou la
  ligne de virement qui le contient) ; un avoir dont la vente est inconnue
  est une correction d'un trimestre à préciser. Le solde d'un État (ventes
  plus corrections) peut être négatif : cet État le rembourse, il ne se
  déduit jamais de ce qui est dû aux autres (à payer : la somme des soldes
  positifs). La TVA d'un taux se partage entre lignes de
  biens et de services au prorata de leurs bases. Échéance : le dernier jour
  du mois qui suit le trimestre (art. 369f et 369i). Sont aussi donnés les
  factures du trimestre pas encore comptées (non comptabilisées ou en
  brouillon) et le crédit net de 44579 sur le trimestre, à comparer aux
  ventes plus les corrections : un écart vient d'une écriture passée à la main sur ce compte.
- **Paiements Stripe sans facture** (Checkout, Payment Links) passés avec
  la taxe d'un autre État membre ([factures et tiers](factures-et-tiers.md#paiements-sans-facture-stripe-tax)) :
  leur écriture validée compte aussi, avec les taux lus chez Stripe (biens
  quand la vente est en 701 à 703 ou 707, sinon services).
- Kledg prépare, l'utilisateur dépose et paie sur impots.gouv.fr
  (espace professionnel, guichet unique OSS). La carte de la page des
  déclarations ne s'affiche que pour une société qui a eu de telles ventes.
- **Export et échéance** : la carte exporte le trimestre en CSV
  (`lib/vat-returns/export-oss-return.service.ts`, par État membre, taux,
  biens ou services, corrections et soldes) pour la saisie sur le guichet
  unique. Le calendrier des échéances porte chaque trimestre à partir de la
  première vente passée au compte 44579, déclaration néant comprise, au jour
  de `ossReturnDueDate` de @kledg/law (règle `tva-oss`).
- **Lieu de la vente** (`lib/invoices/oss-threshold.service.ts`) : une vente
  à distance de biens est située par `distanceSalePlace`, un service par
  `digitalServicePlace` (CGI art. 258 A et 259 D), à défaut par le seuil de
  `distanceSalesThreshold` (CIBS art. L232-16 à partir de 2027).

## Assujettis partiels : coefficient de déduction

Une société qui réalise des opérations taxées et des opérations exonérées
(organisme de formation, CGI art. 261, 4, 4° a) déduit sa TVA par le
coefficient de déduction ([organisme de formation](organisme-de-formation.md)) :
la page affiche le coefficient de taxation provisoire de l'année à porter
ligne 22A de la CA3 (25A de la CA12). La régularisation de l'année
précédente (référence `COEF-TVA-<année>`) est lue à part : un complément de
déduction va ligne 21 de la CA3 (25 de la CA12), une TVA à reverser ligne 15
(18 de la CA12), comme le disent les notices 2026.

## Contrôles

`lib/vat-returns/checks.ts`. Un contrôle « à corriger » rend les chiffres
incomplets : la page et le mode simple parlent alors d'estimation.

| Contrôle | Gravité | Règle |
| --- | --- | --- |
| Écritures en brouillon datées dans la période | À corriger | Seules les écritures validées sont déclarées ; le brouillon de liquidation de la période n'est pas compté. Lien vers les brouillons |
| Opérations bancaires non rapprochées dans la période (hors opérations refusées) | À corriger | Leurs écritures, et leur TVA, manquent peut-être. Lien vers le rapprochement |
| Taux non déterminé | À corriger | La TVA de l'écriture ne correspond à aucun taux unique |
| Comptes de TVA non lus | À corriger | Mouvements sur un compte 445 que la déclaration ne lit pas |
| Comptes de TVA soldés | À vérifier | À la fin de la période, hors liquidation de la période, chaque groupe (4457, 4452, 44562, 44566) doit porter exactement les montants déclarés ; un écart vient d'une déclaration précédente non passée en écriture |
| 4455 et paiement précédent | À vérifier | Une fois l'échéance précédente passée, le paiement soldant le compte 4455 doit correspondre au montant de la déclaration précédente enregistrée |
| Crédit reporté | À vérifier | Le solde de 44567 au début de la période doit reprendre le crédit de la déclaration précédente enregistrée (ligne 27 de la CA3, 51 de la CA12) |
| TVA en attente d'encaissement | Information | Montant au 44574, déclaré quand les clients paieront |

## Écriture de liquidation

« Préparer l'écriture » (droit `entries:create`) crée un **brouillon** au
journal OD daté du dernier jour de la période, référence `TVA-<formulaire>-<période>`
(`TVA-CA3-2026-09`), dans l'exercice qui contient ce jour
(`lib/vat-returns/settlement.ts`, PCG art. 1214-44) :

- débit de chaque compte de TVA collectée (4457 sauf 44574) et de 4452 par
  son mouvement net de la période, crédit de 44562, 44566 et 44563 par le
  leur : les comptes de la période sont soldés ;
- crédit de 44567 par le crédit reporté utilisé, et, sur une CA12, de 44581
  par les acomptes payés ;
- crédit de 44551 « TVA à décaisser » par le montant dû du formulaire, ou
  débit de 44567 par le crédit à reporter (le crédit utilisé et le crédit
  reporté se compensent sur une seule ligne de 44567) ;
- sur une CA3 dont le crédit est remboursé en tout ou partie (#173), débit
  de 44583 « Remboursement de taxes sur le chiffre d'affaires demandé »
  par le remboursement demandé (ligne 26) : seul le reste (ligne 27 = ligne
  25 - ligne 26, notice 3310-NOT-CA3-SD n° 50449#29) va au 44567. Un crédit
  dont le remboursement est demandé ne peut plus être imputé (CGI, ann. II,
  art. 242-0 E ; BOI-TVA-DED-50-20-10 § 80) ;
- l'arrondi à l'euro au 658 « Pénalités et autres charges » ou au 758
  « Indemnités et autres produits ».

Les comptes nommés par leur racine prennent le numéro du plan de l'exercice
(445510, 445670...), créés au besoin. L'opération est **idempotente**, sous
un verrou par société et période et le verrou de l'exercice : un brouillon
identique est gardé, un brouillon périmé (une écriture ajoutée depuis) est
supprimé et préparé de nouveau, une liquidation validée n'est jamais
modifiée (elle se corrige par contre-passation). Kledg ne valide jamais
l'écriture : elle se valide une fois la déclaration déposée. Les autres
lignes à remplir à la main ne sont pas dans l'écriture. Le remboursement
demandé vient du dépôt enregistré : un brouillon préparé avant se met à
jour avec « Mettre à jour le brouillon ».

## Dépôt enregistré

Une fois la déclaration déposée sur impots.gouv.fr, « Enregistrer le
dépôt » garde la date de dépôt, le montant payé (ligne 28 de la CA3, 33 de
la CA12), le crédit reporté (ligne 27, 35) et, sur une CA3, le
remboursement demandé sur le formulaire 3519 (ligne 26). La période
suivante s'en sert pour les contrôles du 4455 et du crédit reporté ; la
liste des périodes marque les périodes déposées.

Règles du remboursement demandé (`lib/vat-returns/record-vat-filing.service.ts`,
erreurs 400 en français) : une CA3 seulement (sur la CA12, la demande se
fait sur la déclaration, cadre VII), en euros entiers comme toute ligne du
formulaire, jamais avec un montant à payer, et au plus le crédit de la
période (ligne 25) ; le reste du crédit se reporte ligne 27 (notice
3310-NOT-CA3-SD n° 50449#29, lignes 26 et 27). Les montants minimaux d'une
demande (760 € pour un mois ou un trimestre, 150 € pour décembre ou le
quatrième trimestre : notice, ligne 26 ; BOI-TVA-DED-50-20-10 § 40 à 60)
sont rappelés sous la case, pas imposés. Le formulaire 3519 se dépose à
part sur impots.gouv.fr ; Kledg en prépare les chiffres (ci-dessous).

## Documents joints à la déclaration

`lib/vat-returns/annexes.ts`, montrés sur la page, dans le PDF et le CSV ;
Kledg ne dépose aucun d'eux.

- **Annexe 3310-A, taxes sur les véhicules de tourisme.** Les taxes
  annuelles sur les émissions de CO2 et de polluants d'une année civile se
  déclarent et se paient en janvier de l'année suivante, au régime mensuel
  ou trimestriel comme sans TVA (CIBS, art. D. 421-48 et
  [A. 421-49](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049804002),
  qui déroge au mois d'avril de l'art. A. 161-28 ; BOI-AIS-MOB-10-30-10
  § 360) : sur l'annexe 3310-A de la déclaration de décembre ou du 4e
  trimestre. Kledg reprend les taxes de l'année du registre des véhicules
  ([impôt sur les sociétés](impot-societes.md)), chaque taxe arrondie à
  l'euro (CIBS, art. L. 171-3, `cibsTaxRoundedToEuro`), sur les lignes 117
  (case 4323) et 118 (case 4313) (`touristVehicleTaxLine`) ; le total de
  l'annexe (`annex3310A`, avec les autres taxes saisies dans « Montants
  hors comptabilité ») va ligne 29. Au régime simplifié, les mêmes taxes
  vont lignes 70B et 70C de la CA12 d'un exercice civil, comptées ligne 55
  (CIBS, art. D. 161-27). Un exercice décalé les déclare sur ses jours :
  Kledg le signale par un contrôle, sans les calculer. L'échéance
  « Taxes N sur les véhicules de tourisme » (règle `taxes-vehicules`)
  suit le jour de la déclaration de décembre ou du 4e trimestre, celui de
  la CA12, ou la fin de janvier sans déclaration de TVA. Le mois de
  janvier de l'art. A. 421-49, absent de @kledg/law, est dans
  `lib/vat-returns/law-missing.ts`.
- **Annexe 3310-A, taxe sur les imprimés publicitaires.** La taxe des
  dépenses d'une année civile (compte 6236, `printedAdvertisingTax`, page
  [Taxes diverses](taxes-diverses.md)) est exigible à la fin de l'année
  (CIBS, art. L454-34) et se déclare, au régime mensuel ou trimestriel,
  entre le 15 et le 24 avril suivant (CIBS, art. D. 454-9, D. 161-27 et
  A. 161-28) : Kledg la porte sur la ligne 47 de l'annexe de la
  déclaration de mars ou du 1er trimestre de l'année suivante (base : les
  dépenses, 1 %, `annex3310A`), comptée ligne 29. Au régime simplifié, elle
  va sur la ligne 47 (code 4213) de la CA12 de l'exercice qui comprend le
  31 décembre de l'année des dépenses (le mois de mars suivant jusqu'aux
  dépenses de 2024), comptée ligne 55. La déclaration et la ligne viennent
  de `printedAdvertisingReturn` et `printedAdvertisingTaxLine`. Ne la
  saisissez plus dans « Montants hors comptabilité ».
- **Demande de remboursement 3519.** Sur une CA3 avec un crédit (ligne
  25) : le remboursement enregistré avec le dépôt, sinon une simulation sur
  tout le crédit, la case R plafonnée au crédit et le minimum imprimé sur
  le formulaire, 760 € en cours d'année et 150 € pour décembre ou le
  4e trimestre (`vatRefund3519`, CGI ann. II art. 242-0 C), le crédit qui
  reste à reporter ligne 27 (`vatCreditAfterRefundRequest`, art. 242-0 E),
  le mandat authentique au-delà de 5 300 € et le moment du dépôt (art.
  242-0 A et 242-0 C). Sur la CA12, la demande est au cadre VII.
- **Avis d'acompte 3514.** Sur la CA12 qui annonce les acomptes de l'année
  suivante : pour chacun (55 % en juillet, 40 % en décembre de la ligne
  57), la ligne 01 (l'acompte dû, ou l'acompte réduit saisi), la ligne 02
  (pour le premier, le crédit de la ligne 52 de la CA12, imprimé 3516 ; pour
  le suivant, l'excédent laissé par le précédent ; notice 3514 cadre 1,
  BOI-TVA-DECLA-20-20-30-20 § 360 à 370 et 440), la ligne 03 à payer et la
  majoration de 5 % d'un retard (`vatInstalment3514`). Aucun acompte sous
  1 000 € de ligne 57, ni après la dernière CA12 (2026).

## Acomptes du régime simplifié

`lib/vat-returns/instalments.ts` (pur) et `instalments.service.ts`. Les
acomptes de juillet (55 %) et de décembre (40 %) d'une année se calculent
sur la ligne 57 de la CA12 de l'exercice précédent (CGI art. 287, 3,
`simplifiedRegimeInstalments`). Kledg la connaît :

- quand cette CA12 est enregistrée comme déposée dans Kledg : la ligne 57
  calculée est gardée avec le dépôt (`vat_return_filings.instalmentBase`,
  migration `20270305090000_vat_instalments_reimbursed_vehicles`) ;
- sinon quand l'utilisateur la saisit une fois pour l'année
  (`vat_instalment_bases.previousVat`) ; une saisie l'emporte.

Ligne 57 connue, exercice civil : le calendrier des échéances garde les
deux acomptes avec leur montant et sans condition, ou n'en garde aucun sous
1 000 € (dispense de l'art. 287, 3), quel que soit le réglage « acomptes de
TVA » (comme l'acompte de CFE). Inconnue : l'échéance garde sa condition
écrite et invite à saisir la ligne 57. Un exercice qui ne finit pas le
31 décembre garde la règle de CGI ann. II art. 242 septies A.

Saisis avec l'année (`vat_instalment_bases`, une ligne par société et
année, politiques `kledg_rls_*`) :

- la ligne 52 de la CA12 précédente (crédit imputé sur les acomptes,
  imprimé 3516) : la CA12 la reprend (`ca12Totals`,
  `creditOnNextInstalmentsCents`, elle diminue la ligne 51) et la ligne 02
  du premier avis 3514 aussi ;
- un acompte réduit de juillet ou de décembre (modulation de l'art. 287, 3,
  quatrième alinéa) : il va en ligne 01 de l'avis 3514. Kledg ne décide pas
  la réduction : il rappelle la condition (TVA du semestre inférieure d'au
  moins 10 % à l'acompte, déclaration datée et signée remise au plus tard
  à l'échéance ; `instalmentReduction`, LAW-MISSING) et la majoration de
  5 % de la part non versée si la TVA de l'année la contredit (CGI art.
  1731 ; montant de `vatInstalment3514` sur cette part) et l'intérêt de
  retard (CGI art. 1727) ;
- la TVA que la société estime pour l'année (`estimatedYearVat`) : la
  ligne 04 de chaque avis 3514 (suspension, notice point D) la compare aux
  acomptes déjà versés, ceux que les comptes montrent au 44581 avant le mois
  de l'avis, à défaut les acomptes déclarés sur les avis précédents
  (`vatInstalment3514`, option `suspension`). L'estimation est celle de la
  société.

Le montant « TVA à payer » d'un acompte (mode simple, prévision de
trésorerie) est la ligne 03 de l'avis 3514.

Table `vat_return_filings` (migration
`20261103090000_vat_return_filings`) : une ligne par société et période
(`periodKey` unique avec `companyId`), contraintes de la base sur le
formulaire et la forme de la période, l'ordre des dates, des montants
jamais négatifs et jamais les deux à la fois, un remboursement
(`refundAmount`, migration `20261225090000_vat_refund_requested`) jamais
négatif, seulement sur une CA3 et sans montant à payer. Table d'une société : les
quatre politiques `kledg_rls_*` sur `companyId` ([rls.md](rls.md)).

## Export

PDF (document de travail, jamais le formulaire officiel) et CSV
(séparateur « ; », virgule décimale, BOM UTF-8, cellules protégées contre
les formules), droit `reports:export`, limite `export`. Mêmes lignes, cases,
montants, contrôles, ce qu'il reste à remplir et sources que la page.

## Mode simple

L'accueil du mode simple affiche « TVA à payer le ... » avec le montant de
la déclaration de l'échéance suivante calculé ici, et la mention « D'après
votre déclaration de septembre 2026 », quand ses contrôles passent ; sinon
l'estimation d'après les comptes 445 et la mention « Estimation, à
confirmer » ([mode simple](mode-simple.md)). Pour un acompte du régime
simplifié, le montant est la ligne 03 de son avis 3514 : 55 % (juillet) ou
40 % (décembre) de la ligne 57 de la CA12 précédente, moins le crédit de la
ligne 52, ou l'acompte réduit saisi.

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/vat-returns?period=` | `reports:read` | La déclaration préparée d'une période (la prochaine due par défaut) |
| `GET /api/companies/[id]/vat-returns/oss?quarter=` | `reports:read` | La déclaration OSS d'un trimestre (`aaaa-Tn`, le dernier trimestre écoulé par défaut) |
| `GET /api/companies/[id]/vat-returns/oss/export?quarter=` | `reports:export` | La déclaration OSS d'un trimestre en CSV, à saisir sur le guichet unique d'impots.gouv.fr |
| `GET /api/companies/[id]/vat-returns/export?period=&format=pdf\|csv` | `reports:export` | Le document de travail |
| `POST /api/companies/[id]/vat-returns/settlement { period }` | `entries:create` | L'écriture de liquidation en brouillon (201 créée ou remplacée, 200 inchangée ou déjà validée) |
| `PUT /api/companies/[id]/vat-returns/filing { period, filedOn, amountDueCents, creditCents, refundCents? }` | `entries:create` | Enregistre le dépôt |
| `DELETE /api/companies/[id]/vat-returns/filing?period=` | `entries:create` | Retire l'enregistrement |
| `GET /api/companies/[id]/vat-returns/instalments?year=` | `reports:read` | Les acomptes du régime simplifié d'une année et leurs avis 3514 |
| `PUT /api/companies/[id]/vat-returns/instalments { year, previousVatCents?, creditCents?, julyCents?, decemberCents? }` | `entries:create` | Ce que les acomptes demandent hors comptabilité ; remplace l'année, rien de saisi la retire |
| `GET /api/companies/[id]/vat-returns/eu-vat-refund?year=` | `reports:read` | La demande de remboursement de la TVA payée dans un autre État membre (`euVatRefundClaim`) : achats marqués avec la TVA de cet État, au compte 4671, par État avec le minimum, dernier jour le 30 septembre de l'année suivante |
| `GET /api/companies/[id]/vat-returns/eu-goods-register` | `reports:read` | Le registre des biens déplacés entre États membres sans vente (CGI art. 286 quater, CIBS art. L216-42 et L216-43) : mouvements saisis, registre dû ou non à leur date (`euGoodsRegister`), amendes (`vatFormalityFine`, CGI art. 1788 A) |
| `POST /api/companies/[id]/vat-returns/eu-goods-register { situation, memberState, movedOn, description, quantity?, valueCents?, counterparty?, closedOn? }` | `entries:create` | Enregistre un mouvement du registre |
| `DELETE /api/companies/[id]/vat-returns/eu-goods-register/[movementId]` | `entries:create` | Supprime un mouvement du registre |

Outils MCP ([mcp.md](mcp.md)) : `get_vat_return`, `get_oss_return`,
`get_eu_statements`, `get_eu_vat_refund`, `get_eu_goods_register` et
`get_vat_instalments` (lecture), `prepare_vat_settlement`,
`set_vat_return_adjustments`, `set_vat_instalments` et
`manage_eu_goods_register` (brouillons et saisies). Aucun ne dépose ni ne
paie.

## Tests

- `lib/vat-returns/__tests__/compute.test.ts` : exemples chiffrés, CA3
  mensuelle à plusieurs taux, autoliquidation intracommunautaire de biens et
  de services, TVA sur immobilisation, crédit reporté, avoirs, TVA sur les
  encaissements, taux non déterminé, CA12 avec acomptes, solde dû,
  excédent et base des acomptes suivants, arrondis, écritures de
  liquidation, ventes déclarées au guichet unique (E3, E2, 3A, 03).
- `lib/vat-returns/__tests__/oss-return.test.ts` : trimestres et échéances
  OSS, lignes par État, taux et nature, avoirs du trimestre, corrections
  des trimestres précédents et soldes par État.
- `lib/invoices/__tests__/stripe-import.db.test.ts` (PostgreSQL) : facture
  Stripe taxée en Autriche importée, passée au 44579, déclaration OSS par la
  route.
- `lib/vat-returns/__tests__/periods-and-checks.test.ts` : périodes par
  régime et par l'historique, passage de 2026 à 2027, franchise, liens avec
  le calendrier, contrôles.
- `lib/vat-returns/__tests__/vat-returns.db.test.ts` (PostgreSQL, aussi avec
  `KLEDG_RLS=enforce`) : deux mois de comptes, liquidation idempotente,
  dépôts, contrôles, exports, franchise, accueil du mode simple, routes
  pour chaque rôle, contraintes de la base.
- `lib/mcp/__tests__/vat-return-tools.test.ts`,
  `components/features/vat-returns/__tests__/vat-return-page.test.tsx`,
  la matrice des autorisations et l'isolation des sociétés
  (`lib/rls/__tests__`).

## Sources

- [Formulaire 3310-CA3-SD, cerfa n° 10963*31](https://www.impots.gouv.fr/sites/default/files/formulaires/3310-ca3-sd/2026/3310-ca3-sd_5377.pdf) et [notice n° 50449#29](https://www.impots.gouv.fr/sites/default/files/formulaires/3310-ca3-sd/2026/3310-ca3-sd_5426.pdf)
- [Formulaire 3517-S-SD CA12, cerfa n° 11417*27](https://www.impots.gouv.fr/sites/default/files/formulaires/3517-s-sd/2026/3517-s-sd_5291.pdf) et [notice n° 51306#18](https://www.impots.gouv.fr/sites/default/files/formulaires/3517-s-sd/2026/3517-s-sd_5424.pdf)
- [BOI-TVA-DECLA-20-20](https://bofip.impots.gouv.fr/bofip/911-PGP.html/identifiant=BOI-TVA-DECLA-20-20-20220216) (déclaration des opérations et paiement), [BOI-TVA-DECLA-20-20-20-10](https://bofip.impots.gouv.fr/bofip/2883-PGP.html/identifiant=BOI-TVA-DECLA-20-20-20-10-20150603) (contenu des déclarations), [BOI-TVA-DECLA-20-20-10-10](https://bofip.impots.gouv.fr/bofip/1001-PGP.html/identifiant=BOI-TVA-DECLA-20-20-10-10-20230118) (dates), [BOI-TVA-DECLA-20-20-30-10](https://bofip.impots.gouv.fr/bofip/2418-PGP.html/identifiant=BOI-TVA-DECLA-20-20-30-10-20230118) (régime simplifié), [BOI-TVA-DECLA-40](https://bofip.impots.gouv.fr/bofip/218-PGP.html/identifiant=BOI-TVA-DECLA-40-20170705) (franchise)
- [CGI, art. 287](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048826856) (déclarations), [art. 293 B](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000045035275) (franchise en base), art. 269, 2, c (exigibilité des services), art. 256 bis et 283 (autoliquidation), art. 278 à 281 nonies (taux)
- CGI, art. 298 sexdecies G (guichet unique), art. 258 A, 259 B et 259 D (ventes à distance et services aux particuliers de l'Union) ; [directive 2006/112/CE, art. 369a à 369k](https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32006L0112) (régime de l'Union)
- [Suppression du régime simplifié de TVA au 1er janvier 2027](https://www.impots.gouv.fr/actualite/le-regime-simplifie-dimposition-la-tva-est-supprime-compter-du-1er-janvier-2027)
- PCG, art. 1214-44 (comptes de taxes sur le chiffre d'affaires) et art. 1031-3 (validation des écritures)
