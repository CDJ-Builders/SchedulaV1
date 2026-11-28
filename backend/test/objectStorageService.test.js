'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { imageFormat, uploadAvatar, createAvatarUrl, MAX_AVATAR_BYTES } = require('../services/objectStorageService');

test('imageFormat recognizes supported image signatures', () => {
  assert.deepEqual(imageFormat(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), { contentType: 'image/png', extension: 'png' });
  assert.deepEqual(imageFormat(Buffer.from([0xff, 0xd8, 0xff])), { contentType: 'image/jpeg', extension: 'jpg' });
  assert.deepEqual(imageFormat(Buffer.from('RIFF0000WEBP')), { contentType: 'image/webp', extension: 'webp' });
  assert.equal(imageFormat(Buffer.from('<svg/>')), null);
});

test('uploadAvatar rejects empty, oversized, mismatched, and unsupported images before storage access', async () => {
  await assert.rejects(uploadAvatar('1fc4a7bf-1c65-4db5-8ca0-266890d24001', Buffer.alloc(0), 'image/png'), { status: 400 });
  await assert.rejects(uploadAvatar('1fc4a7bf-1c65-4db5-8ca0-266890d24001', Buffer.alloc(MAX_AVATAR_BYTES + 1), 'image/png'), { status: 413 });
  await assert.rejects(uploadAvatar('1fc4a7bf-1c65-4db5-8ca0-266890d24001', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), 'image/jpeg'), { status: 415 });
  await assert.rejects(uploadAvatar('1fc4a7bf-1c65-4db5-8ca0-266890d24001', Buffer.from('<svg/>'), 'image/svg+xml'), { status: 415 });
});

test('createAvatarUrl refuses references outside the requesting user’s private avatar prefix', async () => {
  await assert.rejects(createAvatarUrl('1fc4a7bf-1c65-4db5-8ca0-266890d24001', 'neon-object://uploads/users/another-user/avatars/a.png'), { status: 404 });
});
