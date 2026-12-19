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
| `accounts-approval`, `accounts-filing` | approbation et dépôt des comptes | C. com. L225-100 par L227-1, R247-3, L123-5-1 |
| `social` | DSN, signalements | CSS R243-16, R243-20, R133-14 |
| `other` | le reste (facturation électronique, bénéficiaires effectifs, capitaux propres...) | non chiffré, texte affiché |

Une déclaration déposée à temps et payée en retard porte la majoration de paiement
(CGI 1731) ; déposée en retard, la majoration de dépôt (CGI 1728, 1731, 2). Une
déclaration due en ligne déposée autrement, ou un impôt payé autrement que par
télérèglement, ajoute la majoration de CGI 1738 (`electronicFilingSurcharge`).

## Règles de @kledg/law

Tous les taux, montants, étapes et dates viennent de `@kledg/law` par l'adaptateur
`lib/late-obligations/law.ts`, sous les noms de l'API prévue (`src/api/retards.ts` de
kledghq/law). Une règle pas encore publiée est marquée `LAW-MISSING` dans l'adaptateur et
répond `available: false` : la page et l'outil MCP l'affichent comme un avis, sans
montant, et les totaux disent qu'ils sont incomplets. Kledg n'écrit pas ces règles.

En attente (0.30.0) : `lateInterest`, `lateFilingSurcharge`, `latePaymentSurcharge`,
`officialAssessment`, `reassessmentLimit`, `penaltyRemission`, `claimDeadline`,
`rightToError`, `directorTaxLiability`, `socialLateSurcharge`,
`socialSurchargeRemission`, `dsnLatePenalty`, `accountsApprovalDeadline`. Déjà utilisées :
`lateDocumentFine`, `missingStatementFine`, `vatFormalityFine`, `accountsFilingSanction`,
`electronicFilingSurcharge`.

## Ce que la page montre

Pour chaque échéance : le risque aujourd'hui et dans 30, 90 et 180 jours si rien n'est
fait, la procédure de l'administration (mise en demeure, taxation d'office, recouvrement
forcé, délai de reprise, responsabilité du président) avec la prochaine étape, et les
actions (déposer ou payer et où, régulariser spontanément, indiquer une mise en demeure
reçue, demander un délai de paiement, une remise gracieuse, contester). Une mise en
demeure reçue s'enregistre dans le suivi (`formalNoticeReceivedOn` de
`PUT /api/companies/[id]/declarations/status`, outil `mark_declaration`) : elle change
l'étape de la majoration. Les courriers (délai de paiement, remise gracieuse) sont des
brouillons en texte que l'utilisateur complète et envoie : Kledg n'envoie rien, ne dépose
rien et ne paie rien. La page Échéances signale les obligations en retard de tous les
exercices.
