const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSchedulesEtag, etagMatches } = require('../utils/etag');
const schedulesRouter = require('../routes/schedules');

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    set(key, val) {
      if (typeof key === 'object') {
        for (const [k, v] of Object.entries(key)) this.headers[k.toLowerCase()] = v;
      } else {
        this.headers[key.toLowerCase()] = val;
      }
      return this;
    },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { this.ended = true; return this; }
  };
}

function makeReq({ query = {}, headers = {}, userId = 'u1' } = {}) {
  return {
    query,
    user: { user_id: userId },
    get(name) {
      return headers[name.toLowerCase()];
    }
  };
}

test('etagMatches handles exact, weak, list, wildcard, mismatch, and missing', () => {
  const etag = buildSchedulesEtag('full', 'abc123');
  assert.equal(etag, '"schedules-v1-full-abc123"');
  assert.equal(etagMatches(etag, etag), true);
  assert.equal(etagMatches(`W/${etag}`, etag), true);
  assert.equal(etagMatches(`"other", W/${etag}`, etag), true);
  assert.equal(etagMatches('*', etag), true);
  assert.equal(etagMatches('"different"', etag), false);
  assert.equal(etagMatches(undefined, etag), false);
  assert.equal(etagMatches('', etag), false);
});

test('GET /schedules returns 400 on invalid view', async () => {
  const handler = schedulesRouter.createGetSchedulesHandler({
    getSchedulesFingerprint: async () => assert.fail('should not run'),
    listSchedules: async () => assert.fail('should not run')
  });
  let caught = null;
  await handler(makeReq({ query: { view: 'bogus' } }), makeRes(), (err) => { caught = err; });
  assert.equal(caught?.status, 400);
  assert.equal(caught?.message, 'Invalid view');
});

test('GET /schedules returns 304 and skips listSchedules when If-None-Match matches', async () => {
  const expectedEtag = buildSchedulesEtag('summary', 'fp-1');
  const handler = schedulesRouter.createGetSchedulesHandler({
    getSchedulesFingerprint: async (userId, view) => {
      assert.equal(userId, 'u1');
      assert.equal(view, 'summary');
      return 'fp-1';
    },
    listSchedules: async () => assert.fail('listSchedules should not be called on 304')
  });
  const res = makeRes();
  await handler(
    makeReq({ query: { view: 'summary' }, headers: { 'if-none-match': `W/${expectedEtag}` } }),
    res,
    (err) => { if (err) throw err; }
  );
  assert.equal(res.statusCode, 304);
  assert.equal(res.ended, true);
  assert.equal(res.headers['etag'], expectedEtag);
  assert.equal(res.headers['cache-control'], 'private, no-cache');
  assert.equal(res.headers['vary'], 'Authorization');
});

test('GET /schedules returns 200 with ETag and headers when If-None-Match does not match', async () => {
  const handler = schedulesRouter.createGetSchedulesHandler({
    getSchedulesFingerprint: async () => 'fp-2',
    listSchedules: async (userId, opts) => {
      assert.equal(userId, 'u1');
      assert.deepEqual(opts, { view: 'full' });
      return [{ id: 's1' }];
    }
  });
  const res = makeRes();
  await handler(makeReq({ headers: { 'if-none-match': '"stale"' } }), res, (err) => { if (err) throw err; });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, [{ id: 's1' }]);
  assert.equal(res.headers['etag'], buildSchedulesEtag('full', 'fp-2'));
  assert.equal(res.headers['cache-control'], 'private, no-cache');
  assert.equal(res.headers['vary'], 'Authorization');
});

test('GET /schedules accepts view=weekly and passes it to service', async () => {
  const handler = schedulesRouter.createGetSchedulesHandler({
    getSchedulesFingerprint: async (userId, view) => {
      assert.equal(userId, 'u1');
      assert.equal(view, 'weekly');
      return 'fp-weekly';
    },
    listSchedules: async (userId, opts) => {
      assert.equal(userId, 'u1');
      assert.deepEqual(opts, { view: 'weekly' });
      return [{ id: 's1', configuration: [] }];
    }
  });
  const res = makeRes();
  await handler(makeReq({ query: { view: 'weekly' } }), res, (err) => { if (err) throw err; });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['etag'], buildSchedulesEtag('weekly', 'fp-weekly'));
});

test('GET /schedules skips ETag when SCHEDULES_CONDITIONAL_GET=off', async () => {
  const prev = process.env.SCHEDULES_CONDITIONAL_GET;
  process.env.SCHEDULES_CONDITIONAL_GET = 'off';
  try {
    const handler = schedulesRouter.createGetSchedulesHandler({
      getSchedulesFingerprint: async () => assert.fail('fingerprint should not run when disabled'),
      listSchedules: async () => [{ id: 's1' }]
    });
    const res = makeRes();
    await handler(makeReq(), res, (err) => { if (err) throw err; });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['etag'], undefined);
  } finally {
    if (prev === undefined) delete process.env.SCHEDULES_CONDITIONAL_GET;
    else process.env.SCHEDULES_CONDITIONAL_GET = prev;
  }
});
