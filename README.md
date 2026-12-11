# LocalSearch

Prototype de navigateur web distant : l'interface s'ouvre dans un navigateur ordinaire et Chromium tourne côté serveur.

## Déploiement Render

1. Crée un **Web Service** sur Render et connecte ce dépôt GitHub.
2. Choisis l'environnement **Docker**.
3. Ajoute les variables d'environnement :
   - \`LOCALSEARCH_PASSWORD\` : un mot de passe long et unique.
   - \`SESSION_SECRET\` : une chaîne aléatoire longue (au moins 32 caractères).
   - \`NODE_ENV\` : \`production\`
4. Déploie le service. Le port est fourni par Render via \`PORT\`.

## Limites importantes

- Ceci est un prototype, pas un navigateur complet.
- Le service doit rester protégé par mot de passe. Ne publie pas un navigateur distant sans contrôle d'accès.
- Les sessions et navigateurs sont conservés en mémoire : un redémarrage les ferme.
- Le contrôle réseau bloque les destinations privées courantes, mais ne constitue pas une isolation réseau suffisante contre toutes les formes de SSRF ou de DNS rebinding. Pour une utilisation publique, ajoute une isolation réseau au niveau de l'infrastructure, des quotas, une limitation de débit et une surveillance.
- Chromium consomme beaucoup de mémoire. Les offres gratuites peuvent manquer de ressources ou arrêter le service après une période d'inactivité.
- La saisie clavier est limitée aux caractères et touches courantes ; ce prototype ne gère pas tous les téléchargements, fenêtres ou sites interactifs.

Ne stocke jamais de secrets dans le dépôt Git.
