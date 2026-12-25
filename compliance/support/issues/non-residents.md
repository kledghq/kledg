# Paiements à des non-résidents : retenues à la source et TSCA

url: https://github.com/kledghq/kledg/issues/261
labels: enhancement, roadmap

La SASU simple ne paie que des résidents français. Quand elle verse des sommes à l'étranger, la loi met à sa charge des retenues :

- **Retenue à la source sur les dividendes versés à un associé non résident** (CGI art. 119 bis, 2, 187 et 1672) : Kledg applique un taux provisoire ou le taux conventionnel saisi ; il manque les taux de l'article 187 dans `@kledg/law`, le taux de 75 % pour les États non coopératifs, les formulaires 5000 et 5001 et les cases de l'IFU pour les non-résidents.
- **Retenue à la source sur les honoraires, redevances et prestations payés à un non-résident** (CGI art. 182 B et 1671 A), déclarée et payée sur la 2494-SD : Kledg connaît le pays du fournisseur mais ne calcule pas la retenue.
- **Taxe spéciale sur les conventions d'assurance due par l'assuré** (CGI art. 991, 1004 et 1708) quand l'assureur est établi à l'étranger sans représentant fiscal (2787-SD).

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
