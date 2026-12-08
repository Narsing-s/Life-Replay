'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { installProductionExtendedRoutes } = require('../production-extended-routes');

function harness({ ownedIds = ['memory-1'], publicItems = [] } = {}) {
  const routes = new Map();
  const app = {
    get: (path, ...handlers) => routes.set(`GET ${path}`, handlers.at(-1)),
    post: (path, ...handlers) => routes.set(`POST ${path}`, handlers.at(-1)),
    patch: (path, ...handlers) => routes.set(`PATCH ${path}`, handlers.at(-1)),
    put: (path, ...handlers) => routes.set(`PUT ${path}`, handlers.at(-1)),
    delete: (path, ...handlers) => routes.set(`DELETE ${path}`, handlers.at(-1))
  };
  const statements = [];
  const q = async (sql, params = []) => {
    statements.push({ sql, params });
    if (sql.startsWith('SELECT m.id FROM memories')) {
      return { rows: ownedIds.filter(id => params[1].includes(id)).map(id => ({ id })), rowCount: ownedIds.filter(id => params[1].includes(id)).length };
    }
    if (sql.startsWith('SELECT * FROM shares WHERE token=')) return { rows: [{ id: 'share-1', user_id: 'user-1', title: 'Test', visibility: 'link', expires_at: new Date(Date.now() + 86400000).toISOString() }], rowCount: 1 };
    if (sql.startsWith('SELECT m.id,m.title')) return { rows: publicItems, rowCount: publicItems.length };
    return { rows: [], rowCount: 1 };
  };
  const pool = {
    async connect() {
      return {
        async query(sql, params = []) {
          statements.push({ sql, params });
          if (sql.startsWith('INSERT INTO shares')) return { rows: [{ id: params[0], user_id: params[1], token: params[2], title: params[3], visibility: params[4], expires_at: params[5] }], rowCount: 1 };
          return { rows: [], rowCount: 1 };
        },
        release() { statements.push({ sql: 'RELEASE' }); }
      };
    }
  };
  installProductionExtendedRoutes({ app, q, auth: (_req, _res, next) => next(), id: () => 'share-id', now: () => new Date().toISOString(), storage: {}, enqueue: async () => {}, pool });
  return { routes, statements };
}

function response() {
  return {
    code: 200,
    body: null,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; }
  };
}

test('production share creation requires an explicit bounded memory list', async () => {
  const { routes, statements } = harness();
  const handler = routes.get('POST /api/v1/shares');
  const res = response();
  await handler({ user: { id: 'user-1' }, body: {} }, res);
  assert.equal(res.code, 400);
  assert.equal(statements.some(x => x.sql.startsWith('INSERT INTO shares')), false);
});

test('production share creation applies a default expiry and transactionally stores selected memories', async () => {
  const { routes, statements } = harness();
  const handler = routes.get('POST /api/v1/shares');
  const res = response();
  await handler({ user: { id: 'user-1' }, body: { memoryIds: ['memory-1', 'memory-1'] } }, res);
  assert.equal(res.code, 201);
  assert.ok(res.body.share.expires_at);
  assert.ok(statements.some(x => x.sql === 'BEGIN'));
  assert.ok(statements.some(x => x.sql.startsWith('INSERT INTO share_items')));
  assert.ok(statements.some(x => x.sql === 'COMMIT'));
});

test('production share creation rejects expiries beyond 90 days', async () => {
  const { routes, statements } = harness();
  const handler = routes.get('POST /api/v1/shares');
  const res = response();
  await handler({ user: { id: 'user-1' }, body: { memoryIds: ['memory-1'], expiresAt: new Date(Date.now() + 91 * 864e5).toISOString() } }, res);
  assert.equal(res.code, 400);
  assert.equal(statements.some(x => x.sql.startsWith('INSERT INTO shares')), false);
});

test('production public share query excludes deleted memories and returns 404 when none remain', async () => {
  const { routes, statements } = harness();
  const handler = routes.get('GET /api/v1/shares/public/:token');
  const res = response();
  await handler({ params: { token: 'share-token' } }, res);
  assert.equal(res.code, 404);
  const query = statements.find(x => x.sql.startsWith('SELECT m.id,m.title'));
  assert.match(query.sql, /deleted_at IS NULL/);
});
