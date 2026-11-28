const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDbConfig, buildPoolConfig, isLocalDatabaseHost } = require('../config/dbConfig');

test('legacy DB_* variables build the same config as before', () => {
  const config = buildDbConfig({ DB_HOST: 'localhost', DB_PORT: '5432', DB_NAME: 'schedula', DB_USER: 'u', DB_PASSWORD: 'p' });
  assert.deepEqual(config, { host: 'localhost', port: '5432', database: 'schedula', user: 'u', password: 'p', ssl: undefined });
});

test('DB_SSL=true enables TLS with certificate verification', () => {
  const config = buildDbConfig({ DB_HOST: 'h', DB_SSL: 'true' });
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('DB_SSL_REJECT_UNAUTHORIZED=false relaxes verification only when asked', () => {
  const config = buildDbConfig({ DB_HOST: 'h', DB_SSL: 'true', DB_SSL_REJECT_UNAUTHORIZED: 'false' });
  assert.deepEqual(config.ssl, { rejectUnauthorized: false });
});

test('DATABASE_URL is split into fields and decodes credentials', () => {
  const config = buildDbConfig({ DATABASE_URL: 'postgresql://app%40user:p%2Fw%3Ad@ep-abc-pooler.ap-southeast-1.aws.neon.tech/schedula?sslmode=require' });
  assert.equal(config.host, 'ep-abc-pooler.ap-southeast-1.aws.neon.tech');
  assert.equal(config.port, 5432);
  assert.equal(config.database, 'schedula');
  assert.equal(config.user, 'app@user');
  assert.equal(config.password, 'p/w:d');
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('DATABASE_URL without sslmode stays plain unless DB_SSL=true', () => {
  const url = 'postgres://u:p@postgres:5432/schedula';
  assert.equal(buildDbConfig({ DATABASE_URL: url }).ssl, undefined);
  assert.deepEqual(buildDbConfig({ DATABASE_URL: url, DB_SSL: 'true' }).ssl, { rejectUnauthorized: true });
});

test('DB_SSL=false overrides sslmode in the URL', () => {
  const config = buildDbConfig({ DATABASE_URL: 'postgres://u:p@h/db?sslmode=require', DB_SSL: 'false' });
  assert.equal(config.ssl, undefined);
});

test('DATABASE_URL takes precedence over DB_* variables', () => {
  const config = buildDbConfig({ DATABASE_URL: 'postgres://u:p@urlhost:6543/urldb', DB_HOST: 'legacy', DB_NAME: 'legacy' });
  assert.equal(config.host, 'urlhost');
  assert.equal(config.port, 6543);
  assert.equal(config.database, 'urldb');
});

test('invalid DATABASE_URL values are rejected with a clear message', () => {
  assert.throws(() => buildDbConfig({ DATABASE_URL: 'not a url' }), /not a valid URL/);
  assert.throws(() => buildDbConfig({ DATABASE_URL: 'mysql://u:p@h/db' }), /postgres/);
});

test('pool config has bounded defaults and accepts overrides', () => {
  const defaults = buildPoolConfig({ DB_HOST: 'h' });
  assert.equal(defaults.max, 10);
  assert.equal(defaults.idleTimeoutMillis, 30000);
  assert.equal(defaults.connectionTimeoutMillis, 10000);
  const custom = buildPoolConfig({ DB_HOST: 'h', DB_POOL_MAX: '4', DB_CONNECT_TIMEOUT_MS: '20000', DB_IDLE_TIMEOUT_MS: 'junk' });
  assert.equal(custom.max, 4);
  assert.equal(custom.connectionTimeoutMillis, 20000);
  assert.equal(custom.idleTimeoutMillis, 30000);
});

test('isLocalDatabaseHost only accepts loopback names', () => {
  assert.equal(isLocalDatabaseHost('LOCALHOST'), true);
  assert.equal(isLocalDatabaseHost('127.0.0.1'), true);
  assert.equal(isLocalDatabaseHost('::1'), true);
  assert.equal(isLocalDatabaseHost('ep-abc.neon.tech'), false);
  assert.equal(isLocalDatabaseHost(undefined), false);
});
