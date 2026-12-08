'use strict';

const REQUIRED = [
  'PGHOST',
  'PGPORT',
  'PGUSER',
  'PGPASSWORD',
  'PGDATABASE',
  'S3_BUCKET',
  'S3_ENDPOINT',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'BACKUP_PASSPHRASE'
];

function validateBackupConfig(env = process.env) {
  const missing = REQUIRED.filter(name => !String(env[name] || '').trim());
  const invalid = [];

  if (env.PGPORT && (!/^\\d+$/.test(String(env.PGPORT)) || Number(env.PGPORT) < 1 || Number(env.PGPORT) > 65535)) {
    invalid.push('PGPORT (must be an integer between 1 and 65535)');
  }

  if (env.S3_ENDPOINT) {
    try {
      const endpoint = new URL(env.S3_ENDPOINT);
      if (!['http:', 'https:'].includes(endpoint.protocol) || !endpoint.hostname) {
        invalid.push('S3_ENDPOINT (must be an http(s) URL)');
      }
    } catch {
      invalid.push('S3_ENDPOINT (must be a valid http(s) URL)');
    }
  }

  return { ok: missing.length === 0 && invalid.length === 0, missing, invalid };
}

if (require.main === module) {
  const result = validateBackupConfig();
  if (!result.ok) {
    console.error('Backup configuration is incomplete or invalid.');
    if (result.missing.length) console.error('Missing environment variables: ' + result.missing.join(', '));
    if (result.invalid.length) console.error('Invalid configuration: ' + result.invalid.join('; '));
    console.error('Values are intentionally not printed. Configure the listed GitHub Actions secrets.');
    process.exitCode = 1;
  } else {
    console.log('Backup configuration validation passed (secret values were not displayed).');
  }
}

module.exports = { REQUIRED, validateBackupConfig };
