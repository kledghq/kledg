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
| `third-party-return` | DAS2, IFU | CGI 1736 (non chiffré) |
| `accounts-approval`, `accounts-filing` | approbation et dépôt des comptes | C. com. L227-9, L225-100 écarté par L227-1, R247-3, L123-5-1 |
| `social` | DSN, signalements | CSS R243-12, R243-16, R243-20 |
| `other` | le reste (facturation électronique, bénéficiaires effectifs, capitaux propres...) | non chiffré, texte affiché |

Une déclaration déposée à temps et payée en retard porte la majoration de paiement
(CGI 1731) ; déposée en retard, la majoration de dépôt (CGI 1728, 1731, 2). Une
déclaration due en ligne déposée autrement, ou un impôt payé autrement que par
télérèglement, ajoute la majoration de CGI 1738 (`electronicFilingSurcharge`).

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
