# TVA : franchise en base, activités exonérées et taxe sur les salaires

url: https://github.com/kledghq/kledg/issues/267
labels: enhancement, roadmap, accounting

La SASU simple est redevable de la TVA sur tout son chiffre d'affaires. Deux situations sortent de ce cadre :

- **Franchise en base** (CGI art. 293 B jusqu'en 2026, CIBS art. L233-9 ensuite) : Kledg suit déjà les plafonds et prévient quand ils sont dépassés ; il faudrait, dès ce jour, facturer la TVA et prévoir les déclarations sans modifier l'historique du régime à la main, et distinguer ventes de biens et prestations pour les deux plafonds.
- **Activités exonérées ou hors champ** (santé, enseignement, finance, holding) :
  - **régularisations de la TVA déduite** (CGI ann. II art. 207 et 209) : coefficient de déduction, biens d'investissement, changement d'affectation. Kledg les calcule déjà ; il manque l'échéance avec la déclaration d'avril et les écritures des transferts entre secteurs à partir de 2027 ;
  - **taxe sur les salaires** (CGI art. 231, CGI ann. III art. 369) : la déclaration annuelle 2502-SD et les relevés 2501-SD sont calculés à partir de bases saisies ; il faudrait lire les bulletins que Kledg calcule, déduire les relevés payés et produire les formulaires.

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
