const test = require('node:test');
const assert = require('node:assert/strict');
const userService = require('../services/userService');
const userRouter = require('../routes/user');

test('PUT /user/profile returns message and updated user session payload', async () => {
  const origUpdate = userService.updateProfile;
  const origGetSession = userService.getSession;

  const expectedUser = {
    user_id: 'u1',
    email: 'test@example.com',
    access: 'user',
    name: 'Updated Name',
    timezone: 'UTC',
    locale: 'en-US',
    working_hours: null
  };

  userService.updateProfile = async (userId, body) => {
    assert.equal(userId, 'u1');
    assert.deepEqual(body, { name: 'Updated Name' });
  };
  userService.getSession = async (userId) => {
    assert.equal(userId, 'u1');
    return expectedUser;
  };

  try {
    const layer = userRouter.stack.find(
      (l) => l.route && l.route.path === '/user/profile' && l.route.methods.put
    );
    assert.ok(layer, 'PUT /user/profile route should exist');

    const handler = layer.route.stack[0].handle;
    const req = { user: { user_id: 'u1' }, body: { name: 'Updated Name' } };
    let jsonBody = null;
    const res = {
      json(body) {
        jsonBody = body;
        return this;
      }
    };

    await handler(req, res, (err) => { if (err) throw err; });
    assert.deepEqual(jsonBody, {
      message: 'Profile updated successfully',
      user: expectedUser
    });
  } finally {
    userService.updateProfile = origUpdate;
    userService.getSession = origGetSession;
  }
});
