// src/server.js
// Serveur principal de l'application Cuisine

const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const {
  initDatabase,
  getPoolOptions,
  verifyLocalReadOnlyConnection,
  verifyLocalDataWriteConnection
} = require('../config/database');
const config = require('../config/config');

// Import des routes
const platsRoutes = require('../routes/plats');
const ingredientsRoutes = require('../routes/ingredients');
const menusRoutes = require('../routes/menus');
const mediasRoutes = require('../routes/medias');

const READ_ONLY_ALLOWED_METHODS = new Set(['GET', 'HEAD']);

// Middleware de blocage des écritures en mode lecture seule local.
// Placé avant tout parsing, route ou contrôleur.
function readOnlyWriteGuard(req, res, next) {
  if (!READ_ONLY_ALLOWED_METHODS.has(req.method)) {
    return res.status(403).json({
      error: 'Mode lecture seule local : opération d’écriture interdite.'
    });
  }
  return next();
}

function createApp({ readOnly = false, routes = null } = {}) {
  const app = express();

  const routeSet = routes || {
    plats: platsRoutes,
    ingredients: ingredientsRoutes,
    menus: menusRoutes,
    medias: mediasRoutes
  };

  // Middleware
  app.use(cors());
  if (readOnly) {
    app.use(readOnlyWriteGuard);
  }
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Servir les fichiers statiques
  app.use(express.static(path.join(__dirname, '../public')));
  app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

  // Routes API
  app.use('/api/plats', routeSet.plats);
  app.use('/api/ingredients', routeSet.ingredients);
  app.use('/api/menus', routeSet.menus);
  app.use('/api/medias', routeSet.medias);

  // Route pour la configuration
  app.get('/api/config', (req, res) => {
    res.json({
      difficultes: config.difficultes,
      unites: config.unites,
      categories: config.categories
    });
  });

  // Route de santé
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  return app;
}

const app = createApp();

// Initialisation de la base de données et démarrage du serveur
async function startServer(options = {}) {
  const env = options.env || process.env;
  const log = options.log || console;
  const exit = options.exit || ((code) => process.exit(code));
  const createAppFn = options.createApp || createApp;
  const verifyConnection = options.verifyConnection || verifyLocalReadOnlyConnection;
  const verifyDataWriteConnection = options.verifyDataWriteConnection || verifyLocalDataWriteConnection;
  const initDb = options.initDatabase || initDatabase;
  const listen = options.listen || ((appToStart, port, host, onListen) => {
    appToStart.listen(port, host, onListen);
  });

  try {
    const mode = config.resolveStartupMode(env);
    let readOnly = false;

    if (mode === 'local-readonly') {
      // Validation synchrone de la configuration avant toute connexion.
      getPoolOptions(env, { readOnly: true });
      // Vérifications de lecture uniquement : SELECT 1, identité, SHOW GRANTS.
      await verifyConnection(env);
      readOnly = true;
    } else if (mode === 'local-data-write') {
      // Développement local : données modifiables, schéma MySQL en lecture seule.
      getPoolOptions(env, { localMode: 'datawrite' });
      await verifyDataWriteConnection(env);
      readOnly = false;
    } else {
      // Comportement de production existant.
      await initDb();
      log.log('✅ Base de données prête');
    }

    const port = env.PORT !== undefined && env.PORT !== '' ? Number(env.PORT) : 3002;
    const host = env.HOST !== undefined ? env.HOST : '0.0.0.0';
    const uploadDir = env.UPLOAD_DIR !== undefined ? env.UPLOAD_DIR : './uploads';

    const activeApp = createAppFn({ readOnly });
    listen(activeApp, port, host, () => {
      log.log(`\n🚀 Serveur Cuisine démarré sur http://${host}:${port}`);
      log.log(`📊 API disponible localement sur http://localhost:${port}/api`);
      log.log(`📁 Uploads dans: ${uploadDir}\n`);
    });
  } catch (err) {
    log.error('❌ Erreur démarrage serveur:', err && err.message ? err.message : 'Erreur inconnue');
    exit(1);
  }
}

// Évite qu'un simple require() de ce fichier démarre le serveur.
if (require.main === module) {
  startServer();
}

module.exports = app;
module.exports.createApp = createApp;
module.exports.startServer = startServer;
module.exports.readOnlyWriteGuard = readOnlyWriteGuard;
