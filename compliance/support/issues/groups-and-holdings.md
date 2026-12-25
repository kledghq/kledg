# Groupes et holdings : intégration fiscale, sociétés étrangères contrôlées, actifs non professionnels

url: https://github.com/kledghq/kledg/issues/258
labels: enhancement, roadmap, accounting

La SASU simple n'a pas de filiale et n'appartient à aucun groupe. Pour les holdings et les groupes, en complément de #9 (conventions de trésorerie et refacturation) et #115 (comptes consolidés) :

- **Intégration fiscale** (CGI art. 223 A) : Kledg simule déjà le périmètre et le résultat d'ensemble ; il manque l'option, la déclaration du groupe (2058-A-SD à 2058-ES et neutralisations), la case groupe de la 2065, les acomptes et le solde de la société mère.
- **Sociétés étrangères contrôlées** (CGI art. 209 B) : la quote-part de bénéfice imposée en France et les documents joints à la déclaration.
- **Taxe sur les actifs non professionnels des sociétés patrimoniales** (CGI art. 235 ter C), pour les exercices clos à partir du 31 décembre 2026 : Kledg signale déjà une société susceptible d'y être soumise ; il manque l'assiette (valeur vénale des actifs à la clôture, contrôle par des personnes physiques), l'annexe et l'écriture.

La déclaration pays par pays et l'impôt minimum mondial (Pilier 2) restent hors du champ de Kledg.

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
