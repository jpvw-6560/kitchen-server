// config/database.js
// Configuration de la base de données MySQL

const mysql = require('mysql2/promise');
const config = require('./config');

const EXPECTED_LOCAL_READONLY = Object.freeze({
  host: '192.168.129.50',
  port: '3306',
  database: 'recipe_db',
  user: 'recipe_server_dev_ro',
  account: 'recipe_server_dev_ro@192.168.129.30',
  hostAddress: '192.168.129.30'
});

const EXPECTED_LOCAL_DATA_WRITE = Object.freeze({
  host: '192.168.129.50',
  port: '3306',
  database: 'recipe_db',
  user: 'recipe_server_dev_rw',
  account: 'recipe_server_dev_rw@192.168.129.30',
  hostAddress: '192.168.129.30'
});

function requireEnvString(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Configuration MySQL incomplète : variable ${name} manquante.`);
  }
  return value;
}

/**
 * Construit et valide les options du pool MySQL à partir de l'environnement.
 * Aucune valeur de repli (root, localhost, cuisine_db) n'est utilisée.
 */
function getPoolOptions(env = process.env, { readOnly = false, localMode = null } = {}) {
  const host = requireEnvString(env, 'DB_HOST');
  const portRaw = requireEnvString(env, 'DB_PORT');
  const database = requireEnvString(env, 'DB_NAME');
  const user = requireEnvString(env, 'DB_USER');
  const password = requireEnvString(env, 'DB_PASSWORD');

  if (!/^\d+$/.test(portRaw)) {
    throw new Error('Configuration MySQL invalide : DB_PORT doit être un entier.');
  }
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Configuration MySQL invalide : DB_PORT hors limites.');
  }

  const mode = localMode || (readOnly ? 'readonly' : null);
  if (mode) {
    const expected = mode === 'datawrite' ? EXPECTED_LOCAL_DATA_WRITE : EXPECTED_LOCAL_READONLY;
    if (
      host !== expected.host ||
      portRaw !== expected.port ||
      database !== expected.database ||
      user !== expected.user
    ) {
      const label = mode === 'datawrite' ? 'données modifiables, schéma lecture seule' : 'lecture seule';
      throw new Error(
        `Configuration MySQL de développement (${label}) non conforme : ` +
        `attendu DB_HOST=${expected.host}, DB_PORT=${expected.port}, ` +
        `DB_NAME=${expected.database}, DB_USER=${expected.user}.`
      );
    }
  }

  return {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    timezone: '+00:00', // Utiliser UTC pour éviter les conversions
    dateStrings: true // Retourner les dates comme des strings
  };
}

function createPool(env = process.env, options = {}) {
  return mysql.createPool(getPoolOptions(env, options));
}

let defaultPool = null;

function getPool() {
  if (!defaultPool) {
    const readOnlyState = config.getLocalReadOnlyState(process.env);
    const dataWriteState = config.getLocalDataWriteState(process.env);
    if (readOnlyState.specified && dataWriteState.specified) {
      throw new Error('Modes locaux contradictoires : initialisation du pool refusée.');
    }
    if (readOnlyState.specified) {
      if (!readOnlyState.valid || !readOnlyState.enabled) {
        throw new Error('Mode lecture seule local invalide : initialisation du pool refusée.');
      }
      defaultPool = createPool(process.env, { readOnly: true });
    } else if (dataWriteState.specified) {
      if (!dataWriteState.valid || !dataWriteState.enabled) {
        throw new Error('Mode développement local invalide : initialisation du pool refusée.');
      }
      defaultPool = createPool(process.env, { localMode: 'datawrite' });
    } else {
      defaultPool = createPool(process.env);
    }
  }
  return defaultPool;
}

// Enveloppe paresseuse : aucune connexion ni création de pool avant utilisation réelle.
const pool = {
  query: (...args) => getPool().query(...args),
  getConnection: (...args) => getPool().getConnection(...args),
  end: (...args) => (defaultPool ? defaultPool.end(...args) : Promise.resolve())
};

function validateLocalReadOnlyOne(row) {
  if (!row || Number(row.ok) !== 1) {
    throw new Error('Vérification MySQL en lecture seule impossible : SELECT 1 n’a pas renvoyé le résultat attendu.');
  }
}

function validateLocalIdentity(row, expectedConfig) {
  if (
    !row ||
    row.mysql_account !== expectedConfig.account ||
    row.login_account !== expectedConfig.account ||
    row.database_name !== expectedConfig.database
  ) {
    throw new Error(
      'Identité MySQL non conforme : compte, hôte ou base différents de ' +
      `${expectedConfig.account} / ${expectedConfig.database}. Démarrage refusé.`
    );
  }
}

function validateLocalReadOnlyIdentity(row) {
  validateLocalIdentity(row, EXPECTED_LOCAL_READONLY);
}

function validateLocalReadOnlyGrants(grants) {
  if (!Array.isArray(grants) || grants.length === 0) {
    throw new Error('Privilèges MySQL impossibles à vérifier. Démarrage refusé.');
  }

  const lines = grants.map((grant) => String(grant).trim());
  const expectedUsage = `GRANT USAGE ON *.* TO \`${EXPECTED_LOCAL_READONLY.user}\`@\`${EXPECTED_LOCAL_READONLY.hostAddress}\``;
  const expectedSelect = `GRANT SELECT ON \`${EXPECTED_LOCAL_READONLY.database}\`.* TO \`${EXPECTED_LOCAL_READONLY.user}\`@\`${EXPECTED_LOCAL_READONLY.hostAddress}\``;

  const hasExpectedUsage = lines.includes(expectedUsage);
  const hasExpectedSelect = lines.includes(expectedSelect);
  const unexpected = lines.filter((line) => line !== expectedUsage && line !== expectedSelect);

  if (lines.length !== 2 || !hasExpectedUsage || !hasExpectedSelect || unexpected.length > 0) {
    throw new Error('Privilèges MySQL non conformes : seuls USAGE et SELECT sur recipe_db sont autorisés. Démarrage refusé.');
  }
}

function validateLocalReadOnlySession({ one, identity, grants }) {
  validateLocalReadOnlyOne(one);
  validateLocalReadOnlyIdentity(identity);
  validateLocalReadOnlyGrants(grants);
}

function validateLocalDataWriteIdentity(row) {
  validateLocalIdentity(row, EXPECTED_LOCAL_DATA_WRITE);
}

function validateLocalDataWriteGrants(grants) {
  if (!Array.isArray(grants) || grants.length === 0) {
    throw new Error('Privilèges MySQL impossibles à vérifier. Démarrage refusé.');
  }

  const lines = grants.map((grant) => String(grant).trim());
  const expectedUsage = `GRANT USAGE ON *.* TO \`${EXPECTED_LOCAL_DATA_WRITE.user}\`@\`${EXPECTED_LOCAL_DATA_WRITE.hostAddress}\``;
  if (lines.length !== 2 || !lines.includes(expectedUsage)) {
    throw new Error('Privilèges MySQL non conformes : seuls USAGE et les droits DML sur recipe_db sont autorisés. Démarrage refusé.');
  }

  const dbGrant = lines.find((line) => line !== expectedUsage);
  const match = dbGrant && dbGrant.match(/^GRANT (.+) ON `recipe_db`\.\* TO `recipe_server_dev_rw`@`192\.168\.129\.30`$/);
  if (!match) {
    throw new Error('Privilèges MySQL non conformes : portée ou compte de grant inattendu. Démarrage refusé.');
  }

  const actual = match[1].split(',').map((p) => p.trim().toUpperCase()).sort();
  const expected = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].sort();
  if (actual.length !== expected.length || actual.some((priv, index) => priv !== expected[index])) {
    throw new Error('Privilèges MySQL non conformes : seuls SELECT, INSERT, UPDATE et DELETE sur recipe_db sont autorisés. Démarrage refusé.');
  }
}

function validateLocalDataWriteSession({ one, identity, grants }) {
  validateLocalReadOnlyOne(one);
  validateLocalDataWriteIdentity(identity);
  validateLocalDataWriteGrants(grants);
}

/**
 * Vérifie la connexion et l'identité MySQL avec le compte en lecture seule.
 * N'exécute que des lectures : SELECT 1, identité, SHOW GRANTS.
 */
async function verifyLocalReadOnlyConnection(env = process.env) {
  const tempPool = createPool(env, { readOnly: true });
  let connection;
  try {
    connection = await tempPool.getConnection();
    const [[one]] = await connection.query('SELECT 1 AS ok');
    const [[identity]] = await connection.query(
      'SELECT CURRENT_USER() AS mysql_account, USER() AS login_account, DATABASE() AS database_name'
    );
    const [grantRows] = await connection.query('SHOW GRANTS FOR CURRENT_USER()');
    const grants = grantRows.map((row) => Object.values(row)[0]);
    validateLocalReadOnlySession({ one, identity, grants });
  } catch (err) {
    const code = err && err.code ? ` (${err.code})` : '';
    throw new Error(`Vérification MySQL en lecture seule impossible${code}. Démarrage refusé.`);
  } finally {
    if (connection) {
      connection.release();
    }
    await tempPool.end().catch(() => {});
  }
}

/**
 * Vérifie la connexion et les droits du compte de développement autorisant
 * les écritures de données, mais interdisant toute modification de structure.
 * N'exécute que des lectures : SELECT 1, identité, SHOW GRANTS.
 */
async function verifyLocalDataWriteConnection(env = process.env) {
  const tempPool = createPool(env, { localMode: 'datawrite' });
  let connection;
  try {
    connection = await tempPool.getConnection();
    const [[one]] = await connection.query('SELECT 1 AS ok');
    const [[identity]] = await connection.query(
      'SELECT CURRENT_USER() AS mysql_account, USER() AS login_account, DATABASE() AS database_name'
    );
    const [grantRows] = await connection.query('SHOW GRANTS FOR CURRENT_USER()');
    const grants = grantRows.map((row) => Object.values(row)[0]);
    validateLocalDataWriteSession({ one, identity, grants });
  } catch (err) {
    const code = err && err.code ? ` (${err.code})` : '';
    throw new Error(`Vérification MySQL du compte de développement impossible${code}. Démarrage refusé.`);
  } finally {
    if (connection) {
      connection.release();
    }
    await tempPool.end().catch(() => {});
  }
}

/**
 * Initialise la base de données avec toutes les tables nécessaires
 */
async function initDatabase() {
  const readOnlyState = config.getLocalReadOnlyState(process.env);
  const dataWriteState = config.getLocalDataWriteState(process.env);
  if (readOnlyState.specified || dataWriteState.specified) {
    throw new Error('initDatabase() est interdite lorsque le mode développement local est configuré (schéma en lecture seule).');
  }
  try {
    const connection = await pool.getConnection();
    
    // Table des plats
    await connection.query(`
      CREATE TABLE IF NOT EXISTS plats (
        id INT PRIMARY KEY AUTO_INCREMENT,
        nom VARCHAR(200) NOT NULL,
        description TEXT,
        type ENUM('Plat', 'Dessert', 'Sauce', 'Confiture') DEFAULT 'Plat',
        temps_preparation INT,
        difficulte ENUM('Facile', 'Moyen', 'Difficile') DEFAULT 'Moyen',
        conseils_chef TEXT,
        feculent_id INT,
        legume_id INT,
        proteine_id INT,
        preparation TEXT,
        ingredients_texte TEXT,
        nombre_personnes INT DEFAULT 4,
        favori BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_nom (nom),
        INDEX idx_type (type),
        INDEX idx_favori (favori)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const recipeColumns = [
      ['feculent_id', 'INT NULL AFTER conseils_chef'],
      ['legume_id', 'INT NULL AFTER feculent_id'],
      ['proteine_id', 'INT NULL AFTER legume_id'],
      ['preparation', 'TEXT NULL AFTER proteine_id'],
      ['ingredients_texte', 'TEXT NULL AFTER preparation']
    ];

    for (const [column, definition] of recipeColumns) {
      const [existingColumn] = await connection.query('SHOW COLUMNS FROM plats LIKE ?', [column]);
      if (existingColumn.length === 0) {
        await connection.query(`ALTER TABLE plats ADD COLUMN ${column} ${definition}`);
      }
    }
    
    // Ajouter la colonne type si elle n'existe pas déjà (migration)
    try {
      await connection.query(`
        ALTER TABLE plats ADD COLUMN type ENUM('Plat', 'Dessert', 'Sauce', 'Confiture') DEFAULT 'Plat' AFTER description
      `);
    } catch (err) {
      // Ignorer si la colonne existe déjà
    }
    
    // Modifier la colonne type pour ajouter les nouveaux types si elle existe déjà
    try {
      await connection.query(`
        ALTER TABLE plats MODIFY COLUMN type ENUM('Plat', 'Dessert', 'Sauce', 'Confiture') DEFAULT 'Plat'
      `);
    } catch (err) {
      // Ignorer les erreurs
    }
    
    // Table des ingrédients
    await connection.query(`
      CREATE TABLE IF NOT EXISTS ingredients (
        id INT PRIMARY KEY AUTO_INCREMENT,
        nom VARCHAR(200) NOT NULL UNIQUE,
        unite VARCHAR(50),
        categorie VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_nom (nom),
        INDEX idx_categorie (categorie)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [duplicateRecipeNames] = await connection.query(`
      SELECT LOWER(TRIM(nom)) AS normalized_name
      FROM plats
      GROUP BY LOWER(TRIM(nom))
      HAVING COUNT(*) > 1
      LIMIT 1
    `);
    const [recipeNameIndex] = await connection.query(`
      SHOW INDEX FROM plats WHERE Key_name = 'unique_plat_nom'
    `);
    if (duplicateRecipeNames.length === 0 && recipeNameIndex.length === 0) {
      await connection.query('ALTER TABLE plats ADD UNIQUE KEY unique_plat_nom (nom)');
    } else if (duplicateRecipeNames.length > 0) {
      console.warn('⚠️ Des recettes portent le même nom; renommez-les pour finaliser la contrainte unique.');
    }
    
    // Table de liaison plats-ingrédients
    await connection.query(`
      CREATE TABLE IF NOT EXISTS plat_ingredients (
        id INT PRIMARY KEY AUTO_INCREMENT,
        plat_id INT NOT NULL,
        ingredient_id INT NOT NULL,
        quantite DECIMAL(10, 2),
        unite VARCHAR(50),
        FOREIGN KEY (plat_id) REFERENCES plats(id) ON DELETE CASCADE,
        FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE,
        UNIQUE KEY unique_plat_ingredient (plat_id, ingredient_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    // Table des étapes de préparation
    await connection.query(`
      CREATE TABLE IF NOT EXISTS preparations (
        id INT PRIMARY KEY AUTO_INCREMENT,
        plat_id INT NOT NULL,
        ordre INT NOT NULL,
        description TEXT NOT NULL,
        duree_minutes INT,
        FOREIGN KEY (plat_id) REFERENCES plats(id) ON DELETE CASCADE,
        INDEX idx_plat_ordre (plat_id, ordre)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query('SET SESSION group_concat_max_len = 65535');
    await connection.query(`
      UPDATE plats p
      SET p.preparation = (
        SELECT GROUP_CONCAT(pr.description ORDER BY pr.ordre SEPARATOR '\n\n')
        FROM preparations pr
        WHERE pr.plat_id = p.id
      )
      WHERE p.preparation IS NULL
        AND EXISTS (SELECT 1 FROM preparations pr WHERE pr.plat_id = p.id)
    `);
    
    // Table des médias
    await connection.query(`
      CREATE TABLE IF NOT EXISTS medias (
        id INT PRIMARY KEY AUTO_INCREMENT,
        plat_id INT NOT NULL,
        type ENUM('image', 'video') DEFAULT 'image',
        chemin_fichier VARCHAR(500) NOT NULL,
        nom_original VARCHAR(255),
        description TEXT,
        taille_fichier INT,
        principale BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (plat_id) REFERENCES plats(id) ON DELETE CASCADE,
        INDEX idx_plat (plat_id),
        INDEX idx_principale (plat_id, principale)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    // Ajouter la colonne principale si elle n'existe pas déjà
    try {
      await connection.query(`
        ALTER TABLE medias ADD COLUMN IF NOT EXISTS principale BOOLEAN DEFAULT FALSE
      `);
    } catch (err) {
      // Ignorer si la colonne existe déjà
    }
    
    // Table du calendrier des menus
    await connection.query(`
      CREATE TABLE IF NOT EXISTS menu_calendrier (
        id INT PRIMARY KEY AUTO_INCREMENT,
        date DATE NOT NULL UNIQUE,
        plat_id INT,
        nombre_personnes INT DEFAULT 4,
        notes TEXT,
        valide BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (plat_id) REFERENCES plats(id) ON DELETE SET NULL,
        INDEX idx_date (date),
        INDEX idx_valide (valide)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    // Table des catégories (nouvelle)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nom VARCHAR(255) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    // Migrer les catégories existantes depuis ingredients (si la table vient d'être créée)
    const [existingCategories] = await connection.query(`
      SELECT DISTINCT categorie 
      FROM ingredients 
      WHERE categorie IS NOT NULL AND categorie != ''
    `);
    
    for (const row of existingCategories) {
      try {
        await connection.query(
          'INSERT IGNORE INTO categories (nom) VALUES (?)',
          [row.categorie]
        );
      } catch (err) {
        // Ignorer si déjà existant
      }
    }
    
    connection.release();
    console.log('✅ Base de données initialisée avec succès');
  } catch (err) {
    console.error('❌ Erreur initialisation base de données:', err && err.message ? err.message : 'Erreur inconnue');
    throw err;
  }
}

module.exports = {
  pool,
  initDatabase,
  getPoolOptions,
  createPool,
  validateLocalReadOnlyOne,
  validateLocalReadOnlyIdentity,
  validateLocalReadOnlyGrants,
  validateLocalReadOnlySession,
  verifyLocalReadOnlyConnection,
  validateLocalDataWriteIdentity,
  validateLocalDataWriteGrants,
  validateLocalDataWriteSession,
  verifyLocalDataWriteConnection,
  EXPECTED_LOCAL_READONLY,
  EXPECTED_LOCAL_DATA_WRITE
};
