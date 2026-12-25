# Échanges avec l'Union européenne et importations : DES, état récapitulatif, OSS, TVA à l'importation

url: https://github.com/kledghq/kledg/issues/257
labels: enhancement, roadmap, accounting

La SASU simple vend et achète en France. Dès qu'elle facture un client d'un autre État membre ou importe des biens, la TVA demande d'autres déclarations :

- **Déclaration européenne de services** (CGI art. 289 B, III jusqu'en 2026, CIBS art. L216-46 ensuite) : par client européen et numéro de TVA (déjà sur la facture), le total mensuel des prestations autoliquidées et le fichier pour le portail des douanes.
- **État récapitulatif des livraisons intracommunautaires de biens** (CGI art. 289 B, CIBS art. L216-46 et L216-8) : sans lui, l'exonération peut être refusée à partir de 2027.
- **Guichet unique OSS** (CGI art. 298 sexdecies G, 258 A, 259 D) : Kledg prépare déjà la déclaration trimestrielle par État, taux et nature ; il manque l'échéance au calendrier et l'export du fichier pour le portail.
- **TVA à l'importation autoliquidée** (CGI art. 1695) : déjà portée en A4, I1 à I6 et ligne 24 de la CA3 ; il manque les lignes I3 et I6 et la ventilation sur la CA12.
- Sur la CA3, la ventilation des opérations non imposables entre exportations (E1) et livraisons intracommunautaires (F2), que les factures permettent de faire.

L'enquête statistique EMEBI et les déclarations en douane restent hors du champ de Kledg.

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
