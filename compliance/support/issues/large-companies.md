# Entreprises au-delà de la petite taille : CVAE, commissaire aux comptes, rapport de gestion et contributions

url: https://github.com/kledghq/kledg/issues/260
labels: enhancement, roadmap, accounting

La SASU simple reste une micro ou petite entreprise, avec un chiffre d'affaires bien inférieur à 500 000 €. Au-delà, plusieurs obligations apparaissent :

- **CVAE** (CGI art. 1586 quater, 1586 sexies, 1679 septies) : la liquidation 1329-DEF et les acomptes 1329-AC sont déjà calculés ; il manque le solde après acomptes, les cases du relevé, les écritures et l'échéance sans réglage préalable.
- **Contribution sociale sur l'IS** (CGI art. 235 ter ZC) au-delà de 763 000 € d'impôt : calculée, mais le solde 2572 ne déduit pas les acomptes versés.
- **Taxe sur la publicité imprimée** (CIBS art. L454-29) au-delà de 763 000 € de chiffre d'affaires : `annex3310A` de `@kledg/law` calcule la ligne, Kledg ne remplit pas encore la 3310-A.
- **Rapport de gestion** (C. com. art. L232-1) pour une moyenne ou grande entreprise : Kledg le rédige déjà ; il manque le tableau des **délais de paiement** (C. com. art. L441-14 et D441-6), par tranche de retard, à partir des factures.
- **Commissaire aux comptes** (C. com. art. L227-9-1) : les seuils de bilan, chiffre d'affaires et effectif sur deux exercices, que Kledg lit déjà pour la catégorie de taille.
- **Taxe annuelle incitative sur les flottes d'au moins 100 véhicules** (CIBS art. L421-94 et L421-132-4).
- **C3S** (CSS art. L137-30) à partir de 19 millions d'euros de chiffre d'affaires, **déclaration des prix de transfert 2257-SD** (CGI art. 223 quinquies B) à partir de 50 millions et **contribution exceptionnelle des grandes entreprises** (loi n° 2025-127, art. 48) à partir d'un milliard : `@kledg/law` a déjà `form2065ExceptionalContribution`.

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
