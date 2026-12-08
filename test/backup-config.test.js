'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { REQUIRED, validateBackupConfig } = require('../scripts/validate-backup-config');

function validEnv() {
  return Object.fromEntries(REQUIRED.map(name => [name, name === 'PGPORT' ? '5432' : name === 'S3_ENDPOINT' ? 'https://account.r2.cloudflarestorage.com' : 'test-value']));
}

test('backup configuration accepts all required settings without exposing values', () => {
  const result = validateBackupConfig(validEnv());
  assert.deepEqual(result, { ok: true, missing: [], invalid: [] });
});

test('backup configuration reports every missing setting by name', () => {
  const env = validEnv();
  for (const name of REQUIRED) delete env[name];
  const result = validateBackupConfig(env);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, REQUIRED);
});

test('backup configuration rejects invalid PostgreSQL ports', () => {
  const env = validEnv();
  env.PGPORT = '65432; echo unsafe';
  const result = validateBackupConfig(env);
  assert.equal(result.ok, false);
  assert.ok(result.invalid.some(item => item.startsWith('PGPORT')));
});

test('backup configuration rejects malformed object-storage endpoints', () => {
  const env = validEnv();
  env.S3_ENDPOINT = 'not-a-url';
  const result = validateBackupConfig(env);
  assert.equal(result.ok, false);
  assert.ok(result.invalid.some(item => item.startsWith('S3_ENDPOINT')));
});
