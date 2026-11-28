const fs = require('fs');
const path = require('path');
const net = require('net');
const { Client } = require('pg');
const { buildDbConfig, isLocalDatabaseHost } = require('../config/dbConfig');

require('../config/env');

function assertLocalDevelopmentTarget() {
  const config = buildDbConfig();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset a production database.');
  }
  if (!isLocalDatabaseHost(config.host)) {
    throw new Error('Refusing to reset: database host must be localhost, 127.0.0.1, or ::1.');
  }
  if (!config.database || !config.user) {
    throw new Error('Refusing to reset: DB_NAME and DB_USER must be configured.');
  }
}

function isLoopbackAddress(address) {
  if (!address) return false;
  const hostAddress = address.split('/')[0];
  if (net.isIPv4(hostAddress)) return hostAddress.startsWith('127.');
  if (net.isIPv6(hostAddress)) return hostAddress === '::1' || hostAddress.toLowerCase().startsWith('::ffff:127.');
  return false;
}

function withoutTransactionWrapper(sql) {
  return sql.replace(/^\s*BEGIN\s*;/i, '').replace(/\s*COMMIT\s*;\s*$/i, '');
}

async function main() {
  assertLocalDevelopmentTarget();

  const client = new Client(buildDbConfig());

  try {
    await client.connect();
    const address = await client.query('SELECT inet_server_addr()::text AS address');
    if (!isLoopbackAddress(address.rows[0]?.address)) {
      throw new Error('Refusing to reset: PostgreSQL did not confirm a loopback server address.');
    }

    await client.query('BEGIN');
    await client.query('DROP EXTENSION IF EXISTS btree_gist CASCADE');
    await client.query('DROP EXTENSION IF EXISTS citext CASCADE');
    await client.query('DROP EXTENSION IF EXISTS pgcrypto CASCADE');
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public AUTHORIZATION CURRENT_USER');
    await client.query('GRANT USAGE ON SCHEMA public TO PUBLIC');

    const setupSql = fs.readFileSync(path.join(__dirname, '..', 'sql', '1setup.sql'), 'utf8');
    await client.query(withoutTransactionWrapper(setupSql));
    await client.query('COMMIT');
    console.log('Local development database reset complete. Installed the final schema baseline; no demo data was inserted.');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('Database reset failed: ' + error.message);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch(error => {
  console.error('Database reset refused: ' + error.message);
  process.exitCode = 1;
});
