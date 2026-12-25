# Seuils d'effectif : 11, 20, 50 et 250 salariés

url: https://github.com/kledghq/kledg/issues/259
labels: enhancement, roadmap

Certaines obligations ne naissent qu'au-delà d'un effectif (calculé selon CSS art. L130-1, avec le délai de cinq ans pour le franchissement). Kledg calcule déjà les seuils de l'employeur pour le bulletin ; il manque les obligations qu'ils déclenchent :

- **11 salariés : versement mobilité** (CGCT art. L2333-64, L2333-67, L2531-2). Calculé sur le bulletin à partir du taux saisi, mais pas encore écrit dans la DSN (il bloque l'export).
- **20 salariés : obligation d'emploi des travailleurs handicapés** (C. trav. art. L5212-2 et L5212-5) et sa déclaration annuelle dans la DSN.
- **50 salariés : participation** (C. trav. art. L3322-2), avec la formule de la réserve spéciale (art. L3324-1) à partir du résultat fiscal et des capitaux propres ; **index de l'égalité professionnelle** (C. trav. art. L1142-8) ; **participation à l'effort de construction** (CCH art. L313-1, CGI art. 235 bis), 0,45 % des salaires ou la cotisation de 2 % sur le bordereau 2485-SD.
- **250 salariés : contribution supplémentaire à l'apprentissage** (C. trav. art. L6242-1). La fonction existe dans `@kledg/law` (`apprenticeshipSurcharge`), Kledg ne l'appelle pas.

Le comité social et économique (11 salariés) et le règlement intérieur (50 salariés) restent hors du champ d'un logiciel comptable.

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
