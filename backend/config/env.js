const path = require('path');
const { parseTrustProxy } = require('./trustProxy');
// This should be the very first thing required in db-server.js
const dotenv = require('dotenv');
dotenv.config({ path: [path.join(__dirname, '../../.env.local'), path.join(__dirname, '../.env')] });

const nodeEnv = String(process.env.NODE_ENV || '').toLowerCase();
const isProd = nodeEnv === 'production'
  || process.env.RENDER === 'true'
  || process.env.VERCEL_ENV === 'production';
const LOCAL_DEV_MODE = nodeEnv === 'development'
  && !isProd
  && process.env.LOCAL_DEV_MODE === 'true';

if (isProd) {
  const missing = ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_KEY'].filter(key => !process.env[key]);
  if (missing.length) {
    console.error(`Missing required production environment variable(s): ${missing.join(', ')}`);
    process.exit(1);
  }
}

module.exports = {
  isProd,
  LOCAL_DEV_MODE,
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || (isProd ? undefined : process.env.JWT_SECRET + '_refresh'),
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || process.env.JWT_SECRET,
  PORT: process.env.PORT || 3000,
  API_RATE_LIMIT: parseInt(process.env.API_RATE_LIMIT, 10) || (isProd ? 100 : 1000),
  SCHEDULAML_URL: process.env.SCHEDULAML_URL || 'http://127.0.0.1:8001',
  SCHEDULAML_API_KEY: process.env.SCHEDULAML_API_KEY || '',
  // Render Free services can take about a minute to spin back up after idle.
  // Leave time for the health wake-up and the subsequent ranking request.
  SCHEDULAML_TIMEOUT_MS: Math.min(Math.max(parseInt(process.env.SCHEDULAML_TIMEOUT_MS, 10) || 90000, 250), 90000),
  SMART_SCHEDULE_ENABLED: process.env.SMART_SCHEDULE_ENABLED === 'true',
  APP_VERSION: process.env.APP_VERSION || 'unknown',
  APP_COMMIT: process.env.APP_COMMIT || 'unknown',
  ADMIN_ORIGIN: process.env.ADMIN_ORIGIN || '',
  ADMIN_API_ORIGIN: process.env.ADMIN_API_ORIGIN || '',
  ADMIN_IP_ALLOWLIST: (process.env.ADMIN_IP_ALLOWLIST || '').split(',').map(value => value.trim()).filter(Boolean),
  TRUST_PROXY: parseTrustProxy(process.env.TRUST_PROXY),
  SERVE_STATIC: process.env.SERVE_STATIC === 'true',
  SMTP: {
    HOST: process.env.SMTP_HOST,
    PORT: parseInt(process.env.SMTP_PORT, 10),
    USER: process.env.SMTP_USER,
    // Google displays app passwords in groups; remove presentation whitespace
    // so pasted credentials are sent to SMTP as the actual 16-character key.
    PASS: process.env.SMTP_PASS?.replace(/\s+/g, ''),
    SECURE: process.env.SMTP_SECURE === 'true',
    FROM: process.env.FROM_EMAIL
  }
};
