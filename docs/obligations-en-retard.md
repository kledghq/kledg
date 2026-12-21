# Obligations en retard

Page `/[companyId]/obligations-en-retard`, API `GET /api/companies/[id]/late-obligations`
(droit `reports:read`), outil MCP `list_late_obligations`. Code : `lib/late-obligations`.
Guide utilisateur : sur le site (www.kledg.com/fr/docs).

## Ce qui est en retard

Une échéance du calendrier ([échéances](echeances.md)) est en retard quand, après le jour
où elle est due (le délai supplémentaire du dépôt en ligne compris), la déclaration ou le
paiement qu'elle demande manque, ou a été fait après ce jour. Les dates viennent du suivi
des déclarations et des modules qui en sont la source (déclarations de TVA, IS,
approbation des comptes). La recherche part du premier exercice tenu dans Kledg, ou de la
création de la société si elle est postérieure. Une échéance non due n'est jamais en
retard ; la clôture d'une période et une demande de remboursement ne sont pas des
obligations.

## Régimes de pénalités

`lib/late-obligations/regimes.ts` classe chaque règle du calendrier :

| Régime | Échéances | Textes |
|---|---|---|
| `tax-return` | CA3, CA12, liasse, 1329-DEF, 1447-C et M, taxe sur les salaires, 2777, 2494, taxes sur les véhicules | CGI 1727, 1728 ; LPF L66 à L68 |
| `tax-payment` | acomptes et solde d'IS, acomptes de TVA, de CVAE et de CFE, CFE | CGI 1727, 1731 |
| `tax-document` | DECLOYER, 2062 | CGI 1729 B |
| `statement-1763` | 2067 | CGI 1763 |
| `vat-statement` | état récapitulatif des biens, DES | CGI 1788 A |
| `third-party-return` | DAS2, IFU | CGI 1736, I, 1 et 2 (`undeclaredSumsFine` sur le montant indiqué dans le suivi des échéances, à défaut sur les sommes lues dans Kledg : honoraires des bénéficiaires à déclarer de la page Honoraires versés, dividendes versés dans l'année de la page Dividendes versés) |
| `accounts-approval`, `accounts-filing` | approbation et dépôt des comptes | C. com. L227-9, L225-100 écarté par L227-1, R247-3, L123-5-1 |
| `social` | DSN, signalements | CSS R243-12, R243-16, R243-20 |
| `other` | le reste (facturation électronique, bénéficiaires effectifs, capitaux propres...) | non chiffré, texte affiché |

Une déclaration déposée à temps et payée en retard porte la majoration de paiement
(CGI 1731) ; déposée en retard, la majoration de dépôt (CGI 1728, 1731, 2). Une
déclaration due en ligne déposée autrement, ou un impôt payé autrement que par
télérèglement, ajoute la majoration de CGI 1738 (`electronicFilingSurcharge`).
La CFE, impôt établi par voie de rôle, porte en cas de paiement tardif la majoration de
CGI 1731 B seule : l'intérêt de retard de CGI 1727 n'y est pas ajouté.

## Règles de @kledg/law

Tous les taux, montants, étapes et dates viennent de `@kledg/law`, appelé par des imports
nommés dans l'adaptateur `lib/late-obligations/law.ts` : `lateInterest`,
`lateFilingSurcharge`, `inaccuracySurcharge`, `latePaymentSurcharge`,
`officialAssessment`, `reassessmentLimit`, `penaltyRemission`, `claimDeadline`,
`rightToError`, `directorTaxLiability`, `taxFraudOffence` (CGI, LPF, CRPA),
`socialLateSurcharge`, `socialSurchargeRemission`, `dsnLatePenalty` (CSS),
`accountsApprovalDeadline`, `accountsFilingSanction` (C. com.), et les amendes
`lateDocumentFine`, `missingStatementFine`, `vatFormalityFine`,
`electronicFilingSurcharge`. Kledg n'écrit pas ces règles.

Quand la bibliothèque ne donne pas de règle pour le cas (`applicable: false`), la ligne
répond `available: false`, raison `no-rule`, avec l'article : la page affiche « Kledg ne
calcule pas ce cas », l'outil MCP le liste dans `summary.notComputed`, et les totaux disent
qu'ils sont incomplets. Cas connus : la majoration de paiement de la CFE (CGI 1731 B, la
bibliothèque renvoie la CFE aux impôts par rôle de CGI 1730, qui ne la visent pas), la
taxation d'office de la CVAE, de la CFE, de la retenue à la source et des taxes sur les
véhicules (LPF L66), le délai de reprise de la taxe sur les salaires, des taxes sur les
véhicules et de la retenue à la source, l'intérêt de retard dont le décompte commence avant
2018, le délai de réclamation des impôts directs locaux (LPF R*196-2).

Taxation d'office absente : pour la CVAE, la CFE, la retenue à la source (2777, 2494) et les
taxes sur les véhicules, l'étape « Pas de taxation d'office » dit pourquoi : LPF L66 ne vise
pas ces déclarations, l'évaluation d'office de L73 ne vise que les bénéfices et celle de L74
l'opposition à un contrôle. L'administration rectifie alors par la procédure contradictoire
(LPF L55) jusqu'à la fin de son délai de reprise (`reassessmentLimit`, LPF L174 pour la CFE
et la CVAE ; sans règle pour la retenue et les taxes sur les véhicules, dit comme tel), et
la majoration de dépôt tardif de CGI 1728 s'applique. La bibliothèque n'a pas de règle pour
L73 ni L55 : le texte est cité sans calcul.

La date suivante où un montant augmente (« passe à ... le ... ») est lue dans la loi : le
premier jour où le même calcul, fait plus tard, donne davantage. Le dernier jour pour payer
les cotisations et obtenir aussi la remise de la majoration complémentaire est lu de la même
façon dans `socialSurchargeRemission`.

## Paie et DSN

Pour une DSN mensuelle en retard, les cotisations sont celles indiquées dans le suivi des
échéances, sinon la part salariale et patronale des lignes collectées par l'Urssaf des
bulletins calculés dans Kledg ; l'effectif de la pénalité est le nombre de bulletins du
mois. Sans paie calculée, la majoration demande le montant et la pénalité est donnée pour
un salarié, comme un minimum (« au moins »). Les cotisations sont considérées payées avec
la DSN, le jour de son dépôt, sauf date de paiement indiquée dans le suivi. Un signalement
d'évènement tardif n'est pas chiffré.

## Ce que la page montre

Pour chaque échéance : le risque aujourd'hui (intérêt, majorations, amendes, chacun avec
son étape et le jour où il augmente) et dans 30, 90 et 180 jours si rien n'est fait, la
procédure de l'administration (mise en demeure, taxation d'office, recouvrement forcé,
délai de reprise, injonction, prolongation de l'approbation) avec la prochaine étape, la
responsabilité personnelle du président (LPF L267 ; le délit de fraude fiscale de CGI 1741
pour information seulement), et les actions (déposer ou payer et où, régulariser
spontanément, corriger une déclaration déposée avec le droit à l'erreur, indiquer une mise
en demeure reçue, demander un délai de paiement, une remise gracieuse ou une transaction,
contester avec le délai de réclamation). Une mise en
demeure reçue s'enregistre dans le suivi (`formalNoticeReceivedOn` de
`PUT /api/companies/[id]/declarations/status`, outil `mark_declaration`) : elle change
l'étape de la majoration. Les courriers (délai de paiement, remise gracieuse) sont des
brouillons en texte que l'utilisateur complète et envoie : Kledg n'envoie rien, ne dépose
rien et ne paie rien. La page Échéances signale les obligations en retard de tous les
exercices.

## Déclarations rectificatives

Section de la même page (`lib/late-obligations/corrective-return.ts`, service
`corrective-returns.service.ts`, table `corrective_returns`, route
`/api/companies/[id]/corrective-returns`, outils MCP `list_corrective_returns` et
`prepare_corrective_return`). Pour les déclarations que Kledg prépare et que le suivi dit
déposées (CA3, CA12, liasse avec la 2065 et la 2572, 1447-C et M, DAS2, 2777) :

- l'utilisateur signale une erreur, ou Kledg propose une rectificative quand des écritures
  de la période ont été validées après le jour du dépôt et que les droits recalculés
  (`vatReturnForDeadline`, `buildCorporateTax`) diffèrent de ceux déposés, ou ne se
  recalculent pas encore ;
- le coût de rectifier aujourd'hui vient de @kledg/law : la différence de droits,
  `lateInterest` (réduit de 50 % par la rectificative spontanée, CGI 1727 V ; aucun intérêt
  pour l'IS dans la limite du vingtième de la base, CGI 1727 II 4), et pour comparaison le
  même intérêt réduit de 30 % en cas de régularisation pendant un contrôle (LPF L62),
  `inaccuracySurcharge` selon le comportement indiqué par l'utilisateur (CGI 1729),
  `rightToError` (CRPA L123-1), `lateDocumentFine` pour une 1447 (CGI 1729 B),
  `reassessmentLimit` pour la date limite, `claimDeadline` quand la correction est en
  faveur de la société, `undeclaredSumsFine` pour les sommes omises d'une DAS2 (CGI 1736, I, 1 :
  50 %, aucune amende pour une première infraction réparée avant la fin de l'année du dépôt).

Kledg prépare un brouillon ; il ne dépose jamais la rectificative. Les pages TVA, IS, CFE,
DAS2 et dividendes renvoient à cette section quand une rectificative est proposée ou en
brouillon.
