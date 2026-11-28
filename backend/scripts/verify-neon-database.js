'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env.local') });
require('../config/env');
const { pool } = require('../config/database');

async function main() {
  try {
    const result = await pool.query('SELECT 1 AS connected');
    if (result.rows[0]?.connected !== 1) throw new Error('Postgres returned an unexpected result.');
    console.log('Postgres: SELECT 1 succeeded.');
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error(`Neon database verification failed: ${error.message}`);
  process.exitCode = 1;
});
