const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const port = 4300 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let child;
let dataDir;

async function waitForHealth() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Server did not become healthy');
}

async function json(pathname, options) {
  const response = await fetch(`${base}${pathname}`, options);
  const body = await response.json();
  return { response, body };
}

test.before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-replay-test-'));
  child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      DATA_DIR: dataDir,
      JWT_SECRET: 'test-only-secret-that-is-not-used-in-production'
    },
    stdio: 'ignore'
  });
  await waitForHealth();
});

test.after(() => {
  child?.kill('SIGTERM');
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('health endpoint reports service status', async () => {
  const { response, body } = await json('/api/health');
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service, 'life-replay');
});

test('protected memory endpoint rejects anonymous access', async () => {
  const { response, body } = await json('/api/memories');
  assert.equal(response.status, 401);
  assert.equal(body.error, 'Authentication required');
});

test('register, login and current-user flow works', async () => {
  const email = `test-${Date.now()}@example.com`;
  const password = 'correct-horse-battery-staple';

  const registration = await json('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email, password })
  });

  assert.equal(registration.response.status, 201);
  assert.ok(registration.body.token);
  assert.equal(registration.body.user.email, email);
  assert.equal(registration.body.user.name, 'Test User');

  const login = await json('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password })
  });

  assert.equal(login.response.status, 200);
  assert.ok(login.body.token);

  const me = await json('/api/me', {
    headers: { authorization: `Bearer ${login.body.token}` }
  });

  assert.equal(me.response.status, 200);
  assert.equal(me.body.user.email, email);
  assert.equal(me.body.user.name, 'Test User');
});

test('invalid credentials are rejected without leaking details', async () => {
  const { response, body } = await json('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'missing@example.com', password: 'wrong-password' })
  });

  assert.equal(response.status, 401);
  assert.equal(body.error, 'Incorrect email or password');
  assert.equal(body.password, undefined);
});


test('users cannot read or mutate another user memory', async () => {
  async function register(name) {
    const email = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
    const { response, body } = await json('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password: 'correct-horse-battery-staple' })
    });
    assert.equal(response.status, 201);
    return body.token;
  }

  const ownerToken = await register('Memory Owner');
  const otherToken = await register('Other User');

  const created = await json('/api/v1/memories', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${ownerToken}`
    },
    body: JSON.stringify({
      title: 'Private regression-test memory',
      caption: 'This record belongs only to its creator.',
      date: '2026-12-08'
    })
  });

  assert.equal(created.response.status, 201);
  const memoryId = created.body.memory.id;
  assert.ok(memoryId);

  const otherList = await json('/api/v1/memories', {
    headers: { authorization: `Bearer ${otherToken}` }
  });
  assert.equal(otherList.response.status, 200);
  assert.equal(otherList.body.memories.some(memory => memory.id === memoryId), false);

  const attemptedEdit = await json(`/api/v1/memories/${memoryId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${otherToken}`
    },
    body: JSON.stringify({ title: 'Unauthorized change' })
  });
  assert.equal(attemptedEdit.response.status, 404);

  const attemptedTrash = await fetch(`${base}/api/v1/memories/${memoryId}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${otherToken}` }
  });
  assert.equal(attemptedTrash.status, 404);

  const ownerList = await json('/api/v1/memories', {
    headers: { authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(ownerList.body.memories.some(memory => memory.id === memoryId), true);
});


test('share links require explicit memory selection and never expose unselected account memories', async () => {
  const email = `share-${Date.now()}@example.com`;
  const registration = await json('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Share Owner', email, password: 'correct-horse-battery-staple' })
  });
  assert.equal(registration.response.status, 201);
  const token = registration.body.token;
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };

  async function createMemory(title) {
    const result = await json('/api/v1/memories', {
      method: 'POST',
      headers,
      body: JSON.stringify({ title, caption: 'Share privacy regression test' })
    });
    assert.equal(result.response.status, 201);
    return result.body.memory.id;
  }

  const selectedId = await createMemory('Selected memory');
  const otherPrivateId = await createMemory('Unselected private memory');

  const noSelection = await json('/api/v1/shares', {
    method: 'POST', headers, body: JSON.stringify({})
  });
  assert.equal(noSelection.response.status, 400);

  const versioned = await json('/api/v1/shares', {
    method: 'POST', headers, body: JSON.stringify({ memoryIds: [selectedId] })
  });
  assert.equal(versioned.response.status, 201);
  assert.deepEqual(versioned.body.share.memoryIds, [selectedId]);
  assert.ok(versioned.body.share.expiresAt);
  const versionedStory = await json(`/api/v1/share/${versioned.body.share.token}`);
  assert.equal(versionedStory.response.status, 200);
  assert.deepEqual(versionedStory.body.memories.map(m => m.id), [selectedId]);

  const trashed = await fetch(`${base}/api/v1/memories/${selectedId}`, {
    method: 'DELETE', headers: { authorization: `Bearer ${token}` }
  });
  const trashBody = await trashed.text();
  assert.equal(trashed.status, 204, trashBody);
  const hiddenAfterTrash = await json(`/api/v1/share/${versioned.body.share.token}`);
  assert.equal(hiddenAfterTrash.response.status, 404);
  const cannotShareTrashed = await json('/api/share', {
    method: 'POST', headers, body: JSON.stringify({ memoryIds: [selectedId] })
  });
  assert.equal(cannotShareTrashed.response.status, 404);

  const legacyNoSelection = await json('/api/share', {
    method: 'POST', headers, body: JSON.stringify({})
  });
  assert.equal(legacyNoSelection.response.status, 400);

  const legacy = await json('/api/share', {
    method: 'POST', headers, body: JSON.stringify({ memoryIds: [otherPrivateId] })
  });
  assert.equal(legacy.response.status, 201);
  assert.ok(legacy.body.expiresAt);
  const legacyStory = await json(`/api/share/${legacy.body.token}`);
  assert.equal(legacyStory.response.status, 200);
  assert.deepEqual(legacyStory.body.memories.map(m => m.id), [otherPrivateId]);
});
