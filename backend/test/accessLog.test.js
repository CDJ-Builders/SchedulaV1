const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../config/database');
const accessLog = require('../middleware/accessLog');

test('access log stores request metadata without body, query, or authorization values', async () => {
  const originalQuery = pool.query;
  let captured;
  pool.query = async (sql, values) => { captured = { sql, values }; return { rowCount: 1 }; };
  try {
    let finish;
    const req = {
      originalUrl: '/api/schedules/123?token=query-secret', path: '/api/schedules/123', method: 'POST',
      requestId: '123e4567-e89b-12d3-a456-426614174000', baseUrl: '/api', route: { path: '/schedules/:id' }, user: { user_id: 'actor-id', role: 'user' },
      ip: '192.0.2.1', query: { token: 'query-secret' }, body: { schedule: 'private-data' },
      get: name => name === 'user-agent' ? 'test-agent' : 'Bearer header-secret'
    };
    const res = { statusCode: 201, on: (event, listener) => { if (event === 'finish') finish = listener; } };
    accessLog(req, res, () => {});
    finish();
    await accessLog.flush();
    assert.match(captured.sql, /INSERT INTO api_access_log/);
    assert.deepEqual(captured.values.slice(3, 6), ['POST', '/api/schedules/:id', 201]);
    assert.equal(JSON.stringify(captured.values).includes('private-data'), false);
    assert.equal(JSON.stringify(captured.values).includes('query-secret'), false);
    assert.equal(JSON.stringify(captured.values).includes('header-secret'), false);
    captured = null;
    let unmatchedFinish;
    accessLog({ ...req, route: undefined, originalUrl: '/api/private-data-in-path' }, { ...res, on: (_event, listener) => { unmatchedFinish = listener; } }, () => {});
    unmatchedFinish();
    await accessLog.flush();
    assert.equal(captured, null);
  } finally { pool.query = originalQuery; }
});
