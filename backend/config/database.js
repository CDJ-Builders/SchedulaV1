const { Pool } = require('pg');
require('./env');
const logger = require('../utils/logger');
const { buildPoolConfig } = require('./dbConfig');

const pool = new Pool(buildPoolConfig());

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
});

async function initDB() {
  const delays = [2000, 5000];
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      if (process.env.NODE_ENV !== 'production') {
        logger.info('Database connection verified. Apply migrations before starting the API.');
      }
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      console.warn(`Database connection attempt ${attempt} failed; retrying.`);
      await new Promise(resolve => setTimeout(resolve, delays[attempt - 1]));
    }
  }
}

// Graceful shutdown
const shutdown = () => {
  logger.info('Closing database pool...');
  pool.end(() => {
    logger.info('Database pool closed');
    process.exit(0);
  });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = { pool, initDB };
