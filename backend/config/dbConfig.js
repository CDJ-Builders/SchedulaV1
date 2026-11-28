'use strict';

// Single source of truth for Postgres connection settings.
// Used by config/database.js and the scripts in backend/scripts/.
// Accepts DATABASE_URL (Neon, Render, Docker) or the legacy DB_* variables.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function positiveInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseConnectionString(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must start with postgres:// or postgresql://');
  }
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? Number(url.port) : 5432,
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    sslmode: url.searchParams.get('sslmode')
  };
}

// DB_SSL wins when set to 'true' or 'false'. Otherwise a DATABASE_URL with
// sslmode=require (Neon's default) turns TLS on. Certificate checks stay on
// unless DB_SSL_REJECT_UNAUTHORIZED=false.
function resolveSsl(env, sslmode) {
  let enabled;
  if (env.DB_SSL === 'true') enabled = true;
  else if (env.DB_SSL === 'false') enabled = false;
  else enabled = Boolean(sslmode) && sslmode !== 'disable';
  return enabled ? { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } : undefined;
}

// Config for a single pg.Client (migration, setup and admin scripts).
function buildDbConfig(env = process.env) {
  if (env.DATABASE_URL) {
    const { sslmode, ...connection } = parseConnectionString(env.DATABASE_URL);
    return { ...connection, ssl: resolveSsl(env, sslmode) };
  }
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ssl: resolveSsl(env, null)
  };
}

// Config for the API's pg.Pool, with timeouts that tolerate Neon cold starts.
function buildPoolConfig(env = process.env) {
  return {
    ...buildDbConfig(env),
    max: positiveInt(env.DB_POOL_MAX, 10),
    idleTimeoutMillis: positiveInt(env.DB_IDLE_TIMEOUT_MS, 30000),
    connectionTimeoutMillis: positiveInt(env.DB_CONNECT_TIMEOUT_MS, 10000)
  };
}

function isLocalDatabaseHost(host) {
  return LOCAL_HOSTS.has(String(host || '').toLowerCase());
}

module.exports = { buildDbConfig, buildPoolConfig, isLocalDatabaseHost };
