'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env.local'), override: true });
require('../config/env');
const { randomUUID } = require('crypto');
const { pool } = require('../config/database');
const storage = require('../services/objectStorageService');

async function main() {
  const key = `verification/${randomUUID()}.txt`;
  const payload = Buffer.from(`Schedula Neon verification ${randomUUID()}`, 'utf8');
  let uploaded = false;
  try {
    const result = await pool.query('SELECT 1 AS connected');
    if (result.rows[0]?.connected !== 1) throw new Error('Postgres returned an unexpected result.');
    console.log('Postgres: SELECT 1 succeeded.');

    await storage.putObject(key, payload, 'text/plain');
    uploaded = true;
    const downloaded = await storage.readObject(key);
    if (!downloaded.equals(payload)) throw new Error('Object Storage returned different bytes.');
    console.log('Object Storage: upload and download succeeded.');
  } finally {
    if (uploaded) {
      await storage.deleteObject(key);
      console.log('Object Storage: temporary verification object deleted.');
    }
    await pool.end();
  }
}

main().catch(error => {
  console.error(`Neon service verification failed: ${error.message}`);
  process.exitCode = 1;
});
