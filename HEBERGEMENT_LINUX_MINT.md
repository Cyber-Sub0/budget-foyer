# Héberger Budget du foyer sur Linux Mint avec Tailscale

Cette procédure garde PostgreSQL sur le PC Linux Mint et rend l'application accessible uniquement aux appareils autorisés dans ton réseau Tailscale. Elle ne configure ni nom de domaine public, ni redirection de port sur la box.

## 1. Vérifier Linux Mint

Dans le Terminal du PC Linux Mint, exécute :

```bash
cat /etc/linuxmint/info
hostname -I
```

Garde le résultat. Ne partage aucun mot de passe.

## 2. Installer Node.js

Le projet demande Node.js 18 ou plus récent. La méthode ci-dessous installe Node.js 22 avec `nvm` :

```bash
sudo apt update
sudo apt install -y curl ca-certificates
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
node --version
npm --version
```

La commande `node --version` doit afficher une version `v22...`.

## 3. Installer PostgreSQL et créer la base

```bash
sudo apt install -y postgresql postgresql-contrib
sudo systemctl enable --now postgresql
sudo -u postgres psql
```

Dans l'invite `psql`, crée un compte dédié à l'application et la base :

```sql
CREATE ROLE budget_app LOGIN;
\password budget_app
CREATE DATABASE budget OWNER budget_app;
\q
```

`\password` demande le mot de passe de façon interactive. Il ne faut pas le mettre dans une commande ni le partager.

## 4. Copier les fichiers du projet

Sur Windows, depuis PowerShell, crée une archive du projet (sans `node_modules` ni mot de passe) :

```powershell
Compress-Archive -Path 'Budget du foyer.html', public, BDD, server.js, package.json, package-lock.json, .env.example, .gitignore, README.md, HEBERGEMENT_LINUX_MINT.md -DestinationPath "$HOME\Desktop\budget-du-foyer-linux.zip" -Force
```

Copie `budget-du-foyer.zip` sur le PC Linux Mint, par exemple avec une clé USB. Sur Linux, décompresse-le :

```bash
mkdir -p ~/apps/budget-du-foyer
unzip ~/Downloads/budget-du-foyer-linux.zip -d ~/apps/budget-du-foyer
cd ~/apps/budget-du-foyer
```

Adapte le chemin si le fichier ZIP est ailleurs.

## 5. Créer les tables et le foyer

Dans le dossier du projet sur Linux :

```bash
psql -h 127.0.0.1 -U budget_app -d budget -W -f BDD/schema_budget_foyer.sql
psql -h 127.0.0.1 -U budget_app -d budget -W -f BDD/initialiser_foyer.sql
```

Entre le mot de passe `budget_app` à chaque demande. La deuxième commande affiche l'identifiant du foyer : note-le.

## 6. Configurer Tailscale

Installe Tailscale avec son installateur Linux officiel, puis connecte le PC avec le compte Tailscale que tu utiliseras sur tes autres appareils :

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
tailscale ip -4
```

Installateur officiel : <https://tailscale.com/download/linux>.

Note l'adresse `100.x.x.x` affichée. Installe aussi Tailscale sur les appareils qui doivent accéder au budget et connecte-les au même réseau privé.

## 7. Configurer les secrets et lancer l'application

Crée le fichier de configuration local :

```bash
cp .env.example .env
nano .env
```

Dans `.env`, configure les valeurs suivantes :

```dotenv
PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=budget
PGUSER=budget_app
PGPASSWORD=REMPLACE_PAR_TON_MOT_DE_PASSE
BUDGET_FOYER_ID=IDENTIFIANT_NOTE_A_L_ETAPE_5
HOST=ADRESSE_TAILSCALE_DU_PC
ALLOWED_HOSTS=localhost,127.0.0.1,ADRESSE_TAILSCALE_DU_PC
PORT=3000
```

Remplace les valeurs en majuscules par le mot de passe saisi à l'étape 3, l'identifiant du foyer et l'adresse Tailscale. Enregistre dans `nano` avec `Ctrl+O`, Entrée, puis quitte avec `Ctrl+X`. Protège le fichier et installe les dépendances :

```bash
chmod 600 .env
npm ci
npm start
```

Dans un autre terminal du PC Linux, vérifie la connexion :

```bash
curl http://ADRESSE_TAILSCALE_DU_PC:3000/api/health
```

Le résultat attendu est `{"status":"ok","database":"connected"}`. Sur un autre appareil connecté à Tailscale, ouvre `http://ADRESSE_TAILSCALE_DU_PC:3000`.

## 8. Migrer les données existantes

Sur le PC Windows, ouvre `Budget du foyer.html` à son emplacement d'origine, puis **Réglages → Exporter JSON**. Dans l'application ouverte via l'adresse Tailscale, colle le contenu dans **Réglages** et choisis **Importer**.

## Sécurité et démarrage automatique

- Ne partage pas ton réseau Tailscale avec des personnes non autorisées : l'application n'a pas de comptes intégrés.
- N'utilise qu'un seul onglet/appareil à la fois : chaque sauvegarde synchronise l'état complet et une session ancienne pourrait écraser les changements récents d'une autre.
- N'ouvre pas le port 3000 sur ta box et ne rends pas PostgreSQL accessible sur le réseau.
- Le serveur est lié à l'adresse Tailscale indiquée dans `.env`, pas à toutes les interfaces réseau.
- Garde le terminal `npm start` ouvert pendant l'utilisation. Après avoir confirmé que l'application et la base fonctionnent, on pourra configurer ensemble son démarrage automatique avec `systemd`.
