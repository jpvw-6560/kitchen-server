'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const config = require('../config/config');
const database = require('../config/database');
const { createApp, startServer } = require('../src/server');

const VALID_LOCAL_ENV = Object.freeze({
  NODE_ENV: 'development',
  LOCAL_READ_ONLY: 'true',
  DB_HOST: '192.168.129.50',
  DB_PORT: '3306',
  DB_NAME: 'recipe_db',
  DB_USER: 'recipe_server_dev_ro',
  DB_PASSWORD: 'test-placeholder-not-a-secret',
  HOST: '127.0.0.1',
  PORT: '3002',
  UPLOAD_DIR: './uploads'
});

const PRODUCTION_ENV = Object.freeze({
  HOST: '127.0.0.1',
  PORT: '3002',
  UPLOAD_DIR: '/app/uploads',
  DB_HOST: '192.168.129.50',
  DB_PORT: '3306',
  DB_NAME: 'recipe_db',
  DB_USER: 'root',
  DB_PASSWORD: 'test-placeholder-not-a-secret'
});

const VALID_SESSION = Object.freeze({
  one: { ok: 1 },
  identity: {
    mysql_account: 'recipe_server_dev_ro@192.168.129.30',
    login_account: 'recipe_server_dev_ro@192.168.129.30',
    database_name: 'recipe_db'
  },
  grants: [
    'GRANT USAGE ON *.* TO `recipe_server_dev_ro`@`192.168.129.30`',
    'GRANT SELECT ON `recipe_db`.* TO `recipe_server_dev_ro`@`192.168.129.30`'
  ]
});

function captureLogger() {
  const messages = { log: [], error: [] };
  return {
    messages,
    log: {
      log: (...args) => messages.log.push(args.join(' ')),
      error: (...args) => messages.error.push(args.join(' '))
    }
  };
}

function makeStartOptions(env, overrides = {}) {
  const logger = captureLogger();
  const calls = {
    verify: 0,
    init: 0,
    listen: 0,
    createApp: [],
    exit: []
  };
  const options = {
    env,
    log: logger.log,
    exit: (code) => calls.exit.push(code),
    verifyConnection: async () => {
      calls.verify += 1;
    },
    initDatabase: async () => {
      calls.init += 1;
    },
    createApp: ({ readOnly }) => {
      calls.createApp.push({ readOnly });
      return { fake: true };
    },
    listen: (app, port, host, cb) => {
      calls.listen += 1;
      calls.listenArgs = { app, port, host };
      if (typeof cb === 'function') cb();
    },
    ...overrides
  };
  return { options, calls, logger };
}

test('mode lecture seule absent : démarrage refusé', async () => {
  const env = { ...VALID_LOCAL_ENV };
  delete env.LOCAL_READ_ONLY;
  const { options, calls, logger } = makeStartOptions(env);

  await startServer(options);

  assert.deepEqual(calls.exit, [1]);
  assert.equal(calls.listen, 0);
  assert.equal(calls.init, 0);
  assert.equal(calls.verify, 0);
  assert.match(logger.messages.error.join(' '), /LOCAL_READ_ONLY/);
});

test('indicateur lecture seule faux ou incohérent : démarrage refusé', async () => {
  for (const value of ['false', '0', 'TRUE', '']) {
    const env = { ...VALID_LOCAL_ENV, LOCAL_READ_ONLY: value };
    const { options, calls } = makeStartOptions(env);
    await startServer(options);
    assert.deepEqual(calls.exit, [1], `valeur ${JSON.stringify(value)}`);
    assert.equal(calls.listen, 0);
    assert.equal(calls.init, 0);
  }

  const contradictory = { ...VALID_LOCAL_ENV, NODE_ENV: 'production' };
  const { options, calls } = makeStartOptions(contradictory);
  await startServer(options);
  assert.deepEqual(calls.exit, [1]);
  assert.equal(calls.listen, 0);
});

test('configuration MySQL incorrecte : démarrage refusé avant toute connexion', async () => {
  const invalidCases = [
    { ...VALID_LOCAL_ENV, DB_HOST: 'localhost' },
    { ...VALID_LOCAL_ENV, DB_HOST: '' },
    { ...VALID_LOCAL_ENV, DB_PORT: '3307' },
    { ...VALID_LOCAL_ENV, DB_PORT: '' },
    { ...VALID_LOCAL_ENV, DB_NAME: 'cuisine_db' },
    { ...VALID_LOCAL_ENV, DB_USER: 'root' },
    { ...VALID_LOCAL_ENV, DB_USER: 'autre_compte' }
  ];

  for (const env of invalidCases) {
    const { options, calls, logger } = makeStartOptions(env);
    await startServer(options);
    assert.deepEqual(calls.exit, [1]);
    assert.equal(calls.verify, 0, 'aucune tentative de connexion ne doit avoir lieu');
    assert.equal(calls.listen, 0);
    assert.equal(calls.init, 0);
    assert.ok(!logger.messages.error.join(' ').includes(env.DB_PASSWORD));
  }
});

test('variable DB_PASSWORD manquante : configuration refusée sans fuite', () => {
  const env = { ...VALID_LOCAL_ENV };
  delete env.DB_PASSWORD;
  assert.throws(() => database.getPoolOptions(env, { readOnly: true }), /DB_PASSWORD/);
});

test('identité MySQL incorrecte : démarrage refusé', async () => {
  const wrongIdentity = {
    ...VALID_SESSION,
    identity: {
      mysql_account: 'root@localhost',
      login_account: 'root@localhost',
      database_name: 'recipe_db'
    }
  };
  assert.throws(() => database.validateLocalReadOnlySession(wrongIdentity), /Identité MySQL non conforme/);

  assert.throws(
    () => database.validateLocalReadOnlySession({
      ...VALID_SESSION,
      identity: { ...VALID_SESSION.identity, mysql_account: 'autre@192.168.129.30' }
    }),
    /Identité MySQL non conforme/
  );
  assert.throws(
    () => database.validateLocalReadOnlySession({
      ...VALID_SESSION,
      identity: { ...VALID_SESSION.identity, login_account: 'autre@192.168.129.30' }
    }),
    /Identité MySQL non conforme/
  );
  assert.throws(
    () => database.validateLocalReadOnlySession({
      ...VALID_SESSION,
      identity: { ...VALID_SESSION.identity, database_name: 'autre_base' }
    }),
    /Identité MySQL non conforme/
  );

  const { options, calls } = makeStartOptions(VALID_LOCAL_ENV, {
    verifyConnection: async () => database.validateLocalReadOnlySession(wrongIdentity)
  });
  await startServer(options);
  assert.deepEqual(calls.exit, [1]);
  assert.equal(calls.listen, 0);
  assert.equal(calls.init, 0);
});

test('privilèges excessifs ou manquants : démarrage refusé', async () => {
  const excessive = {
    ...VALID_SESSION,
    grants: [
      ...VALID_SESSION.grants,
      'GRANT INSERT ON `recipe_db`.* TO `recipe_server_dev_ro`@`192.168.129.30`'
    ]
  };
  assert.throws(() => database.validateLocalReadOnlySession(excessive), /Privilèges MySQL non conformes/);

  const globalSelect = {
    ...VALID_SESSION,
    grants: [
      'GRANT SELECT ON *.* TO `recipe_server_dev_ro`@`192.168.129.30`'
    ]
  };
  assert.throws(() => database.validateLocalReadOnlySession(globalSelect), /Privilèges MySQL non conformes/);

  const missingSelect = {
    ...VALID_SESSION,
    grants: [
      'GRANT USAGE ON *.* TO `recipe_server_dev_ro`@`192.168.129.30`'
    ]
  };
  assert.throws(() => database.validateLocalReadOnlySession(missingSelect), /Privilèges MySQL non conformes/);

  assert.doesNotThrow(() => database.validateLocalReadOnlySession(VALID_SESSION));

  const { options, calls } = makeStartOptions(VALID_LOCAL_ENV, {
    verifyConnection: async () => database.validateLocalReadOnlySession(excessive)
  });
  await startServer(options);
  assert.deepEqual(calls.exit, [1]);
  assert.equal(calls.listen, 0);
  assert.equal(calls.init, 0);
});

test('configuration correcte : aucun appel à initDatabase(), écoute hors lecture seule non activée', async () => {
  const { options, calls, logger } = makeStartOptions(VALID_LOCAL_ENV);
  await startServer(options);

  assert.deepEqual(calls.exit, []);
  assert.equal(calls.verify, 1);
  assert.equal(calls.init, 0);
  assert.equal(calls.listen, 1);
  assert.deepEqual(calls.createApp, [{ readOnly: true }]);
  assert.equal(calls.listenArgs.port, 3002);
  assert.equal(calls.listenArgs.host, '127.0.0.1');
  assert.ok(!logger.messages.log.join(' ').includes(VALID_LOCAL_ENV.DB_PASSWORD));
});

test('initDatabase() refuse de s’exécuter si le mode lecture seule local est configuré', async () => {
  const previous = process.env.LOCAL_READ_ONLY;
  process.env.LOCAL_READ_ONLY = 'true';
  try {
    await assert.rejects(() => database.initDatabase(), /interdite/);
  } finally {
    if (previous === undefined) {
      delete process.env.LOCAL_READ_ONLY;
    } else {
      process.env.LOCAL_READ_ONLY = previous;
    }
  }
});

test('profil de production historique : initDatabase est conservé', async () => {
  const { options, calls } = makeStartOptions(PRODUCTION_ENV);
  await startServer(options);

  assert.deepEqual(calls.exit, []);
  assert.equal(calls.init, 1);
  assert.equal(calls.verify, 0);
  assert.deepEqual(calls.createApp, [{ readOnly: false }]);
  assert.equal(calls.listen, 1);
});

function request(port, method, path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('GET et HEAD autorisés ; POST, PUT, PATCH, DELETE et upload refusés avant tout contrôleur', async () => {
  const touched = [];
  const makeRouter = (name) => {
    const router = express.Router();
    router.all('*', (req, res) => {
      touched.push(`${name}:${req.method}:${req.path}`);
      res.status(200).json({ ok: true, route: name, method: req.method });
    });
    return router;
  };
  const routes = {
    plats: makeRouter('plats'),
    ingredients: makeRouter('ingredients'),
    menus: makeRouter('menus'),
    medias: makeRouter('medias')
  };

  const app = createApp({ readOnly: true, routes });
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const port = server.address().port;

  try {
    const getRes = await request(port, 'GET', '/api/plats');
    assert.equal(getRes.status, 200);
    assert.deepEqual(touched, ['plats:GET:/']);

    touched.length = 0;
    const headRes = await request(port, 'HEAD', '/api/plats');
    assert.equal(headRes.status, 200);
    assert.deepEqual(touched, ['plats:HEAD:/']);

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      touched.length = 0;
      const res = await request(port, method, '/api/plats');
      assert.ok([403, 405].includes(res.status), `${method} doit être refusé`);
      assert.deepEqual(touched, [], `${method} ne doit jamais atteindre le contrôleur`);
    }

    touched.length = 0;
    const uploadRes = await request(port, 'POST', '/api/medias/upload');
    assert.ok([403, 405].includes(uploadRes.status));
    assert.deepEqual(touched, [], 'upload ne doit jamais atteindre le contrôleur');

    touched.length = 0;
    const mediaDeleteRes = await request(port, 'DELETE', '/api/medias/1');
    assert.ok([403, 405].includes(mediaDeleteRes.status));
    assert.deepEqual(touched, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('le middleware de lecture seule peut être testé sans routage réel', () => {
  const req = { method: 'POST' };
  let statusCode = 200;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; }
  };
  let nextCalled = false;
  const result = require('../src/server').readOnlyWriteGuard(req, res, () => { nextCalled = true; });
  assert.equal(result, res);
  assert.equal(statusCode, 403);
  assert.equal(nextCalled, false);
  assert.ok(jsonBody && typeof jsonBody.error === 'string');

  let getNext = false;
  const resGet = { status() { throw new Error('ne doit pas être appelé'); } };
  require('../src/server').readOnlyWriteGuard({ method: 'GET' }, resGet, () => { getNext = true; });
  assert.equal(getNext, true);
});

test('l’import de src/server.js ne démarre pas le serveur', () => {
  // Le require est déjà effectué en tête de fichier : si un démarrage automatique avait eu lieu,
  // une tentative de connexion/listen aurait été déclenchée. On vérifie simplement les exports.
  const loaded = require('../src/server');
  assert.equal(typeof loaded.createApp, 'function');
  assert.equal(typeof loaded.startServer, 'function');
  assert.equal(typeof loaded.readOnlyWriteGuard, 'function');
});

test('resolveStartupMode exige le drapeau explicite hors profil production', () => {
  assert.equal(config.resolveStartupMode(VALID_LOCAL_ENV), 'local-readonly');
  assert.equal(config.resolveStartupMode(PRODUCTION_ENV), 'production');
  assert.throws(() => config.resolveStartupMode({ ...VALID_LOCAL_ENV, LOCAL_READ_ONLY: undefined }), /LOCAL_READ_ONLY/);
});

test('signature production complète, NODE_ENV absent et LOCAL_READ_ONLY absent : production autorisée', () => {
  assert.equal(config.resolveStartupMode(PRODUCTION_ENV), 'production');
});

test('signature production complète avec NODE_ENV=development et LOCAL_READ_ONLY absent : refus', () => {
  const env = { ...PRODUCTION_ENV, NODE_ENV: 'development' };
  assert.throws(() => config.resolveStartupMode(env), /LOCAL_READ_ONLY/);
});

test('signature production complète avec NODE_ENV=production et LOCAL_READ_ONLY absent : refus', () => {
  const env = { ...PRODUCTION_ENV, NODE_ENV: 'production' };
  assert.throws(() => config.resolveStartupMode(env), /LOCAL_READ_ONLY/);
});

test('paramètres DB de production seuls sans signature complète : refus', () => {
  assert.throws(
    () => config.resolveStartupMode({
      DB_HOST: '192.168.129.50',
      DB_PORT: '3306',
      DB_NAME: 'recipe_db'
    }),
    /LOCAL_READ_ONLY/
  );
  assert.throws(
    () => config.resolveStartupMode({
      HOST: '127.0.0.1',
      PORT: '3002',
      UPLOAD_DIR: '/app/uploads',
      DB_HOST: '192.168.129.50',
      DB_PORT: '3306'
    }),
    /LOCAL_READ_ONLY/
  );
});

test('LOCAL_READ_ONLY=true et NODE_ENV=development : local-readonly', () => {
  const env = { ...VALID_LOCAL_ENV, LOCAL_READ_ONLY: 'true', NODE_ENV: 'development' };
  assert.equal(config.resolveStartupMode(env), 'local-readonly');
});

test('LOCAL_READ_ONLY=true et NODE_ENV=production : refus', () => {
  const env = { ...VALID_LOCAL_ENV, LOCAL_READ_ONLY: 'true', NODE_ENV: 'production' };
  assert.throws(() => config.resolveStartupMode(env), /incohérente/);
});

test('LOCAL_READ_ONLY=false : refus', () => {
  const env = { ...VALID_LOCAL_ENV, LOCAL_READ_ONLY: 'false' };
  assert.throws(() => config.resolveStartupMode(env), /LOCAL_READ_ONLY/);
});

test('LOCAL_READ_ONLY=true sans NODE_ENV=development : refus', () => {
  const env = { ...VALID_LOCAL_ENV, LOCAL_READ_ONLY: 'true' };
  delete env.NODE_ENV;
  assert.throws(() => config.resolveStartupMode(env), /NODE_ENV=development/);
});

const VALID_DATAWRITE_ENV = Object.freeze({
  NODE_ENV: 'development',
  LOCAL_DATA_WRITE: 'true',
  DB_HOST: '192.168.129.50',
  DB_PORT: '3306',
  DB_NAME: 'recipe_db',
  DB_USER: 'recipe_server_dev_rw',
  DB_PASSWORD: 'test-placeholder-not-a-secret',
  HOST: '127.0.0.1',
  PORT: '3002',
  UPLOAD_DIR: './uploads'
});

const VALID_DATAWRITE_SESSION = Object.freeze({
  one: { ok: 1 },
  identity: {
    mysql_account: 'recipe_server_dev_rw@192.168.129.30',
    login_account: 'recipe_server_dev_rw@192.168.129.30',
    database_name: 'recipe_db'
  },
  grants: [
    'GRANT USAGE ON *.* TO `recipe_server_dev_rw`@`192.168.129.30`',
    'GRANT SELECT, INSERT, UPDATE, DELETE ON `recipe_db`.* TO `recipe_server_dev_rw`@`192.168.129.30`'
  ]
});

test('LOCAL_DATA_WRITE=true et NODE_ENV=development : local-data-write', () => {
  assert.equal(config.resolveStartupMode(VALID_DATAWRITE_ENV), 'local-data-write');
  assert.throws(
    () => config.resolveStartupMode({ ...VALID_LOCAL_ENV, LOCAL_DATA_WRITE: 'true' }),
    /incohérente/
  );
  assert.throws(() => config.resolveStartupMode({ ...VALID_DATAWRITE_ENV, NODE_ENV: 'production' }), /incohérente/);
});

test('privilèges DML stricts pour le compte de développement en écriture', () => {
  assert.doesNotThrow(() => database.validateLocalDataWriteSession(VALID_DATAWRITE_SESSION));

  const ddlGrant = {
    ...VALID_DATAWRITE_SESSION,
    grants: [
      VALID_DATAWRITE_SESSION.grants[0],
      'GRANT SELECT, INSERT, UPDATE, DELETE, ALTER ON `recipe_db`.* TO `recipe_server_dev_rw`@`192.168.129.30`'
    ]
  };
  assert.throws(() => database.validateLocalDataWriteSession(ddlGrant), /Privilèges MySQL non conformes/);

  const globalGrant = {
    ...VALID_DATAWRITE_SESSION,
    grants: ['GRANT SELECT, INSERT, UPDATE, DELETE ON *.* TO `recipe_server_dev_rw`@`192.168.129.30`']
  };
  assert.throws(() => database.validateLocalDataWriteSession(globalGrant), /Privilèges MySQL non conformes/);

  const wrongUser = {
    ...VALID_DATAWRITE_SESSION,
    identity: { ...VALID_DATAWRITE_SESSION.identity, mysql_account: 'recipe_server_dev_ro@192.168.129.30' }
  };
  assert.throws(() => database.validateLocalDataWriteSession(wrongUser), /Identité MySQL non conforme/);
});

test('démarrage local-data-write : vérification DML, aucun appel à initDatabase, écritures API autorisées', async () => {
  const { options, calls, logger } = makeStartOptions(VALID_DATAWRITE_ENV, {
    verifyDataWriteConnection: async () => {
      calls.verify += 1;
    }
  });
  await startServer(options);

  assert.deepEqual(calls.exit, []);
  assert.equal(calls.verify, 1);
  assert.equal(calls.init, 0);
  assert.equal(calls.listen, 1);
  assert.deepEqual(calls.createApp, [{ readOnly: false }]);
  assert.ok(!logger.messages.log.join(' ').includes(VALID_DATAWRITE_ENV.DB_PASSWORD));
});

test('la configuration du compte datawrite est stricte et initDatabase reste refusée', async () => {
  assert.doesNotThrow(() => database.getPoolOptions(VALID_DATAWRITE_ENV, { localMode: 'datawrite' }));
  assert.throws(
    () => database.getPoolOptions({ ...VALID_DATAWRITE_ENV, DB_USER: 'recipe_server_dev_ro' }, { localMode: 'datawrite' }),
    /non conforme/
  );
  assert.throws(
    () => database.getPoolOptions({ ...VALID_DATAWRITE_ENV, DB_HOST: 'localhost' }, { localMode: 'datawrite' }),
    /non conforme/
  );

  const previous = process.env.LOCAL_DATA_WRITE;
  process.env.LOCAL_DATA_WRITE = 'true';
  try {
    await assert.rejects(() => database.initDatabase(), /interdite/);
  } finally {
    if (previous === undefined) {
      delete process.env.LOCAL_DATA_WRITE;
    } else {
      process.env.LOCAL_DATA_WRITE = previous;
    }
  }
});
