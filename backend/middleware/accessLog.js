const { performance } = require('perf_hooks');
const { pool } = require('../config/database');
const { normalizeRoute } = require('./metrics');

const MAX_BUFFER = 2000;
const buffer = [];

function accessLog(req, res, next) {
  if (!req.originalUrl?.startsWith('/api/') || req.path === '/api/healthz' || req.originalUrl?.split('?')[0] === '/api/user-session') return next();
  const start = performance.now();
  res.on('finish', () => {
    if (!req.route) return;
    const row = [req.requestId || null, req.user?.user_id || null, req.user?.role || null,
      req.method, normalizeRoute(req), res.statusCode, Math.round(performance.now() - start),
      req.ip || null, String(req.get('user-agent') || '').slice(0, 512), new Date()];
    if (buffer.length === MAX_BUFFER) buffer.shift();
    buffer.push(row);
  });
  next();
}

async function flush() {
  if (!buffer.length) return;
  const rows = buffer.splice(0, 250);
  const values = [];
  const tuples = rows.map(row => `(${row.map(value => { values.push(value); return `$${values.length}`; }).join(',')})`);
  try {
    await pool.query(`INSERT INTO api_access_log (request_id, actor_id, actor_role, method, route, status_code, duration_ms, ip, user_agent, created_at) VALUES ${tuples.join(',')}`, values);
  } catch (error) {
    console.error('API access log flush failed:', error.message);
  }
}

setInterval(flush, 5000).unref();
module.exports = accessLog;
module.exports.flush = flush;
