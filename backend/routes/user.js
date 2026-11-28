const express = require('express');
const userService = require('../services/userService');
const asyncHandler = require('../utils/asyncHandler');
const { authenticateToken } = require('../middleware/auth');
const objectStorageService = require('../services/objectStorageService');

const router = express.Router();
router.use(authenticateToken);

router.get('/user/avatar', asyncHandler(async (req, res) => {
  const reference = await userService.getAvatarReference(req.user.user_id);
  const url = await objectStorageService.createAvatarUrl(req.user.user_id, reference);
  res.set('Cache-Control', 'no-store');
  res.json({ url, expires_in: objectStorageService.AVATAR_URL_TTL_SECONDS });
}));

router.put('/user/avatar', express.raw({
  type: ['image/png', 'image/jpeg', 'image/webp'],
  limit: objectStorageService.MAX_AVATAR_BYTES
}), asyncHandler(async (req, res) => {
  const contentType = String(req.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
    const error = new Error('Use a PNG, JPEG, or WebP image.');
    error.status = 415;
    throw error;
  }
  const previousReference = await userService.getAvatarReference(req.user.user_id);
  const uploaded = await objectStorageService.uploadAvatar(req.user.user_id, req.body, contentType);
  try {
    await userService.setAvatarReference(req.user.user_id, uploaded.reference);
  } catch (error) {
    await objectStorageService.deleteObject(uploaded.key).catch(() => {});
    throw error;
  }
  if (previousReference && previousReference !== uploaded.reference) {
    await objectStorageService.deleteAvatarReference(req.user.user_id, previousReference).catch(() => {});
  }
  const url = await objectStorageService.createAvatarUrl(req.user.user_id, uploaded.reference);
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ url, expires_in: objectStorageService.AVATAR_URL_TTL_SECONDS });
}));

/**
 * GET /api/user-session
 * Auth: Authenticated user.
 * Body: None.
 */
router.get('/user-session', asyncHandler(async (req, res) => {
  res.json(await userService.getSession(req.user.user_id));
}));

/**
 * PUT /api/user/profile
 * Auth: Authenticated user.
 * Body: JSON request fields are validated by the handler.
 */
router.put('/user/profile', asyncHandler(async (req, res) => {
  await userService.updateProfile(req.user.user_id, req.body);
  res.json({ message: 'Profile updated successfully' });
}));

/**
 * DELETE /api/user/profile
 * Auth: Authenticated user.
 * Body: None.
 */
router.delete('/user/profile', asyncHandler(async (req, res) => {
  await userService.deleteProfile(req.user.user_id);
  res.json({ message: 'Account deleted successfully' });
}));

/**
 * GET /api/preferences
 * Auth: Authenticated user.
 * Body: None.
 */
router.get('/preferences', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.json(await userService.getPreferences(req.user.user_id));
}));

/**
 * PUT /api/preferences
 * Auth: Authenticated user.
 * Body: JSON request fields are validated by the handler.
 */
router.put('/preferences', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  try {
    res.json(await userService.updatePreferences(req.user.user_id, req.body));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Unable to update preferences' });
  }
}));

module.exports = router;
