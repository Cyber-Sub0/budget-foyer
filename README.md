# Budget du foyer

L'interface se trouve dans `public/`. Le serveur local Node.js sert cette interface et conserve les données dans PostgreSQL ; le navigateur ne reçoit jamais les identifiants de la base.

## Préparation

1. Créez la base PostgreSQL `budget`, puis exécutez `BDD/schema_budget_foyer.sql`.
2. Exécutez `BDD/initialiser_foyer.sql` dans cette base et notez l'identifiant retourné.
3. Copiez `.env.example` vers `.env`. Ajustez `PGUSER`, ajoutez votre mot de passe dans `PGPASSWORD` et renseignez l'identifiant dans `BUDGET_FOYER_ID`.
4. Dans un terminal à la racine du projet, exécutez `npm ci`, puis `npm start`.
5. Ouvrez `http://127.0.0.1:3000`. Vérifiez la connexion avec `http://127.0.0.1:3000/api/health`.

Par défaut, le serveur écoute uniquement sur `127.0.0.1`. Pour un hébergement sur Linux Mint accessible à tes appareils, suis le guide [HEBERGEMENT_LINUX_MINT.md](./HEBERGEMENT_LINUX_MINT.md). Il utilise Tailscale et lie le serveur à l'adresse privée Tailscale plutôt que de l'exposer sur le réseau public. Ne configure aucune redirection de port sur ta box. Garde le fichier `.env` privé.

L'application synchronise son état complet avec la base à chaque modification. Pour éviter qu'une session ancienne n'écrase les changements d'une autre, n'utilise qu'un seul onglet/appareil à la fois.

## Récupération des données locales existantes

Ouvrez `Budget du foyer.html` depuis son emplacement d'origine pour retrouver les données du navigateur, puis utilisez **Réglages → Exporter JSON**. Dans l'application servie par Node.js, collez cette sauvegarde et choisissez **Importer**. L'import remplace les données du foyer configuré.
