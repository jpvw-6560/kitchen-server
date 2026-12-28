// config/config.js
// Configuration générale de l'application

const LOCAL_READ_ONLY_ENV = 'LOCAL_READ_ONLY';
const LOCAL_DATA_WRITE_ENV = 'LOCAL_DATA_WRITE';

const config = {
  // Port du serveur
  port: process.env.PORT || 3002,

  // Interface réseau d'écoute
  host: process.env.HOST || '0.0.0.0',

  // Dossier d'upload
  uploadDir: process.env.UPLOAD_DIR || './uploads',

  // Taille maximale des fichiers (16MB)
  maxFileSize: 16 * 1024 * 1024,

  // Extensions de fichiers autorisées
  allowedImageExtensions: ['.jpg', '.jpeg', '.png', '.gif', '.webp'],
  allowedVideoExtensions: ['.mp4', '.webm', '.avi', '.mov'],

  // Difficultés disponibles
  difficultes: ['Facile', 'Moyen', 'Difficile'],

  // Unités de mesure courantes
  unites: ['g', 'kg', 'ml', 'cl', 'l', 'càc', 'càs', 'pièce', 'tranche', 'gousse', 'pincée'],

  // Catégories d'ingrédients
  categories: [
    'Viandes',
    'Poissons',
    'Légumes',
    'Fruits',
    'Produits laitiers',
    'Épices',
    'Féculents',
    'Huiles et graisses',
    'Autres'
  ]
};

/**
 * Lit l'indicateur explicite de mode lecture seule local.
 * Toute valeur définie autre que la chaîne exacte "true" est invalide.
 */
function getLocalReadOnlyState(env = process.env) {
  const raw = env[LOCAL_READ_ONLY_ENV];
  if (raw === undefined) {
    return { specified: false, enabled: false, valid: true };
  }
  if (raw === 'true') {
    return { specified: true, enabled: true, valid: true };
  }
  return {
    specified: true,
    enabled: false,
    valid: false,
    reason: `${LOCAL_READ_ONLY_ENV} doit valoir exactement "true"`
  };
}

/**
 * Lit l'indicateur explicite de mode développement avec données modifiables
 * (schéma MySQL toujours en lecture seule : aucun initDatabase, aucun DDL).
 */
function getLocalDataWriteState(env = process.env) {
  const raw = env[LOCAL_DATA_WRITE_ENV];
  if (raw === undefined) {
    return { specified: false, enabled: false, valid: true };
  }
  if (raw === 'true') {
    return { specified: true, enabled: true, valid: true };
  }
  return {
    specified: true,
    enabled: false,
    valid: false,
    reason: `${LOCAL_DATA_WRITE_ENV} doit valoir exactement "true"`
  };
}

/**
 * Détecte la signature exacte de la production historique (nipogi-srv).
 * La présence de NODE_ENV est contrôlée séparément par resolveStartupMode().
 */
function isLegacyProductionEnvironment(env = process.env) {
  return (
    env.HOST === '127.0.0.1' &&
    env.PORT === '3002' &&
    env.UPLOAD_DIR === '/app/uploads' &&
    env.DB_HOST === '192.168.129.50' &&
    env.DB_PORT === '3306' &&
    env.DB_NAME === 'recipe_db'
  );
}

/**
 * Détermine le mode de démarrage autorisé.
 * Combinaisons explicitement autorisées :
 * - LOCAL_READ_ONLY=true ET NODE_ENV=development -> "local-readonly"
 * - LOCAL_DATA_WRITE=true ET NODE_ENV=development -> "local-data-write"
 * - LOCAL_READ_ONLY absent, LOCAL_DATA_WRITE absent, NODE_ENV absent ET signature production complète -> "production"
 * Toute autre combinaison est refusée.
 */
function resolveStartupMode(env = process.env) {
  const readOnlyState = getLocalReadOnlyState(env);
  const dataWriteState = getLocalDataWriteState(env);

  if (readOnlyState.specified && dataWriteState.specified) {
    throw new Error('Configuration incohérente : LOCAL_READ_ONLY et LOCAL_DATA_WRITE sont définis simultanément. Démarrage refusé.');
  }

  if (readOnlyState.specified) {
    if (!readOnlyState.valid) {
      throw new Error(`Mode lecture seule local invalide : ${readOnlyState.reason}. Démarrage refusé.`);
    }
    if (env.NODE_ENV === 'production') {
      throw new Error('Configuration incohérente : LOCAL_READ_ONLY=true avec NODE_ENV=production. Démarrage refusé.');
    }
    if (env.NODE_ENV !== 'development') {
      throw new Error('Mode lecture seule local invalide : NODE_ENV=development est requis avec LOCAL_READ_ONLY=true. Démarrage refusé.');
    }
    return 'local-readonly';
  }

  if (dataWriteState.specified) {
    if (!dataWriteState.valid) {
      throw new Error(`Mode développement local invalide : ${dataWriteState.reason}. Démarrage refusé.`);
    }
    if (env.NODE_ENV === 'production') {
      throw new Error('Configuration incohérente : LOCAL_DATA_WRITE=true avec NODE_ENV=production. Démarrage refusé.');
    }
    if (env.NODE_ENV !== 'development') {
      throw new Error('Mode développement local invalide : NODE_ENV=development est requis avec LOCAL_DATA_WRITE=true. Démarrage refusé.');
    }
    return 'local-data-write';
  }

  // Aucun mode local explicite : la production historique n'est autorisée que sans NODE_ENV.
  if (env.NODE_ENV !== undefined) {
    throw new Error(`Mode de démarrage non autorisé : LOCAL_READ_ONLY ou LOCAL_DATA_WRITE est requis avec NODE_ENV défini. Démarrage refusé.`);
  }

  if (isLegacyProductionEnvironment(env)) {
    return 'production';
  }

  throw new Error(`Mode de démarrage non activé : LOCAL_READ_ONLY ou LOCAL_DATA_WRITE est requis. Démarrage refusé.`);
}

module.exports = {
  ...config,
  LOCAL_READ_ONLY_ENV,
  LOCAL_DATA_WRITE_ENV,
  getLocalReadOnlyState,
  getLocalDataWriteState,
  isLegacyProductionEnvironment,
  resolveStartupMode
};
