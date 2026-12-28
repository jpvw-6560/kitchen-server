# Cuisine Server

Application web privée de gestion de recettes, d'ingrédients, de menus hebdomadaires et de médias, construite avec Node.js/Express et MySQL.

Le projet est un monolithe simple :

- **Backend** : Node.js, Express 4, MySQL via `mysql2/promise`, upload de fichiers avec Multer.
- **Frontend** : page unique statique (`public/index.html`, `public/app.js`, `public/style.css`), JavaScript vanilla sans framework ni étape de build.
- **Base de données** : MySQL/MariaDB, schéma initialisé et migré automatiquement par `config/database.js` au démarrage en mode production.
- **Déploiement** : lancement direct (`npm start`) ou Docker.

## 🎯 Fonctionnalités disponibles

### Recettes
- Création, modification, duplication et suppression de recettes.
- Champs disponibles : nom, type (`Plat`, `Dessert`, `Sauce`, `Confiture`), description, difficulté, temps de préparation, nombre de personnes, conseils du chef, favori.
- **Ingrédients en texte libre** (`ingredients_texte`) : un ingrédient par ligne, avec possibilité de regrouper les sous-préparations (`Pour la béchamel`, `Pour la vinaigrette`, `Pour les vitoulets`, etc.).
- **Recette en texte libre** (`preparation`) : préparation complète étape par étape.
- Compatibilité avec les anciennes données relationnelles (`plat_ingredients`, `preparations`).
- Composants principaux : féculent, légume et protéine sélectionnables parmi les ingrédients existants, avec création rapide d'un ingrédient depuis le formulaire.
- Nombre de convives affiché « Pour X personnes » sur la fiche recette.
- Duplication d'une recette avec choix du nouveau nom via une boîte de dialogue intégrée.
- Vue **Recettes** avec :
  - filtres par type (Plats, Desserts, Sauces, Confitures) ;
  - recherche par nom, description ou ingrédient ;
  - tri A-Z, par temps ou par difficulté ;
  - affichage de la photo principale et des informations de la recette.
- Vue **Favoris / Toutes mes recettes** avec :
  - filtre par type et recherche par nom ;
  - vignette photo sur chaque carte ;
  - compteur de réalisations (`×`) ;
  - accès au calendrier annuel de chaque recette ;
  - icône de visualisation/édition selon le mode.
- **Fiche recette mode cuisine** en plein écran :
  - sur PC/tablette : ingrédients à gauche (1/3) et recette à droite (2/3), avec ligne de séparation ;
  - sur GSM : une seule section à la fois, avec boutons « Vers la recette → » et « ← Vers les ingrédients » ;
  - lecture d'une éventuelle vidéo de la recette ;
  - affichage des conseils du chef.
- **Visualisation complète en lecture seule** : en mode édition désactivé, tous les champs sont consultables mais non modifiables.
- **Mode édition** activable depuis la barre de navigation pour afficher les actions d'édition/création.

### Ingrédients
- Liste alphabétique des ingrédients regroupés par catégories.
- Recherche instantanée par nom.
- Création, modification et suppression d'ingrédients.
- Gestion des catégories : création, renommage et suppression.
- Catégories et unités disponibles configurables dans `config/config.js`.

### Calendrier des menus
- Vue hebdomadaire avec navigation semaine précédente/suivante et retour à la semaine courante.
- Planification d'un plat par jour avec nombre de personnes et notes.
- Modification et suppression du menu d'un jour.
- Recherche de recette dans la modale de planification par nom ou ingrédients principaux.
- Bouton **Suggestions** dans la modale de planification pour choisir un plat délaissé et le sélectionner directement pour la date en cours.
- Création rapide d'une recette depuis la modale de menu.
- Vidage de la semaine complète (en mode édition).
- Indicateur du nombre de fois où un plat a été proposé au cours des 6 derniers mois.
- Bouton **Suggestions** : affiche tous les plats triés du moins au plus réalisé, avec leur vignette et leur nombre de réalisations ; chaque plat dispose d'un bouton **Choisir** ouvrant « Planifier un menu » avec la recette présélectionnée et une date modifiable.

### Calendrier annuel par recette
- Accessible depuis les cartes de la vue Favoris via l'icône 📅.
- Affichage des 12 mois d'une année.
- Un petit plat 🍽️ marque les jours où la recette a été réalisée ; rien sur les autres jours.
- Liste déroulante pour changer de recette directement dans le calendrier annuel.
- Navigation par année avec boutons précédent/suivant.

### Médias
- Upload de photos et vidéos pour chaque recette.
- Formats images : `jpg`, `jpeg`, `png`, `gif`, `webp`.
- Formats vidéos : `mp4`, `webm`, `avi`, `mov`.
- Taille maximale : 16 Mo par fichier.
- Upload multiple, galerie miniature, visualisation plein écran, définition de la photo principale et suppression.
- Les fichiers sont stockés dans le dossier défini par `UPLOAD_DIR` (par défaut `./uploads`) et servis via `/uploads`.
- La recette doit être enregistrée avant d'ajouter des médias.

### Interface
- Navigation par onglets : **Recettes**, **Calendrier**, **Ingrédients**, **Favoris**.
- Menu mobile rétractable.
- Notifications internes (toasts) et boîtes de dialogue intégrées pour confirmation et saisie.
- Design responsive, thème sombre.
- Mode édition avec bouton bascule.
- API publique sans authentification : le mode édition est une protection d'interface, pas une sécurité serveur.

## 🏗 Architecture

```
recipe_server/
├── config/
│   ├── config.js          # Configuration, modes de démarrage et validation
│   └── database.js        # Pool MySQL, vérifications de droits et migrations
├── controllers/           # Logique HTTP (plats, ingrédients, menus, médias)
├── models/                # Accès SQL (Plat, Ingredient, Media, MenuCalendrier, Categorie)
├── routes/                # Routes Express montées sous /api/*
├── src/
│   └── server.js          # Point d'entrée, middlewares et démarrage
├── public/
│   ├── index.html         # Interface
│   ├── app.js             # Logique frontend
│   └── style.css          # Styles
├── tests/
│   └── readonly-security.test.js # Tests des modes de démarrage et droits MySQL
├── scripts/               # Scripts d'exploitation/import (non lancés par l'application)
├── uploads/               # Fichiers médias (ignoré par Git)
├── docs/                  # Documentation d'audit et d'évolution
├── Dockerfile
├── docker-compose.yml
└── package.json
```

## 🚀 Installation

### Prérequis

- Node.js 18 ou plus (image Docker : `node:18-alpine`).
- MySQL 8 ou MariaDB accessible.
- Optionnel : Docker / Docker Compose.

### Installation locale

```bash
npm install
```

Créer la base de données :

```sql
CREATE DATABASE recipe_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Copier `.env.example` vers `.env`, puis renseigner les variables :

```env
DB_HOST=192.168.129.50
DB_PORT=3306
DB_NAME=recipe_db
DB_USER=recipe_server_dev_rw
DB_PASSWORD=votre_mot_de_passe
PORT=3002
HOST=127.0.0.1
UPLOAD_DIR=./uploads
NODE_ENV=development
LOCAL_DATA_WRITE=true
```

Ne jamais committer le fichier `.env`.

### Modes de démarrage

L'application refuse de démarrer si la combinaison d'environnement n'est pas explicitement autorisée :

| Mode | Variables requises | Comportement |
|------|--------------------|--------------|
| `local-readonly` | `LOCAL_READ_ONLY=true` + `NODE_ENV=development` | API en lecture seule ; aucune écriture ; `initDatabase()` interdite ; vérification de l'identité et des droits MySQL en lecture seule. |
| `local-data-write` | `LOCAL_DATA_WRITE=true` + `NODE_ENV=development` | API autorisant les écritures de données (DML), sans modification de schéma ; `initDatabase()` interdite ; compte MySQL avec droits `SELECT, INSERT, UPDATE, DELETE` uniquement. |
| `production` | `NODE_ENV` absent, indicateurs locaux absents, signature d'environnement de production complète | Démarrage historique : `initDatabase()` crée/migre le schéma au démarrage. |

Les variables `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` et `DB_PASSWORD` sont obligatoires. Les modes locaux valident l'hôte, le port, la base, le compte et les privilèges MySQL avant d'accepter les connexions.

### Lancer le serveur

```bash
# Développement avec rechargement automatique
npm run dev

# Démarrage direct
npm start
```

Le serveur écoute par défaut sur `http://localhost:3002`.

### Docker

Le projet contient un `Dockerfile` Node 18 Alpine et des fichiers Compose. En production, l'application est lancée via Docker Compose ; les variables de configuration sont fournies par l'environnement et le dossier `uploads` est monté en volume. Ne pas recopier de secrets dans les fichiers versionnés.

## 📊 Base de données

Le schéma est défini dans `config/database.js`. En production, `initDatabase()` crée les tables manquantes et applique les migrations de colonnes au démarrage. En mode local, le schéma reste en lecture seule et aucune DDL n'est exécutée.

Tables principales :

- **plats** : recettes (`nom`, `description`, `type`, `temps_preparation`, `difficulte`, `conseils_chef`, `feculent_id`, `legume_id`, `proteine_id`, `nombre_personnes`, `favori`, `preparation`, `ingredients_texte`, dates).
- **ingredients** : ingrédients (`nom`, `unite`, `categorie`).
- **plat_ingredients** : ancienne relation plats-ingrédients avec `quantite` et `unite`.
- **preparations** : anciennes étapes ordonnées liées à un plat.
- **medias** : photos et vidéos (`plat_id`, `type`, `chemin_fichier`, `nom_original`, `description`, `taille_fichier`, `principale`).
- **menu_calendrier** : menus par date (`date`, `plat_id`, `nombre_personnes`, `notes`, `valide`).
- **categories** : catégories d'ingrédients personnalisées.

## 🔌 API Endpoints

Toutes les routes sont préfixées par `/api`.

### Plats

- `GET /api/plats` — Liste de toutes les recettes avec photo principale et informations associées.
- `GET /api/plats/search?q=...` — Recherche de recettes.
- `GET /api/plats/favoris` — Liste utilisée par la vue Favoris (triée par occurrences).
- `GET /api/plats/moins-sortis` — Tous les plats triés du moins au plus réalisé (`?limit=N` optionnel).
- `GET /api/plats/:id` — Détails complets d'une recette (ingrédients, préparation, médias).
- `GET /api/plats/:id/calendrier` — Dates de réalisation d'une recette pour le calendrier annuel.
- `POST /api/plats` — Créer une recette.
- `PUT /api/plats/:id` — Modifier une recette.
- `PATCH /api/plats/:id/favori` — Basculer le statut favori.
- `POST /api/plats/:id/duplicate` — Dupliquer une recette.
- `DELETE /api/plats/:id` — Supprimer une recette.
- `POST /api/plats/:id/ingredients` — Ajouter un ingrédient relationnel.
- `DELETE /api/plats/:id/ingredients/:ingredientId` — Retirer un ingrédient relationnel.
- `DELETE /api/plats/:id/ingredients` — Vider les ingrédients relationnels.
- `POST /api/plats/:id/preparations` — Ajouter une étape structurée.
- `DELETE /api/plats/:id/preparations/:preparationId` — Supprimer une étape structurée.
- `DELETE /api/plats/:id/preparations` — Vider les étapes structurées.

### Ingrédients et catégories

- `GET /api/ingredients` — Liste tous les ingrédients.
- `GET /api/ingredients/search?q=...` — Recherche d'ingrédients.
- `GET /api/ingredients/categorie/:categorie` — Ingrédients d'une catégorie.
- `GET /api/ingredients/:id` — Détail d'un ingrédient.
- `POST /api/ingredients` — Créer un ingrédient.
- `PUT /api/ingredients/:id` — Modifier un ingrédient.
- `DELETE /api/ingredients/:id` — Supprimer un ingrédient.
- `GET /api/ingredients/categories` — Liste des catégories.
- `POST /api/ingredients/categories` — Créer une catégorie.
- `PUT /api/ingredients/categories/:oldName` — Renommer une catégorie.
- `DELETE /api/ingredients/categories/:name` — Supprimer une catégorie.

### Menus et calendrier

- `GET /api/menus/period?dateDebut=...&dateFin=...` — Menus d'une période.
- `GET /api/menus/semaine` — Menus de la semaine courante.
- `GET /api/menus/mois` — Menus du mois courant.
- `GET /api/menus/liste-courses?dateDebut=...&dateFin=...` — Calcul des ingrédients pour une période (route API disponible ; la section liste de courses n'est plus affichée dans l'interface).
- `GET /api/menus/suggerer?date=...` — Suggestion aléatoire d'un plat.
- `GET /api/menus/:date` — Menu d'une date.
- `POST /api/menus` — Définir ou remplacer le menu d'une date.
- `PATCH /api/menus/:date/valider` — Valider un menu.
- `DELETE /api/menus/:date` — Supprimer le menu d'une date.

### Médias

- `GET /api/medias/plat/:platId` — Médias d'un plat.
- `POST /api/medias/upload` — Upload multipart (`media`, `plat_id`, `description` optionnelle).
- `PATCH /api/medias/:id` — Modifier la description.
- `PATCH /api/medias/:id/principale` — Définir comme photo principale.
- `DELETE /api/medias/:id` — Supprimer un média.

### Divers

- `GET /api/config` — Listes de difficultés, unités et catégories.
- `GET /api/health` — État du serveur.

## 🧪 Tests

```bash
node --test tests/readonly-security.test.js
```

Les tests couvrent les combinaisons de modes de démarrage, la validation de configuration MySQL, les droits accordés au compte local et l'absence d'appel à `initDatabase()` en mode local.

## 🔧 Technologies

- **Backend** : Node.js, Express, MySQL2, CORS, Multer, Dotenv.
- **Frontend** : HTML5, CSS3, JavaScript vanilla.
- **Base de données** : MySQL/MariaDB, schéma et migrations dans `config/database.js`.
- **Tests** : `node:test`.
- **Déploiement** : Docker / Docker Compose.

## ⚠️ Sécurité et limites connues

- Aucune authentification ni gestion d'utilisateurs : l'application est destinée à un usage domestique/réseau privé.
- Le mode édition est purement cosmétique côté interface : les routes API ne sont pas protégées par authentification. Utiliser le mode `local-readonly` ou des droits MySQL adaptés pour restreindre les écritures.
- Les contenus utilisateur sont échappés côté frontend avant insertion HTML, mais l'application ne doit pas être exposée directement sur Internet sans protection.
- La validation des uploads repose sur l'extension du fichier ; les modes locaux n'autorisent que les comptes MySQL définis explicitement.
- Ne jamais committer `.env`, `uploads/` ni de secrets.

## 📄 Licence

MIT
