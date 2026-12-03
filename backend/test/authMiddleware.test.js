const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthenticateToken } = require('../middleware/auth');

function makeReq(authHeader) {
  return {
    header(name) {
      return name.toLowerCase() === 'authorization' ? authHeader : undefined;
    }
  };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    const res = makeRes();
    let nextCalled = false;
    const origJson = res.json.bind(res);
    res.json = (body) => {
      origJson(body);
      resolve({ res, nextCalled });
      return res;
    };
    middleware(req, res, () => {
      nextCalled = true;
      resolve({ res, nextCalled });
    });
  });
}

test('authenticateToken returns 401 Access denied when token is missing', async () => {
  const mw = createAuthenticateToken({ secret: 'test-secret' });
  const { res, nextCalled } = await runMiddleware(mw, makeReq(undefined));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Access denied' });
});

test('authenticateToken returns 401 when JWT is invalid or expired', async () => {
  const mw = createAuthenticateToken({
    secret: 'test-secret',
    verify: (_token, _secret, cb) => cb(new Error('invalid'))
  });
  const { res, nextCalled } = await runMiddleware(mw, makeReq('Bearer bad-token'));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid or expired token' });
});

test('authenticateToken returns 401 Session expired when JWT has no session_id', async () => {
  const mw = createAuthenticateToken({
    secret: 'test-secret',
    verify: (_token, _secret, cb) => cb(null, { user_id: 'u1' })
  });
  const { res, nextCalled } = await runMiddleware(mw, makeReq('Bearer valid-token'));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Session expired' });
});

test('authenticateToken returns 401 Session expired when query returns valid: false', async () => {
  const mw = createAuthenticateToken({
    secret: 'test-secret',
    verify: (_token, _secret, cb) => cb(null, { user_id: 'u1', session_id: 's1' }),
    query: async () => ({ rows: [{ valid: false }] })
  });
  const { res, nextCalled } = await runMiddleware(mw, makeReq('Bearer valid-token'));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Session expired' });
});

test('authenticateToken sets req.user and calls next when query returns valid: true', async () => {
  const decoded = { user_id: 'u1', session_id: 's1' };
  const req = makeReq('Bearer valid-token');
  const mw = createAuthenticateToken({
    secret: 'test-secret',
    verify: (_token, _secret, cb) => cb(null, decoded),
    query: async (sql, params) => {
      assert.match(sql, /INTERVAL '60 seconds'/);
      assert.deepEqual(params, ['s1', 'u1']);
      return { rows: [{ valid: true }] };
    }
  });
  const { nextCalled } = await runMiddleware(mw, req);
  assert.equal(nextCalled, true);
  assert.deepEqual(req.user, decoded);
});

test('authenticateToken returns 500 Unable to verify session when query throws', async () => {
  const mw = createAuthenticateToken({
    secret: 'test-secret',
    verify: (_token, _secret, cb) => cb(null, { user_id: 'u1', session_id: 's1' }),
    query: async () => { throw new Error('db down'); }
  });
  const { res, nextCalled } = await runMiddleware(mw, makeReq('Bearer valid-token'));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Unable to verify session' });
});

test('authenticateToken blocks legacy accounts until they attest, while confirmation routes can opt through', async () => {
  const verify = (_token, _secret, cb) => cb(null, { user_id: 'u1', session_id: 's1' });
  const query = async () => ({ rows: [{ valid: true, age_attested: false }] });
  const locked = await runMiddleware(createAuthenticateToken({ secret: 'test-secret', verify, query }), makeReq('Bearer token'));
  assert.equal(locked.res.statusCode, 403);
  assert.equal(locked.res.body.requiresAgeAttestation, true);
  const confirmation = await runMiddleware(createAuthenticateToken({ secret: 'test-secret', verify, query, allowUnattested: true }), makeReq('Bearer token'));
  assert.equal(confirmation.nextCalled, true);
});
